<!-- components/Education/Whiteboard/Whiteboard.vue -->
<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch, nextTick, inject } from 'vue'
import { useProfile } from '~/composables/useProfile'
import { COMMENTATOR_RED } from '~/utils/commentatorColor'
import type { InkDocument, InkStroke } from '~/types/ink'

// Тип настроек
interface InkSettings {
  penSize?: number
  eraserSize?: number
  bg?: 'none' | 'lined' | 'grid' | 'dots'
  bgOpacity?: number
  bgScale?: number
  bgColor?: string
  pressureEnabled?: boolean
  minPressureWidth?: number
  maxPressureWidth?: number
  smoothingEnabled?: boolean
  stabilizer?: number
  /** Вытянутость пятна: расстояние между фокусами 2c, px (0 — круг). */
  focal?: number
  /** Угол наклона пятна, градусы (0–180). */
  penAngle?: number
  /** Учитывать наклон пера (tiltX/tiltY): раскрывает пятно и доворачивает угол. */
  tiltEnabled?: boolean
  /** Жёсткость краёв пятна, % (100 — чёткий край, меньше — мягкое гало). */
  hardness?: number
}

const INK_DEFAULTS: Required<InkSettings> = {
  penSize: 3,
  eraserSize: 30,
  bg: 'none',
  bgOpacity: 1,
  bgScale: 1,
  bgColor: '#d1d5db',
  pressureEnabled: true,
  minPressureWidth: 0.5,
  maxPressureWidth: 2,
  smoothingEnabled: true,
  stabilizer: 0,
  focal: 0,
  penAngle: 0,
  tiltEnabled: false,
  hardness: 100,
}

const props = withDefaults(defineProps<{
  settings?: InkSettings
  color?: string
  hideToolbar?: boolean
  /**
   * Внешние штрихи (JSON). При монтировании доска ими заполняется, а при
   * изменении массива — сверяется: новые добавляются, удалённые убираются.
   * Штрихи, нарисованные пользователем, в пропсу не пишутся (без двусторонней привязки).
   */
  strokes?: InkDocument | InkStroke[]
  /**
   * Показывать ручку под нижней границей: тягание меняет высоту доски
   * (контейнер `position: relative` получает inline height).
   */
  resizable?: boolean
  /** Минимальная высота при ресайзе, px. */
  minHeight?: number
  /**
   * Показывать линию «Зона ответа» — горизонтальную полосу, которую можно
   * тянуть вверх-вниз. Её позиция живёт в модели answerSize (v-model).
   */
  answerZone?: boolean
  /**
   * Розовая вертикальная полоса «поля тетради» справа. Живёт отдельно от
   * «Зоны ответа» и штрихи не делит — это только граница полей. Её отступ от
   * правого края живёт в модели marginSize (v-model).
   */
  marginLine?: boolean
  /**
   * Режим доски:
   *  - 'owner' (по умолчанию) — текущее поведение: рисует владелец доски,
   *    может двигать «Зону ответа», «поля» и тянуть высоту.
   *  - 'commentator' — чужие штрихи (strokes) только для чтения: их нельзя
   *    стирать/двигать. Комментатор рисует свои штрихи поверх, строго цветом
   *    commentatorColor; они живут отдельным слоем (модель commentator_strokes).
   *    «Зону ответа» и «поля» двигать нельзя; высоту тянуть можно (растут
   *    только штрихи комментатора).
   */
  mode?: 'owner' | 'commentator'
  /** Цвет штрихов комментатора (в режиме 'commentator' обязателен). */
  commentatorColor?: string
  /**
   * Внешние штрихи комментатора (JSON). Загружаются слоем поверх strokes и
   * синхронизируются при изменении массива.
   */
  commentatorStrokes?: InkDocument | InkStroke[]
  /**
   * Только чтение: доска рисует чужие штрихи владельца и комментатора, но не
   * принимает ввод и не тянет «Зону ответа»/«поля»/высоту. Инструменты и
   * undo/redo скрыты.
   */
  readonly?: boolean
}>(), {
  color: '#000000',
  hideToolbar: false,
  strokes: undefined,
  resizable: false,
  minHeight: 120,
  answerZone: false,
  marginLine: false,
  mode: 'owner',
  commentatorColor: COMMENTATOR_RED,
  commentatorStrokes: undefined,
  readonly: false,
})

// Позиция линии «Зона ответа»: расстояние (px) от верхнего края доски.
// Двусторонняя модель (v-model:answer-size) — доступна родителю.
const answerSize = defineModel<number>('answerSize', { default: 75 })

// Сколько пикселей от верхнего края доски линия не может пересечь.
const ANSWER_SIZE_MIN = 0

// «Поля тетради»: отступ полосы от правого края доски, px. По умолчанию 50.
const marginSize = defineModel<number>('marginSize', { default: 50 })

// Цвет штрихов комментатора из provide('comment-color'). Проверяющий
// (GradeRender) кладёт туда цвет оценки задания, test.vue пробрасывает его
// сюда. Без провайда используется проп commentatorColor (по умолчанию красный).
const injectedCommentColor = inject<import('vue').Ref<string> | string | null>('comment-color', null)

// Штрихи комментатора (модель commentator_strokes). Двусторонняя привязка
// (v-model:commentator-strokes) — родитель получает слой комментатора, а при
// изменении снаружи доска подтягивает его.
const commentatorStrokes = defineModel<InkDocument | InkStroke[] | undefined>('commentatorStrokes', {
  default: undefined,
})

// Режим комментатора: свои штрихи рисуются поверх чужих и не трогают их.
const isCommentator = computed(() => props.mode === 'commentator')
// Только чтение: рисуем чужие штрихи, ввод и инструменты отключены.
// Переход в чтение обрывает незавершённый жест: иначе отпускание указателя
// после смены режима дорисовало бы штрих, начатый раньше.
const isReadonly = computed(() => props.readonly === true)
watch(isReadonly, (readonly) => {
  if (!readonly) return
  drawing = false
  currentIsErasing = false
  erasingStrokes = false
  erasedBatch = []
  currentPointerId = null
  currentStroke = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
  leaveMoveMode()
  redrawAll()
  setInteraction(false)
})

// Ширина доски: граница отступа считается от неё, поэтому ресайз доски
// должен пересчитывать предел.
const containerRef = ref<HTMLDivElement | null>(null)
const containerWidth = ref(0)

// Полоса не ближе 25 px к правому краю. Вглубь доски её пускают не дальше
// трети ширины: для доски 900 px это 300 px. На узкой доске треть может
// оказаться меньше 25 — тогда действует минимум.
const MARGIN_MIN = 25
const MARGIN_MAX_FRACTION = 3

function clampMargin(value: number): number {
  // Ширину берём из замеров, а не из живого rect: до первого ResizeObserver
  // getBoundingClientRect может вернуть 0 и зажать полосу в минимум.
  const width = containerWidth.value || containerRef.value?.getBoundingClientRect().width || 0
  const max = Math.max(MARGIN_MIN, Math.floor(width / MARGIN_MAX_FRACTION))
  return Math.min(max, Math.max(MARGIN_MIN, Math.round(value)))
}

// События
const emit = defineEmits<{
  (e: 'stroke-end', strokes: Stroke[]): void
  /** ★ Штрих завершён. Отдаёт весь документ в InkML-совместимом JSON. */
  (e: 'strokeComplete', doc: InkDocument): void
  // ★ Новое событие для управления паузой ИИ-инференса
  (e: 'interaction', active: boolean): void
  /** Высота доски изменилась перетаскиванием ручки. */
  (e: 'resize', height: number): void
  /**
   * Высота меняется прямо во время жеста. Нужна подписчикам, которые держат
   * доску в контейнере фиксированной высоты (overflow-hidden): без живой
   * высоты контейнер обрезал бы растущую доску до отпускания ручки.
   */
  (e: 'resizeMove', height: number): void
  /** Линию «Зона ответа» перетащили: новое расстояние от верхнего края, px. */
  (e: 'answerSizeChange', size: number): void
  /** Полосу «поля» перетащили: новый отступ от правого края, px. */
  (e: 'marginSizeChange', size: number): void
  /**
   * ★ Штрихи комментатора изменились (в режиме 'commentator'). Отдаёт документ
   * с слоем commentator_strokes для сохранения в модель commentator_strokes.
   */
  (e: 'commentatorStrokes', doc: InkDocument): void
}>()

const { userData } = useProfile()

const effectiveSettings = computed<Required<InkSettings>>(() => {
  const source = (props.settings
    ?? (userData.value?.settings?.ink as InkSettings | undefined)
    ?? {}) as Partial<InkSettings>
  return { ...INK_DEFAULTS, ...source }
})

const currentMode = ref<'pen' | 'eraser'>('pen')
const currentPenSize = computed(() => effectiveSettings.value.penSize)
const currentEraserSize = computed(() => effectiveSettings.value.eraserSize)
const pressureEnabled = computed(() => effectiveSettings.value.pressureEnabled)
const minPressureWidth = computed(() => effectiveSettings.value.minPressureWidth)
const maxPressureWidth = computed(() => effectiveSettings.value.maxPressureWidth)
const smoothingEnabled = computed(() => effectiveSettings.value.smoothingEnabled)
const stabilizerStrength = computed(() => effectiveSettings.value.stabilizer)
const penFocal = computed(() => effectiveSettings.value.focal)
const penAngle = computed(() => effectiveSettings.value.penAngle)
const tiltEnabled = computed(() => effectiveSettings.value.tiltEnabled)
const penHardness = computed(() => effectiveSettings.value.hardness)

// Цвет штрихов: комментатор пишет цветом из provide('comment-color') (цвет
// оценки задания), а если провайда нет — пропом commentatorColor (красный).
// Владелец — color.
const commenterColor = computed<string>(() => {
  const raw = injectedCommentColor
  const v = raw && typeof raw === 'object' && 'value' in raw ? raw.value : raw
  return typeof v === 'string' && v ? v : props.commentatorColor
})
const strokeColor = computed(() => (isCommentator.value ? commenterColor.value : props.color))

// Смена цвета комментариев (например, при движении ползунка оценки): уже
// нарисованные штрихи комментатора перекрашиваем и перерисовываем. Срабатывает
// только изменившийся цвет; ластики не трогаем.
watch(commenterColor, (color) => {
  if (!color) return
  let changed = false
  for (const s of commentatorLayer) {
    if (s.eraser || s.color === color) continue
    s.color = color
    changed = true
  }
  if (currentStroke && !currentStroke.eraser && isCommentator.value) {
    currentStroke.color = color
    changed = true
  }
  if (changed) redrawAll()
})

const currentBg = computed(() => effectiveSettings.value.bg)
const bgOpacity = computed(() => effectiveSettings.value.bgOpacity)
const bgScale = computed(() => effectiveSettings.value.bgScale)
const bgColor = computed(() => effectiveSettings.value.bgColor)

// ==================== Стили фона ====================
const bgStyle = computed(() => {
  if (currentBg.value === 'none') return { display: 'none' }

  const size = Math.max(12, 32 * bgScale.value)
  const color = bgColor.value

  let backgroundImage = ''
  let backgroundSize = 'auto'

  if (currentBg.value === 'lined') {
    backgroundImage = `repeating-linear-gradient(to bottom, transparent, transparent ${size - 1}px, ${color} ${size - 1}px, ${color} ${size}px)`
  } else if (currentBg.value === 'grid') {
    backgroundImage = `repeating-linear-gradient(to bottom, transparent, transparent ${size - 1}px, ${color} ${size - 1}px, ${color} ${size}px), repeating-linear-gradient(to right, transparent, transparent ${size - 1}px, ${color} ${size - 1}px, ${color} ${size}px)`
  } else if (currentBg.value === 'dots') {
    const dotRadius = Math.max(1, size / 24)
    backgroundImage = `radial-gradient(circle, ${color} ${dotRadius}px, transparent ${dotRadius}px)`
    backgroundSize = `${size}px ${size}px`
  }

  return {
    backgroundImage,
    backgroundSize,
    opacity: bgOpacity.value,
  }
})

// ==================== Поведение ластика ====================
// Как работает ластик:
//  - 'strokes' — основной режим: стирает штрихи целиком, которые он задел.
//    В модель попадает само удаление, маска-штрих не создаётся.
//  - 'mask' — альтернативный режим: ластик рисует прозрачный штрих, который
//    вырезает всё под собой (destination-out). Такие штрихи живут в JSON как
//    eraser: true и входят в undo/redo наравне с обычными.
const ERASER_MODE: 'strokes' | 'mask' = 'strokes'

// Ширина доски в CSS-пикселях — предел отступа «полей» зависит от неё.
watch(containerWidth, () => {
  if (!props.marginLine) return
  const clamped = clampMargin(marginSize.value)
  if (clamped !== marginSize.value) marginSize.value = clamped
})

// ==================== Модель штрихов ====================
interface StrokePoint {
  x: number
  y: number
  pressure: number
  isPen: boolean
  /** Наклон пера по X (градусы, −90..90); 0 — стилус вертикально. */
  tiltX: number
  /** Наклон пера по Y (градусы, −90..90). */
  tiltY: number
}

interface Stroke {
  id: string
  startedAt: string
  points: StrokePoint[]
  color: string
  size: number
  eraser: boolean
  smooth: boolean
  usePressure: boolean
  minPw: number
  maxPw: number
  stabilizer: number
  /** Вытянутость пятна (2c) штриха, px. */
  focal: number
  /** Угол пятна, градусы. */
  penAngle: number
  /** Учитывать наклон пера при рендере пятна. */
  useTilt: boolean
  /** Жёсткость краёв пятна, %. */
  hardness: number
}

// ==================== Сериализация (JSON ↔ модель) ====================
let strokeSeq = 0

function newStrokeId(): string {
  strokeSeq += 1
  return `s${Date.now().toString(36)}_${strokeSeq.toString(36)}`
}

function serializeList(list: Stroke[]): InkStroke[] {
  return list.map(s => ({
    id: s.id,
    startedAt: s.startedAt,
    color: s.color,
    size: s.size,
    eraser: s.eraser,
    points: s.points.map(p => ({
      x: round2(p.x),
      y: round2(p.y),
      pressure: Math.round(Math.max(0, Math.min(1, p.pressure ?? 0.5)) * 1000) / 1000,
    })),
  }))
}

function serializeStrokes(): InkDocument {
  return {
    version: 1,
    ...(props.answerZone ? { answer_size: answerSize.value } : {}),
    strokes: serializeList(strokes),
  }
}

// Документ слоя комментатора: штрихи комментатора и реальные размеры доски
// на момент сохранения (их же ставим комментатору как «пол» высоты).
function serializeCommentator(): InkDocument {
  const doc: InkDocument = { version: 1, strokes: serializeList(commentatorLayer) }
  const height = currentHeight()
  const width = currentWidth()
  if (height > 0) doc.whiteboard_height = height
  if (width > 0) doc.whiteboard_width = width
  return doc
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function deserializeStroke(input: InkStroke, settings: Required<InkSettings>): Stroke {
  const rawPoints = input.points ?? []
  // Из JSON тип пера неизвестен — давление учитываем, только если оно реально меняется
  const hasPressure = rawPoints.some(q => q.pressure !== 0.5)

  const points = rawPoints
    .filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))
    .map(p => ({
      x: p.x,
      y: p.y,
      pressure: Number.isFinite(p.pressure) ? p.pressure : 0.5,
      isPen: hasPressure,
      // Наклон в JSON не сохраняем — восстанавливаем как вертикальное перо.
      tiltX: 0,
      tiltY: 0,
    }))

  return {
    id: input.id || newStrokeId(),
    startedAt: input.startedAt || new Date().toISOString(),
    points,
    color: input.color ?? strokeColor.value,
    size: input.size > 0 ? input.size : settings.penSize,
    eraser: Boolean(input.eraser),
    smooth: settings.smoothingEnabled,
    usePressure: settings.pressureEnabled,
    minPw: settings.minPressureWidth,
    maxPw: settings.maxPressureWidth,
    stabilizer: 0, // стабилизатор — только для живого ввода
    focal: settings.focal,
    penAngle: settings.penAngle,
    useTilt: settings.tiltEnabled,
    hardness: settings.hardness,
  }
}

function extractInkStrokes(input: InkDocument | InkStroke[] | undefined): InkStroke[] {
  if (!input) return []
  if (Array.isArray(input)) return input
  return Array.isArray(input.strokes) ? input.strokes : []
}

const strokes: Stroke[] = []
const redoStack: Stroke[] = []
// Слой штрихов комментатора (режим 'commentator'). Чужие штрихи (strokes) при
// этом только для чтения, а рисование/ластик/undo/перемещение работают по
// этому слою. В режиме 'owner' слой пуст и не используется.
const commentatorLayer: Stroke[] = []
const commentatorRedoStack: Stroke[] = []

// Высота доски из загруженных документов. test.vue не биндит :strokes/
// :commentator-strokes — штрихи приходят через реестр (loadStrokes), поэтому
// whiteboard_height надёжно живёт в самом документе, а не в пропсах. Держим его
// здесь, чтобы «пол» комментатора и авто-высота не терялись.
let loadedOwnerHeight = 0
let loadedCommentatorHeight = 0

function documentHeightOf(input: InkDocument | InkStroke[] | undefined): number {
  if (!input || Array.isArray(input)) return 0
  const h = Number(input.whiteboard_height)
  return Number.isFinite(h) && h > 0 ? Math.round(h) : 0
}

// Активный слой: в режиме комментатора все операции идут по его штрихам,
// в режиме владельца — по owner-слою (strokes).
function activeStrokes(): Stroke[] {
  return isCommentator.value ? commentatorLayer : strokes
}
function activeRedoStack(): Stroke[] {
  return isCommentator.value ? commentatorRedoStack : redoStack
}

// Реактивные счётчики — сами массивы не наблюдаются Vue, поэтому кнопки undo/redo
// ориентируются на эти значения.
const strokeCount = ref(0)
const redoCount = ref(0)

function syncCounters() {
  strokeCount.value = activeStrokes().length
  redoCount.value = activeRedoStack().length
}

// ==================== Состояние канвы ====================
const canvasRef = ref<HTMLCanvasElement | null>(null)

let ctx: CanvasRenderingContext2D | null = null
let resizeObserver: ResizeObserver | null = null
let dpr = 1

let drawing = false
let currentStroke: Stroke | null = null
let currentPointerId: number | null = null
let currentIsErasing = false
let stabilizerState: { x: number; y: number } | null = null

const cursorPos = ref({ x: -100, y: -100 })
const showEraserCursor = ref(false)
const isPointerInside = ref(false)
const isCtrlPressed = ref(false)

// ==================== Режим перемещения штрихов ====================
// В этом режиме рисования нет: указатель либо тянет выделенные штрихи, либо
// выделяет их рамкой. Режим включается кнопкой тулбара и выключается ей же или
// двойным кликом по пустому месту.
const moveMode = ref(false)
const selectedIds = ref<Set<string>>(new Set())
// Рамка выделения в координатах холста (CSS-пиксели); null — рамки нет.
const marquee = ref<{ left: number; top: number; width: number; height: number } | null>(null)
// Жест в режиме перемещения: null — указатель ничего не держит.
let moveGesture:
  | { kind: 'marquee' | 'drag', pointerId: number, startX: number, startY: number }
  | null = null
// Сдвиг, уже применённый к выделенным штрихам текущим жестом (px).
let moveApplied = { x: 0, y: 0 }

const selectedCount = computed(() => selectedIds.value.size)

// ★ Логика управления состоянием взаимодействия (для паузы ИИ)
let interactionActive = false
function setInteraction(active: boolean) {
  if (interactionActive === active) return
  interactionActive = active
  emit('interaction', active)
}

// ==================== Эллипсное перо (порт pen.js) ====================
// Штрих строится «пятнами»-эллипсами: радиус R, фокусы (focal), угол, давление,
// наклон (tilt), жёсткость краёв (halo + ядро). Точки вдоль сегмента рисуются
// перекрывающимися штампами ctx.ellipse — так линия остаётся сплошной.

// Параметры пятна для точки штриха: давление растит R, наклон раскрывает фокус
// и доворачивает угол (px → эллипс превращается в «линию»).
interface InkStamp {
  x: number
  y: number
  rx: number
  ry: number
  rot: number
}

// Базовая полуось пятна (R). penSize задаёт толщину, давление добавляет масштаб
// в диапазоне minPw..maxPw (в базовом penSize интерфейса не учитываем наклон).
function baseRadius(stroke: Stroke, pt: StrokePoint): number {
  const half = stroke.size / 2
  if (stroke.eraser || !pt.isPen || !stroke.usePressure) return half
  const p = Math.max(0, Math.min(1, pt.pressure ?? 0.5))
  const lo = Math.min(stroke.minPw, stroke.maxPw)
  const hi = Math.max(stroke.minPw, stroke.maxPw)
  return Math.max(0.1, half * (lo + p * (hi - lo)))
}

function inkPointFor(stroke: Stroke, pt: StrokePoint): InkStamp {
  const R = baseRadius(stroke, pt)
  const halfC = Math.min(stroke.focal, 2 * R) / 2
  let c = halfC
  let rot = (stroke.penAngle * Math.PI) / 180
  if (stroke.useTilt) {
    const tx = pt.tiltX || 0
    const ty = pt.tiltY || 0
    const mag = Math.min(1, Math.hypot(tx, ty) / 90) // 0 — стилус вертикально
    if (mag > 0.02) {
      c = Math.min(c + mag * (R - 0.1), Math.max(0.1, R - 0.1)) // наклон → к «линии»
      rot += Math.atan2(tx, -ty) // азимут наклона
    }
  }
  // радиус по малой полуоси = sqrt(R² − c²); нулевой/мнимый → тонкая линия.
  const rySq = R * R - c * c
  return { x: pt.x, y: pt.y, rx: R, ry: rySq > 0.01 ? Math.sqrt(rySq) : 0.1, rot }
}

// Толщина штриха в точке (в px-диаметре) — для hit-test, стирания, bbox.
function segmentWidth(pt: StrokePoint, stroke: Stroke): number {
  return baseRadius(stroke, pt) * 2
}

function setStrokeStyle(stroke: Stroke) {
  if (!ctx) return
  if (stroke.eraser) {
    ctx.globalCompositeOperation = 'destination-out'
    ctx.strokeStyle = '#000'
    ctx.fillStyle = '#000'
  } else {
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = stroke.color
    ctx.fillStyle = stroke.color
  }
}

// Один штамп-эллипс: ядро (чёткий край) + мягкое гало при низкой жёсткости.
function stampEllipse(stroke: Stroke, s: InkStamp) {
  if (!ctx) return
  const rx = Math.max(s.rx, 0.1)
  const ry = Math.max(s.ry, 0.1)
  const soft = (100 - stroke.hardness) / 100
  ctx.save()
  ctx.translate(s.x, s.y)
  ctx.rotate(s.rot)
  if (soft > 0 && !stroke.eraser) {
    // Мягкое гало: прозрачная заливка + тень → размытый край (как в pen.js).
    ctx.shadowColor = stroke.color
    ctx.shadowBlur = soft * Math.max(rx, ry)
    ctx.fillStyle = hexToRgba(stroke.color, 0)
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  // Ядро: при hardness=100 заполняет весь эллипс, при малой — только центр.
  const core = 0.35 + 0.65 * (stroke.hardness / 100)
  ctx.shadowBlur = 0
  ctx.fillStyle = stroke.eraser ? '#000' : stroke.color
  ctx.beginPath()
  ctx.ellipse(0, 0, rx * core, ry * core, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// Кратчайший доворот угла (350°→10° не должно разворачивать через 180°).
function lerpAngle(u: number, v: number, t: number): number {
  let d = v - u
  while (d > Math.PI) d -= 2 * Math.PI
  while (d < -Math.PI) d += 2 * Math.PI
  return u + d * t
}

// Сегмент (a, b]: пятна между точками. Пятно в a считается уже нарисованным —
// chained-вызовы дают тот же растр, что и полный drawStroke по штриху.
function stampSegment(stroke: Stroke, a: InkStamp, b: InkStamp) {
  if (!ctx) return
  const dist = Math.hypot(b.x - a.x, b.y - a.y)
  // Шаг ≤ 0.4·малой полуоси; пол 0.2 px держит линию сплошной у тонкого пера.
  const step = Math.max(0.2, Math.min(a.ry, b.ry) * 0.4)
  const n = Math.max(1, Math.ceil(dist / step))
  for (let k = 1; k <= n; k++) {
    const t = k / n
    stampEllipse(stroke, {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      rx: a.rx + (b.rx - a.rx) * t,
      ry: a.ry + (b.ry - a.ry) * t,
      rot: lerpAngle(a.rot, b.rot, t),
    })
  }
}

// Штрих целиком пятнами-эллипсами. Точки уже сглажены при сборе.
function drawStrokeEllipses(stroke: Stroke, pts: StrokePoint[]) {
  if (!ctx || pts.length === 0) return
  let last = inkPointFor(stroke, pts[0]!)
  stampEllipse(stroke, last)
  for (let i = 1; i < pts.length; i++) {
    const b = inkPointFor(stroke, pts[i]!)
    stampSegment(stroke, last, b)
    last = b
  }
}

function hexToRgba(hex: string, a: number): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return `rgba(0,0,0,${a})`
  const n = parseInt(m[1]!, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

// ==================== Стабилизатор (EMA) ====================
function applyStabilizer(raw: StrokePoint, strength: number): StrokePoint {
  if (strength <= 0) return raw
  if (!stabilizerState) {
    stabilizerState = { x: raw.x, y: raw.y }
    return raw
  }
  const alpha = Math.max(0.1, 1 - (strength / 100) * 0.9)
  const x = stabilizerState.x + (raw.x - stabilizerState.x) * alpha
  const y = stabilizerState.y + (raw.y - stabilizerState.y) * alpha
  stabilizerState = { x, y }
  return { x, y, pressure: raw.pressure, isPen: raw.isPen, tiltX: raw.tiltX, tiltY: raw.tiltY }
}

// ==================== Автоувеличение высоты по завершении штриха ====================
// Нижняя граница bbox всех штрихов (в CSS-пикселях доски) сравнивается с
// низом доски только после того, как штрих завершён: во время рисования
// высота не меняется. Если штрих подошёл к низу ближе чем на AUTO_GROW_GAP —
// высота разом растёт на AUTO_GROW_STEP, и наружу уходит 'resize'.
const AUTO_GROW_GAP = 25
const AUTO_GROW_STEP = 100

// Самый низкий штрих слоя (завершённые; текущий проверяется до сброса).
// В режиме комментатора чужие штрихи высоту не растят: комментатор живёт
// под bbox своего слоя.
function layerBottom(list: Stroke[]): number {
  let max = 0
  for (const s of list) {
    for (const p of s.points) {
      if (p.y > max) max = p.y
    }
  }
  return max
}

// Рост высоты: доска не смонтирована — растить нечего.
function growHeightIfNeeded() {
  const el = containerRef.value
  if (!el) return
  const height = currentHeight()
  if (height <= 0) return
  if (height - layerBottom(activeStrokes()) > AUTO_GROW_GAP) return

  // Комментатор не сплющивает доску ниже высоты владельца: ниже «пола» не растём.
  const next = Math.max(height + AUTO_GROW_STEP, commentatorFloor())
  el.style.height = `${next}px`
  emit('resize', next)
}

// ==================== Подгонка высоты под пришедшие штрихи ====================
// Штрихи приходят готовыми: документ ответа из реестра, слой комментариев
// преподавателя, тихое обновление по push. Если они не вмещаются в текущую
// высоту — доска разово подрастает.
// Это не жест пользователя, поэтому 'resize' не эмитим (настройка высоты не
// перезаписывается) — только 'resizeMove', чтобы контейнер с фиксированной
// высотой вырос вместе с доской. Работает и в режиме просмотра (read-only):
// там доску руками не растянуть.
const FIT_BOTTOM_GAP = 8

// Низ штрихов слоя с учётом толщины пера (px в координатах доски).
function layerBottomWithStroke(list: Stroke[]): number {
  let bottom = 0
  for (const s of list) {
    const half = (s.size > 0 ? s.size : 3) / 2
    for (const p of s.points) {
      const y = p.y + half
      if (y > bottom) bottom = y
    }
  }
  return bottom
}

/**
 * Высота, ниже которой доска не опускается: самый низкий штрих любого слоя.
 * Оба слоя (ученик и комментарии преподавателя) рисуются одновременно.
 */
function contentFloor(): number {
  const bottom = Math.max(
    layerBottomWithStroke(strokes),
    layerBottomWithStroke(commentatorLayer)
  )
  return bottom > 0 ? Math.ceil(bottom + FIT_BOTTOM_GAP) : 0
}

/** Дорастить доску, если пришедшие штрихи ниже её текущей высоты. */
function ensureStrokesFit(): void {
  const el = containerRef.value
  if (!el) return
  const height = currentHeight()
  if (height <= 0) return

  const needed = contentFloor()
  if (needed <= height) return

  el.style.height = `${needed}px`
  progressHeight(needed)
}

// ==================== Инкрементальное рисование (пятна) ====================
// Последний нарисованный штамп текущего штриха и индекс опорной точки, до
// которого он дорисован: на каждом pointermove дорисовываем только новые пятна.
let lastInk: InkStamp | null = null
let paintedIdx = 0

function drawCurrentSegment() {
  if (!ctx || !currentStroke) return
  const pts = currentStroke.points
  setStrokeStyle(currentStroke)
  if (!lastInk) {
    lastInk = inkPointFor(currentStroke, pts[0]!)
    paintedIdx = 0
    stampEllipse(currentStroke, lastInk)
    return
  }
  while (paintedIdx + 1 < pts.length) {
    const b = inkPointFor(currentStroke, pts[paintedIdx + 1]!)
    stampSegment(currentStroke, lastInk, b)
    lastInk = b
    paintedIdx++
  }
}

function finishStroke() {
  // Штрих дорисовывается до последней точки уже в drawCurrentSegment —
  // отдельного «хвоста» у пятен нет. Сбрасываем композитный режим.
  if (ctx) ctx.globalCompositeOperation = 'source-over'
}

// ==================== Полный redraw (undo/resize) ====================
function redrawStroke(stroke: Stroke) {
  if (!ctx) return
  setStrokeStyle(stroke)
  drawStrokeEllipses(stroke, stroke.points)
  ctx.globalCompositeOperation = 'source-over'
}

function recomputeLastInk() {
  if (!currentStroke) { lastInk = null; paintedIdx = 0; return }
  const pts = currentStroke.points
  if (pts.length === 0) { lastInk = null; paintedIdx = 0; return }
  lastInk = inkPointFor(currentStroke, pts[pts.length - 1]!)
  paintedIdx = pts.length - 1
}

// ==================== Перерисовка ====================
// Обводка выделенного штриха: та же геометрия, что и у самого штриха (через
// redrawStroke), но синяя и шире на пару пикселей — лежит под чернилами.
const SELECT_COLOR = '#2563eb'
const SELECT_EXTRA = 8

function redrawSelection(s: Stroke) {
  if (!ctx) return
  const saved = { color: s.color, size: s.size }
  s.color = SELECT_COLOR
  s.size = s.size + SELECT_EXTRA
  redrawStroke(s)
  s.color = saved.color
  s.size = saved.size
}

function redrawMarquee() {
  const m = marquee.value
  if (!ctx || !m) return
  ctx.save()
  ctx.fillStyle = 'rgba(37, 99, 235, 0.10)'
  ctx.strokeStyle = SELECT_COLOR
  ctx.lineWidth = 1
  ctx.setLineDash([4, 3])
  ctx.fillRect(m.left, m.top, m.width, m.height)
  ctx.strokeRect(m.left + 0.5, m.top + 0.5, m.width, m.height)
  ctx.restore()
}

function redrawAll() {
  if (!ctx || !canvasRef.value) return
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvasRef.value.width, canvasRef.value.height)
  ctx.restore()

  // Слои снизу вверх: чужие штрихи владельца, затем штрихи комментатора.
  // Подсветка выделения — только по выделяемому слою (в режиме комментатора
  // выделяются исключительно его штрихи).
  const selectable = activeStrokes()
  if (selectedIds.value.size > 0) {
    for (const s of selectable) {
      if (selectedIds.value.has(s.id) && !s.eraser) redrawSelection(s)
    }
  }
  for (const s of strokes) redrawStroke(s)
  for (const s of commentatorLayer) redrawStroke(s)
  if (currentStroke) {
    redrawStroke(currentStroke)
    recomputeLastInk()
  }
  redrawMarquee()
  if (ctx) ctx.globalCompositeOperation = 'source-over'
}

// ==================== Undo / redo ====================
// id последнего отменённого штриха — он удаляется из redoStack при новом рисовании,
// а остальные «скрытые» штрихи остаются и доступны по redo.
let pendingRedoId: string | null = null

function emitStrokeUpdate() {
  syncCounters()
  emit('stroke-end', [...activeStrokes()])
  emit('strokeComplete', serializeStrokes())
  // В режиме комментатора слой commentator_strokes меняется только вместе со
  // штрихами комментатора — отдаём его отдельным событием (и в модель).
  if (isCommentator.value) emitCommentatorStrokes()
}

// Слой комментатора изменился: обновляем модель и шлём событие сохранения.
function emitCommentatorStrokes() {
  const doc = serializeCommentator()
  commentatorStrokes.value = doc
  emit('commentatorStrokes', doc)
  notifyCommentatorChange()
}

// Подписчики на изменение слоя комментатора (см. onCommentatorChange в API).
const commentatorListeners = new Set<() => void>()
function notifyCommentatorChange() {
  for (const cb of commentatorListeners) cb()
}

// Стирает скрытые (отменённые) штрихи — они пропадают, как только пользователь
// начинает рисовать заново.
function dropRedoStack() {
  const redo = activeRedoStack()
  if (redo.length === 0) return
  redo.length = 0
  syncCounters()
}

function doUndo() {
  const redo = activeRedoStack()
  if (redo.length > 0 && redo[redo.length - 1]!.id === pendingRedoId) {
    pendingRedoId = null
  }
  const s = activeStrokes().pop()
  if (!s) return false
  redo.push(s)
  pendingRedoId = s.id
  redrawAll()
  emitStrokeUpdate()
  return true
}

function doRedo() {
  const s = activeRedoStack().pop()
  if (!s) return false
  activeStrokes().push(s)
  redrawAll()
  emitStrokeUpdate()
  return true
}

// ==================== Инициализация / resize ====================
function initCanvas() {
  if (!canvasRef.value) return
  ctx = canvasRef.value.getContext('2d', { alpha: true })
  if (ctx) {
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.imageSmoothingEnabled = true
  }
}

function handleResize() {
  if (!containerRef.value || !canvasRef.value || !ctx) return

  const rect = containerRef.value.getBoundingClientRect()
  const newDpr = window.devicePixelRatio || 1
  const w = Math.max(1, Math.round(rect.width * newDpr))
  const h = Math.max(1, Math.round(rect.height * newDpr))

  if (canvasRef.value.width === w && canvasRef.value.height === h) return

  dpr = newDpr
  canvasRef.value.width = w
  canvasRef.value.height = h

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.imageSmoothingEnabled = true
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  redrawAll()
}

function getCoordinates(e: PointerEvent) {
  if (!canvasRef.value) return { x: 0, y: 0 }
  const rect = canvasRef.value.getBoundingClientRect()
  return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

function pointerToPoint(e: PointerEvent): StrokePoint {
  const { x, y } = getCoordinates(e)
  return {
    x,
    y,
    // Для мыши/touch pressure обычно 0 или 0.5 — подставляем середину диапазона.
    pressure: e.pressure > 0 ? e.pressure : 0.5,
    isPen: e.pointerType === 'pen',
    tiltX: e.tiltX || 0,
    tiltY: e.tiltY || 0,
  }
}

// ==================== Pointer-события ====================
// Ветка режима перемещения. Рисование в нём отключено, поэтому все события
// canvas сначала уходят сюда: down — старт рамки или перетаскивания,
// move — рост рамки или шаг группы, up — завершение жеста.
function leaveMoveMode() {
  if (!moveMode.value) return
  moveMode.value = false
  gestureEnded()
  // Подсветка выделения живёт в холсте — после выхода её надо стереть.
  redrawAll()
}

function toggleMoveMode() {
  if (moveMode.value) leaveMoveMode()
  else moveMode.value = true
}

function gestureEnded() {
  moveGesture = null
  moveApplied = { x: 0, y: 0 }
  marquee.value = null
}

function onMoveModePointerDown(e: PointerEvent) {
  if (!canvasRef.value || !ctx) return
  if (e.button !== 0) return
  e.preventDefault()

  setInteraction(true)
  const { x, y } = getCoordinates(e)
  const target = strokeAtPoint(x, y)

  // По пустому месту — начинаем новую рамку: прежнее выделение ей и заменится.
  if (!target) {
    selectedIds.value = new Set()
    redrawAll()
    moveGesture = { kind: 'marquee', pointerId: e.pointerId, startX: x, startY: y }
    marquee.value = { left: x, top: y, width: 0, height: 0 }
    canvasRef.value.setPointerCapture(e.pointerId)
    return
  }

  // По штриху — хватаем его. Если штрих не в выделении, выделение идёт только он,
  // иначе тащим всю группу.
  if (!selectedIds.value.has(target.id)) {
    selectedIds.value = new Set([target.id])
    redrawAll()
  }
  moveGesture = { kind: 'drag', pointerId: e.pointerId, startX: x, startY: y }
  canvasRef.value.setPointerCapture(e.pointerId)
}

function onMoveModePointerMove(e: PointerEvent) {
  if (!canvasRef.value || !ctx) return
  const { x, y } = getCoordinates(e)
  cursorPos.value = { x, y }
  setInteraction(true)

  if (!moveGesture) {
    // Курсор над штрихом — его можно тащить; над пустотой — обычная стрелка.
    canvasRef.value.style.cursor = strokeAtPoint(x, y) ? 'move' : 'default'
    return
  }
  if (e.pointerId !== moveGesture.pointerId) return

  const dx = x - moveGesture.startX
  const dy = y - moveGesture.startY

  if (moveGesture.kind === 'marquee') {
    marquee.value = {
      left: Math.min(moveGesture.startX, x),
      top: Math.min(moveGesture.startY, y),
      width: Math.abs(dx),
      height: Math.abs(dy),
    }
    selectedIds.value = new Set(strokesInRect({
      x1: moveGesture.startX,
      y1: moveGesture.startY,
      x2: x,
      y2: y,
    }))
    redrawAll()
    return
  }

  // Шаг считаем от уже применённого смещения: так группа не «накапливает»
  // округления и не дёргается назад.
  const stepX = Math.round(dx) - moveApplied.x
  const stepY = Math.round(dy) - moveApplied.y
  if (stepX === 0 && stepY === 0) return
  moveSelectedStrokes(stepX, stepY)
  moveApplied = { x: moveApplied.x + stepX, y: moveApplied.y + stepY }
  redrawAll()
}

function onMoveModePointerUp(e: PointerEvent) {
  if (!canvasRef.value) return
  if (!moveGesture || e.pointerId !== moveGesture.pointerId) return

  const kind = moveGesture.kind
  gestureEnded()
  redrawAll()

  try {
    canvasRef.value.releasePointerCapture(e.pointerId)
  } catch { /* ignore */ }

  if (kind === 'drag') {
    // Сдвинутые штрихи — обычное изменение ответа: отдаём наружу как штрихи.
    emitStrokeUpdate()
    growHeightIfNeeded()
  }
  setInteraction(false)
}

// Двойной клик по пустому месту выключает режим — привычный выход из выделения.
function onCanvasDblClick(e: MouseEvent) {
  if (!moveMode.value || !canvasRef.value) return
  const rect = canvasRef.value.getBoundingClientRect()
  if (strokeAtPoint(e.clientX - rect.left, e.clientY - rect.top)) return
  leaveMoveMode()
}

function onPointerDown(e: PointerEvent) {
  if (isReadonly.value) return
  if ((e.target as HTMLElement).closest('.wb-toolbar')) return
  if ((e.target as HTMLElement).closest('.wb-resize-handle')) return
  if (moveMode.value) return onMoveModePointerDown(e)
  if (!canvasRef.value || !ctx) return
  e.preventDefault()

  setInteraction(true) // ★ Пользователь начал взаимодействие

  if (currentPointerId !== null) return

  currentPointerId = e.pointerId
  canvasRef.value.setPointerCapture(e.pointerId)
  drawing = true
  currentIsErasing = currentMode.value === 'eraser' || e.ctrlKey || e.metaKey

  // Ластик-удаление: вместо маски стираем целиком всё, чего коснулись.
  if (currentIsErasing && ERASER_MODE === 'strokes') {
    eraseStrokesAt(pointerToPoint(e), currentEraserSize.value / 2)
    erasingStrokes = true
    return
  }

  const pt = pointerToPoint(e)
  currentStroke = {
    id: newStrokeId(),
    startedAt: new Date().toISOString(),
    points: [pt],
    color: strokeColor.value,
    size: currentIsErasing ? currentEraserSize.value : currentPenSize.value,
    eraser: currentIsErasing,
    smooth: smoothingEnabled.value,
    usePressure: pressureEnabled.value,
    minPw: minPressureWidth.value,
    maxPw: maxPressureWidth.value,
    stabilizer: stabilizerStrength.value,
    focal: penFocal.value,
    penAngle: penAngle.value,
    useTilt: tiltEnabled.value,
    hardness: penHardness.value,
  }
  stabilizerState = { x: pt.x, y: pt.y }

  // Начальное «пятно» и сброс инкрементального состояния.
  lastInk = null
  paintedIdx = 0
  setStrokeStyle(currentStroke)
  drawCurrentSegment()
  ctx.globalCompositeOperation = 'source-over'
}

function onPointerMove(e: PointerEvent) {
  if (isReadonly.value) return
  if (!canvasRef.value) return
  if (moveMode.value) return onMoveModePointerMove(e)
  const { x, y } = getCoordinates(e)
  cursorPos.value = { x, y }

  // Если перо двигается — значит взаимодействие продолжается
  setInteraction(true)

  showEraserCursor.value = currentMode.value === 'eraser'
    || isCtrlPressed.value || e.ctrlKey || e.metaKey

  // Ластик-удаление: за один жест стираем всё, что прошли.
  if (erasingStrokes) {
    if (e.pointerId !== currentPointerId) return
    e.preventDefault()
    // Стираем по всей траектории кадра, иначе быстрый жест проскакивает мимо
    // штрихов между отдельными событиями.
    const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null
    const events = coalesced && coalesced.length > 0 ? coalesced : [e]
    for (const ev of events) eraseStrokesAt(pointerToPoint(ev), currentEraserSize.value / 2)
    return
  }

  if (!drawing || !ctx || !currentStroke) return
  if (e.pointerId !== currentPointerId) return
  e.preventDefault()

  const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null
  const events = coalesced && coalesced.length > 0 ? coalesced : [e]

  const pts = currentStroke.points
  for (const ev of events) {
    const raw = pointerToPoint(ev)
    const pt = applyStabilizer(raw, currentStroke.stabilizer)
    const last = pts[pts.length - 1]!
    const dx = pt.x - last.x
    const dy = pt.y - last.y
    if (dx * dx + dy * dy < 0.01) continue
    pts.push(pt)
    drawCurrentSegment()
  }
}

function onPointerUp(e: PointerEvent) {
  if (isReadonly.value) return
  if (moveMode.value) return onMoveModePointerUp(e)
  if (!canvasRef.value || !ctx) return
  if (e.pointerId !== currentPointerId) return

  if (erasingStrokes) {
    finishEraseGesture()
    drawing = false
    currentIsErasing = false
    currentPointerId = null
    try {
      canvasRef.value.releasePointerCapture(e.pointerId)
    } catch { /* ignore */ }
    setInteraction(false)
    return
  }

  const finished = currentStroke
  finishStroke()

  if (finished) {
    activeStrokes().push(finished)
    dropRedoStack()
    pendingRedoId = null
    emitStrokeUpdate()
  }

  drawing = false
  currentIsErasing = false
  currentPointerId = null
  currentStroke = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
  ctx.globalCompositeOperation = 'source-over'

  // Штрих завершён — только теперь доска подрастает под его bbox (и шлёт 'resize').
  growHeightIfNeeded()

  try {
    canvasRef.value.releasePointerCapture(e.pointerId)
  } catch { /* ignore */ }
}

function onPointerCancel(e: PointerEvent) {
  if (isReadonly.value) return
  if (moveMode.value) return onMoveModePointerUp(e)
  if (e.pointerId !== currentPointerId) return

  if (erasingStrokes) {
    finishEraseGesture()
    drawing = false
    currentIsErasing = false
    currentPointerId = null
    setInteraction(false)
    return
  }

  finishStroke()
  if (currentStroke) {
    activeStrokes().push(currentStroke)
    dropRedoStack()
    pendingRedoId = null
    emitStrokeUpdate()
  }

  drawing = false
  currentIsErasing = false
  currentPointerId = null
  currentStroke = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
  if (ctx) ctx.globalCompositeOperation = 'source-over'

  // Штрих завершён (жест отменён) — доска подрастает под его bbox.
  growHeightIfNeeded()

  // Отмена жеста — считаем, что взаимодействие прекращено
  setInteraction(false)
}

function onPointerEnter(e: PointerEvent) {
  if (isReadonly.value) return
  isPointerInside.value = true
  setInteraction(true) // ★ Курсор зашел на холст (даже без клика)
  if (moveMode.value) return onMoveModePointerMove(e)
  onPointerMove(e)
}

function onPointerLeave() {
  isPointerInside.value = false
  showEraserCursor.value = false
  // ★ Курсор покинул холст — можно запускать ИИ
  setInteraction(false)
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Control' || e.key === 'Meta') {
    isCtrlPressed.value = true
    if (isPointerInside.value) showEraserCursor.value = true
  }
}

function onKeyUp(e: KeyboardEvent) {
  if (e.key === 'Control' || e.key === 'Meta') {
    isCtrlPressed.value = false
    if (currentMode.value !== 'eraser' && !isPointerInside.value) {
      showEraserCursor.value = false
    }
  }
}

// ==================== Ресайз высоты ====================
// Высота задаётся контейнеру inline-стилем: он size-container, и canvas
// (absolute inset-0) подхватывает новую высоту, а ResizeObserver перерисовывает штрихи.
const resizing = ref(false)
const MIN_HEIGHT = computed(() => Math.max(40, props.minHeight))
let resizeStartY = 0
let resizeStartHeight = 0

// Реальная высота доски в CSS-пикселях (без учёта dpr).
function currentHeight(): number {
  const el = containerRef.value
  if (!el) return 0
  return Math.round(el.getBoundingClientRect().height)
}

// Реальная ширина доски в CSS-пикселях на момент замера (без учёта dpr).
// Уходит в сохранение рядом с высотой: answers[i].whiteboard_width.
function currentWidth(): number {
  const el = containerRef.value
  if (!el) return 0
  return Math.round(el.getBoundingClientRect().width)
}

// Высота, заданная доске inline-стилем (0 — height не выставлен и берётся из вёрстки).
function appliedHeight(): number {
  const h = Number.parseFloat(containerRef.value?.style.height ?? '')
  return Number.isFinite(h) && h > 0 ? Math.round(h) : 0
}

// Доска задала себе высоту вне жеста пользователя (из документа ответа):
// сообщаем подписчикам живой высоты, чтобы контейнер с overflow-hidden вырос
// вместе с доской. Настройки answerHeight это не трогает — это не ресайз.
function progressHeight(height: number): void {
  emit('resizeMove', height)
}

// ==================== «Пол» высоты комментатора ====================
// Комментатор не может сплющить доску ниже высоты, которую оставил владелец:
// низ штрихов владельца и сохранённая высота документа (whiteboard_height) —
// границы, ниже которых доска не уйдёт ни ресайзом, ни автоуменьшением.
function ownerStrokeBottom(): number {
  return layerBottom(strokes) + AUTO_GROW_GAP
}

// Высота владельца: документ commentator_strokes, если он есть, иначе сам
// документ ответа владельца (strokes) — она и есть исходная высота доски.
function savedDocumentHeight(): number {
  // Приоритет — высота из реально загруженных документов (реестр), затем пропсы.
  if (loadedCommentatorHeight > 0) return loadedCommentatorHeight
  if (loadedOwnerHeight > 0) return loadedOwnerHeight
  const candidates = [props.commentatorStrokes, props.strokes]
  for (const input of candidates) {
    const h = documentHeightOf(input)
    if (h > 0) return h
  }
  return 0
}

// Минимальная высота в режиме комментатора (в режиме владельца — 0).
function commentatorFloor(): number {
  if (!isCommentator.value) return 0
  return Math.max(MIN_HEIGHT.value, ownerStrokeBottom(), savedDocumentHeight())
}

// Программная установка высоты (высота из сохранённого прохождения).
// В отличие от stopResize, 'resize' здесь НЕ эмитится: это не жест пользователя,
// и подписчики не должны принимать её за ручной ресайз.
// Высота применяется в обе стороны — как больше текущей, так и меньше.
// false — доска ещё не смонтирована, высоту применить нельзя.
function setHeight(height: number | null | undefined): boolean {
  const el = containerRef.value
  const h = Number(height)
  if (!el || !Number.isFinite(h) || h <= 0) return false
  // Применённая высота тоже не опускается ниже пола комментатора.
  el.style.height = `${Math.max(MIN_HEIGHT.value, Math.round(h), commentatorFloor(), contentFloor())}px`
  progressHeight(Math.round(el.getBoundingClientRect().height) || Math.round(Math.max(MIN_HEIGHT.value, h)))
  return true
}

// Высота, которой инициализируется доска: у владельца — высота из его
// документа ответа (strokes), у комментатора — та же высота владельца, а
// собственный документ комментатора (когда он выше) служит запасным.
function sourceDocumentHeight(): number {
  // Высота из загруженных документов (реестр) приоритетнее пропсов: test.vue
  // не биндит :strokes, и документ с whiteboard_height приходит через loadStrokes.
  const owner = loadedOwnerHeight || documentHeightOf(props.strokes)
  const own = loadedCommentatorHeight || documentHeightOf(props.commentatorStrokes)
  return isCommentator.value ? Math.max(owner, own) : Math.max(owner, 0)
}

// Применить высоту из активного документа.
// Комментатор доску не уменьшает (это чужая высота), владелец — в обе стороны.
function applyDocumentHeight(): void {
  const el = containerRef.value
  if (!el) return
  const height = sourceDocumentHeight()
  if (height <= 0) return
  const next = isCommentator.value
    ? Math.max(height, Math.max(MIN_HEIGHT.value, appliedHeight() || currentHeight()), contentFloor())
    : Math.max(MIN_HEIGHT.value, height, contentFloor())
  if (appliedHeight() === next) return
  el.style.height = `${next}px`
  // Контейнер с фиксированной высотой узнаёт о новой высоте только отсюда.
  progressHeight(next)
}

// Документы высоты (ответ владельца и слой комментатора) приходят асинхронно —
// подтягиваем высоту, как только они сменились.
watch(
  () => [props.strokes, props.commentatorStrokes, isCommentator.value],
  applyDocumentHeight,
  { deep: true },
)

function startResize(e: PointerEvent) {
  const el = containerRef.value
  if (isReadonly.value || !el || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation() // не начинать штрих на холсте

  resizing.value = true
  resizeStartY = e.clientY
  // Стартуем от высоты, заданной доске ранее: доску оборачивают в блок с
  // фиксированной высотой (h-full), и getBoundingClientRect() отдал бы её
  // высоту. Без inline-высоты (вертикальная тяга ещё не происходила) берём
  // отрисованную — тягание вниз идёт от неё, а не от MIN_HEIGHT.
  resizeStartHeight = Math.max(MIN_HEIGHT.value, appliedHeight() || currentHeight())
  resizeStartAnswerTop = answerSize.value
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  document.body.style.cursor = 'ns-resize'
  document.body.style.userSelect = 'none'
}

// Минимальное расстояние от линии «Зона ответа» до верхнего края доски, px.
const ANSWER_TOP_GAP = 25

// Позиция линии от верхнего края на старте ресайза (px). Линия привязана к
// верху и при ресайзе стоит на месте, поэтому предел высоты — её позиция + зазор.
let resizeStartAnswerTop = 0

// Нижняя граница высоты при ресайзе: от верха до линии + ANSWER_TOP_GAP.
// У комментатора дополнительно — высота владельца (commentatorFloor).
function minResizeHeight(): number {
  const base = props.answerZone
    ? Math.max(MIN_HEIGHT.value, Math.round(resizeStartAnswerTop + ANSWER_TOP_GAP))
    : MIN_HEIGHT.value
  return Math.max(base, commentatorFloor())
}

function onResizeMove(e: PointerEvent) {
  const el = containerRef.value
  if (!resizing.value || !el) return
  // Высота «упирается» в minResizeHeight: ниже низ доски не уйдёт.
  const height = Math.max(minResizeHeight(), Math.round(resizeStartHeight + e.clientY - resizeStartY))
  // Inline height ставим всегда: без него доска на долю кадра схлопнулась бы
  // до высоты вёрстки, как только курсор уйдёт выше точки захвата.
  el.style.height = `${height}px`
  // Живая высота во время жеста: контейнер с фиксированной высотой и
  // overflow-hidden без неё обрезал бы доску до отпускания ручки.
  emit('resizeMove', height)
  // Линия «Зона ответа» привязана к верхнему краю — при ресайзе она остаётся
  // на месте, компенсировать смещение низа не нужно.
}

function stopResize(e?: PointerEvent) {
  if (!resizing.value) return
  resizing.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  if (e) {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
    } catch { /* ignore */ }
  }
  // Rendered height уже учитывает применённую в этом тике высоту.
  // 'resize' раньше 'strokeComplete': подписчик к моменту сохранения уже
  // знает новую высоту, и она попадает в документ вместе со штрихами.
  const height = currentHeight()
  if (height > 0) emit('resize', height)
}

// ==================== Экспорт изображения ====================
// Отдаёт содержимое холста (со штрихами) как grayscale WebP без потерь и без альфа-канала.
// Непрозрачный белый фон → оттенки серого, альфа принудительно в 255.
// Синхронный: можно вызывать из onPointerUp, пока currentStroke ещё не в модели.
function getImage(): string {
  if (!canvasRef.value) return ''

  const w = canvasRef.value.width
  const h = canvasRef.value.height
  if (w === 0 || h === 0) return ''

  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const octx = out.getContext('2d', { willReadFrequently: true })
  if (!octx) return ''

  // Непрозрачный белый фон (нет альфы)
  octx.fillStyle = '#ffffff'
  octx.fillRect(0, 0, w, h)

  // Штрихи из модели. redrawStroke рисует через модульный ctx — подменяем его на
  // контекст out-холста (без трансформа dpr, координаты = координаты буфера).
  const savedCtx = ctx
  ctx = octx
  for (const s of strokes) redrawStroke(s)
  // Штрихи комментатора лежат поверх чужих.
  for (const s of commentatorLayer) redrawStroke(s)

  // Незавершённый текущий штрих (getImage синхронно вызывается из onPointerUp)
  if (currentStroke && currentStroke.points.length > 0) {
    redrawStroke(currentStroke)
  }
  ctx = savedCtx

  // Grayscale + альфа 255
  const imageData = octx.getImageData(0, 0, w, h)
  const data = imageData.data
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)
    data[i] = gray
    data[i + 1] = gray
    data[i + 2] = gray
    data[i + 3] = 255
  }
  octx.putImageData(imageData, 0, 0)

  // quality = 1 → lossless для WebP
  return out.toDataURL('image/webp', 1)
}

// ==================== Внешние штрихи (prop strokes) ====================
let lastAppliedStrokeIds: string[] = []
// true, как только холст получил рабочий размер (иначе redrawAll рисует в буфер 0×0)
let layoutReady = false

function syncExternalStrokes() {
  if (props.strokes === undefined) return

  const incomingIds = extractInkStrokes(props.strokes).map(s => s.id).filter(Boolean)
  // Пропа не изменилась (например, собственная запись родителя) — ничего не трогаем
  if (incomingIds.length === lastAppliedStrokeIds.length
    && incomingIds.every((id, i) => id === lastAppliedStrokeIds[i])) {
    return
  }
  lastAppliedStrokeIds = incomingIds

  // Убираем штрихи, которых больше нет во внешних данных
  const allowed = new Set(incomingIds)
  const currentIds = new Set(strokes.map(s => s.id))
  const removed = strokes.some(s => !allowed.has(s.id))
    || incomingIds.some(id => !currentIds.has(id))

  if (!removed) return

  const byId = new Map(strokes.map(s => [s.id, s] as const))
  const settings = effectiveSettings.value
  for (const ink of extractInkStrokes(props.strokes)) {
    if (!byId.has(ink.id)) byId.set(ink.id, deserializeStroke(ink, settings))
  }

  // Порядок — как во входящем документе
  strokes.length = 0
  for (const ink of extractInkStrokes(props.strokes)) {
    const s = byId.get(ink.id)
    if (s) strokes.push(s)
  }
  redoStack.length = 0
  pendingRedoId = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
  redrawAll()
  syncCounters()
  emit('stroke-end', [...strokes])
  ensureStrokesFit()
}

watch(() => props.strokes, syncExternalStrokes, { deep: true })

// ==================== Слой комментатора (модель commentator_strokes) ====================
// Загрузка слоя из документа (load или v-model снаружи) или пропсы
// commentatorStrokes: доска подтягивает штрихи комментатора, не трогая owner-слой.
function replaceCommentatorLayer(input: InkDocument | InkStroke[]) {
  commentatorLayer.length = 0
  for (const ink of extractInkStrokes(input)) {
    commentatorLayer.push(deserializeStroke(ink, effectiveSettings.value))
  }
  // Слой комментатора мог сохранить свою высоту доски (serializeCommentator).
  loadedCommentatorHeight = documentHeightOf(input)
  commentatorRedoStack.length = 0
  redrawAll()
  syncCounters()
  // Слой перезаписан программно (загрузка из реестра) — подписчикам изменений
  // комментария важно узнать об этом, чтобы перечитать штрихи.
  notifyCommentatorChange()
  // Комментарии могли уйти ниже доски — растим её (в т.ч. в режиме просмотра).
  ensureStrokesFit()
}

function syncExternalCommentator() {
  if (props.commentatorStrokes === undefined) return
  // Сравниваем по id: собственное обновление модели (после штриха) не должно
  // пересоздавать слой и сбрасывать undo комментатора.
  const incomingIds = extractInkStrokes(props.commentatorStrokes).map(s => s.id).filter(Boolean)
  const currentIds = commentatorLayer.map(s => s.id)
  if (incomingIds.length === currentIds.length
    && incomingIds.every((id, i) => id === currentIds[i])) {
    return
  }
  replaceCommentatorLayer(props.commentatorStrokes)
}

watch(() => props.commentatorStrokes, syncExternalCommentator, { deep: true })

// Переключение режима: у комментатора undo/redo — по своему слою, а старое
// выделение из owner-слоя сбрасываем (его штрихи в комментаторе не выбираются).
// И подтягиваем высоту документа активного слоя (владелец — своя, комментатор — чужая).
watch(isCommentator, () => {
  leaveMoveMode()
  syncCounters()
  applyDocumentHeight()
})

// ==================== Lifecycle ====================
onMounted(() => {
  initCanvas()

  // Восстанавливаем внешние штрихи до первого resize/redraw.
  // syncExternalStrokes сам запоминает применённые id — повторного срабатывания watch не будет.
  syncExternalStrokes()
  // Слой комментатора — тоже до первого resize/redraw.
  syncExternalCommentator()

  handleResize()

  // Штрихи могли прийти уже при монтировании — доска открывается их высотой.
  nextTick(applyDocumentHeight)

  if (containerRef.value) {
    resizeObserver = new ResizeObserver(() => {
      const rect = containerRef.value!.getBoundingClientRect()
      containerWidth.value = rect.width
      if (!layoutReady) {
        if (rect.width < 1 || rect.height < 1) return
        layoutReady = true
      }
      handleResize()
    })
    resizeObserver.observe(containerRef.value)
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
})

onBeforeUnmount(() => {
  if (resizeObserver && containerRef.value) {
    resizeObserver.unobserve(containerRef.value)
  }
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  currentPointerId = null
  currentStroke = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
})

// ==================== Деление штрихов зоной ответа ====================
// Штрих считается целиком: выше линии — решение, ниже неё — ответ. Штрихи,
// пересекающие линию, все уходят в ответ. Набор фиксируется на старте жеста
// (до первого сдвига) и живёт до следующего.
let decisionStrokeIds = new Set<string>()
let answerStrokeIds = new Set<string>()

// Нижняя граница штриха с учётом толщины пера, px.
function strokeBottom(s: Stroke): number {
  let max = Number.NEGATIVE_INFINITY
  for (const p of s.points) {
    max = Math.max(max, p.y + segmentWidth(p, s) / 2)
  }
  return max
}

// Делим текущие штрихи по линии, стоящей на `lineY` px от верхнего края.
// Проверка идёт по нижней точке штриха: если она не опускается ниже линии —
// штрих целиком над ней и это решение. Пересекающий линию штрих — ответ.
function captureAnswerZones(lineY: number) {
  decisionStrokeIds = new Set()
  answerStrokeIds = new Set()
  for (const s of strokes) {
    if (s.points.length === 0) continue
    if (strokeBottom(s) <= lineY) decisionStrokeIds.add(s.id)
    else answerStrokeIds.add(s.id)
  }
  movedAnswerDy = 0
}

// На сколько штрихи-ответ уже сдвинуты текущим жестом (px).
let movedAnswerDy = 0

// Сдвиг штрихов-ответа вниз на dy (dy > 0 — вниз).
function moveAnswerStrokes(dy: number) {
  if (dy === 0) return
  for (const s of strokes) {
    if (!answerStrokeIds.has(s.id)) continue
    for (const p of s.points) p.y += dy
  }
}

// ==================== Ластик-удаление штрихов целиком ====================
// Удалённые за один жест штрихи складываются отдельным снимком: undo возвращает
// их все разом, как одну операцию, а не по одному штриху.
let erasingStrokes = false
let erasedBatch: Stroke[] = []

// Расстояние от точки до ломаной штриха без учёта толщины.
function distanceToStroke(x: number, y: number, s: Stroke): number {
  const pts = s.points
  if (pts.length === 0) return Number.POSITIVE_INFINITY
  if (pts.length === 1) return Math.hypot(x - pts[0]!.x, y - pts[0]!.y)
  let best = Number.POSITIVE_INFINITY
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]!
    const b = pts[k]!
    best = Math.min(best, distToSegment(x, y, a.x, a.y, b.x, b.y))
  }
  return best
}

// Стирает штрихи, попавшие под круг ластика. Маски не создаёт.
function eraseStrokesAt(pt: StrokePoint, radius: number) {
  // Стираем только активный слой: в режиме комментатора чужие штрихи целы.
  const list = activeStrokes()
  let changed = false
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i]!
    // Маски от прошлого режима не трогаем: они не рисуют видимых чернил.
    if (s.eraser) continue
    if (distanceToStroke(pt.x, pt.y, s) > radius + s.size / 2) continue
    list.splice(i, 1)
    erasedBatch.push(s)
    // Удалённый штрих больше не выделен — иначе подсветка висела бы в ID.
    if (selectedIds.value.has(s.id)) {
      const next = new Set(selectedIds.value)
      next.delete(s.id)
      selectedIds.value = next
    }
    changed = true
  }
  if (changed) redrawAll()
  return changed
}

// Завершение жеста ластика: отмена возвращает удалённые за жест разом, как одну
// операцию. Ластик может задеть штрихи на разных слоях, поэтому батч ставится
// поверх redo-стека — дальше его снимает обычный doRedo.
function finishEraseGesture() {
  const removed = erasedBatch
  erasingStrokes = false
  erasedBatch = []
  if (removed.length === 0) return
  dropRedoStack()
  pendingRedoId = null
  activeRedoStack().push(...removed)
  emitStrokeUpdate()
}

// ==================== Выбор и перемещение штрихов ====================
// Попадание считаем по ломаной точек с учётом толщины пера: на тач-экранах
// промах на пару пикселей не должен значить «пустое место».
const HIT_SLOP = 6

// Расстояние от точки до отрезка, px.
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

// Ближайший к точке штрих для перетаскивания; null — точка в пустоте.
// Идём от верхних слоёв: перекрывающиеся штрихи хватаются за тот, что виден.
// В режиме комментатора берём только его слой: чужие штрихи не хватаются.
function strokeAtPoint(x: number, y: number): Stroke | null {
  const list = activeStrokes()
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i]!
    const pts = s.points
    if (pts.length === 0) continue
    let best = Number.POSITIVE_INFINITY
    if (pts.length === 1) {
      best = Math.hypot(x - pts[0]!.x, y - pts[0]!.y)
    } else {
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1]!
        const b = pts[k]!
        best = Math.min(best, distToSegment(x, y, a.x, a.y, b.x, b.y))
      }
    }
    if (best <= s.size / 2 + HIT_SLOP) return s
  }
  return null
}

// Штрихи, которые рамка задела: рамка и штрих пересекаются по любому отрезку.
function strokesInRect(r: { x1: number, y1: number, x2: number, y2: number }): string[] {
  const left = Math.min(r.x1, r.x2)
  const right = Math.max(r.x1, r.x2)
  const top = Math.min(r.y1, r.y2)
  const bottom = Math.max(r.y1, r.y2)
  const hit: string[] = []

  // Рамка выделяет только активный слой (штрихи владельца в режиме комментатора не трогаются).
  for (const s of activeStrokes()) {
    const pts = s.points
    if (pts.length === 0) continue
    // Непрозрачный прямоугольник штриха не заходит в рамку — мимо.
    let sLeft = Number.POSITIVE_INFINITY
    let sRight = Number.NEGATIVE_INFINITY
    let sTop = Number.POSITIVE_INFINITY
    let sBottom = Number.NEGATIVE_INFINITY
    for (const p of pts) {
      const half = segmentWidth(p, s) / 2
      sLeft = Math.min(sLeft, p.x - half)
      sRight = Math.max(sRight, p.x + half)
      sTop = Math.min(sTop, p.y - half)
      sBottom = Math.max(sBottom, p.y + half)
    }
    if (sRight < left || sLeft > right || sBottom < top || sTop > bottom) continue
    // Одна точка внутри рамки — уже пересечение.
    if (pts.some(p => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom)) {
      hit.push(s.id)
      continue
    }
    // Иначе рёбра штриха могут пройти рамку насквозь.
    const corners = [
      [left, top], [right, top], [right, bottom], [left, bottom],
    ] as const
    let crosses = false
    for (let k = 1; k < pts.length && !crosses; k++) {
      const a = pts[k - 1]!
      const b = pts[k]!
      for (const [cx, cy] of corners) {
        if (distToSegment(cx, cy, a.x, a.y, b.x, b.y) <= s.size / 2 + HIT_SLOP) {
          crosses = true
          break
        }
      }
    }
    if (crosses) hit.push(s.id)
  }
  return hit
}

// Сдвиг выделенных штрихов по вертикали и горизонтали, px.
function moveSelectedStrokes(dx: number, dy: number) {
  if (dx === 0 && dy === 0) return
  for (const s of activeStrokes()) {
    if (!selectedIds.value.has(s.id)) continue
    for (const p of s.points) {
      p.x += dx
      p.y += dy
    }
  }
}

// ==================== Линия «Зона ответа» ====================
// Горизонтальная полоса на answerSize px от верхнего края доски. Тянется
// указателем вверх-вниз (координата clientY, как у ручки ресайза высоты).
// Вниз — полоса опускается, а нижний край доски едет вместе с ней (доска
// растягивается). Вверх — доска не меняется, полоса просто поднимается к верху.
const answerDragging = ref(false)
// Коррекция отображения полосы на время жеста: полосу можно поднять выше
// верхнего края доски, а в модель пишется честное расстояние (не меньше 0).
// На отпускании коррекция сбрасывается, и полоса встаёт по answerSize.
const answerDragOffset = ref(0)
let answerStartY = 0
let answerStartSize = 0
// Высота доски на старте жеста (px).
let answerStartHeight = 0

function startAnswerDrag(e: PointerEvent) {
  // Комментатор «Зону ответа» не двигает: она принадлежит владельцу доски.
  if (isReadonly.value || isCommentator.value) return
  if (e.button !== 0) return
  e.preventDefault()
  e.stopPropagation() // не начинать штрих на холсте

  answerDragging.value = true
  answerDragOffset.value = 0
  answerStartY = e.clientY
  answerStartSize = answerSize.value
  answerStartHeight = Math.max(MIN_HEIGHT.value, appliedHeight() || currentHeight())
  // Решение/ответ считаем один раз, по линии там, где она стоит до сдвига.
  captureAnswerZones(answerSize.value)
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  document.body.style.cursor = 'ns-resize'
  document.body.style.userSelect = 'none'
}

function onAnswerDragMove(e: PointerEvent) {
  if (!answerDragging.value) return
  // Смещение указателя по экрану (delta > 0 — вниз).
  const delta = e.clientY - answerStartY
  const el = containerRef.value
  // Полоса идёт под курсором: при тяге вниз от верхнего края, при тяге вверх — к верху.
  const raw = answerStartSize + delta
  answerSize.value = Math.max(ANSWER_SIZE_MIN, Math.round(raw))
  // Низ доски едет за курсором только вниз (доска не уменьшается).
  if (el && delta > 0) {
    const height = Math.max(MIN_HEIGHT.value, Math.round(answerStartHeight + delta))
    if (height !== currentHeight()) {
      el.style.height = `${height}px`
      emit('resizeMove', height)
    }
  } else if (el && delta <= 0) {
    // Полосу поднимают — доска возвращается к состоянию из вёрстки.
    el.style.height = ''
  }
  // Ответ едет вниз ровно за полосой: место под ним появится само, потому
  // что при тяге вниз доска уже выросла. Вверх ответ не возвращаем.
  const shift = Math.max(0, Math.round(delta))
  if (shift !== movedAnswerDy) {
    moveAnswerStrokes(shift - movedAnswerDy)
    movedAnswerDy = shift
    redrawAll()
  }
  // Выше верхнего края жестом показываем полосу под курсором, в модель пишется 0.
  answerDragOffset.value = raw < 0 ? Math.round(raw) : 0
  // Как и рисование: пока полосу тянут, ИИ-инференс на паузе.
  setInteraction(true)
}

function stopAnswerDrag(e?: PointerEvent) {
  if (!answerDragging.value) return
  answerDragging.value = false
  answerDragOffset.value = 0
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  if (e) {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
    } catch { /* ignore */ }
  }
  setInteraction(false)
  const height = currentHeight()
  // Позиция полосы и/или высота доски изменились — просим сохранить ответ.
  if (answerSize.value !== answerStartSize || height > 0) {
    // 'resize' раньше 'answerSizeChange': подписчик к сохранению уже знает новую высоту.
    if (height > 0) emit('resize', height)
    emit('answerSizeChange', answerSize.value)
  }
  // Полосу отпустили — это жест пользователя: тихое сохранение ответов
  // (подписчик 'strokeComplete', как после штриха).
  if (answerSize.value !== answerStartSize) emit('strokeComplete', serializeStrokes())
}

// ==================== «Поля тетради» (розовая полоса справа) ====================
// Вертикальная полоса на marginSize px от правого края. Тянется влево-вправо
// указателем (clientX). Со штрихами и «Зоной ответа» не связана.
const marginDragging = ref(false)

// Отступ от правого края из координаты указателя: влево — больше.
function marginFromX(clientX: number): number {
  const rect = containerRef.value?.getBoundingClientRect()
  if (!rect) return marginSize.value
  return clampMargin(rect.right - clientX)
}

function startMarginDrag(e: PointerEvent) {
  // Комментатор «поля» не двигает: их положение задаёт владелец доски.
  if (isReadonly.value || isCommentator.value) return
  if (e.button !== 0) return
  e.preventDefault()
  e.stopPropagation() // не начинать штрих на холсте

  marginDragging.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  document.body.style.cursor = 'ew-resize'
  document.body.style.userSelect = 'none'
}

function onMarginDragMove(e: PointerEvent) {
  if (!marginDragging.value) return
  // Тянем по абсолютной координате, а не по дельте: граница доли ширины
  // считается от правого края, и упор должен быть виден сразу.
  marginSize.value = marginFromX(e.clientX)
  setInteraction(true)
}

function stopMarginDrag(e?: PointerEvent) {
  if (!marginDragging.value) return
  marginDragging.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  if (e) {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
    } catch { /* ignore */ }
  }
  setInteraction(false)
  emit('marginSizeChange', marginSize.value)
  // Полосу отпустили — это жест пользователя: тихое сохранение ответов
  // (подписчик 'strokeComplete', как после штриха).
  emit('strokeComplete', serializeStrokes())
}

// Сужение доски (ресайз контейнера, поворот экрана) может сделать текущий
// отступ недопустимым — подтягиваем его к новой границе.
watch(containerWidth, () => {
  if (!props.marginLine) return
  const clamped = clampMargin(marginSize.value)
  if (clamped !== marginSize.value) marginSize.value = clamped
})

// ==================== Публичный API ====================
defineExpose({
  /**
   * Штрихи доски в JSON (InkML-совместимая схема, см. ~/types/ink).
   * `getStrokes()` — документ целиком, `getStrokes(true)` — только массив штрихов.
   */
  getStrokes: (asArray = false): InkDocument | InkStroke[] => {
    const doc = serializeStrokes()
    return asArray ? doc.strokes : doc
  },
  /** Загрузить штрихи (JSON-документ или массив) — заменяет текущее содержимое. */
  loadStrokes: (input: InkDocument | InkStroke[]) => {
    strokes.length = 0
    for (const ink of extractInkStrokes(input)) {
      strokes.push(deserializeStroke(ink, effectiveSettings.value))
    }
    // У документа ответа может быть слой commentator_strokes — подтягиваем и его.
    const doc = Array.isArray(input) ? null : input
    // Запоминаем высоту доски владельца: она задаёт «пол» комментатора и
    // стартовую высоту доски (пропсы strokes в test.vue не передаются).
    loadedOwnerHeight = documentHeightOf(doc ?? undefined)
    if (doc && Array.isArray(doc.commentator_strokes)) {
      replaceCommentatorLayer(doc.commentator_strokes)
    }
    lastAppliedStrokeIds = strokes.map(s => s.id)
    redoStack.length = 0
    pendingRedoId = null
    currentStroke = null
    lastInk = null
    paintedIdx = 0
    stabilizerState = null
    redrawAll()
    syncCounters()
    emit('stroke-end', [...strokes])
    // Загруженный документ задаёт высоту доски (в т.ч. при «тихой» загрузке
    // из реестра, когда пропсы не менялись и watch не сработает). Высота из
    // документа (loadedOwnerHeight) применяется сразу и ещё раз на nextTick —
    // к этому моменту контейнер уже отрисован.
    applyDocumentHeight()
    ensureStrokesFit()
    nextTick(() => {
      applyDocumentHeight()
      ensureStrokesFit()
    })
  },
  /** Штрихи комментатора (commentator_strokes) в JSON-документе. */
  getCommentatorStrokes: (asArray = false): InkDocument | InkStroke[] => {
    const doc = serializeCommentator()
    return asArray ? doc.strokes : doc
  },
  /** Загрузить слой штрихов комментатора — не трогает owner-слой (strokes). */
  loadCommentatorStrokes: (input: InkDocument | InkStroke[]) => replaceCommentatorLayer(input),
  /** Идёт рисование (есть незавершённый штрих) — тихие обновления его не сбрасывают. */
  isDrawing: () => drawing || currentStroke !== null,
  clearCommentator: () => replaceCommentatorLayer([]),
  /** Подписка на изменение слоя комментатора (рисование, undo/redo). Возвращает отписку. */
  onCommentatorChange: (cb: () => void): (() => void) => {
    commentatorListeners.add(cb)
    return () => { commentatorListeners.delete(cb) }
  },
  clear: () => {
    strokes.length = 0
    redoStack.length = 0
    pendingRedoId = null
    currentStroke = null
    lastInk = null
    paintedIdx = 0
    stabilizerState = null
    redrawAll()
    syncCounters()
    emit('stroke-end', [])
  },
  // В режиме только чтения история не меняется: доска отражает чужую работу.
  undo: () => (isReadonly.value ? false : doUndo()),
  redo: () => (isReadonly.value ? false : doRedo()),
  toDataURL: () => canvasRef.value?.toDataURL() ?? '',
  getImage,
  /** Текущая отрисованная высота доски (CSS px, 0 — если ещё не смонтирована). */
  getHeight: currentHeight,
  /** Текущая отрисованная ширина доски (CSS px, 0 — если ещё не смонтирована). */
  getWidth: currentWidth,
  /** Задать высоту доске прозрачно для подписчиков: без эмита 'resize'. */
  setHeight,
  /** Позиция линии «Зона ответа» (px от верхнего края доски). */
  getAnswerSize: () => answerSize.value,
  /** Выставить позицию линии «Зона ответа» (из сохранённого прохождения). */
  setAnswerSize: (size: number) => {
    const n = Number(size)
    if (!Number.isFinite(n)) return
    answerSize.value = Math.max(ANSWER_SIZE_MIN, Math.round(n))
  },
  /** Отступ «полей тетради» от правого края доски, px. */
  getMarginSize: () => marginSize.value,
  /** Выставить отступ «полей тетради» (с зажимом в допустимые границы). */
  setMarginSize: (size: number) => {
    const n = Number(size)
    if (!Number.isFinite(n)) return
    marginSize.value = clampMargin(n)
  },
})
</script>

<template>
  <div
    ref="containerRef"
    class="relative w-full h-full overflow-hidden select-none bg-default"
    :class="{ 'wb-resizing': resizing, 'wb-answer-dragging': answerDragging, 'wb-readonly': isReadonly }"
    style="touch-action: none; -webkit-user-select: none; -webkit-touch-callout: none;"
  >
    <div class="absolute inset-0 pointer-events-none transition-opacity duration-200" :style="bgStyle"></div>

    <canvas
      ref="canvasRef"
      class="absolute inset-0 w-full h-full"
      style="touch-action: none;"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerCancel"
      @pointerleave="onPointerLeave"
      @pointerenter="onPointerEnter"
      @dblclick="onCanvasDblClick"
    ></canvas>

    <!-- Undo / redo -->
    <div
      v-if="!isReadonly"
      class="wb-toolbar absolute top-2 left-2 z-50 flex items-center gap-1.5 rounded-lg border border-default bg-default/90 p-1 shadow-sm backdrop-blur-sm"
      @pointerdown.stop
    >
      <button
        type="button"
        class="p-1.5 rounded-md transition-colors disabled:opacity-40 disabled:cursor-default"
        :class="strokeCount > 0 ? 'text-muted hover:bg-elevated' : 'text-muted'"
        :disabled="strokeCount === 0"
        title="Отменить последний штрих"
        @click="doUndo"
      >
        <UIcon name="i-lucide-undo" class="size-4" />
      </button>
      <button
        type="button"
        class="p-1.5 rounded-md transition-colors disabled:opacity-40 disabled:cursor-default"
        :class="redoCount > 0 ? 'text-muted hover:bg-elevated' : 'text-muted'"
        :disabled="redoCount === 0"
        title="Вернуть штрих"
        @click="doRedo"
      >
        <UIcon name="i-lucide-redo" class="size-4" />
      </button>
    </div>

    <!-- Тулбар -->
    <div
      v-if="!hideToolbar && !isReadonly"
      class="wb-toolbar absolute top-2 right-2 z-50 flex items-center gap-1.5 rounded-lg border border-default bg-default/90 p-1 shadow-sm backdrop-blur-sm"
      @pointerdown.stop
    >
      <button
        type="button"
        class="p-1.5 rounded-md transition-colors"
        :class="currentMode === 'pen' && !moveMode ? 'bg-primary text-white' : 'text-muted hover:bg-elevated'"
        title="Перо"
        @click="currentMode = 'pen'; leaveMoveMode()"
      >
        <UIcon name="i-lucide-pencil" class="size-4" />
      </button>
      <!-- Перемещение: между пером и ластиком. -->
      <button
        type="button"
        class="p-1.5 rounded-md transition-colors"
        :class="moveMode ? 'bg-primary text-white' : 'text-muted hover:bg-elevated'"
        :title="moveMode ? 'Выйти из режима перемещения' : 'Перемещение штрихов'"
        @click="toggleMoveMode"
      >
        <UIcon name="i-lucide-mouse-pointer-2" class="size-4" />
      </button>
      <button
        type="button"
        class="p-1.5 rounded-md transition-colors"
        :class="currentMode === 'eraser' && !moveMode ? 'bg-primary text-white' : 'text-muted hover:bg-elevated'"
        title="Ластик"
        @click="currentMode = 'eraser'; leaveMoveMode()"
      >
        <UIcon name="i-lucide-eraser" class="size-4" />
      </button>
    </div>

    <!-- Курсор ластика -->
    <div
      v-if="showEraserCursor"
      class="absolute pointer-events-none transform -translate-x-1/2 -translate-y-1/2 z-40 flex items-center justify-center mix-blend-difference"
      :style="{ width: `${currentEraserSize}px`, height: `${currentEraserSize}px`, left: `${cursorPos.x}px`, top: `${cursorPos.y}px` }"
    >
      <div class="absolute inset-0 rounded-full border-2 border-white bg-white/20"></div>
      <svg xmlns="http://www.w3.org/2000/svg" class="relative z-10 text-white" :style="{ width: `${Math.max(12, currentEraserSize * 0.5)}px`, height: `${Math.max(12, currentEraserSize * 0.5)}px` }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"></path>
        <path d="M22 21H7"></path>
        <path d="m5 11 9 9"></path>
      </svg>
    </div>

    <!-- Поля тетради: розовая полоса справа, тянется влево-вправо.
         Лежит НАД зоной ответа и курсором ластика: внизу доски они иначе
         перекрывают полосу и та пропадает из вида. -->
    <div
      v-show="marginLine"
      class="wb-margin-line"
      :class="{ 'is-active': marginDragging, 'is-locked': isCommentator || isReadonly }"
      :style="{ right: `${marginSize}px` }"
      title="Потяните, чтобы изменить поля"
      @pointerdown="startMarginDrag"
      @pointermove="onMarginDragMove"
      @pointerup="stopMarginDrag"
      @pointercancel="stopMarginDrag"
      @lostpointercapture="stopMarginDrag"
    >
      <div class="wb-margin-bar"></div>
    </div>

    <!-- Линия «Зона ответа»: тянется вверх-вниз, надпись двигается вместе с ней -->
    <div
      v-if="answerZone"
      class="wb-answer-zone"
      :class="{ 'is-active': answerDragging, 'is-locked': isCommentator || isReadonly }"
      :style="{ top: `${answerSize + answerDragOffset}px` }"
      title="Потяните, чтобы изменить зону ответа"
      @pointerdown="startAnswerDrag"
      @pointermove="onAnswerDragMove"
      @pointerup="stopAnswerDrag"
      @pointercancel="stopAnswerDrag"
      @lostpointercapture="stopAnswerDrag"
    >
      <div class="wb-answer-line"></div>
      <span class="wb-answer-label">Зона ответа</span>
    </div>

    <!-- Ручка изменения высоты (тянем за нижнюю границу) -->
    <div
      v-if="resizable && !isReadonly"
      class="wb-resize-handle"
      title="Потяните, чтобы изменить высоту"
      @pointerdown="startResize"
      @pointermove="onResizeMove"
      @pointerup="stopResize"
      @pointercancel="stopResize"
      @lostpointercapture="stopResize"
    >
      <div class="wb-resize-grip" :class="{ 'is-active': resizing }"></div>
    </div>
  </div>
</template>

<style scoped>
canvas {
  cursor: crosshair;
}

/* Только чтение: холст без курсора-пера, ввод отключён. */
.wb-readonly canvas {
  cursor: default;
}

.wb-resize-handle {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 12px;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: ns-resize;
  touch-action: none;
}

.wb-resize-grip {
  width: 48px;
  height: 4px;
  border-radius: 999px;
  background: var(--ui-border, #d1d5db);
  opacity: 0.6;
  transition: opacity 0.15s, background-color 0.15s;
}

.wb-resize-handle:hover .wb-resize-grip,
.wb-resize-grip.is-active {
  opacity: 1;
  background: var(--ui-primary, #3b82f6);
}

/* Во время перетаскивания кисть на холсте не нужна */
.wb-resizing canvas {
  cursor: ns-resize;
}

/* ==================== Зона ответа ==================== */
/* Полоса-захват: 12px вокруг линии, чтобы её было удобно тянуть. */
.wb-answer-zone {
  position: absolute;
  left: 0;
  right: 0;
  /* Поднята над холстом, чтобы указатель тянул полосу, а не рисовал. */
  z-index: 35;
  height: 12px;
  /* top задаёт Vue: по умолчанию он совпал бы с верхним краем линии,
     поэтому полоса поднята на половину своей высоты. */
  transform: translateY(-50%);
  /* Верхний край доски может совпасть с полосой — верх не обрезаем,
     иначе полоса у него пропадёт. */
  overflow: visible;
  cursor: ns-resize;
  touch-action: none;
}

.wb-answer-line {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 2px;
  margin-top: -1px;
  background: #8b1a1a;
  transition: background-color 0.15s;
}

.wb-answer-zone:hover .wb-answer-line,
.wb-answer-zone.is-active .wb-answer-line {
  background: #b91c1c;
}

.wb-answer-label {
  position: absolute;
  left: 4px;
  top: 100%;
  font-size: 9px;
  line-height: 1;
  color: #8b1a1a;
  white-space: nowrap;
  pointer-events: none;
}

/* Во время перетаскивания полосы кисть на холсте не нужна */
.wb-answer-dragging canvas {
  cursor: ns-resize;
}

/* Комментатор зону ответа не двигает — курсор не обещает перетаскивание. */
.wb-answer-zone.is-locked {
  cursor: default;
}

/* ==================== Поля тетради ==================== */
/* Полоса-захват: 12px вокруг линии, чтобы её было удобно тянуть. */
.wb-margin-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 12px;
  /* Ниже тулбаров (50): они не должны перекрываться полосой. Выше зоны ответа
     (35), курсора ластика (40) и ручки высоты (30). */
  z-index: 45;
  /* right задаёт Vue: полоса поднята на половину ширины, чтобы её середина
     стояла ровно на отступе. */
  transform: translateX(50%);
  cursor: ew-resize;
  touch-action: none;
}

.wb-margin-bar {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  background: #ec4899;
  transition: background-color 0.15s;
}

.wb-margin-line:hover .wb-margin-bar,
.wb-margin-line.is-active .wb-margin-bar {
  background: #db2777;
}

/* Комментатор поля не двигает — курсор не обещает перетаскивание. */
.wb-margin-line.is-locked {
  cursor: default;
}
</style>
