<!-- app/components/Education/GradeRender.vue -->
<script setup lang="ts">
import { computed, provide, reactive, watch } from 'vue'
import type { LessonTypeOption } from '~/types/lesson'
import { gradeMarkColor, normalizeGradeToRuScale } from '~/types/lesson'
import type { SettingNode } from '~/utils/constructors'
import type { InkDocument, InkStroke, InkStudentAnswer } from '~/types/ink'
import type {
  LearnResource,
  LearnTestWithAnswer,
  LearnSnapshotBlock,
  LearnSnapshotData,
  LearnUser,
} from '~/composables/useLearnApi'
import { provideLessonWhiteboards } from '~/composables/useLessonWhiteboards'
import TaxonomyBreadcrumbs from '~/components/Education/TaxonomyBreadcrumbs.vue'
import ConstructorBlockRenderer from '~/components/Constructor/BlockRenderer.vue'
import CommentColorProvider from '~/components/Education/Whiteboard/CommentColorProvider.vue'

const props = withDefaults(defineProps<{
  data: unknown
  /** Режим комментирования: доски в блоках-заданиях открываются для комментатора. */
  commentatorMode?: boolean
}>(), {
  commentatorMode: false,
})

const learn = computed<LearnResource>(() => props.data as LearnResource)

// ==================== Шапка ====================

const lessonTypes = computed<LessonTypeOption[]>(() => learn.value?.lesson_types ?? [])

// Снапшот может прийти строкой (json_decode на бэке не удался) — разбираем.
const snapshot = computed<LearnSnapshotData | null>(() => {
  const raw = learn.value?.lesson_snapshot
  if (!raw) return null
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as LearnSnapshotData
    } catch {
      return null
    }
  }
  return raw as LearnSnapshotData
})

// Тип урока: lesson_snapshot.type — это code, ищем его в lesson_types.
const lessonType = computed(() => {
  const code = snapshot.value?.type
  if (!code) return null
  return lessonTypes.value.find(t => t.code === code) ?? null
})

const lessonTypeTitle = computed<string | null>(() => {
  const code = snapshot.value?.type
  if (!code) return null
  return lessonType.value?.title ?? code
})

const lessonTypeStyle = computed(() => {
  const palette = lessonTypePalette(lessonType.value)
  if (!palette) return undefined
  return {
    color: palette.raw,
    borderColor: palette.border,
    backgroundColor: palette.background,
  }
})

// Первый элемент taxonomy_ids — узел для хлебных крошек.
const taxId = computed<number | null>(() => snapshot.value?.taxonomy_ids?.[0] ?? null)

// Описание урока: контроллер подмешивает его в снапшот, но в типе его нет.
const description = computed<string | null>(() => {
  const raw = (snapshot.value as (LearnSnapshotData & { description?: string | null }) | null)
  return raw?.description ?? null
})

// Имя ученика: user.name → full_name → ФИО → логин.
function userFullName(user?: LearnUser | null): string {
  if (!user) return ''
  return user.name
    || user.full_name
    || [user.last_name, user.first_name, user.middle_name].filter(Boolean).join(' ')
    || ''
}

const userForLink = computed(() => {
  const user = learn.value.user
  if (!user) return null
  return { ...user, name: userFullName(user) }
})

// ==================== Провайды для блоков ====================

// Режим «learn» на всех вложенных блоках: без редактирования и панелей действий.
provide('lesson-mode', computed(() => 'learn' as const))
// Проверяющему показываем эталонное решение в блоках-заданиях.
provide('show-solutions', computed(() => true))
// Режим комментирования долетает через provide/inject до досок в блоках (test.vue).
provide('commentator-mode', computed(() => props.commentatorMode))
provide('lesson-taxonomy-ids', computed(() => snapshot.value?.taxonomy_ids ?? []))
provide('task-complexity', computed(() => snapshot.value?.complexity ?? null))

// Реестр белых досок: test.vue регистрирует свои доски, а мы раздаём им
// ответы ученика (порядок = порядок блоков), как делал бы ConstructorLesson.
const whiteboards = provideLessonWhiteboards()

const runtimeConfig = useRuntimeConfig()

// Origin бэкенда: относительные '/storage/...' из снапшота приводим к нему.
const storageOrigin = computed(() => {
  const base = runtimeConfig.public.apiBase as string
  const baseUrl = import.meta.client
    ? new URL(base, window.location.href)
    : new URL(base, 'http://localhost')
  return baseUrl.origin
})

// Рекурсивно переписывает '/storage/...' на absolute origin бэкенда.
function withStorageOrigin<T>(value: T, origin: string): T {
  if (!origin) return value
  if (typeof value === 'string') {
    return (value.startsWith('/storage/') ? origin + value : value) as T
  }
  if (Array.isArray(value)) {
    return value.map(item => withStorageOrigin(item, origin)) as T
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .map(([k, v]) => [k, withStorageOrigin(v, origin)])
    ) as T
  }
  return value
}

// ==================== Задания с ответами ====================

// Список заданий с ответами из корня ответа GET /learns/{id}.
const testsWithAnswers = computed<LearnTestWithAnswer[]>(() => {
  const list = (learn.value as { testsWithAnswers?: LearnTestWithAnswer[] }).testsWithAnswers
  return Array.isArray(list) ? list : []
})

// Прямые дети корневого узла блока (после нормализации к массиву).
function settingsRoots(raw: LearnSnapshotBlock['settings']): SettingNode[] {
  if (!raw) return []
  return Array.isArray(raw) ? raw : [raw]
}

// Блок-задание: процедурная задача или наличие test/testLabel-узла в настройках.
function isTestBlock(b: LearnSnapshotBlock): boolean {
  if (b.is_proc) return true
  return settingsRoots(b.settings).some(
    root => root.children?.some(c => c.key === 'testLabel' || c.key === 'test') ?? false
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

// Эталон (solution) приходит Markdown + LaTeX-делимитеры. text.vue → TextNode
// рендерит через useFormula, который понимает только $...$ / $$...$$.
// Приводим к его формату: **bold** → <strong>, \[...\] → $$...$$, \(...\) → $...$.
// Делаем это только если разметка ещё «сырая» (есть \[ или \( или **); если
// бэкенд когда-нибудь начнёт отдавать уже подготовленный HTML — не трогаем.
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

// Задание процедурного блока (is_proc): условие живёт в узле random (key === 'random'),
// random.vue берёт его из default, а params.task — сгенерированная задача. При
// проверке подставляем task и туда, и туда: иначе блок «Задание» не отрисуется.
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

// ==================== Блоки ====================

interface RenderBlock extends LearnSnapshotBlock {
  // BlockRenderer работает с моделью SettingNode[].
  settings: SettingNode[]
  isTest: boolean
  // localId для реестра белых досок (порядок блоков = порядок ответов).
  localId: string
  // Сохранённая высота доски ответа ученика (px) — чтобы доска рисовалась
  // ровно той высоты, что была у ученика, а не из настройки блока.
  whiteboardHeight: number | null
}

// Отсортированные блоки снапшота — порядок, в котором они отрисовываются.
const sortedBlocks = computed<LearnSnapshotBlock[]>(() =>
  (snapshot.value?.blocks ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
)

// Задание для конкретного блока-задания. Сначала ищем по order (order теста =
// order блока), иначе — позиционно: i-й блок-задание ← i-й элемент testsWithAnswers.
function testForBlock(block: LearnSnapshotBlock, testIndex: number): LearnTestWithAnswer | undefined {
  const list = testsWithAnswers.value
  const byOrder = list.find(t => Number(t.order) === Number(block.order))
  return byOrder ?? list[testIndex]
}

// Блоки снапшота по порядку, с путями к файлам на origin бэкенда.
// В узлы testLabel/ethalon подставляем задание и эталон из testsWithAnswers.
const blocks = computed<RenderBlock[]>(() => {
  const data = snapshot.value
  if (!data) return []
  const origin = storageOrigin.value

  let testIndex = 0

  return sortedBlocks.value.map((b, index) => {
    const isTest = isTestBlock(b)
    const test = isTest ? testForBlock(b, testIndex) : undefined
    if (isTest) testIndex++

    const withOrigin = withStorageOrigin(b.settings as SettingNode | SettingNode[] | null, origin)
    let settings: SettingNode[] = Array.isArray(withOrigin)
      ? withOrigin
      : (withOrigin ? [withOrigin] : [])

    if (test) {
      // Процедурная задача: условие рендерит random.vue из узла random, поэтому
      // testLabel (сырой текст без формул) скрываем — иначе задание задваивается.
      const replacements: Record<string, string | null> = {
        testLabel: b.is_proc ? '' : (test.task ?? null),
        ethalon: prepareEthalonHtml(test.solution ?? null),
      }
      settings = settings.map(root => withNodeText(root, replacements))
      // Процедурная задача: условие рендерит random.vue из узла random.
      if (b.is_proc && test.task) {
        settings = settings.map(root => withRandomTask(root, test.task))
      }
    }

    return {
      ...b,
      settings,
      isTest,
      localId: `grade-${index}`,
      // Высота доски из документа ответа ученика (whiteboard_height).
      whiteboardHeight: isTest ? toInkDocument(test?.student_answer ?? null).whiteboard_height ?? null : null,
    }
  })
})

// ==================== Ответы ученика (чернила) ====================

let strokeSeq = 0

// Приводит student_answer к объекту (может прийти JSON-строкой).
function parseStudentAnswer(raw: unknown): InkStudentAnswer | null {
  if (!raw) return null
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as InkStudentAnswer
    } catch {
      return null
    }
  }
  return raw as InkStudentAnswer
}

// Один блок strokeBlocks → штрих. points — последовательность точек пера
// (открытая полилиния, как у штриха самого ученика): НЕ замыкаем контур и не
// достраиваем углы, иначе начало и конец штриха соединяются прямой линией.
function strokeFromBlock(block: { points?: { x: number; y: number; pressure?: number }[] }): InkStroke | null {
  const pts = (block.points ?? []).filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))
  if (pts.length < 2) return null

  return {
    id: `grade-stroke-${strokeSeq++}`,
    startedAt: new Date(0).toISOString(),
    color: '#000000',
    size: 3,
    eraser: false,
    points: pts.map(p => ({ x: p.x, y: p.y, pressure: p.pressure ?? 0.5 })),
  }
}

// Готовые штрихи, если пришли; иначе — штрихи из strokeBlocks.
function strokesFromStudentAnswer(answer: InkStudentAnswer | null): InkStroke[] {
  if (!answer) return []
  if (Array.isArray(answer.strokes) && answer.strokes.length) return answer.strokes

  const blocks = answer.strokeBlocks ?? []
  const strokes: InkStroke[] = []
  for (const block of blocks) {
    const stroke = strokeFromBlock(block)
    if (stroke) strokes.push(stroke)
  }
  return strokes
}

// Числовое поле ответа по одному из возможных ключей (сервер отдаёт width/height,
// а документ ответа хранит whiteboard_width/whiteboard_height).
function numericField(answer: InkStudentAnswer | null, ...keys: string[]): number | null {
  if (!answer) return null
  const src = answer as Record<string, unknown>
  for (const key of keys) {
    const n = Number(src[key])
    if (Number.isFinite(n) && n > 0) return Math.round(n)
  }
  return null
}

// Нижняя точка штрихов (с учётом толщины пера) — запасная высота доски,
// когда сервер не отдал height: доска проверяющего растягивается под ответ.
function strokesBottom(strokes: InkStroke[]): number {
  let bottom = 0
  for (const s of strokes) {
    const half = (s.size > 0 ? s.size : 3) / 2
    for (const p of s.points) {
      if (Number.isFinite(p.y)) bottom = Math.max(bottom, p.y + half)
    }
  }
  return Math.ceil(bottom)
}

function toInkDocument(raw: unknown): InkDocument {
  const answer = parseStudentAnswer(raw)
  const strokes = strokesFromStudentAnswer(answer)
  const doc: InkDocument = { version: 1, strokes }
  if (answer?.answer_size != null) doc.answer_size = answer.answer_size
  if (answer?.margin_size != null) doc.margin_size = answer.margin_size
  // Сервер отдаёт width/height; документ хранит whiteboard_width/whiteboard_height.
  const width = numericField(answer, 'whiteboard_width', 'width')
  if (width != null) doc.whiteboard_width = width
  const height = numericField(answer, 'whiteboard_height', 'height')
  // Нет сохранённой высоты — растягиваем доску под фактический низ штрихов
  // (пол комментатора добавит отступ сверху сам).
  const resolvedHeight = height ?? (strokesBottom(strokes) || null)
  if (resolvedHeight != null) doc.whiteboard_height = resolvedHeight
  // Слой комментатора (commentator_strokes) — доска проверяющего рисует его поверх.
  if (Array.isArray(answer?.commentator_strokes)) doc.commentator_strokes = answer.commentator_strokes
  return doc
}

// Ответы в порядке досок. Реестр сопоставляет ответы доскам по индексу в
// getWhiteboards(), где присутствуют ТОЛЬКО блоки-задания (их доски), а не все
// блоки урока. Поэтому берём ответы лишь блоков-заданий в порядке следования —
// индексы совпадут с порядком регистрации досок.
const answers = computed<InkDocument[]>(() => {
  const testBlocks = sortedBlocks.value.filter(isTestBlock)
  return testBlocks.map((b, i) => {
    const test = testForBlock(b, i)
    return toInkDocument(test?.student_answer ?? null)
  })
})

// Доски регистрируются в реестре асинхронно (после монтирования test.vue),
// поэтому ответы раздаём и сразу, и на каждое изменение (как ConstructorLesson:
// setAnswers применяет документ к уже зарегистрированным доскам, а доски,
// зарегистрированные позже, получают свой документ при регистрации).
watch(answers, (list) => {
  whiteboards.setAnswers(list ?? [])
}, { immediate: true })

// ==================== Оценки по заданиям ====================

// Оценка преподавателя по каждому блоку-заданию (ключ — localId блока), 0.0…1.0.
// Пока храним локально: значения уходят в ползунок и окрашивают плашку.
const subjectiveGrades = reactive<Record<string, number>>({})

// Предварительная оценка — пока жёстко 0.0.
const PRE_GRADE = 0.0

// Оценка задания из локального состояния (по умолчанию 0.5).
const DEFAULT_GRADE = 0.5

// Под капотом grade хранится как 0.0…1.0.
function gradeFor(localId: string): number {
  return subjectiveGrades[localId] ?? DEFAULT_GRADE
}

// Отображение: 0.0…1.0 → 0.0…5.0 с округлением до 1 знака после запятой.
function gradeDisplay(localId: string): string {
  return normalizeGradeToRuScale(gradeFor(localId)).toFixed(1)
}

// Цвет оценки — те же механизмы, что и в learn/index.vue: 0..1 → оценка 0..5
// с округлением вверх до цвета (gradeMarkColor).
function gradeColor(localId: string): string {
  return gradeMarkColor(normalizeGradeToRuScale(gradeFor(localId)))
}

function setGrade(localId: string, value: number) {
  const v = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
  subjectiveGrades[localId] = Math.round(v * 100) / 100
}
</script>

<template>
  <header class="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
    <!-- Тип · пользователь · сложность -->
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span
        v-if="lessonTypeTitle"
        class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
        :style="lessonTypeStyle"
      >
        {{ lessonTypeTitle }}
      </span>

      <ConstructorComplexitySelector
        :model-value="snapshot?.complexity ?? null"
        readonly
        compact
        class="text-xs"
      />

      <span v-if="userForLink" class="ml-auto flex items-center text-xs text-slate-500 dark:text-slate-400">
        <CabinetUserInfoLink text="$user" :user="userForLink" />
      </span>
    </div>

    <!-- Название -->
    <h1 class="text-lg font-semibold text-slate-800 dark:text-slate-100">
      {{ snapshot?.title || '—' }}
    </h1>

    <!-- Хлебные крошки по первому taxonomy_ids -->
    <TaxonomyBreadcrumbs :tax-id="taxId" />

    <!-- Описание -->
    <p
      v-if="description"
      class="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
    >
      {{ description }}
    </p>
  </header>

  <!-- Последовательность блоков урока из снапшота, по порядку.
       Режим только просмотра обеспечивает provide('lesson-mode', 'learn'). -->
  <div class="mt-4 flex flex-col gap-4">
    <div
      v-for="block in blocks"
      :key="block.localId"
      class="flex flex-col"
    >
      <!-- Задание с доской: цвет комментариев = цвет оценки задания. -->
      <CommentColorProvider :color="gradeColor(block.localId)">
        <ConstructorBlockRenderer
          :code="block.code"
          :id="block.id"
          :is-test="block.isTest"
          :block-local-id="block.localId"
          :whiteboard-height="block.whiteboardHeight"
          mode="body"
          model-name="lesson_blocks"
          :allow-drag-and-drop="false"
          v-model:settings="block.settings"
        />
      </CommentColorProvider>

      <!-- Плашка оценки под блоком-заданием (is_test). -->
      <div
        v-if="block.isTest"
        class="flex items-center gap-3 rounded-b-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs"
      >
        <!-- Слева — сложность задания -->
        <ConstructorComplexitySelector
          :model-value="block.complexity ?? null"
          readonly
          compact
          class="shrink-0"
        />

        <!-- Посередине — предварительная оценка -->
        <span class="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
          <span>Предварительная оценка:</span>
          <span class="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
            {{ PRE_GRADE.toFixed(1) }}
          </span>
        </span>

        <!-- Справа — оценка преподавателя (ползунок 0.0…1.0) -->
        <div class="ml-auto flex items-center gap-2">
          <span class="text-slate-500 dark:text-slate-400">Оценка преподавателя:</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            :value="gradeFor(block.localId)"
            :style="{ '--_slider-color': gradeColor(block.localId) }"
            class="h-1.5 w-28 cursor-pointer appearance-none rounded-full outline-none
                   [&::-webkit-slider-thumb]:appearance-none
                   [&::-webkit-slider-thumb]:h-4
                   [&::-webkit-slider-thumb]:w-4
                   [&::-webkit-slider-thumb]:rounded-full
                   [&::-webkit-slider-thumb]:border-2
                   [&::-webkit-slider-thumb]:border-[var(--ui-bg,#fff)]
                   [&::-webkit-slider-thumb]:bg-[var(--_slider-color)]
                   [&::-webkit-slider-thumb]:shadow-[0_1px_3px_rgba(0,0,0,0.15)]
                   [&::-moz-range-thumb]:h-4
                   [&::-moz-range-thumb]:w-4
                   [&::-moz-range-thumb]:rounded-full
                   [&::-moz-range-thumb]:border-2
                   [&::-moz-range-thumb]:border-[var(--ui-bg,#fff)]
                   [&::-moz-range-thumb]:bg-[var(--_slider-color)]
                   [&::-moz-range-track]:bg-transparent
                   bg-slate-200 dark:bg-slate-700"
            :aria-label="'Оценка преподавателя'"
            @input="setGrade(block.localId, Number(($event.target as HTMLInputElement).value))"
          >
          <span
            class="w-10 shrink-0 rounded-md px-1.5 py-0.5 text-center font-mono font-semibold tabular-nums text-white"
            :style="{ backgroundColor: gradeColor(block.localId) }"
          >
            {{ gradeDisplay(block.localId) }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
