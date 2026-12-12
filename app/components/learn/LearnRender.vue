<!-- app/components/learn/LearnRender.vue -->
<script setup lang="ts">
// Поблочный рендер прохождения — по образцу GradeRender.vue, но:
//   • рисуются ВСЕ блоки урока в порядке снапшота (без фильтра по типу);
//   • доски открыты для ответов ученика (lesson-mode='learn'), а не для оценки;
//   • наружу отдаются методы getWhiteboard* / applyWhiteboard* — тот же контракт,
//     который раньше давал ConstructorLesson (LearnProcessor собирает по нему
//     штрихи, высоты, ширины, «Зону ответа» и поля тетради).
import { computed, nextTick, onBeforeUnmount, onMounted, watch } from 'vue'
import type { SettingNode } from '~/utils/constructors'
import type { InkDocument, InkStroke } from '~/types/ink'
import type { LearnSnapshotBlock, LearnSnapshotData, LearnTestWithAnswer } from '~/composables/useLearnApi'
import {
  createLessonWhiteboardsRegistry,
  LESSON_WHITEBOARDS_KEY,
  type LessonGraderComment,
} from '~/composables/useLessonWhiteboards'
import ConstructorBlockRenderer from '~/components/Constructor/BlockRenderer.vue'
import CommentColorProvider from '~/components/Education/Whiteboard/CommentColorProvider.vue'

const props = withDefaults(defineProps<{
  /** Снапшот урока (LearnProcessor.lessonData). */
  snapshot: LearnSnapshotData | null
  /**
   * Документы ответов (штрихи ученика + комментарии преподавателя) в порядке
   * блоков: i-й блок-задание ← i-й элемент. Позиция среди блоков-заданий
   * совпадает с порядком их досок в реестре.
   */
  answers?: InkDocument[]
  /**
   * Задания с ответами (как testsWithAnswers в ответе /learns/{id}): из них берём
   * условие и эталон, чтобы открыть блок-задание уже с текстом.
   */
  testsWithAnswers?: LearnTestWithAnswer[]
  /**
   * Комментарии преподавателя по заданиям из POST /learn/begin. Кладутся на
   * доски строго по order (= порядок блока в уроке), а не по индексу доски.
   */
  graderComments?: LessonGraderComment[]
}>(), {
  answers: () => [],
  testsWithAnswers: () => [],
  graderComments: () => [],
})

const emit = defineEmits<{
  /** На одной из белых досок урока завершён штрих (LearnProcessor тихо сохраняет). */
  (e: 'whiteboard-stroke-complete'): void
}>()

// Имя компонента — явно, чтобы не зависеть от авто-импорта в папке learn/.
defineOptions({ name: 'LearnRender' })

// ==================== Провайды для блоков ====================
// 'learn' как в прежнем ConstructorLesson: редактирование блоков выключено
// (canEdit = lessonMode === 'edit'), доски пишет владелец (ученик).
provide('lesson-mode', computed(() => 'learn' as const))
// grading-mode не даёт random.vue показать панель настроек и генерации в
// процедурных заданиях (в прохождении условие уже сгенерировано в снапшоте).
provide('grading-mode', true)
// Эталонные ответы ученику не показываем (test.vue: showEthalon = canEdit || show-solutions).
provide('show-solutions', false)
// commentator-mode не провайдим: доски остаются владельца (ученика), даже когда
// lesson-mode='learn' — test.vue именно так и различает ученика и проверяющего.
provide('lesson-taxonomy-ids', computed(() => props.snapshot?.taxonomy_ids ?? []))
provide('task-complexity', computed(() => props.snapshot?.complexity ?? null))

// ==================== Реестр белых досок ====================
// Реестр создаём здесь и раздаём блокам через provide — доски-задания
// (test.vue) регистрируются в нём при монтировании.
const whiteboards = createLessonWhiteboardsRegistry()
provide(LESSON_WHITEBOARDS_KEY, whiteboards)

const stopStrokeListener = whiteboards.onStrokeComplete(() => emit('whiteboard-stroke-complete'))
onBeforeUnmount(stopStrokeListener)

// ==================== Задания с ответами ====================

const testsWithAnswers = computed<LearnTestWithAnswer[]>(() => props.testsWithAnswers ?? [])

// Задание для блока-задания: по order (order теста = order блока), иначе
// позиционно — i-й блок-задание ← i-й элемент списка (как в GradeRender).
function testForBlock(block: LearnSnapshotBlock, testIndex: number): LearnTestWithAnswer | undefined {
  const list = testsWithAnswers.value
  const byOrder = list.find(t => Number(t.order) === Number(block.order))
  return byOrder ?? list[testIndex]
}

// ==================== Блоки ====================

interface RenderBlock {
  id: number
  /** localId для реестра белых досок: порядок блоков = порядок ответов. */
  localId: string
  /** Код типа блока (резолв компонента делает BlockRenderer). */
  code: string | null
  isTest: boolean
  /** Изменяемые настройки блока (BlockRenderer работает с массивом). */
  settings: SettingNode[]
}

// Комментарии учителя по order блока в уроке (order — позиция блока, не индекс доски).
const commentsByOrder = computed(() => {
  const map = new Map<number, InkStroke[]>()
  for (const c of props.graderComments ?? []) {
    const order = Number(c.order)
    if (Number.isFinite(order) && Array.isArray(c.comment_strokes) && c.comment_strokes.length) {
      map.set(order, c.comment_strokes)
    }
  }
  return map
})

// Блок-задание: флаг бэкенда is_test, процедурная задача или узел test/testLabel
// в настройках (как в GradeRender).
function isTestBlock(b: LearnSnapshotBlock): boolean {
  if (b.is_test === true) return true
  if (b.is_proc) return true
  const roots = Array.isArray(b.settings) ? b.settings : (b.settings ? [b.settings] : [])
  return roots.some(root =>
    root.children?.some(c => c.key === 'testLabel' || c.key === 'test') ?? false
  )
}

// Рекурсивно заменяет default узлов с указанными ключами (testLabel, ethalon).
function withNodeText(node: SettingNode, replacements: Record<string, string | null>): SettingNode {
  const replacement = node.key in replacements ? replacements[node.key] : undefined
  const base = replacement != null ? { ...node, default: replacement } : node
  if (!base.children?.length) return base
  return {
    ...base,
    children: base.children.map(c => withNodeText(c, replacements)),
  }
}

// Текст условия/эталона «сырой» (Markdown + LaTeX \[...\], \(...\), **bold**).
// TextNode/useFormula понимает только $...$ / $$...$$ и <strong>, поэтому
// приводим к его формату, как это делает GradeRender.
function prepareEthalonHtml(text: string | null): string | null {
  if (!text) return text

  const hasRawLatex = /\\\[|\\\(/.test(text)
  const hasMarkdownBold = /\*\*/.test(text)
  if (!hasRawLatex && !hasMarkdownBold) return text

  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, latex) => `$$${latex}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, latex) => `$${latex}$`)
}

// Процедурная задача: условие random.vue берёт из узла random (default и
// params.task.question) — подставляем туда сгенерированное в снапшоте задание.
function withRandomTask(node: SettingNode, task: string | null): SettingNode {
  if (!task) return node
  const base: SettingNode = node.key === 'random'
    ? {
        ...node,
        default: task,
        params: {
          ...(node.params ?? {}),
          task: { ...((node.params?.task as Record<string, unknown> | undefined) ?? {}), question: task },
        },
      }
    : node
  if (!base.children?.length) return base
  return {
    ...base,
    children: base.children.map(c => withRandomTask(c, task)),
  }
}

// Блоки снапшота по порядку — БЕЗ фильтра по типу: рисуются все блоки урока.
const blocks = computed<RenderBlock[]>(() => {
  const list = (props.snapshot?.blocks ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

  let testIndex = 0

  return list.map((b, index) => {
    const raw = b.settings
    let settings: SettingNode[] = Array.isArray(raw)
      ? raw.map(node => ({ ...node }))
      : (raw ? [{ ...raw }] : [])

    const isTest = isTestBlock(b)
    const test = isTest ? testForBlock(b, testIndex) : undefined
    if (isTest) testIndex++

    // В узлы testLabel/ethalon подставляем условие и эталон задания.
    if (test) {
      const replacements: Record<string, string | null> = {
        // Процедурная задача: testLabel скрываем — условие рисует random.vue.
        testLabel: b.is_proc ? '' : (test.task ?? null),
        ethalon: prepareEthalonHtml(test.solution ?? null),
      }
      settings = settings.map(root => withNodeText(root, replacements))
      if (b.is_proc && test.task) {
        settings = settings.map(root => withRandomTask(root, test.task))
      }
    }

    return {
      id: b.id,
      localId: `learn-${index}`,
      code: b.code ?? null,
      isTest,
      settings,
    }
  })
})

// ==================== Ответы для досок ====================
// Документы штрихов на каждую доску, в порядке блоков-заданий. Реестр применяет
// их к доске при регистрации (и к уже отрисованным при изменении) — со штрихами
// ученика, «Зоной ответа», полями тетради и слоем commentator_strokes.
//
// order'ы, на которые слой комментариев уже выкладывался. Нужно, чтобы снятие
// комментария (учитель стёр все штрихи задания, push LessonCommentsChanged)
// тоже доехало до доски — иначе старый слой остался бы висеть.
const ordersWithComments = new Set<number>()

// Комментарии учителя кладём строго по order блока: i-я доска (i-й блок-задание
// в порядке уроке) получает комментарий с order, равным order этого блока.
// order — позиция блока в уроке, а не порядковый номер задания.
const answers = computed<InkDocument[]>(() => {
  const docs = props.answers ?? []
  const comments = commentsByOrder.value
  if (!comments.size && !ordersWithComments.size) return docs

  // Блоки-задания по порядку — им соответствуют доски (answers[i]).
  const testBlocks = (props.snapshot?.blocks ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .filter(isTestBlock)

  return docs.map((doc, i) => {
    const order = Number(testBlocks[i]?.order)
    const strokes = Number.isFinite(order) ? comments.get(order) : undefined

    // Комментариев у задания нет: если раньше были — явно чистим слой.
    // Штрихи ученика при этом не трогаем: меняется только commentator_strokes.
    if (!strokes?.length) {
      return Number.isFinite(order) && ordersWithComments.has(order)
        ? { ...doc, commentator_strokes: [] }
        : doc
    }

    ordersWithComments.add(order)
    // Уже выставленный в документе слой не перетираем.
    if (doc.commentator_strokes?.length) return doc
    return { ...doc, commentator_strokes: strokes }
  })
})
watch(answers, list => whiteboards.setAnswers(list), { immediate: true })

// ==================== Контракт с LearnProcessor ====================

function getWhiteboardStrokes(): InkDocument[] {
  return whiteboards.getWhiteboards().map(wb => wb.getStrokes() as InkDocument)
}

function getWhiteboardHeights(): (number | null)[] {
  return whiteboards.getWhiteboards().map(wb => wb.getHeight?.() ?? null)
}

function getWhiteboardWidths(): (number | null)[] {
  return whiteboards.getWhiteboards().map(wb => wb.getWidth?.() ?? null)
}

function getWhiteboardAnswerSizes(): number[] {
  return whiteboards.getWhiteboards().map(wb => wb.getAnswerSize?.() ?? 0)
}

function getWhiteboardMarginSizes(): number[] {
  return whiteboards.getWhiteboards().map(wb => wb.getMarginSize?.() ?? 0)
}

function applyWhiteboardHeights(heights: (number | null)[] | null) {
  whiteboards.setHeights(heights)
}

function applyWhiteboardMargins(margins: (number | null)[] | null) {
  whiteboards.setMargins(margins)
}

onMounted(() => {
  // Блоки асинхронные (defineAsyncComponent): доски монтируются позже корня.
  // Ещё раз раздадим ответы после тика — на случай поздней регистрации.
  nextTick(() => whiteboards.setAnswers(answers.value))
})

defineExpose({
  /** Документы штрихов всех досок урока, в порядке блоков-заданий. */
  getWhiteboardStrokes,
  /** Реальные высоты тех же досок (px), тот же порядок. */
  getWhiteboardHeights,
  /** Реальные ширины тех же досок (px), тот же порядок. */
  getWhiteboardWidths,
  /** Позиции линий «Зона ответа» тех же досок (px), тот же порядок. */
  getWhiteboardAnswerSizes,
  /** Отступы «полей тетради» тех же досок (px от правого края), тот же порядок. */
  getWhiteboardMarginSizes,
  /** Выставить доскам высоты из прохождения (без эмита 'resize'). */
  applyWhiteboardHeights,
  /** Выставить доскам отступы «полей тетради» из прохождения. */
  applyWhiteboardMargins,
})
</script>

<template>
  <div class="flex flex-col gap-4 select-none" style="-webkit-touch-callout: none;">
    <div
      v-for="block in blocks"
      :key="block.localId"
      class="flex flex-col"
    >
      <!-- Задание с доской: цвет комментариев — красный по умолчанию (без оценки). -->
      <CommentColorProvider>
        <ConstructorBlockRenderer
          :code="block.code"
          :id="block.id"
          :is-test="block.isTest"
          :block-local-id="block.localId"
          mode="body"
          model-name="lesson_blocks"
          :allow-drag-and-drop="false"
          v-model:settings="block.settings"
        />
      </CommentColorProvider>
    </div>
  </div>
</template>
