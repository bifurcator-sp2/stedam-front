<!-- app/components/Education/GradeRender.vue -->
<!-- Режим просмотра включается автоматически для не-teacher и для собственного документа. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, watch } from 'vue'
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
  LearnPreGradeInfo,
  LearnGradeInfo,
} from '~/composables/useLearnApi'
import { provideLessonWhiteboards } from '~/composables/useLessonWhiteboards'
import TaxonomyBreadcrumbs from '~/components/Education/TaxonomyBreadcrumbs.vue'
import ConstructorBlockRenderer from '~/components/Constructor/BlockRenderer.vue'
import CommentColorProvider from '~/components/Education/Whiteboard/CommentColorProvider.vue'
import PrintDocument from '~/components/PrintDocument.vue'
import GradeLabel from '~/components/Education/GradeLabel.vue'

const props = withDefaults(defineProps<{
  data: unknown
  /**
   * Режим отображения:
   *  - 'read-only' (по умолчанию) — просмотр: всё, кроме печати, заблокировано;
   *    доски показывают штрихи ученика и комментатора без инструментов;
   *  - 'grade' — полный режим: преподаватель оценивает блоки, комментирует доски
   *    и выставляет итоговую оценку.
   */
  mode?: 'read-only' | 'grade'
  /** Устаревший флаг режима комментирования (совместимость). */
  commentatorMode?: boolean
  /**
   * Штрихи-комментарии преподавателя, уже известные родителю раньше загрузки
   * (например, из корня ответа POST /learn/begin). Используются, только если
   * в самом ответе /learns/{id} (learn.grader_comment) их нет.
   */
  initialGraderComment?: GraderComment[] | null
}>(), {
  mode: 'read-only',
  commentatorMode: false,
  initialGraderComment: null,
})

const learn = computed<LearnResource>(() => props.data as LearnResource)

// Текущий пользователь и проверка роли teacher — для доступа к оцениванию.
const { hasRole: authHasRole, user: authUser } = useAuth()

// Оценивать может только преподаватель: не teacher — всегда только просмотр.
const isTeacher = computed<boolean>(() => authHasRole('teacher'))

// Ученик не может оценивать собственную работу (user_id документа = текущий пользователь).
const isOwnDocument = computed<boolean>(() => {
  const learnUserId = learn.value?.user_id
  const currentId = authUser.value?.id
  if (learnUserId == null || currentId == null) return false
  return Number(learnUserId) === Number(currentId)
})

// Администратор видит текст ошибки предварительной оценки.
const isAdmin = computed<boolean>(() => authHasRole('admin'))

// Документ уже оценён (status === 'graded') — оценивать больше нельзя,
// поэтому даже режим 'grade' переводим в просмотр.
const isLessonGraded = computed<boolean>(() => learn.value?.status === 'graded')

// Эффективный режим: не teacher или своя работа — всегда 'read-only'.
// Старый commentatorMode трактуется как 'grade'.
const effectiveMode = computed<'read-only' | 'grade'>(() => {
  if (!isTeacher.value || isOwnDocument.value) return 'read-only'
  return (props.mode === 'grade' || props.commentatorMode) && !isLessonGraded.value
    ? 'grade'
    : 'read-only'
})
const isGradeMode = computed(() => effectiveMode.value === 'grade')

// Урок пройден (status === 'done') — только тогда преподаватель его оценивает.
const isLessonDone = computed<boolean>(() => learn.value?.status === 'done')

// Документ предварительно оценён (grade.status === 'pre_graded').
const isGradePreGraded = computed<boolean>(() => preGradeStatus.value === 'pre_graded')

// Пользователь-проверяющий (grade.grader_user) для подписи «ожидает оценки преподавателем».
const graderUser = computed<LearnUser | null>(() => {
  const grade = learn.value?.grade
  if (!grade || typeof grade !== 'object') return null
  const grader = (grade as { grader_user?: LearnUser | null }).grader_user
  return grader && typeof grader === 'object'
    ? { ...grader, name: userFullName(grader) }
    : null
})

// Реальная оценка от преподавателя (итоговая), а не только предварительная.
const hasTeacherGrade = computed<boolean>(() => finalGradeValue.value !== null)

// Отдельный пункт «Предварительная оценка» внизу показываем только в режиме
// просмотра (не 'grade') и когда реального ответа преподавателя ещё нет.
const showPreGradeOnly = computed<boolean>(() =>
  !isGradeMode.value && !hasTeacherGrade.value,
)

// Статус предварительной оценки документа (grade.status): pending / pre_grading / failed.
const preGradeStatus = computed<string | null>(() => {
  const grade = learn.value?.grade
  if (!grade || typeof grade !== 'object') return null
  const status = (grade as { status?: unknown }).status
  return typeof status === 'string' ? status : null
})

// Уверенность общей предварительной оценки (grade.pre_grade_confidence) — в проценты.
const preGradeConfidenceOverall = computed<string | null>(() => {
  const grade = learn.value?.grade
  if (!grade || typeof grade !== 'object') return null
  const confidence = (grade as { pre_grade_confidence?: unknown }).pre_grade_confidence
  if (!Number.isFinite(Number(confidence))) return null
  return `${Math.round(Number(confidence) * 100)}%`
})

// Варнинг над шапкой, пока документ (done) ещё не прошёл предварительную оценку.
// null — предупреждать не о чем.
const preGradeWarning = computed<{ tone: 'warn' | 'error', text: string } | null>(() => {
  if (!isLessonDone.value) return null
  switch (preGradeStatus.value) {
    case 'pending':
      return { tone: 'warn', text: 'Документ ждет предварительной оценки.' }
    case 'pre_grading':
      return { tone: 'warn', text: 'Идет предварительная оценка документа.' }
    case 'failed':
      return { tone: 'error', text: 'Предварительная оценка документа не удалась.' }
    default:
      return null
  }
})

// Изменения штрихов комментариев сохраняем/эмитим только в статусах
// in_progress и done (в других статусах прохождение не редактируется).
const canSaveComments = computed<boolean>(() => {
  const status = learn.value?.status
  return status === 'in_progress' || status === 'done'
})

// Предварительная оценка работы (0.0…1.0); null — нет данных.
const preGradeValue = computed<number | null>(() => {
  const v = learn.value?.pre_grade
  return typeof v === 'number' && Number.isFinite(v) ? v : null
})

// Итоговая оценка преподавателя (0.0…1.0): grade может быть числом или объектом.
const finalGradeValue = computed<number | null>(() => {
  const g = learn.value?.grade
  const value = typeof g === 'object' && g !== null ? g.grade : g
  return typeof value === 'number' && Number.isFinite(value) ? value : null
})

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

// 'learn' — без редактирования и панелей действий. В режиме оценки возвращаем
// 'edit', чтобы доски блоков-заданий приняли комментарии (см. test.vue).
provide('lesson-mode', computed(() => (isGradeMode.value ? 'edit' as const : 'learn' as const)))
// В режиме оценки 'edit' отдаётся только ради редактора доски (test.vue), а не для
// панелей/генерации: random.vue по этому флагу скрывает условие и панель генерации.
provide('grading-mode', computed(() => isGradeMode.value))
// Проверяющему показываем эталонное решение в блоках-заданиях.
provide('show-solutions', computed(() => isGradeMode.value))
// Режим комментирования долетает через provide/inject до досок в блоках (test.vue):
// доски открываются для комментатора только в режиме оценки.
provide('commentator-mode', computed(() => isGradeMode.value))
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

// Блок-задание: флаг бэкенда is_test, процедурная задача или наличие
// test/testLabel-узла в настройках.
function isTestBlock(b: LearnSnapshotBlock): boolean {
  if (b.is_test === true) return true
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
  // Номер задания (1, 2, …) для подписи «Задание № N»; null — не задание.
  taskNumber: number | null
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
      // Нумеруем только задания — в том же порядке, что и ответы/оценки.
      taskNumber: isTest ? testIndex : null,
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

// ==================== Штрихи-комментарии преподавателя (learn.grader_comment) ====================

/**
 * Штрихи-комментарии преподавателя из сохранённого прохождения: массив
 * { order, comment_strokes }, где order — order блока-задания. Бэкенд отдаёт
 * их в grader_comment — в КОРНЕ ответа /learns/{id} и в корне POST /learn/begin
 * (раньше жили в
 * student_answer, затем в learn.grade.grader_comment). Может прийти JSON-строкой —
 * разбираем; старая строка без массива игнорируется.
 */
function parseGraderComment(raw: unknown): GraderComment[] {
  if (!raw) return []
  let value: unknown = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return []
    }
  }
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is GraderComment =>
      !!item && typeof item === 'object'
      && Number.isFinite(Number((item as GraderComment).order))
      && Array.isArray((item as GraderComment).comment_strokes),
  )
}

// Штрихи-комментарии, известные родителю раньше загрузки (begin):
// пришли уже разобранными, но на всякий случай прогоняем через тот же разбор.
const initialGraderComment = computed<GraderComment[]>(() =>
  parseGraderComment(props.initialGraderComment ?? []),
)

// Карта order → comment_strokes: по ней раскладываем комментарии по доскам.
// Основной источник — grader_comment в корне ответа /learns/{id};
// если там пусто, берём комментарии, переданные родителем (из begin).
const storedGraderComment = computed<Map<number, InkStroke[]>>(() => {
  const raw = (learn.value as { grader_comment?: unknown } | null)?.grader_comment
  const parsed = parseGraderComment(raw)
  const map = new Map<number, InkStroke[]>()
  for (const item of parsed.length ? parsed : initialGraderComment.value) {
    map.set(Number(item.order), item.comment_strokes)
  }
  return map
})

// comment_strokes задания по его order (пусто — комментариев нет).
function storedCommentStrokes(order: number | null | undefined): InkStroke[] {
  if (order == null) return []
  return storedGraderComment.value.get(Number(order)) ?? []
}

// Ответы в порядке досок. Реестр сопоставляет ответы доскам по индексу в
// getWhiteboards(), где присутствуют ТОЛЬКО блоки-задания (их доски), а не все
// блоки урока. Поэтому берём ответы лишь блоков-заданий в порядке следования —
// индексы совпадут с порядком регистрации досок.
const answers = computed<InkDocument[]>(() => {
  const testBlocks = sortedBlocks.value.filter(isTestBlock)
  return testBlocks.map((b, i) => {
    const test = testForBlock(b, i)
    const doc = toInkDocument(test?.student_answer ?? null)
    // Сохранённые комментарии преподавателя (grader_comment в корне) кладём слоем
    // commentator_strokes, чтобы доска открылась уже с пометками. Сначала порядок
    // теста — им же пользуется и graderComment при сохранении.
    const order = Number(test?.order ?? b.order)
    const stored = storedCommentStrokes(order)
    if (!doc.commentator_strokes?.length && stored.length) {
      doc.commentator_strokes = stored
    }
    return doc
  })
})

// Доски регистрируются в реестре асинхронно (после монтирования test.vue),
// поэтому ответы раздаём и сразу, и на каждое изменение (как ConstructorLesson:
// setAnswers применяет документ к уже зарегистрированным доскам, а доски,
// зарегистрированные позже, получают свой документ при регистрации).
watch(answers, (list) => {
  whiteboards.setAnswers(list ?? [])
}, { immediate: true })

/**
 * Тихий рефреш слоя комментариев преподавателя (push LessonCommentsChanged,
 * вызывает GradeProcessor на странице просмотра). Штрихи ученика (owner-слой)
 * не трогаем: меняется только commentator_strokes — он и так рисуется поверх.
 *
 * В режиме 'grade' слой принадлежит преподавателю и может содержать ещё не
 * сохранённые штрихи — там метод ничего не делает.
 */
function refreshGraderComments(): void {
  if (isGradeMode.value) return

  const docs = answers.value
  const boards = whiteboards.getWhiteboards()

  boards.forEach((wb, i) => {
    const doc = docs[i]
    if (!doc || typeof wb.loadCommentatorStrokes !== 'function') return
    // Нет комментариев у задания — явный пустой слой, чтобы старые не висели.
    const strokes = Array.isArray(doc.commentator_strokes) ? doc.commentator_strokes : []
    wb.loadCommentatorStrokes(strokes)
  })
}

/**
 * Тихий рефреш штрихов ученика (push learnSaved, вызывает GradeProcessor).
 * Перерисовываем ТОЛЬКО owner-слой: слой комментариев преподавателя не трогаем,
 * в нём могут быть ещё не сохранённые штрихи (автосохранение save-comments).
 */
function refreshStudentStrokes(): void {
  const docs = answers.value
  const boards = whiteboards.getWhiteboards()

  boards.forEach((wb, i) => {
    const doc = docs[i]
    if (!doc || typeof wb.loadStrokes !== 'function') return
    // Преподаватель рисует прямо сейчас — незавершённый штрих не сбрасываем,
    // обновление доедет следующим сигналом.
    if (wb.isDrawing?.()) return

    const ownerDoc: InkDocument = { ...doc }
    delete ownerDoc.commentator_strokes
    wb.loadStrokes(ownerDoc)

    // «Зона ответа» и «поля тетради» тоже могли измениться у ученика.
    if (ownerDoc.answer_size != null) wb.setAnswerSize?.(ownerDoc.answer_size)
    if (ownerDoc.margin_size != null) wb.setMarginSize?.(ownerDoc.margin_size)
  })
}

// ==================== Оценки по заданиям ====================

// Оценка преподавателя по каждому блоку-заданию (ключ — localId блока), 0.0…1.0.
// Пока храним локально: значения уходят в ползунок и окрашивают плашку.
const subjectiveGrades = reactive<Record<string, number>>({})

// Ответ /learns/{id} содержит learn.grade.pre_grade_info — результаты
// предварительной оценки по заданиям (order совпадает с order блока-задания).
const preGradeInfo = computed<LearnPreGradeInfo[]>(() => {
  const grade = learn.value?.grade
  if (!grade || typeof grade !== 'object') return []
  const info = grade.pre_grade_info
  return Array.isArray(info) ? info : []
})

// Результат предварительной оценки задания по order блока.
function preGradeFor(block: LearnSnapshotBlock): LearnPreGradeInfo | null {
  return preGradeInfo.value.find(i => Number(i.order) === Number(block.order)) ?? null
}

// Предварительная оценка задания в шкале 0.0…1.0 (null — нет данных).
function preGradeScore(block: LearnSnapshotBlock): number | null {
  const score = preGradeFor(block)?.score
  return Number.isFinite(score) ? Number(score) : null
}

// Уверенность предварительной оценки (0.0…1.0) — в проценты.
function preGradeConfidence(block: LearnSnapshotBlock): string | null {
  const confidence = preGradeFor(block)?.confidence
  if (!Number.isFinite(confidence)) return null
  return `${Math.round(Number(confidence) * 100)}%`
}

// Комментарий предварительной оценки (вердикт модели по ответу ученика).
function preGradeComment(block: LearnSnapshotBlock): string | null {
  return preGradeFor(block)?.comment || null
}

// Документ предварительно оценён (есть pre_grade или данные по заданиям).
const isPreGraded = computed<boolean>(() => {
  const grade = learn.value?.grade
  if (grade && typeof grade === 'object') {
    const pre = (grade as { pre_grade?: unknown }).pre_grade
    if (pre != null) return true
  }
  return preGradeInfo.value.length > 0
})

// Предварительная оценка задания недоступна (нет числовой оценки или пришла ошибка) —
// при этом сам документ предварительно оценён. Для такого задания вместо
// комментария к предварительной оценке показываем предупреждение.
function preGradeMissing(block: LearnSnapshotBlock): boolean {
  if (!isPreGraded.value) return false
  const info = preGradeFor(block)
  if (info?.error) return true
  return preGradeScore(block) === null
}

// Ошибка предварительной оценки задания (для администратора): текст от сервиса.
function preGradeError(block: LearnSnapshotBlock): string | null {
  return preGradeFor(block)?.error || null
}

// Блок в шаблоне — это RenderBlock (с localId и признаком isTest).
type GradeBlock = RenderBlock

// Сохранённые оценки преподавателя по заданиям (grade.grade_info).
const gradeInfo = computed<LearnGradeInfo[]>(() => {
  const grade = learn.value?.grade
  if (!grade || typeof grade !== 'object') return []
  const info = grade.grade_info
  return Array.isArray(info) ? info : []
})

// Сохранённая оценка преподавателя по order блока (null — не сохранилась).
function savedGradeFor(block: GradeBlock): number | null {
  const info = gradeInfo.value.find(i => Number(i.order) === Number(block.order))
  const grade = info?.grade
  return Number.isFinite(grade) ? Number(grade) : null
}

// Документ оценён преподавателем (grade.status === 'graded').
const isGradeGraded = computed<boolean>(() => preGradeStatus.value === 'graded')

// Оценка задания не сохранилась: документ оценён, но grade_info по заданию пуст.
function gradeMissing(block: GradeBlock): boolean {
  return isGradeGraded.value && savedGradeFor(block) === null
}

// Оценка задания из локального состояния; до правки — предварительная оценка.
const DEFAULT_GRADE = 0.5

// Под капотом grade хранится как 0.0…1.0.
// Приоритет: сохранённая оценка (status graded) → правка преподавателя →
// предварительная оценка → значение по умолчанию.
function gradeFor(block: GradeBlock): number {
  return savedGradeFor(block)
    ?? subjectiveGrades[block.localId]
    ?? preGradeScore(block)
    ?? DEFAULT_GRADE
}

// Цвет оценки — те же механизмы, что и в learn/index.vue: 0..1 → оценка 0..5
// с округлением вверх до цвета (gradeMarkColor). Саму плашку рисует GradeLabel.
function gradeColor(block: GradeBlock): string {
  return gradeMarkColor(normalizeGradeToRuScale(gradeFor(block)))
}

function setGrade(localId: string, value: number) {
  const v = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
  subjectiveGrades[localId] = Math.round(v * 100) / 100
}

// ==================== Итоговая оценка за урок ====================

/**
 * Строка расчёта итоговой оценки по одному блоку-заданию.
 * Поля нужны и для расчёта, и для таблицы «как посчитано».
 */
interface WeightedGradeRow {
  /** localId блока (для v-for/ключей). */
  localId: string
  /** order блока-задания. */
  order: number
  /** Сложность задания из снапшота (может быть null). */
  complexity: number | null
  /** Вес задания = complexity (а если он 0/не задан — 1). */
  weight: number
  /** Оценка задания 0.0…1.0: ручная правка или предварительная оценка. */
  score: number
  /** score × weight — вклад в числитель. */
  contribution: number
  /** weight / Σweight — доля задания в итоговой оценке (0…1). */
  share: number
}

// ==================== Расчёт на сервере (POST /courses/pre-grade-estimate) ====================

/**
 * Ответ сервера: средневзвешенную оценку, веса и доли считает бэкенд
 * (PreGradeEstimationController). Истина — только ответ сервера.
 */
interface PreGradeEstimateRow {
  order: number
  complexity: number | null
  weight: number
  score: number
  contribution: number
  share: number
  confidence: number | null
  comment: string
}

interface PreGradeEstimateResponse {
  /** Итог 0..1; null — нет учтённых заданий. */
  score: number | null
  confidence: number | null
  total_weight: number
  rows: PreGradeEstimateRow[]
}

const api = useApi()

// Сложность задания по order блока (из снапшота).
function complexityForOrder(order: number): number | null {
  const block = blocks.value.find(b => Number(b.order) === Number(order))
  const complexity = Number(block?.complexity)
  return Number.isFinite(complexity) ? complexity : null
}

// Одно задание во входе сервера.
interface PreGradeAssignment {
  order: number
  score: number
  confidence: number
  comment: string | null
  complexity: number | null
}

// Вход для сервера: pre_grade_info (order/score/confidence/comment) плюс
// сложность блока по order. Правки преподавателя подменяют score задания —
// сервер пересчитывает средневзвешенную уже по ним.
const preGradeAssignments = computed<PreGradeAssignment[]>(() => preGradeInfo.value.map((info) => {
  const block = blocks.value.find(b => Number(b.order) === Number(info.order))
  const local = block ? subjectiveGrades[block.localId] : undefined
  return {
    order: info.order,
    score: local ?? info.score,
    confidence: info.confidence,
    comment: info.comment ?? null,
    complexity: complexityForOrder(info.order),
  }
}))

// Готовый расчёт приходит в ответе /learns/{id} (grade.pre_grade_estimate) —
// точная копия ответа /pre-grade-estimate. Показываем его на старте без запроса.
const initialEstimate = computed<PreGradeEstimateResponse | null>(() => {
  const grade = learn.value?.grade
  if (!grade || typeof grade !== 'object') return null
  const estimate = (grade as { pre_grade_estimate?: PreGradeEstimateResponse | null }).pre_grade_estimate
  return estimate && Array.isArray(estimate.rows) ? estimate : null
})

const preGradeEstimate = ref<PreGradeEstimateResponse | null>(initialEstimate.value)
const preGradeEstimateError = ref<string | null>(null)

async function requestPreGradeEstimate(assignments: PreGradeAssignment[]) {
  try {
    preGradeEstimate.value = await api.post<PreGradeEstimateResponse>(
      '/pre-grade-estimate',
      { assignments },
      { silent: true },
    )
    preGradeEstimateError.value = null
  } catch (error: any) {
    preGradeEstimateError.value = error?.data?.message ?? 'Не удалось рассчитать оценку'
  }
}

// Есть ли данные для расчёта (pre_grade_info не пуст).
const canEstimate = computed(() => preGradeAssignments.value.length > 0)

// Меняет ли преподаватель итоговую оценку сам — тогда сервер не пересчитываем.
const teacherEditedFinalGrade = ref(false)

// Дебонс изменения оценок блоков преподавателем — 0.2 секунды.
const GRADE_DEBOUNCE_MS = 200

// Подтягиваем данные, появившиеся после старта (SSR/ленивые данные /learns/{id}).
// Начальное состояние уже взято из pre_grade_estimate, поэтому при первом
// появлении canEstimate запрос не делаем — только подсвечиваем расчёт с сервера.
watch(
  canEstimate,
  (can, was) => {
    if (can && was === false && !preGradeEstimate.value && !initialEstimate.value) {
      requestPreGradeEstimate(preGradeAssignments.value)
    }
  },
)

// Правка оценок блоков преподавателем: перезапрос с дебонсом, но только если
// преподаватель сам не менял предлагаемую итоговую оценку.
let gradeDebounceTimer: ReturnType<typeof setTimeout> | null = null
watch(
  () => ({ ...subjectiveGrades }),
  () => {
    if (teacherEditedFinalGrade.value || !canEstimate.value) return
    if (gradeDebounceTimer) clearTimeout(gradeDebounceTimer)
    gradeDebounceTimer = setTimeout(() => {
      requestPreGradeEstimate(preGradeAssignments.value)
    }, GRADE_DEBOUNCE_MS)
  },
)

onBeforeUnmount(() => {
  if (gradeDebounceTimer) clearTimeout(gradeDebounceTimer)
})

/**
 * Стационарный расчёт для таблицы «Методика предварительного оценивания»:
 * показатели из pre_grade_estimate, пришедшего с сервера в ответе /learns/{id}
 * (grade.pre_grade_estimate). Правки ползунков преподавателя на него НЕ влияют.
 * Если стационарный ответ не пришёл — берём текущий расчёт (без запроса).
 */
const staticEstimate = computed<PreGradeEstimateResponse | null>(() =>
  initialEstimate.value ?? preGradeEstimate.value,
)

/**
 * Детализация расчёта для таблицы — только из стационарного ответа сервера.
 * Пусто, пока сервер не ответил.
 */
const gradeBreakdown = computed(() => {
  const estimate = staticEstimate.value
  const rows: WeightedGradeRow[] = (estimate?.rows ?? []).map(row => ({
    localId: blocks.value.find(b => Number(b.order) === Number(row.order))?.localId ?? `order-${row.order}`,
    order: row.order,
    complexity: row.complexity,
    weight: row.weight,
    score: row.score,
    contribution: row.contribution,
    share: row.share,
  }))

  const totalWeight = estimate && Number.isFinite(estimate.total_weight) ? estimate.total_weight : 0
  const weightedScore = estimate?.score ?? null

  return {
    rows,
    totalWeight,
    weightedScore,
    ruScore: weightedScore !== null ? normalizeGradeToRuScale(weightedScore) : 0,
  }
})

// Рекомендованная итоговая оценка в шкале 0.0…5.0: средневзвешенная с сервера
// по текущему расчёту (preGradeEstimate), т.е. реагирует на правки ползунков
// заданий. Пока преподаватель не двигал итоговый ползунок — он встаёт сюда.
const lessonGradeDefault = computed<number>(() => {
  const score = preGradeEstimate.value?.score
  return score !== null && score !== undefined && Number.isFinite(score)
    ? normalizeGradeToRuScale(score)
    : gradeBreakdown.value.ruScore
})

// Итоговая оценка, выставленная преподавателем (0.0…5.0); по умолчанию —
// средневзвешенное по заданиям.
const lessonGrade = ref<number | null>(null)

// Текущая итоговая оценка (0.0…5.0) с округлением до 1 знака.
const lessonGradeValue = computed<number>(() => {
  const value = lessonGrade.value ?? lessonGradeDefault.value
  return Math.round(value * 10) / 10
})

// Цвет итоговой оценки — та же шкала, что у оценок заданий.
const lessonGradeColor = computed<string>(() => gradeMarkColor(lessonGradeValue.value))

// Преподаватель ещё не двигал итоговый ползунок — оценка рекомендованная.
const isLessonGradeRecommended = computed<boolean>(() => !teacherEditedFinalGrade.value)

function setLessonGrade(value: number) {
  // Преподаватель сам выставляет итог — больше не пересчитываем его с сервера.
  teacherEditedFinalGrade.value = true
  const v = Number.isFinite(value) ? Math.min(5, Math.max(0, value)) : 0
  lessonGrade.value = Math.round(v * 100) / 100
}

// Все оценки блоков точно совпадают с предварительными — предупреждаем в попапе,
// что преподаватель ничего не поправил (согласился с моделью). Проверяем только
// факт совпадения оценок заданий с pre_grade: ни правка ползунков заданий, ни
// выставление итоговой не должны убирать предупреждение.
const allGradesMatchPreGrade = computed<boolean>(() => {
  const testBlocks = blocks.value.filter(b => b.isTest)
  if (!testBlocks.length) return false
  return testBlocks.every((block) => {
    const pre = preGradeScore(block)
    if (pre === null) return false
    return Math.abs(gradeFor(block) - pre) < 0.001
  })
})

// Текст предупреждения для попапа подтверждения; null — предупреждать не о чем.
const gradeWarning = computed<string | null>(() =>
  allGradesMatchPreGrade.value
    ? 'Вы уверены что согласны со всеми предварительными оценками?'
    : null,
)

// ==================== Нормализованная оценка для отправки (0..1) ====================

// Итоговая оценка в исходном виде (0.0…5.0, без округления шага ползунка).
const lessonGradeRaw = computed<number>(() => lessonGrade.value ?? lessonGradeDefault.value)

// Нормализованная оценка 0..1 — реальный float, из которого получаются баллы
// (баллы в попапе = 0..1 × 5). Без округления: отправляем то, что посчитал сервер
// или выставил преподаватель, а 5-балльная цифра — лишь отображение.
const lessonGradeNormalized = computed<number>(() => {
  const v = Number.isFinite(lessonGradeRaw.value) ? lessonGradeRaw.value : 0
  return Math.min(1, Math.max(0, v / 5))
})

// ==================== Градерский комментарий (commentator_strokes) ====================

/**
 * Штрихи-комментарии преподавателя по одному заданию. order точно совпадает
 * с order блока-задания — по нему комментарии соотносятся с досками.
 */
interface GraderComment {
  order: number
  comment_strokes: InkStroke[]
}

// Штрихи комментария берём у живой доски в реестре (как штрихи ученика).
// testIndex — позиция задания среди блоков-заданий; доски регистрируются в
// этом же порядке (см. answers), поэтому индекс совпадает.
function commentStrokesFor(testIndex: number): InkStroke[] {
  const wb = whiteboards.getWhiteboards()[testIndex]
  if (!wb?.getCommentatorStrokes) return []
  const doc = wb.getCommentatorStrokes() as InkDocument
  return Array.isArray(doc?.strokes) ? doc.strokes : []
}

// Комментарии преподавателя по блокам-заданиям. order сверяем с order строк
// (pre_grade_info / testsWithAnswers), чтобы штрихи точно легли на своё задание.
const graderComment = computed<GraderComment[]>(() => {
  const testBlocks = sortedBlocks.value.filter(isTestBlock)
  const result: GraderComment[] = []
  testBlocks.forEach((block, i) => {
    const order = Number(testForBlock(block, i)?.order ?? block.order)
    if (!Number.isFinite(order)) return
    const strokes = commentStrokesFor(i)
    if (!strokes.length) return
    result.push({ order, comment_strokes: strokes })
  })
  return result
})

// Актуальные штрихи комментариев — родитель перечитывает их при открытии попапа,
// чтобы попасть даже на комментарии, дорисованные после клика «Оценить работу».
// Читаем напрямую у живых досок (не через computed): комментарии рисуются уже
// после emit и в реактивную зависимость computed не попадают.
function collectGraderComment(): GraderComment[] {
  const testBlocks = sortedBlocks.value.filter(isTestBlock)
  const result: GraderComment[] = []
  testBlocks.forEach((block, i) => {
    const order = Number(testForBlock(block, i)?.order ?? block.order)
    if (!Number.isFinite(order)) return
    const strokes = commentStrokesFor(i)
    if (!strokes.length) return
    result.push({ order, comment_strokes: strokes })
  })
  return result
}

defineExpose({
  getGraderComment: (): GraderComment[] => collectGraderComment(),
  /** Тихо перерисовать штрихи ученика, не трогая слой комментариев. */
  refreshStudentStrokes,
  /** Тихо перерисовать слой комментариев преподавателя (режим просмотра). */
  refreshGraderComments
})

// ==================== Печать ====================

// Корень компонента — его содержимое уходит на печать (см. PrintDocument).
const contentRef = ref<HTMLElement | null>(null)

// ==================== Подтверждение оценки ====================

const emit = defineEmits<{
  /**
   * Нажатие «Оценить работу». Попап подтверждения живёт в родителе
   * (GradeProcessor.vue); сюда передаём блоки, текущее состояние оценки урока
   * и текст предупреждения (или null, если предупреждать не о чем).
   */
  'grade-pressed': [payload: {
    blocks: RenderBlock[]
    /** Оценка в баллах 0.0…5.0 — только для отображения в попапе. */
    grade: number
    /** Нормализованная оценка 0..1 — реальное значение, его отправляем на сервер. */
    grade_normalized: number
    warning: string | null
    /** Комментарии преподавателя на досках, по order блоков-заданий. */
    grader_comment: GraderComment[]
    /** Оценки преподавателя по каждому заданию (order + grade 0…1). */
    grade_info: LearnGradeInfo[]
  }]
  /**
   * Штрихи комментариев преподавателя на досках изменились. Приходит с дебонсом
   * 0.2 сек — родитель может сохранять их по ходу редактирования.
   */
  'grader-comment-changed': [payload: { grader_comment: GraderComment[] }]
}>()

// Оценки преподавателя по каждому заданию: order блока → grade (0…1),
// берём из gradeFor (правка преподавателя / pre_grade / сохранённое значение).
function collectGradeInfo(): LearnGradeInfo[] {
  const testBlocks = blocks.value.filter(b => b.isTest)
  return testBlocks.map((block) => {
    const order = Number(testForBlock(block, block.taskNumber! - 1)?.order ?? block.order)
    return { order, grade: gradeFor(block) }
  }).filter(info => Number.isFinite(info.order))
}

function onGradePressed() {
  emit('grade-pressed', {
    blocks: blocks.value,
    grade: lessonGradeValue.value,
    grade_normalized: lessonGradeNormalized.value,
    warning: gradeWarning.value,
    grader_comment: collectGraderComment(),
    grade_info: collectGradeInfo(),
  })
}

// ==================== Подписка на изменение комментариев на досках ====================

// Дебонс эмита изменений комментариев — 0.2 секунды.
const GRADER_COMMENT_DEBOUNCE_MS = 200

// Отписки от досок, к которым уже подписались (по объекту доски).
const commentUnsubs = new Map<object, () => void>()
let commentEmitTimer: ReturnType<typeof setTimeout> | null = null

function emitGraderCommentChanged() {
  // Эмитим изменения штрихов только в редактируемых статусах (in_progress/done).
  if (!canSaveComments.value) return
  emit('grader-comment-changed', { grader_comment: collectGraderComment() })
}

// Переподписываемся на доски-задания: доски регистрируются в реестре
// асинхронно (после монтирования test.vue), поэтому список пересобираем.
function syncCommentSubscriptions() {
  // Не редактируемый статус — снимаем все подписки, штрихи не эмитим.
  if (!isGradeMode.value || !canSaveComments.value) {
    for (const unsub of commentUnsubs.values()) unsub()
    commentUnsubs.clear()
    return
  }
  const boards = whiteboards.getWhiteboards() as unknown as (object & {
    onCommentatorChange?: (cb: () => void) => () => void
  })[]

  // Отписываемся от досок, которых больше нет.
  for (const [wb, unsub] of commentUnsubs) {
    if (!boards.includes(wb)) {
      unsub()
      commentUnsubs.delete(wb)
    }
  }
  // Подписываемся на новые доски с методом отслеживания комментариев.
  for (const wb of boards) {
    if (commentUnsubs.has(wb) || typeof wb.onCommentatorChange !== 'function') continue
    const unsub = wb.onCommentatorChange(() => {
      if (commentEmitTimer) clearTimeout(commentEmitTimer)
      commentEmitTimer = setTimeout(emitGraderCommentChanged, GRADER_COMMENT_DEBOUNCE_MS)
    })
    commentUnsubs.set(wb, unsub)
  }
}

// Доски появляются после рендера блоков — перепроверяем на смену блоков,
// при их завершении штрихов и сразу/после монтирования. Смена статуса
// (например, done) тоже включает/выключает подписку.
watch(blocks, () => nextTick(syncCommentSubscriptions), { immediate: true })
watch(canSaveComments, () => nextTick(syncCommentSubscriptions))

let offStrokeComplete: (() => void) | null = null
onMounted(() => {
  nextTick(syncCommentSubscriptions)
  offStrokeComplete = whiteboards.onStrokeComplete(syncCommentSubscriptions)
})

onBeforeUnmount(() => {
  if (commentEmitTimer) clearTimeout(commentEmitTimer)
  offStrokeComplete?.()
  for (const unsub of commentUnsubs.values()) unsub()
  commentUnsubs.clear()
})
</script>

<template>
  <!-- Содержимое для печати (ref → PrintDocument); попап оценки живёт в родителе. -->
  <div ref="contentRef" class="flex flex-col">
  <!-- Варнинг статуса предварительной оценки (только для status done). -->
  <p
    v-if="preGradeWarning"
    class="mb-2 flex items-start gap-2 rounded-lg px-3 py-2 text-sm leading-relaxed"
    :class="preGradeWarning.tone === 'error'
      ? 'bg-red-50 dark:bg-red-900/30 text-red-800 dark:text-red-200'
      : 'bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200'"
  >
    <UIcon
      :name="preGradeWarning.tone === 'error' ? 'i-lucide-circle-alert' : 'i-lucide-triangle-alert'"
      class="mt-0.5 h-4 w-4 shrink-0"
    />
    <span>{{ preGradeWarning.text }}</span>
  </p>
  <header class="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
    <!-- Тип · пользователь · сложность -->
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <!-- Печать содержимого компонента -->
      <PrintDocument :target="contentRef" title="Печать работы" />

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
      <!-- Подпись задания перед его блоком. -->
      <div
        v-if="block.taskNumber !== null"
        class="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-100"
      >
        Задание № {{ block.taskNumber }}
      </div>

      <!-- Задание с доской: цвет комментариев = цвет оценки задания. -->
      <CommentColorProvider :color="gradeColor(block)">
        <ConstructorBlockRenderer
          v-if="block.isTest"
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
        class="flex flex-col gap-2 rounded-b-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs"
      >
        <div class="flex items-center gap-3">
          <!-- Слева — сложность задания -->
          <ConstructorComplexitySelector
            :model-value="block.complexity ?? null"
            readonly
            compact
            class="shrink-0"
          />

          <!-- Посередине — предварительная оценка (как оценка преподавателя, без ползунка) -->
          <div class="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <span>Предварительная оценка:</span>
            <GradeLabel :value="preGradeScore(block)" class="w-10" />
            <span
              v-if="preGradeConfidence(block)"
              class="rounded px-1 py-0.5 text-[10px] font-medium tabular-nums bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
              title="Уверенность предварительной оценки"
            >
              {{ preGradeConfidence(block) }}
            </span>
          </div>

          <!-- Справа — оценка преподавателя (ползунок 0.0…1.0) -->
          <div class="ml-auto flex items-center gap-2">
            <!-- Оценка преподавателя для задания не сохранилась (status graded, пустой grade_info). -->
            <UPopover v-if="gradeMissing(block)" :ui="{ content: 'p-3' }">
              <button
                type="button"
                class="inline-flex text-red-600 dark:text-red-400"
                aria-label="Оценка преподавателя не сохранилась"
              >
                <UIcon name="i-lucide-circle-alert" class="h-4 w-4" />
              </button>
              <template #content>
                <p class="max-w-56 text-xs leading-relaxed text-red-700 dark:text-red-300">
                  Оценка преподавателя для этого задания не сохранилась.
                </p>
              </template>
            </UPopover>
            <span class="text-slate-500 dark:text-slate-400">Оценка преподавателя:</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              :value="gradeFor(block)"
              :style="{ '--_slider-color': gradeColor(block) }"
              :class="isGradeMode ? 'cursor-pointer' : 'cursor-default opacity-70'"
              class="h-1.5 w-28 appearance-none rounded-full outline-none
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
              :disabled="!isGradeMode"
              @input="setGrade(block.localId, Number(($event.target as HTMLInputElement).value))"
            >
            <GradeLabel :value="gradeFor(block)" class="w-10" />
          </div>
        </div>

        <!-- Предварительная оценка задания не удалась: вместо комментария — предупреждение. -->
        <template v-if="preGradeMissing(block)">
          <p class="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/30 px-3 py-2 leading-relaxed text-amber-800 dark:text-amber-200">
            <UIcon name="i-lucide-triangle-alert" class="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>Не удалось предварительно оценить задание.</span>
          </p>
          <!-- Ошибку предварительной оценки видит только администратор. -->
          <p
            v-if="isAdmin && preGradeError(block)"
            class="flex items-start gap-2 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 leading-relaxed text-slate-600 dark:text-slate-300"
          >
            <UIcon name="i-lucide-shield-alert" class="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <span class="font-semibold">Вы видите этот warning как Администратор.</span>
              {{ preGradeError(block) }}
            </span>
          </p>
        </template>

        <!-- Комментарий предварительной оценки -->
        <p
          v-else-if="preGradeComment(block)"
          class="leading-relaxed text-slate-600 dark:text-slate-300"
        >
          {{ preGradeComment(block) }}
        </p>
      </div>
    </div>

    <!-- Итоговая оценка за урок: без фона и рамок.
         В read-only показывается, но все элементы управления заблокированы. -->
    <section class="mt-2 flex flex-col gap-3">
      <h2 class="text-sm font-semibold text-slate-800 dark:text-slate-100">
       Методика предварительного оценивания
      </h2>

      <!-- Сервер не смог посчитать — расчёта нет (истина только сервер). -->
      <p
        v-if="preGradeEstimateError"
        class="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200"
      >
        <UIcon name="i-lucide-triangle-alert" class="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>Расчёт с сервера недоступен ({{ preGradeEstimateError }}).</span>
      </p>

      <!-- Детализация: вклад каждого задания в итоговую оценку -->
      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-left text-xs">
          <thead class="text-slate-500 dark:text-slate-400">
            <tr>
              <th class="py-1 pr-3 font-medium">Задание</th>
              <th class="py-1 pr-3 font-medium text-right">Сложность</th>
              <th class="py-1 pr-3 font-medium text-right">Вес</th>
              <th class="py-1 pr-3 font-medium text-right">Доля</th>
              <th class="py-1 pr-3 font-medium text-right">Оценка (0–1)</th>
              <th class="py-1 font-medium text-right">Вклад</th>
            </tr>
          </thead>
          <tbody class="text-slate-700 dark:text-slate-200">
            <tr
              v-for="row in gradeBreakdown.rows"
              :key="row.localId"
              class="border-t border-slate-200 dark:border-slate-700"
            >
              <td class="py-1 pr-3 tabular-nums">№ {{ row.order }}</td>
              <td class="py-1 pr-3 text-right tabular-nums">{{ row.complexity != null ? row.complexity.toFixed(2) : '—' }}</td>
              <td class="py-1 pr-3 text-right font-mono tabular-nums">{{ row.weight.toFixed(2) }}</td>
              <td class="py-1 pr-3 text-right font-mono tabular-nums">{{ (row.share * 100).toFixed(0) }}%</td>
              <td class="py-1 pr-3 text-right font-mono tabular-nums">{{ row.score.toFixed(2) }}</td>
              <td class="py-1 text-right font-mono tabular-nums">{{ row.contribution.toFixed(2) }}</td>
            </tr>
            <tr v-if="!gradeBreakdown.rows.length">
              <td colspan="6" class="py-1 text-slate-400 dark:text-slate-500">
                Нет заданий с оценкой
              </td>
            </tr>
          </tbody>
          <tfoot class="border-t border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200">
            <tr>
              <td class="py-1 pr-3 font-medium" colspan="2">Итого</td>
              <td class="py-1 pr-3 text-right font-mono font-semibold tabular-nums">{{ gradeBreakdown.totalWeight.toFixed(2) }}</td>
              <td class="py-1 pr-3 text-right font-mono tabular-nums">100%</td>
              <td class="py-1 pr-3 text-right font-mono tabular-nums">{{ gradeBreakdown.weightedScore?.toFixed(2) ?? '—' }}</td>
              <td class="py-1 text-right font-mono font-semibold tabular-nums">{{ gradeBreakdown.weightedScore?.toFixed(2) ?? '—' }}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p class="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        Итог = Σ(оценка × вес) / Σвес. Вес — сложность задания (если не задана — 1).
        Оценка задания — правка преподавателя, иначе предварительная оценка.
        Расчёт выполняет сервер.
        {{ gradeBreakdown.weightedScore !== null
          ? `Средневзвешенная оценка 0–1: ${gradeBreakdown.weightedScore.toFixed(2)}, в баллах: ${lessonGradeDefault.toFixed(1)}.`
          : 'Заданий с оценкой нет.' }}
      </p>
      <!-- Документ оценён: предварительная и итоговая оценки — справа внизу
           (как в списке LearnGradesSearch). -->
      <div
        v-if="isLessonGraded"
        class="flex items-center justify-between gap-3"
      >
        <!-- Слева — кем оценён документ (grade.grader_user). -->
        <p class="text-xs text-slate-500 dark:text-slate-400">
          <template v-if="graderUser">
            Оценено преподавателем
            <CabinetUserInfoLink text="$user" :user="graderUser" />
          </template>
          <template v-else>Оценено преподавателем</template>
        </p>
        <div class="flex flex-col items-end gap-1">
        <div class="flex items-center gap-1">
          <GradeLabel :value="preGradeValue" class="w-10" />
          <span
            v-if="preGradeConfidenceOverall"
            class="rounded px-1 py-0.5 text-[10px] font-medium tabular-nums bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
            title="Уверенность предварительной оценки"
          >
            {{ preGradeConfidenceOverall }}
          </span>
          <span class="text-[10px] text-slate-400">/</span>
          <span
            class="inline-flex min-w-10 items-center justify-center rounded-md px-1.5 py-0.5 font-mono  font-semibold tabular-nums"
            :class="finalGradeValue === null
              ? 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
              : 'text-white'"
            :style="finalGradeValue === null ? undefined : { backgroundColor: gradeMarkColor(normalizeGradeToRuScale(finalGradeValue)) }"
          >
            {{ finalGradeValue === null ? '—' : normalizeGradeToRuScale(finalGradeValue).toFixed(1) }}
          </span>
        </div>
        <span class="text-[10px] uppercase tracking-wide text-slate-400">
          предв. / итог
        </span>
        </div>
      </div>

      <!-- Ученику/автору в статусе pre_graded: только предварительная оценка. -->
      <template v-if="showPreGradeOnly">
        <div class="flex items-center justify-end gap-3">
          <span class="text-slate-500 dark:text-slate-400">Предварительная оценка:</span>
          <GradeLabel :value="preGradeValue" class="w-10" />
          <span
            v-if="preGradeConfidenceOverall"
            class="rounded px-1 py-0.5 text-[10px] font-medium tabular-nums bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
            title="Уверенность предварительной оценки"
          >
            {{ preGradeConfidenceOverall }}
          </span>
        </div>
        <!-- Документ ждёт проверки: кто оценит (grade.grader_user). -->
        <p class="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/30 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
          <UIcon name="i-lucide-clock" class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            <template v-if="graderUser">
              Документ ожидает оценки преподавателем
              <CabinetUserInfoLink text="$user" :user="graderUser" />.
            </template>
            <template v-else>Документ ожидает оценки преподавателем.</template>
          </span>
        </p>
      </template>

      <!-- Итоговая оценка преподавателя: только для статуса done. -->
      <template v-else-if="isLessonDone">
      <h2 class="text-sm font-semibold text-slate-800 dark:text-slate-100">
        Итоговая оценка преподавателя
        <span
          v-if="isLessonGradeRecommended"
          class="ml-1 text-xs font-normal text-slate-400"
        >(рекомендованная)</span>
      </h2>
      <!-- Ползунок итоговой оценки: как у блоков, но крупнее (0.0…5.0) -->
      <div class="flex items-center gap-4">
        <input
          type="range"
          min="0"
          max="5"
          step="0.1"
          :value="lessonGradeValue"
          :style="{ '--_slider-color': lessonGradeColor }"
          :class="isGradeMode ? 'cursor-pointer' : 'cursor-default opacity-70'"
          class="h-2.5 flex-1 appearance-none rounded-full outline-none
                 [&::-webkit-slider-thumb]:appearance-none
                 [&::-webkit-slider-thumb]:h-6
                 [&::-webkit-slider-thumb]:w-6
                 [&::-webkit-slider-thumb]:rounded-full
                 [&::-webkit-slider-thumb]:border-2
                 [&::-webkit-slider-thumb]:border-[var(--ui-bg,#fff)]
                 [&::-webkit-slider-thumb]:bg-[var(--_slider-color)]
                 [&::-webkit-slider-thumb]:shadow-[0_1px_3px_rgba(0,0,0,0.15)]
                 [&::-moz-range-thumb]:h-6
                 [&::-moz-range-thumb]:w-6
                 [&::-moz-range-thumb]:rounded-full
                 [&::-moz-range-thumb]:border-2
                 [&::-moz-range-thumb]:border-[var(--ui-bg,#fff)]
                 [&::-moz-range-thumb]:bg-[var(--_slider-color)]
                 [&::-moz-range-track]:bg-transparent
                 bg-slate-200 dark:bg-slate-700"
          :aria-label="'Итоговая оценка преподавателя'"
          :disabled="!isGradeMode"
          @input="setLessonGrade(Number(($event.target as HTMLInputElement).value))"
        >
        <!-- Текущая предварительная оценка (маленькая) с уверенностью / оценка преподавателя. -->
        <div class="flex shrink-0 items-center gap-1">
          <GradeLabel :value="preGradeValue" class="w-10" />
          <span
            v-if="preGradeConfidenceOverall"
            class="rounded px-1 py-0.5 text-[10px] font-medium tabular-nums bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
            title="Уверенность предварительной оценки"
          >
            {{ preGradeConfidenceOverall }}
          </span>
          <span class="text-sm text-slate-400">/</span>
          <GradeLabel :value="lessonGradeValue / 5" size="md" class="w-14" />
        </div>
      </div>

      <!-- Кнопка на всю ширину контейнера (только в режиме grade и статусе done) -->
      <button
        v-if="isGradeMode && isLessonDone"
        type="button"
        class="w-full rounded-lg px-4 py-3 text-base font-semibold text-white transition-opacity hover:opacity-90 active:opacity-80"
        :style="{ backgroundColor: lessonGradeColor }"
        @click="onGradePressed"
      >
        Оценить работу в {{ lessonGradeValue.toFixed(1) }} баллов
      </button>
      </template>
    </section>
  </div>
  </div>
</template>

<style scoped>
/*
 * Конденсация содержания блоков-заданий по высоте.
 *
 * Грубо снимаем «воздух» у обёрток, которые задают min-height в дочерних
 * компонентах (text_image / htmltext). Правила пробиваются через :deep(),
 * потому что блоки рендерятся асинхронно (defineAsyncComponent) и их стили
 * scoped внутри их компонентов.
 *
 * ВАЖНО: доску (Whiteboard) НЕ трогаем — её высоту держит inline-height,
 * который выставляет JS (test.vue / Whiteboard.vue), а не min-height. Её
 * конденсация через CSS обрезала бы ответ ученика (overflow-hidden), поэтому
 * высота доски этим алгоритмом не уменьшается.
 */
:deep(.text-image-root) {
  min-height: 0 !important;
}

:deep(.htmltext-preview) {
  min-height: 0 !important;
}

/*
 * Эталонный ответ (test.vue: min-h-[16rem]) активен в режиме проверки, т.к.
 * GradeRender провайдит lesson-mode='edit' — поэтому его тоже снимаем.
 * Правило бьёт по самому TextNode эталона (прямой потомок .ethalon-wrapper).
 */
:deep(.ethalon-wrapper > *) {
  min-height: 0 !important;
}
</style>
