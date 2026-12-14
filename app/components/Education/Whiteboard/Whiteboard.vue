<!-- components/Education/Whiteboard/Whiteboard.vue -->
<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch, nextTick, inject } from 'vue'
import { useProfile } from '~/composables/useProfile'
import { COMMENTATOR_RED } from '~/utils/commentatorColor'
import type { InkDocument, InkPoint, InkStroke } from '~/types/ink'

// Тип настроек
interface InkSettings {
  penSize?: number
  eraserSize?: number
  bg?: 'none' | 'lined' | 'grid' | 'dots'
  bgOpacity?: number
  bgScale?: number
  bgColor?: string
  pressureEnabled?: boolean
  /** @deprecated Легаси-множитель максимального давления: только для миграции в pscale. */
  maxPressureWidth?: number | null
  smoothingEnabled?: boolean
  /** Сглаживание траектории 0..100 (эталон pen.js: pen.smoothing). */
  smoothing?: number | null
  /** Легаси-имя сглаживания из старых профилей (эталон pen.js: smoothing). */
  stabilizer?: number
  /**
   * Прибавка радиуса пятна при полном давлении, px (эталон pen.js: pen.pscale).
   * null/не задано — мигрируется из старых min/max (или 0.6 по умолчанию).
   */
  pscale?: number | null
  /** Принимать только перо: ладонь и мышь не пишут (эталон settings.js: penOnly). */
  penOnly?: boolean
  /** Вытянутость пятна: расстояние между фокусами 2c, px (0 — круг). */
  focal?: number
  /** Угол наклона пятна, градусы (0–180). */
  penAngle?: number
  /** Учитывать наклон пера (tiltX/tiltY): раскрывает пятно и доворачивает угол. */
  tiltEnabled?: boolean
  /** Жёсткость краёв пятна, % (100 — чёткий край, меньше — мягкое гало). */
  hardness?: number
}

// Значения после склейки: smoothing = null означает «не задано» и резолвится
// ниже (из legacy stabilizer); pscale всегда число (мигрируется при склейке).
type ResolvedInkSettings = Required<Omit<InkSettings, 'smoothing' | 'pscale' | 'maxPressureWidth'>> & {
  smoothing: number | null
  /** Всегда число: эталонная кривая R + pressure·pscale. */
  pscale: number
}

// Дефолты совпадают с эталоном там, где это не ломает старые профили:
// сглаживание 30, hardness 100, focal/angle 0, tilt и penOnly выключены.
// Толщина — из penSize (R = penSize/2, у эталона R=1); давление — только
// по эталонной кривой R + pressure·pscale (pscale по умолчанию 0.6).
const INK_DEFAULTS: ResolvedInkSettings = {
  penSize: 3,
  eraserSize: 30,
  bg: 'none',
  bgOpacity: 1,
  bgScale: 1,
  bgColor: '#d1d5db',
  pressureEnabled: true,
  smoothingEnabled: true,
  smoothing: null,
  stabilizer: 0,
  // Эталонный pscale по умолчанию: R + pressure·pscale (см. pen.js).
  pscale: 0.6,
  penOnly: false,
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
  currentPointerType = null
  currentStroke = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
  endGestureShield()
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

const effectiveSettings = computed<ResolvedInkSettings>(() => {
  const source = (props.settings
    ?? (userData.value?.settings?.ink as InkSettings | undefined)
    ?? {}) as Partial<InkSettings>
  const merged = { ...INK_DEFAULTS, ...source } as ResolvedInkSettings
  // Числовые настройки нормализуем по PEN_LIMITS (pen.js): битые/старые
  // значения из профиля не должны давать NaN, отрицательные радиусы или
  // focal > 2R (при малом R верхняя граница подстраивается).
  const num = (v: unknown, fallback: number): number => {
    // null/undefined — «не задано», а не 0 (Number(null) === 0).
    if (v === null || v === undefined) return fallback
    const n = Number(v)
    return Number.isFinite(n) ? n : fallback
  }
  merged.penSize = clampNumber(num(merged.penSize, 3), 0.2, 20)
  merged.eraserSize = clampNumber(num(merged.eraserSize, 30), 1, 200)
  merged.penAngle = clampNumber(num(merged.penAngle, 0), 0, 180)
  merged.hardness = clampNumber(num(merged.hardness, 100), 0, 100)
  merged.focal = clampNumber(num(merged.focal, 0), 0, Math.min(3, merged.penSize))
  // null/undefined — «не задано» (а не 0: Number(null) === 0).
  merged.smoothing = merged.smoothing === null || merged.smoothing === undefined
    ? null
    : clampNumber(num(merged.smoothing, 30), 0, 100)
  // pscale — единственная кривая давления. Старые профили с min/max
  // мигрируем так, чтобы сохранить толщину при полном нажатии:
  // pscale = R·max(0, max−1); база — R. Нулевое давление станет R (было R·min).
  let pscale = merged.pscale === null || merged.pscale === undefined
    ? null
    : num(merged.pscale, 0.6)
  if (pscale === null) {
    const legacyMax = num(source.maxPressureWidth, Number.NaN)
    pscale = Number.isFinite(legacyMax)
      ? (merged.penSize / 2) * Math.max(0, legacyMax - 1)
      : 0.6
  }
  merged.pscale = clampNumber(pscale, 0, 3)
  return merged
})

const currentMode = ref<'pen' | 'eraser'>('pen')
const currentPenSize = computed(() => effectiveSettings.value.penSize)
const currentEraserSize = computed(() => effectiveSettings.value.eraserSize)
const pressureEnabled = computed(() => effectiveSettings.value.pressureEnabled)
const penOnly = computed(() => effectiveSettings.value.penOnly === true)

// Firefox/GeckoView на Android может отдать стилус как touch или mouse;
// нестандартный mozInputSource при этом всё ещё говорит «перо» (2) или
// «ластик» (3). Используем его как fallback, иначе penOnly блокирует перо.
function isPenInput(e: PointerEvent): boolean {
  if (e.pointerType === 'pen') return true
  const source = (e as PointerEvent & { mozInputSource?: number }).mozInputSource
  return source === 2 || source === 3
}
const smoothingStrength = computed(() => resolveSmoothing(effectiveSettings.value))
const penFocal = computed(() => effectiveSettings.value.focal)
const penAngle = computed(() => effectiveSettings.value.penAngle)
const tiltEnabled = computed(() => effectiveSettings.value.tiltEnabled)
const penHardness = computed(() => effectiveSettings.value.hardness)

// ==================== Резолверы настроек письма (эталон pen.js) ====================
function clampNumber(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/**
 * Сглаживание траектории 0..100 по эталону capture.js.
 * Приоритет: явное smoothing → легаси stabilizer → эталонные 30.
 * Выключенный тумблер smoothingEnabled всегда даёт 0 (сырые координаты).
 */
function resolveSmoothing(s: ResolvedInkSettings): number {
  if (!s.smoothingEnabled) return 0
  if (s.smoothing !== null && Number.isFinite(s.smoothing)) return clampNumber(s.smoothing, 0, 100)
  const legacy = Number(s.stabilizer)
  return Number.isFinite(legacy) && legacy > 0 ? clampNumber(legacy, 0, 100) : 30
}

/**
 * Кривая давления по эталону pen.js: радиус = R + pressure * pscale.
 * Другой модели больше нет: старые min/max мигрируются в pscale в
 * effectiveSettings (см. выше).
 */
function resolvePenCurve(s: ResolvedInkSettings, radius: number): { radiusBase: number, pscale: number } {
  return { radiusBase: Math.max(0.1, radius), pscale: clampNumber(s.pscale, 0, 3) }
}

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
  if (changed) {
    bumpInkRevision()
    redrawAll()
  }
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
  /**
   * Время события, мс от time origin (эталон capture.js: p.t). Сохраняется,
   * чтобы восстанавливать скорость и паузы письма.
   */
  t?: number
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
  usePressure: boolean
  /** Базовая полуось пятна при нулевом давлении (эталон pen.R), px. */
  radiusBase: number
  /** Добавка полуоси при полном давлении (эталон pen.pscale), px. */
  pscale: number
  /** Сглаживание ввода этого штриха, 0..100 (эталон pen.smoothing). */
  smoothing: number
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
  return list.map((s) => {
    // Время пишем относительно начала штриха: абсолютный performance.now()
    // между сессиями не сравним, а dt (скорость и паузы письма) сохраняется.
    // Старые документы без t остаются валидными — поля необязательные.
    const firstT = s.points.find(p => Number.isFinite(p.t))?.t
    const points: InkPoint[] = s.points
      .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p) => {
        const point: InkPoint = {
          x: round2(p.x),
          y: round2(p.y),
          // NaN в JSON превратился бы в null — страхуемся на выходе тоже.
          pressure: round3(Number.isFinite(p.pressure) ? clampNumber(p.pressure, 0, 1) : 0.5),
        }
        if (firstT !== undefined && p.t !== undefined && Number.isFinite(p.t)) {
          point.t = Math.max(0, Math.round(p.t - firstT))
        }
        // Наклон не пишем нулевым — не раздуваем JSON вертикального пера.
        if (Number.isFinite(p.tiltX) && p.tiltX) point.tiltX = round1(p.tiltX)
        if (Number.isFinite(p.tiltY) && p.tiltY) point.tiltY = round1(p.tiltY)
        return point
      })
    return {
      id: s.id,
      startedAt: s.startedAt,
      color: s.color,
      size: s.size,
      eraser: s.eraser,
      points,
    }
  })
}

// ==================== Кэш сериализации ====================
// Сериализация точек — самая дорогая часть save. Кэшируем список штрихов до
// следующего изменения состава/точек/цвета; неизменённые доски отдают готовый
// список, а не пересобирают все точки. Ревизия инкрементируется в местах
// мутаций (см. bumpInkRevision).
let inkRevision = 0

// Вызывать при любом изменении owner/commentator слоя: add/remove,
// move/erase, undo/redo, смена цвета, load/sync. Иначе кэш отдаст старый JSON.
function bumpInkRevision() {
  inkRevision += 1
}

// Кэшируем именно список точек: answer_size/высота меняются часто и не должны
// заставлять пересобирать все точки доски. Ревизия — только для состава/точек.
// count/lastId — дешёвая страховка от пропущенного bumpInkRevision:
// add/remove меняют длину, а перестановка — последний id.
type SerializedListCache = { revision: number, count: number, lastId: string, list: InkStroke[] }

let ownerListCache: SerializedListCache | null = null
let commentatorListCache: SerializedListCache | null = null

function isListCacheValid(cache: SerializedListCache | null, list: Stroke[]): cache is SerializedListCache {
  return !!cache
    && cache.revision === inkRevision
    && cache.count === list.length
    && cache.lastId === (list[list.length - 1]?.id ?? '')
}

function serializeStrokes(): InkDocument {
  if (!isListCacheValid(ownerListCache, strokes)) {
    ownerListCache = {
      revision: inkRevision,
      count: strokes.length,
      lastId: strokes[strokes.length - 1]?.id ?? '',
      list: serializeList(strokes),
    }
  }
  return {
    version: 1,
    ...(props.answerZone ? { answer_size: answerSize.value } : {}),
    strokes: ownerListCache.list,
  }
}

// Документ слоя комментатора: штрихи комментатора и реальные размеры доски
// на момент сохранения (их же ставим комментатору как «пол» высоты).
// Высота/ширина добавляются на каждом вызове, список штрихов — из кэша.
function serializeCommentator(): InkDocument {
  if (!isListCacheValid(commentatorListCache, commentatorLayer)) {
    commentatorListCache = {
      revision: inkRevision,
      count: commentatorLayer.length,
      lastId: commentatorLayer[commentatorLayer.length - 1]?.id ?? '',
      list: serializeList(commentatorLayer),
    }
  }
  const height = currentHeight()
  const width = currentWidth()
  const doc: InkDocument = { version: 1, strokes: commentatorListCache.list }
  if (height > 0) doc.whiteboard_height = height
  if (width > 0) doc.whiteboard_width = width
  return doc
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000
}

function deserializeStroke(input: InkStroke, settings: ResolvedInkSettings): Stroke {
  const rawPoints = input.points ?? []
  const points: StrokePoint[] = []
  for (const p of rawPoints) {
    // Битые точки (null/NaN из чужого JSON) не должны попадать в модель.
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) continue
    points.push({
      x: p.x,
      y: p.y,
      pressure: Number.isFinite(p.pressure) ? clampNumber(p.pressure, 0, 1) : 0.5,
      t: Number.isFinite(p.t) ? p.t : undefined,
      // Наклон теперь хранится (эталон): старые документы дают 0 — вертикальное перо.
      tiltX: Number.isFinite(p.tiltX) ? p.tiltX! : 0,
      tiltY: Number.isFinite(p.tiltY) ? p.tiltY! : 0,
    })
  }

  const size = input.size > 0 ? input.size : settings.penSize
  return {
    id: input.id || newStrokeId(),
    startedAt: input.startedAt || new Date().toISOString(),
    points,
    color: input.color ?? strokeColor.value,
    size,
    eraser: Boolean(input.eraser),
    usePressure: settings.pressureEnabled,
    ...resolvePenCurve(settings, size / 2),
    // Сглаживание — только для живого ввода: точки уже сохранены.
    smoothing: 0,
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
// Тип активного указателя: нужен, чтобы отличить ладонь (touch) от пера.
let currentPointerType: string | null = null
// Время старта текущего жеста: защита от запоздавшего pointerup предыдущего
// штриха (iPad/Safari), который иначе завершил бы уже новый штрих.
let currentGestureStartStamp = 0
let currentIsErasing = false
let stabilizerState: { x: number; y: number } | null = null
// Последний обработанный сырой сэмпл: pointerrawupdate и pointermove могут
// принести одно и то же событие. Без дедупликации EMA применилась бы дважды
// и добавила лишнюю точку.
let lastSampleStamp = 0
let lastSampleX = 0
let lastSampleY = 0
let lastEraseStamp = 0
let lastEraseX = 0
let lastEraseY = 0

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

// Базовая полуось пятна (R): эталон pen.js — R_base + pressure·pscale.
// Давление учитывается для любого указателя (эталон): мышь/touch дают 0.5,
// поэтому после перезагрузки штрих выглядит так же, как при рисовании.
function baseRadius(stroke: Stroke, pt: StrokePoint): number {
  if (stroke.eraser) return Math.max(0.1, stroke.size / 2)
  // Без давления толщина — полная (эталонное R), а не нижняя граница кривой.
  if (!stroke.usePressure) return Math.max(0.1, stroke.size / 2)
  const R = stroke.radiusBase + clampNumber(pt.pressure ?? 0.5, 0, 1) * stroke.pscale
  return Math.max(0.1, R)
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

// Мягкое гало. В эталонном pen.js оно рисовалось прозрачной заливкой с
// shadowBlur, но canvas-тень строится по альфе источника: у полностью
// прозрачной заливки (alpha=0) тени нет, поэтому «жёсткость» визуально почти
// не работала (менялся только размер ядра). Здесь — кэшированный спрайт с
// радиальным градиентом: настоящий мягкий край и дешевле shadowBlur на каждом
// штампе. Ключ кэша — цвет + жёсткость, их немного.
const HALO_SPRITE_SIZE = 128
const haloSpriteCache = new Map<string, HTMLCanvasElement>()

function haloSoftness(hardness: number): number {
  return clampNumber((100 - hardness) / 100, 0, 1)
}

function getHaloSprite(color: string, hardness: number): HTMLCanvasElement | null {
  const soft = haloSoftness(hardness)
  if (soft <= 0 || typeof document === 'undefined') return null
  const key = `${color}|${Math.round(hardness)}`
  const cached = haloSpriteCache.get(key)
  if (cached) return cached

  const size = HALO_SPRITE_SIZE
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const g = canvas.getContext('2d')
  if (!g) return null

  const r = size / 2
  const grad = g.createRadialGradient(r, r, 0, r, r, r)
  // До (1 − soft) — плотная часть, дальше плавное затухание к краю.
  const inner = Math.max(0, 1 - soft)
  grad.addColorStop(0, hexToRgba(color, 1))
  grad.addColorStop(inner, hexToRgba(color, 1))
  grad.addColorStop(1, hexToRgba(color, 0))
  g.fillStyle = grad
  g.beginPath()
  g.arc(r, r, r, 0, Math.PI * 2)
  g.fill()

  if (haloSpriteCache.size > 32) {
    const first = haloSpriteCache.keys().next().value
    if (first !== undefined) haloSpriteCache.delete(first)
  }
  haloSpriteCache.set(key, canvas)
  return canvas
}

// Один штамп-эллипс: ядро (чёткий край) + мягкое гало при низкой жёсткости.
function stampEllipse(stroke: Stroke, s: InkStamp) {
  if (!ctx) return
  const rx = Math.max(s.rx, 0.1)
  const ry = Math.max(s.ry, 0.1)
  ctx.save()
  ctx.translate(s.x, s.y)
  ctx.rotate(s.rot)
  if (!stroke.eraser) {
    const halo = getHaloSprite(stroke.color, stroke.hardness)
    if (halo) {
      ctx.globalAlpha = 1
      ctx.drawImage(halo, -rx, -ry, rx * 2, ry * 2)
    }
  }
  // Ядро: при hardness=100 заполняет весь эллипс, при малой — только центр.
  const core = 0.35 + 0.65 * (stroke.hardness / 100)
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

// ==================== Сглаживание траектории (EMA, эталон capture.js) ====================
// Фильтр применяется к СОХРАНЁННЫМ точкам: и на холсте, и при перерисовке,
// и в будущем распознавании — ровно то, что видно. k = 1 − (sm/100)·0.95:
// 0 — сырые координаты, 100 — максимальная инерция (коэффициент 0.05).
// MAX_SMOOTH_LAG ограничивает отставание в пикселях: при 60 Гц EMA на быстром
// движении может отставать на 3–4 px («кисель»), на 120–240 Гц — меньше 1 px.
// Потолок оставляет iPad без изменений, но убирает резиновый хвост на Android.
const MAX_SMOOTH_LAG = 2.5

function applyStabilizer(raw: StrokePoint, strength: number): StrokePoint {
  const sm = clampNumber(strength, 0, 100)
  if (sm <= 0) return raw
  const k = 1 - (sm / 100) * 0.95
  if (!stabilizerState) {
    stabilizerState = { x: raw.x, y: raw.y }
    return raw
  }
  stabilizerState.x += (raw.x - stabilizerState.x) * k
  stabilizerState.y += (raw.y - stabilizerState.y) * k

  // Ограничение отставания: двигаем сглаженную точку к сырой, пока расстояние
  // больше потолка. Фильтр остаётся, но перестаёт «резинить» на низкой частоте.
  const lagX = raw.x - stabilizerState.x
  const lagY = raw.y - stabilizerState.y
  const lag = Math.hypot(lagX, lagY)
  if (lag > MAX_SMOOTH_LAG) {
    const pull = (lag - MAX_SMOOTH_LAG) / lag
    stabilizerState.x += lagX * pull
    stabilizerState.y += lagY * pull
  }

  // t и наклон берём из события — их фильтр не трогает.
  return { ...raw, x: stabilizerState.x, y: stabilizerState.y }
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
// stroke — только что завершённый штрих: в горячем пути (pointerup) проверяем
// лишь его bbox, а не все точки доски (иначе O(N) на каждый штрих). Полный
// пересчёт слоя — только для редких операций (undo/redo/перемещение).
function growHeightIfNeeded(stroke?: Stroke) {
  const el = containerRef.value
  if (!el) return
  const height = currentHeight()
  if (height <= 0) return
  const bottom = stroke ? layerBottom([stroke]) : layerBottom(activeStrokes())
  if (height - bottom > AUTO_GROW_GAP) return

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
  const saved = { color: s.color, size: s.size, radiusBase: s.radiusBase, pscale: s.pscale }
  // Толщину ведёт size, но радиус пятна теперь хранится отдельно — масштабируем
  // обе величины, иначе обводка была бы уже самого штриха.
  const k = (s.size + SELECT_EXTRA) / Math.max(0.1, s.size)
  s.color = SELECT_COLOR
  s.size += SELECT_EXTRA
  s.radiusBase *= k
  s.pscale *= k
  redrawStroke(s)
  s.color = saved.color
  s.size = saved.size
  s.radiusBase = saved.radiusBase
  s.pscale = saved.pscale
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

// ==================== Отложенная нотификация (сохранение) ====================
// Сериализация всей доски — O(всех точек). Раньше она выполнялась прямо в
// pointerup на каждый штрих и блокировала main thread: на планшете/слабых
// устройствах задерживались первые точки следующего штриха. Теперь штрих
// сразу попадает в модель и в 'stroke-end' (лёгкое событие), а тяжёлые
// 'strokeComplete' (и слой комментатора) уходят после паузы. Данные не
// теряются: перед уходом со страницы/размонтированием есть flush.
const STROKE_NOTIFY_DELAY = 500
let strokeNotifyTimer: ReturnType<typeof setTimeout> | null = null
let strokeNotifyPending = false

function emitStrokeNotifyNow() {
  strokeNotifyPending = false
  emit('strokeComplete', serializeStrokes())
  // В режиме комментатора слой commentator_strokes меняется только вместе со
  // штрихами комментатора — отдаём его отдельным событием (и в модель).
  if (isCommentator.value) emitCommentatorStrokes()
}

function scheduleStrokeNotify() {
  strokeNotifyPending = true
  if (strokeNotifyTimer) clearTimeout(strokeNotifyTimer)
  strokeNotifyTimer = setTimeout(() => {
    strokeNotifyTimer = null
    if (!strokeNotifyPending) return
    emitStrokeNotifyNow()
  }, STROKE_NOTIFY_DELAY)
}

// Старт нового штриха пера: не даём отложенной сериализации попасть в
// середину письма. pending не сбрасываем — событие уйдёт после pointerup.
function cancelStrokeNotify() {
  if (!strokeNotifyTimer) return
  clearTimeout(strokeNotifyTimer)
  strokeNotifyTimer = null
}

function flushStrokeNotify() {
  if (strokeNotifyTimer) {
    clearTimeout(strokeNotifyTimer)
    strokeNotifyTimer = null
  }
  if (!strokeNotifyPending) return
  emitStrokeNotifyNow()
}

// ==================== Защита жеста на iPad/планшете ====================
// На iPad долгое нажатие/рисование может уйти в нативное выделение текста,
// callout или контекстное меню (Apple Pencil/Scribble). Локального
// touch-action:none на canvas недостаточно: страница и накладки остаются
// выделяемыми. Пока идёт штрих, глушим выделение и меню на всём документе,
// а на корне доски — всегда.
let gestureShield = false

function preventGestureDefault(e: Event) {
  e.preventDefault()
}

function beginGestureShield() {
  if (gestureShield) return
  gestureShield = true
  document.body.style.setProperty('user-select', 'none')
  document.body.style.setProperty('-webkit-user-select', 'none')
  document.body.style.setProperty('-webkit-touch-callout', 'none')
  document.addEventListener('contextmenu', preventGestureDefault, true)
  document.addEventListener('selectstart', preventGestureDefault, true)
  document.addEventListener('dragstart', preventGestureDefault, true)
  document.addEventListener('touchmove', preventGestureDefault, { passive: false })
}

function endGestureShield() {
  if (!gestureShield) return
  gestureShield = false
  document.body.style.removeProperty('user-select')
  document.body.style.removeProperty('-webkit-user-select')
  document.body.style.removeProperty('-webkit-touch-callout')
  document.removeEventListener('contextmenu', preventGestureDefault, true)
  document.removeEventListener('selectstart', preventGestureDefault, true)
  document.removeEventListener('dragstart', preventGestureDefault, true)
  document.removeEventListener('touchmove', preventGestureDefault)
}

// Уход со страницы/в фон: успеваем отдать документ подписчику (тихое
// сохранение стартует до выгрузки; IndexedDB обычно успевает записать).
function onVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    flushStrokeNotify()
    if (!drawing) endGestureShield()
  }
}

function emitStrokeUpdate() {
  bumpInkRevision()
  syncCounters()
  // Лёгкое событие — сразу: подписчики (undo/redo-кнопки, OCR-превью) видят
  // новый штрих без ожидания сериализации. Отдаём живой массив слоя (readonly
  // по договорённости), а не копию всех штрихов на каждый штрих.
  emit('stroke-end', activeStrokes())
  scheduleStrokeNotify()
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
  // desynchronized — низколатентный canvas в Chromium/Android; Safari
  // опцию игнорирует, iPad не меняется.
  ctx = canvasRef.value.getContext('2d', { alpha: true, desynchronized: true })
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

// rect можно передать заранее: на pointermove мы берём его один раз на кадр
// и используем для всех coalesced-сэмплов, а не читаем layout на каждый.
function getCoordinates(e: PointerEvent, rect?: DOMRect) {
  const r = rect ?? canvasRef.value?.getBoundingClientRect()
  if (!r) return { x: 0, y: 0 }
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

function getPointerEvents(e: PointerEvent): PointerEvent[] {
  const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null
  return coalesced && coalesced.length > 0 ? coalesced : [e]
}

// null — событие с невалидными координатами. Chromium на Android подмешивает
// в getCoalescedEvents() события с NaN: без фильтра NaN размазывается
// сглаживанием по всему штриху и уходит в JSON как null (эталон capture.js).
function pointerToPoint(e: PointerEvent, rect?: DOMRect): StrokePoint | null {
  const { x, y } = getCoordinates(e, rect)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  // timeStamp — время самого события (DOMHighResTimeStamp); сохраняем его
  // в точку для последующего анализа скорости/пауз.
  const stamp = Number(e.timeStamp)
  const pressure = Number(e.pressure)
  return {
    x,
    y,
    // Для мыши/touch pressure обычно 0 или 0.5 — подставляем середину диапазона.
    pressure: Number.isFinite(pressure) && pressure > 0 ? pressure : 0.5,
    t: Number.isFinite(stamp) && stamp > 0 ? stamp : performance.now(),
    tiltX: Number.isFinite(Number(e.tiltX)) ? Number(e.tiltX) : 0,
    tiltY: Number.isFinite(Number(e.tiltY)) ? Number(e.tiltY) : 0,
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

  const { x, y } = getCoordinates(e)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
  setInteraction(true)
  const target = strokeAtPoint(x, y)

  // По пустому месту — начинаем новую рамку: прежнее выделение ей и заменится.
  if (!target) {
    selectedIds.value = new Set()
    redrawAll()
    moveGesture = { kind: 'marquee', pointerId: e.pointerId, startX: x, startY: y }
    marquee.value = { left: x, top: y, width: 0, height: 0 }
    try {
      canvasRef.value.setPointerCapture(e.pointerId)
    } catch { /* ignore */ }
    return
  }

  // По штриху — хватаем его. Если штрих не в выделении, выделение идёт только он,
  // иначе тащим всю группу.
  if (!selectedIds.value.has(target.id)) {
    selectedIds.value = new Set([target.id])
    redrawAll()
  }
  moveGesture = { kind: 'drag', pointerId: e.pointerId, startX: x, startY: y }
  try {
    canvasRef.value.setPointerCapture(e.pointerId)
  } catch { /* ignore */ }
}

function onMoveModePointerMove(e: PointerEvent) {
  if (!canvasRef.value || !ctx) return
  const { x, y } = getCoordinates(e)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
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
  // Эталон penOnly: ладонь (touch) и мышь не пишут. Отказ — до preventDefault,
  // чтобы не ломать прокрутку/жесты страницы. isPenInput учитывает Firefox,
  // который может прислать стилус как touch/mouse (см. mozInputSource).
  const penInput = isPenInput(e)
  if (penOnly.value && !penInput) return
  e.preventDefault()

  // Координаты с NaN отбрасываем до старта штриха (см. pointerToPoint).
  const pt = pointerToPoint(e)
  if (!pt) return

  if (currentPointerId !== null) {
    // iPad/Safari: быстрый следующий штрих может прийти раньше, чем мы
    // обработали pointerup предыдущего (или pointerup потерян). Не игнорируем
    // его: перо имеет приоритет. Если предыдущий штрих — тоже перо, считаем
    // его завершённым; если это была ладонь/палец — отменяем её.
    if (penInput) {
      if (currentPointerType === 'pen') finishStalePenStroke()
      else abortPalmStroke()
    }
  }
  if (currentPointerId !== null) return

  setInteraction(true) // ★ Пользователь начал взаимодействие

  beginGestureShield()
  currentPointerId = e.pointerId
  // Для Firefox-пера, пришедшего как touch/mouse, нормализуем тип в 'pen':
  // от этого зависит приоритет пера над ладонью.
  currentPointerType = penInput ? 'pen' : e.pointerType
  currentGestureStartStamp = e.timeStamp > 0 ? e.timeStamp : performance.now()
  try {
    // Как в эталоне: указатель мог быть уже отпущен — рисуем без захвата.
    canvasRef.value.setPointerCapture(e.pointerId)
  } catch { /* ignore */ }
  drawing = true
  currentIsErasing = currentMode.value === 'eraser' || e.ctrlKey || e.metaKey

  // Ластик-удаление: вместо маски стираем целиком всё, чего коснулись.
  if (currentIsErasing && ERASER_MODE === 'strokes') {
    eraseStrokesAt(pt, currentEraserSize.value / 2)
    erasingStrokes = true
    return
  }

  // Новый штрих пера: откладываем сохранение до его завершения (см. scheduler),
  // чтобы сериализация не попала в середину письма.
  cancelStrokeNotify()
  const settings = effectiveSettings.value
  const size = currentIsErasing ? currentEraserSize.value : currentPenSize.value
  currentStroke = {
    id: newStrokeId(),
    startedAt: new Date().toISOString(),
    points: [pt],
    color: strokeColor.value,
    size,
    eraser: currentIsErasing,
    usePressure: pressureEnabled.value,
    ...resolvePenCurve(settings, size / 2),
    // Мышь не дрожит, поэтому EMA ей только добавляет лаг («кисель»).
    // Для пера/пальца оставляем пользовательское сглаживание. Firefox-перо,
    // пришедшее как mouse, сглаживаем как перо.
    smoothing: penInput ? smoothingStrength.value : (e.pointerType === 'mouse' ? 0 : smoothingStrength.value),
    focal: penFocal.value,
    penAngle: penAngle.value,
    useTilt: tiltEnabled.value,
    hardness: penHardness.value,
  }
  stabilizerState = { x: pt.x, y: pt.y }
  lastSampleStamp = 0
  lastSampleX = 0
  lastSampleY = 0
  lastEraseStamp = 0
  lastEraseX = 0
  lastEraseY = 0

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

  // В режиме пера наведение не требует layout-чтений и курсора ластика:
  // не трогаем getBoundingClientRect на каждый hover. Событие interaction
  // сохраняем (как и раньше — вход/движение указателя над доской).
  if (!drawing && currentMode.value !== 'eraser' && !isCtrlPressed.value && !e.ctrlKey && !e.metaKey) {
    if (showEraserCursor.value) showEraserCursor.value = false
    setInteraction(true)
    return
  }

  // Один rect на весь кадр: все coalesced-сэмплы используют его же.
  const rect = canvasRef.value.getBoundingClientRect()
  const { x, y } = getCoordinates(e, rect)
  if (Number.isFinite(x) && Number.isFinite(y)) cursorPos.value = { x, y }

  // Если перо двигается — значит взаимодействие продолжается
  setInteraction(true)

  // В режиме «только перо» мышь/палец не рисуют — не показываем им круг ластика.
  showEraserCursor.value = (!penOnly.value || isPenInput(e))
    && (currentMode.value === 'eraser' || isCtrlPressed.value || e.ctrlKey || e.metaKey)

  // Ластик-удаление: за один жест стираем всё, что прошли.
  if (erasingStrokes) {
    if (e.pointerId !== currentPointerId) return
    e.preventDefault()
    // Стираем по всей траектории кадра, иначе быстрый жест проскакивает мимо
    // штрихов между отдельными событиями.
    eraseSamples(getPointerEvents(e), rect)
    return
  }

  if (!drawing || !ctx || !currentStroke) return
  if (e.pointerId !== currentPointerId) return
  e.preventDefault()
  addPenSamples(getPointerEvents(e), rect)
}

// Добавление точек в текущий штрих: общая часть для pointermove и
// pointerrawupdate (Chrome/Android может отдавать raw-события чаще кадра).
function addPenSamples(events: PointerEvent[], rect: DOMRect) {
  if (!ctx || !currentStroke) return
  const pts = currentStroke.points
  for (const ev of events) {
    const raw = pointerToPoint(ev, rect)
    if (!raw) continue
    // Один и тот же сэмпл из pointerrawupdate и pointermove — пропускаем.
    const stamp = raw.t ?? 0
    if (stamp === lastSampleStamp && raw.x === lastSampleX && raw.y === lastSampleY) continue
    lastSampleStamp = stamp
    lastSampleX = raw.x
    lastSampleY = raw.y
    const last = pts[pts.length - 1]!
    const pt = applyStabilizer(raw, currentStroke.smoothing)
    const dx = pt.x - last.x
    const dy = pt.y - last.y
    // Неподвижное перо не штампует одну точку десятки раз (на 120–240 Гц
    // иначе копится тёмное пятно). Отдельный dt-фильтр не нужен: одинаковые
    // события и так отсекаются этим порогом, а лишние сэмплы короткого
    // быстрого штриха терять нельзя.
    if (dx * dx + dy * dy < 0.01) continue
    pts.push(pt)
    drawCurrentSegment()
  }
}

function eraseSamples(events: PointerEvent[], rect: DOMRect) {
  for (const ev of events) {
    const pt = pointerToPoint(ev, rect)
    if (!pt) continue
    // rawupdate и pointermove могут дать один и тот же сэмпл — не сканируем
    // все штрихи дважды.
    const stamp = pt.t ?? 0
    if (stamp === lastEraseStamp && pt.x === lastEraseX && pt.y === lastEraseY) continue
    lastEraseStamp = stamp
    lastEraseX = pt.x
    lastEraseY = pt.y
    eraseStrokesAt(pt, currentEraserSize.value / 2)
  }
}

// Chrome/Android: pointerrawupdate приходит чаще pointermove и не привязан к
// кадру. Обрабатываем его теми же addPenSamples/eraseSamples; точные дубли с
// pointermove отсекаются по timeStamp+координатам (lastSample/lastErase).
// Safari этого события не шлёт — iPad работает как раньше.
function onPointerRawUpdate(e: PointerEvent) {
  if (isReadonly.value || moveMode.value || !canvasRef.value || !ctx) return
  if (e.pointerId !== currentPointerId) return
  if (!drawing && !erasingStrokes) return
  // Запоздавший raw-сэмпл прошлого касания не должен попасть в новый штрих.
  if (e.timeStamp > 0 && currentGestureStartStamp > 0 && e.timeStamp < currentGestureStartStamp) return
  const rect = canvasRef.value.getBoundingClientRect()
  const events = getPointerEvents(e)
  if (erasingStrokes) {
    eraseSamples(events, rect)
    return
  }
  addPenSamples(events, rect)
}

// Завершающая точка из pointerup. Браузер может не прислать pointermove до
// фактической точки отрыва — тогда быстрый короткий штрих (тире, знак
// равенства, маленький кружок) обрывается на последнем move. Координаты
// берём сырые (чтобы дойти до конца), давление/наклон — с последней точки,
// чтобы не было скачка толщины.
function appendFinalPoint(e: PointerEvent) {
  if (!ctx || !currentStroke || erasingStrokes) return
  const raw = pointerToPoint(e)
  if (!raw) return
  const pts = currentStroke.points
  const last = pts[pts.length - 1]
  if (!last) return
  const dx = raw.x - last.x
  const dy = raw.y - last.y
  if (dx * dx + dy * dy < 0.01) return
  pts.push({
    ...raw,
    pressure: last.pressure,
    tiltX: last.tiltX,
    tiltY: last.tiltY,
  })
  drawCurrentSegment()
}

// Сброс состояния жеста без сохранения/событий (используется при перехвате
// пера и в аварийных завершениях).
function resetPointerGesture() {
  const id = currentPointerId
  currentPointerId = null
  currentPointerType = null
  currentGestureStartStamp = 0
  if (canvasRef.value && id !== null) {
    try {
      canvasRef.value.releasePointerCapture(id)
    } catch { /* ignore */ }
  }
  drawing = false
  currentIsErasing = false
  currentStroke = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
  lastSampleStamp = 0
  lastSampleX = 0
  lastSampleY = 0
  lastEraseStamp = 0
  lastEraseX = 0
  lastEraseY = 0
  if (ctx) ctx.globalCompositeOperation = 'source-over'
}

// Новый перёд пришёл, пока предыдущий штрих ещё «висит» (потерян pointerup
// или Safari задержал его). Завершаем предыдущий штрих и продолжаем новый —
// иначе второй быстрый штрих игнорируется, а браузер трактует его как
// double-tap (выделение, фокус, контекстное меню).
function finishStalePenStroke() {
  if (erasingStrokes) {
    finishEraseGesture()
    resetPointerGesture()
    endGestureShield()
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
  resetPointerGesture()
  growHeightIfNeeded(finished ?? undefined)
  endGestureShield()
}

// Перо коснулось холста, пока рисовала ладонь/палец: перо приоритетнее,
// ладонный штрих/стирание отменяем без сохранения.
function abortPalmStroke() {
  if (erasingStrokes) {
    const removed = erasedBatch
    erasedBatch = []
    erasingStrokes = false
    const list = activeStrokes()
    for (let i = removed.length - 1; i >= 0; i--) list.push(removed[i]!)
    bumpInkRevision()
  }
  resetPointerGesture()
  redrawAll()
  endGestureShield()
}

function onPointerUp(e: PointerEvent) {
  if (isReadonly.value) return
  if (moveMode.value) return onMoveModePointerUp(e)
  if (!canvasRef.value || !ctx) return
  if (e.pointerId !== currentPointerId) return
  // Запоздавший up от предыдущего касания не должен закрыть новый штрих.
  if (e.timeStamp > 0 && currentGestureStartStamp > 0 && e.timeStamp < currentGestureStartStamp) return

  if (erasingStrokes) {
    finishEraseGesture()
    drawing = false
    currentIsErasing = false
    currentPointerId = null
    currentPointerType = null
    try {
      canvasRef.value.releasePointerCapture(e.pointerId)
    } catch { /* ignore */ }
    endGestureShield()
    setInteraction(false)
    return
  }

  // Последняя точка до отрыва — иначе короткие быстрые штрихи обрываются.
  appendFinalPoint(e)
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
  currentPointerType = null
  currentStroke = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
  ctx.globalCompositeOperation = 'source-over'

  // Штрих завершён — только теперь доска подрастает под его bbox (и шлёт 'resize').
  growHeightIfNeeded(finished ?? undefined)

  try {
    canvasRef.value.releasePointerCapture(e.pointerId)
  } catch { /* ignore */ }
  endGestureShield()
}

function onPointerCancel(e: PointerEvent) {
  if (isReadonly.value) return
  if (moveMode.value) return onMoveModePointerUp(e)
  if (e.pointerId !== currentPointerId) return
  if (e.timeStamp > 0 && currentGestureStartStamp > 0 && e.timeStamp < currentGestureStartStamp) return

  if (erasingStrokes) {
    finishEraseGesture()
    drawing = false
    currentIsErasing = false
    currentPointerId = null
    currentPointerType = null
    endGestureShield()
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
  currentPointerType = null
  currentStroke = null
  lastInk = null
  paintedIdx = 0
  stabilizerState = null
  if (ctx) ctx.globalCompositeOperation = 'source-over'

  // Штрих завершён (жест отменён) — доска подрастает под его bbox.
  growHeightIfNeeded(finished ?? undefined)

  // Отмена жеста — считаем, что взаимодействие прекращено
  endGestureShield()
  setInteraction(false)
}

// Safari/iPadOS может забрать захват под long-press/выделение/контекстное
// меню. Без этого штрих остаётся «активным», а следующий pointerdown
// игнорируется — ровно таймаут между штрихами из репорта.
function onLostPointerCapture(e: PointerEvent) {
  if (e.pointerId !== currentPointerId) return
  // Захват мог быть снят ещё у предыдущего касания — не отменяем новый штрих.
  if (e.timeStamp > 0 && currentGestureStartStamp > 0 && e.timeStamp < currentGestureStartStamp) return
  onPointerCancel(e)
}

// Страховка на весь window: pointerup мог уйти не на canvas (потерян захват,
// жест забрал Safari). Тогда завершаем штрих здесь, а не залипаем.
function onWindowPointerEnd(e: PointerEvent) {
  if (e.pointerId !== currentPointerId) return
  if (e.type === 'pointercancel') onPointerCancel(e)
  else onPointerUp(e)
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
  // контекст out-холста. Точки хранятся в CSS px, буфер — в device px: без
  // dpr-трансформа на HiDPI картинка была бы уменьшена и сдвинута в левый верх.
  const savedCtx = ctx
  ctx = octx
  octx.setTransform(dpr > 0 ? dpr : 1, 0, 0, dpr > 0 ? dpr : 1, 0, 0)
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
  bumpInkRevision()
  redrawAll()
  syncCounters()
  emit('stroke-end', strokes)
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
  bumpInkRevision()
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

  // Chrome/Android: дополнительный поток сэмплов между кадрами. Safari
  // событие просто не присылает.
  canvasRef.value?.addEventListener('pointerrawupdate', onPointerRawUpdate as EventListener)

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', flushStrokeNotify)
  // Страховка от потерянного pointerup/pointercancel на iPad/Safari.
  window.addEventListener('pointerup', onWindowPointerEnd, true)
  window.addEventListener('pointercancel', onWindowPointerEnd, true)
})

onBeforeUnmount(() => {
  // Сначала отдаём отложенное сохранение (пока штрихи ещё в модели).
  flushStrokeNotify()
  document.removeEventListener('visibilitychange', onVisibilityChange)
  window.removeEventListener('pagehide', flushStrokeNotify)
  if (resizeObserver && containerRef.value) {
    resizeObserver.unobserve(containerRef.value)
  }
  canvasRef.value?.removeEventListener('pointerrawupdate', onPointerRawUpdate as EventListener)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('pointerup', onWindowPointerEnd, true)
  window.removeEventListener('pointercancel', onWindowPointerEnd, true)
  endGestureShield()
  currentPointerId = null
  currentPointerType = null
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
  bumpInkRevision()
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
  if (changed) {
    bumpInkRevision()
    redrawAll()
  }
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
  bumpInkRevision()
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
  if (answerSize.value !== answerStartSize) scheduleStrokeNotify()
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
  // (подписчик 'strokeComplete', как после штриха; сериализация отложена).
  scheduleStrokeNotify()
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
    // asArray отдаём копию массива: кэш не должен зависеть от внешних мутаций.
    return asArray ? doc.strokes.slice() : doc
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
    bumpInkRevision()
    redrawAll()
    syncCounters()
    emit('stroke-end', strokes)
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
    return asArray ? doc.strokes.slice() : doc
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
    bumpInkRevision()
    redrawAll()
    syncCounters()
    emit('stroke-end', strokes)
    // Очистка — тоже изменение ответа: сохраняем пустую доску после паузы.
    scheduleStrokeNotify()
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
    @contextmenu.prevent
    @selectstart.prevent
    @dragstart.prevent
    @touchmove.prevent
    @dblclick.prevent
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
      @lostpointercapture="onLostPointerCapture"
      @dblclick.prevent="onCanvasDblClick"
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
