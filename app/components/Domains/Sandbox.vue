<script setup lang="ts">
import ConstructPanels from '~/components/Constructor/ConstructPanels.vue'
import SettingsPanel from '~/components/Domains/SettingsPanel.vue'
import SandboxPlanPanel from '~/components/Domains/SandboxPlanPanel.vue'
import SandboxAddPlanModal from '~/components/Domains/SandboxAddPlanModal.vue'
import type { LearnDomain } from '~/types/domain'
import type {
  SandboxDay,
  SandboxPlanDraft,
  SandboxPlanRules,
  SandboxPlanRulesV1,
  SandboxPreviewPlan,
  SandboxPreviewRequest,
  SandboxPreviewResponse,
  SandboxSlot,
  SandboxSlotEntry,
  SandboxViewPeriod,
  SandboxWorkspace,
  SlotExplanationEntry,
  SlotExplanationResponse
} from '~/types/sandbox'

interface GridDay extends SandboxDay {
  placeholder?: boolean
}

interface GridWeek {
  key: string
  label: string
  days: GridDay[]
}

interface CalendarSlotCell {
  day: GridDay
  slot: SandboxSlot | null
}

interface CalendarRow {
  start: string
  cells: CalendarSlotCell[]
}

interface CalendarWeek {
  week: GridWeek
  rows: CalendarRow[]
}

type ScheduleView = 'grid' | 'gantt'

const DAY_GRID_CLASSES: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 md:grid-cols-4',
  5: 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6',
  7: 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7'
}

function slotRowKey(weekKey: string, start: string): string {
  return `${weekKey}:${start}`
}

function dayGridClass(count: number): string {
  const normalized = Math.min(7, Math.max(1, count))
  return DAY_GRID_CLASSES[normalized] ?? 'grid-cols-1'
}

const WEEKDAY_HEADERS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

const VIEW_PERIOD_OPTIONS: Array<{ label: string, value: SandboxViewPeriod }> = [
  { label: 'Сегодня и завтра', value: 'today-tomorrow' },
  { label: 'Сегодня и до конца недели', value: 'today-week-end' },
  { label: 'Текущий месяц', value: 'current-month' },
  { label: 'Выбор диапазона', value: 'custom' }
]

interface GanttRow {
  id: string
  kind: 'sandbox' | 'background'
  title: string
  colorIndex: number
  dateFrom: string
  dateTo: string | null
  startMs: number | null
  endMs: number | null
  leftPct: number
  widthPct: number
  status: 'ok' | 'error' | null
  errorMessage: string | null
  slotTicks: Array<{ pct: number, iso: string }>
  slotSegments: Array<{ startPct: number, widthPct: number, startIso: string, endIso: string }>
}

interface GanttTickTooltip {
  text: string
  x: number
  y: number
}

type GanttRawRow = Omit<GanttRow, 'leftPct' | 'widthPct' | 'slotTicks' | 'slotSegments'> & {
  slotRanges: Array<{ startMs: number, endMs: number }>
}

interface GanttData {
  rows: GanttRow[]
  rangeStartIso: string
  rangeEndIso: string
}

interface PreviewErrorState {
  message: string
  details: string[]
}

interface DragPayload {
  planKey: string
  lessonNumbers: number[]
}

interface ParsedSandboxComment {
  subject: string
  text: string
}

interface ApiErrorLike {
  status?: number
  response?: { status?: number }
  name?: string
  data?: {
    message?: unknown
    code?: unknown
    errors?: unknown
  }
  message?: string
}

const api = useApi()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const { user } = useAuth()

const personalDomain = ref<LearnDomain | null>(null)
const teacherDomain = ref<LearnDomain | null>(null)
const personalError = ref<string | null>(null)
const teacherError = ref<string | null>(null)
const domainsLoading = ref(true)
const queryWarning = ref<string | null>(null)

const selectedDomainId = ref<number | null>(null)
const hoveredCalendarRowKey = ref<string | null>(null)
const isMobile = useMediaQuery('(max-width: 767.98px)')

function defaultViewPeriod(): Exclude<SandboxViewPeriod, 'custom'> {
  return isMobile.value ? 'today-tomorrow' : 'today-week-end'
}

const workspace = reactive<SandboxWorkspace>(
  createSandboxDefaultWorkspace('UTC', defaultViewPeriod())
)

const rightPanelKind = ref<'domain' | 'plan' | null>(null)
const rightPanelOpen = ref(false)
const selectedPlanKey = ref<string | null>(null)
const addPlanOpen = ref(false)

const previewResult = ref<SandboxPreviewResponse | null>(null)
const previewLoading = ref(false)
const scheduleView = ref<ScheduleView>('grid')
const ganttZoom = ref(1)
const ganttScrollRef = ref<HTMLElement | null>(null)
const ganttTickTooltip = ref<GanttTickTooltip | null>(null)
const ganttHoverPct = ref<number | null>(null)
const ganttHoverIso = ref('')
const ganttNowMs = ref(Date.now())
let ganttNowTimer: ReturnType<typeof setInterval> | null = null
const ganttTrackStyle = computed(() => ({ width: `${ganttZoom.value * 100}%` }))
const ganttZoomLabel = computed(() => `${Math.round(ganttZoom.value * 100)}%`)

const GANTT_MIN_ZOOM = 1
const GANTT_MAX_ZOOM = 30
const previewError = ref<PreviewErrorState | null>(null)
const planErrors = ref<Record<string, string>>({})
const dragPayload = ref<DragPayload | null>(null)
const dragHoverStartKey = ref<string | null>(null)
const commentsOpen = ref(false)
const slotConflictOpen = ref(false)
const slotConflictContext = ref<{
  date: string
  startLocal: string
  endLocal: string
  text: string
} | null>(null)
const explanationOpen = ref(false)
const explanationLoading = ref(false)
const explanationError = ref<string | null>(null)
const explanationNotFound = ref(false)
const explanationResult = ref<SlotExplanationResponse | null>(null)
const explanationTarget = ref<{ date: string, startLocal: string, entryKey: string } | null>(null)
let explanationAbort: AbortController | null = null
let explanationSeq = 0

let previewAbort: AbortController | null = null
let previewSeq = 0
let previewTimer: ReturnType<typeof setTimeout> | null = null
let mounted = false
let hasLocalDraft = false

const PALETTE = [
  '#2563eb',
  '#16a34a',
  '#dc2626',
  '#d97706',
  '#7c3aed',
  '#db2777',
  '#0891b2',
  '#65a30d',
  '#9333ea',
  '#ea580c'
]

const domains = computed<LearnDomain[]>(() => {
  const list: LearnDomain[] = []
  if (personalDomain.value) list.push(personalDomain.value)
  if (teacherDomain.value) list.push(teacherDomain.value)
  return list
})

const selectedDomain = computed<LearnDomain | null>(() => {
  return domains.value.find(domain => domain.id === selectedDomainId.value) ?? null
})

const selectedPlan = computed<SandboxPlanDraft | null>(() => {
  if (!selectedPlanKey.value) return null
  return workspace.plans.find(plan => plan.key === selectedPlanKey.value) ?? null
})

const viewModeModel = computed<SandboxViewPeriod>({
  get: () => workspace.viewMode ?? 'custom',
  set: mode => applyViewPeriodMode(mode)
})

const viewRangeModel = computed<{ from: string, to: string }>({
  get: () => ({ from: workspace.viewFrom, to: workspace.viewTo }),
  set: range => onViewRangeChange(range)
})

const rightPanelVisible = computed(() => {
  return rightPanelOpen.value && selectedDomain.value !== null
})

const rightPanelTitle = computed(() => {
  if (rightPanelKind.value === 'domain') return 'Настройки домена'
  if (rightPanelKind.value === 'plan') return 'Свойства курса'
  return ''
})

const mainTitle = computed(() => {
  if (rightPanelOpen.value && rightPanelKind.value === 'plan' && selectedPlan.value?.title.trim()) {
    return selectedPlan.value.title
  }
  return 'Режим песочницы'
})

const displayTimeZone = computed(() => {
  return previewResult.value?.timezone || selectedDomain.value?.timezone || 'UTC'
})

const isPeriodicalDomain = computed(() => {
  return selectedDomain.value?.rules?.periodical?.enabled === true
})

const domainErrors = computed(() => {
  return [personalError.value, teacherError.value]
    .filter((message): message is string => Boolean(message))
})

const remainingLessonsForPanel = computed(() => {
  const editingKey = selectedPlanKey.value
  const usedByOthers = workspace.plans.reduce((sum, plan) => {
    return plan.key === editingKey ? sum : sum + plan.lessonsCount
  }, 0)
  return Math.max(0, SANDBOX_MAX_LESSONS - usedByOthers)
})

const remainingLessonsForNewPlan = computed(() => {
  const used = workspace.plans.reduce((sum, plan) => sum + plan.lessonsCount, 0)
  return Math.max(0, SANDBOX_MAX_LESSONS - used)
})

const resultPlanByKey = computed<Record<string, SandboxPreviewPlan>>(() => {
  const map: Record<string, SandboxPreviewPlan> = {}
  for (const plan of previewResult.value?.plans ?? []) {
    map[plan.key] = plan
  }
  return map
})

const workspacePlanByKey = computed<Record<string, SandboxPlanDraft>>(() => {
  const map: Record<string, SandboxPlanDraft> = {}
  for (const plan of workspace.plans) {
    map[plan.key] = plan
  }
  return map
})

const sandboxComments = computed<string[]>(() => {
  return (previewResult.value?.comments ?? [])
    .filter((comment): comment is string => typeof comment === 'string' && comment.trim().length > 0)
})

const parsedSandboxComments = computed<ParsedSandboxComment[]>(() => {
  return sandboxComments.value.map((comment) => {
    const trimmed = comment.trim()
    const separator = trimmed.indexOf(':')

    if (separator > 0 && separator <= 60) {
      return {
        subject: trimmed.slice(0, separator).trim(),
        text: trimmed.slice(separator + 1).trim()
      }
    }

    return {
      subject: '',
      text: trimmed
    }
  })
})

const slotConflictDescription = computed(() => {
  const context = slotConflictContext.value
  if (!context) return undefined
  return formatSandboxLocalDate(context.date) + ', ' + context.startLocal + '–' + context.endLocal
})

const slotConflictParagraphs = computed(() => {
  const text = slotConflictContext.value?.text.trim() ?? ''
  if (!text) return []
  return text
    .replace(/([.!?])\s+/g, '$1\n')
    .split('\n')
    .map(part => part.trim())
    .filter(Boolean)
})

const displayedExplanationEntries = computed<SlotExplanationEntry[]>(() => {
  const entries = explanationResult.value?.entries ?? []
  const targetKey = explanationTarget.value?.entryKey
  if (targetKey) {
    const matched = entries.find(entry => slotEntryKey(entry) === targetKey)
    if (matched) return [matched]
  }
  return entries
})

function hasEntryExplanation(entry: SlotExplanationEntry): boolean {
  const summary = entry.explanation.summary.trim()
  const hasSteps = entry.explanation.steps.some(step => step.trim().length > 0)
  return summary.length > 0 || hasSteps
}

function hasAlgorithmTrace(entry: SlotExplanationEntry): boolean {
  const algorithm = entry.explanation.algorithm
  return Boolean(algorithm && typeof algorithm === 'object' && Object.keys(algorithm).length > 0)
}

const explainedEntries = computed(() => {
  return displayedExplanationEntries.value.filter(hasEntryExplanation)
})

const explanationDescription = computed<string>(() => {
  const slot = explanationResult.value?.slot
  if (slot) {
    return `${formatSandboxLocalDate(slot.date)} · ${slot.start_local}–${slot.end_local}`
  }
  const target = explanationTarget.value
  if (target) {
    return `${formatSandboxLocalDate(target.date)} · ${target.startLocal}`
  }
  return ''
})

const usesFullWeekCalendar = computed(() => (
  workspace.viewMode === 'current-month' || workspace.viewMode === 'custom'
))

const weeks = computed<GridWeek[]>(() => {
  const showFullWeeks = usesFullWeekCalendar.value
  const days = (previewResult.value?.days ?? []).filter(day => (
    workspace.viewMode !== 'today-week-end' || day.slots.length > 0 || day.holiday === true
  ))
  const byDate = new Map<string, SandboxDay>()
  const weekStarts = new Set<string>()

  for (const day of days) {
    byDate.set(day.date, day)
    weekStarts.add(sandboxWeekStart(day.date))
  }

  return Array.from(weekStarts)
    .sort((a, b) => a.localeCompare(b))
    .map((start) => {
      const weekDays: GridDay[] = []

      for (let offset = 0; offset < 7; offset += 1) {
        const date = addDaysToSandboxLocalDate(start, offset)
        const day = byDate.get(date)
        if (day) {
          weekDays.push(day)
        } else if (showFullWeeks) {
          weekDays.push({ date, slots: [], placeholder: true })
        }
      }

      const firstDate = weekDays[0]?.date ?? start
      const lastDate = weekDays[weekDays.length - 1]?.date ?? start

      return {
        key: start,
        label: `${formatSandboxLocalDate(firstDate)} — ${formatSandboxLocalDate(lastDate)}`,
        days: weekDays
      }
    })
})

const calendarWeeks = computed<CalendarWeek[]>(() => {
  return weeks.value.map((week) => {
    const times = new Set<string>()

    for (const day of week.days) {
      for (const slot of day.slots) {
        if (slot.start_local) times.add(slot.start_local)
      }
    }

    const rows = Array.from(times)
      .sort((a, b) => a.localeCompare(b))
      .map(start => ({
        start,
        cells: week.days.map(day => ({
          day,
          slot: day.slots.find(slot => slot.start_local === start) ?? null
        }))
      }))

    return { week, rows }
  })
})

const ganttData = computed<GanttData>(() => {
  const result = previewResult.value
  if (!result) {
    return { rows: [], rangeStartIso: '', rangeEndIso: '' }
  }

  const backgroundMap = new Map<number, {
    title: string
    startMs: number
    endMs: number
    startIso: string
    endIso: string
    slotRanges: Map<number, number>
  }>()

  const sandboxSlotRanges = new Map<string, Map<number, number>>()

  for (const day of result.days) {
    for (const slot of day.slots) {
      const startMs = Date.parse(slot.start)
      const parsedEndMs = Date.parse(slot.end)
      if (!Number.isFinite(startMs)) continue
      const endMs = Number.isFinite(parsedEndMs) && parsedEndMs > startMs
        ? parsedEndMs
        : startMs + 3600000

      for (const entry of slot.entries) {
        if (entry.kind === 'background') {
          let current = backgroundMap.get(entry.plane_schedule_id)
          if (!current) {
            current = {
              title: entry.course_title || `Курс #${entry.object_id}`,
              startMs,
              endMs,
              startIso: slot.start,
              endIso: slot.end,
              slotRanges: new Map<number, number>()
            }
            backgroundMap.set(entry.plane_schedule_id, current)
          } else {
            if (startMs < current.startMs) {
              current.startMs = startMs
              current.startIso = slot.start
            }
            if (endMs > current.endMs) {
              current.endMs = endMs
              current.endIso = slot.end
            }
          }
          current.slotRanges.set(startMs, endMs)
          continue
        }

        if (entry.kind === 'sandbox') {
          let ranges = sandboxSlotRanges.get(entry.plan_key)
          if (!ranges) {
            ranges = new Map<number, number>()
            sandboxSlotRanges.set(entry.plan_key, ranges)
          }
          ranges.set(startMs, endMs)
        }
      }
    }
  }

  const rawRows: GanttRawRow[] = []

  for (const plan of result.plans) {
    const draft = workspacePlanByKey.value[plan.key]
    const startMs = Date.parse(plan.date_from)
    const endMs = plan.date_to ? Date.parse(plan.date_to) : Number.NaN
    const ranges = sandboxSlotRanges.get(plan.key)
    rawRows.push({
      id: `sandbox:${plan.key}`,
      kind: 'sandbox',
      title: plan.title || draft?.title || plan.key,
      colorIndex: draft?.colorIndex ?? 0,
      dateFrom: plan.date_from,
      dateTo: plan.date_to,
      startMs: Number.isFinite(startMs) ? startMs : null,
      endMs: plan.status === 'ok' && Number.isFinite(endMs) ? endMs : null,
      status: plan.status,
      errorMessage: plan.error?.message ?? null,
      slotRanges: ranges
        ? Array.from(ranges.entries())
            .sort(([a], [b]) => a - b)
            .map(([rangeStart, rangeEnd]) => ({ startMs: rangeStart, endMs: rangeEnd }))
        : []
    })
  }

  const backgroundRows = Array.from(backgroundMap.entries())
    .sort(([, a], [, b]) => a.startMs - b.startMs || a.title.localeCompare(b.title))
    .map(([id, item]) => ({
      id: `background:${id}`,
      kind: 'background' as const,
      title: item.title,
      colorIndex: 0,
      dateFrom: item.startIso,
      dateTo: item.endIso,
      startMs: item.startMs,
      endMs: item.endMs,
      status: 'ok' as const,
      errorMessage: null,
      slotRanges: Array.from(item.slotRanges.entries())
        .sort(([a], [b]) => a - b)
        .map(([rangeStart, rangeEnd]) => ({ startMs: rangeStart, endMs: rangeEnd }))
    }))

  const rowsRaw = [...rawRows, ...backgroundRows]
  const timeZone = result.timezone || selectedDomain.value?.timezone || 'UTC'
  const rangeStartIso = sandboxLocalDateStartIso(workspace.viewFrom, timeZone)
  const rangeEndIso = sandboxLocalDateEndIso(workspace.viewTo, timeZone)
  const minMs = Date.parse(rangeStartIso)
  const maxMs = Date.parse(rangeEndIso)

  if (!rangeStartIso || !rangeEndIso || !Number.isFinite(minMs) || !Number.isFinite(maxMs) || maxMs <= minMs) {
    return {
      rows: rowsRaw.map(row => ({
        ...row,
        leftPct: 0,
        widthPct: 0,
        slotTicks: [],
        slotSegments: []
      })),
      rangeStartIso: '',
      rangeEndIso: ''
    }
  }

  const span = maxMs - minMs
  const rows = rowsRaw.map((row) => {
    const slotTicks = row.slotRanges
      .map(range => ({
        pct: ((range.startMs - minMs) / span) * 100,
        iso: new Date(range.startMs).toISOString()
      }))
      .filter(tick => tick.pct >= 0 && tick.pct <= 100)

    const slotSegments = row.slotRanges
      .map((range) => {
        const start = Math.max(range.startMs, minMs)
        const end = Math.min(range.endMs, maxMs)
        if (end <= minMs || start >= maxMs || end <= start) return null
        return {
          startPct: ((start - minMs) / span) * 100,
          widthPct: ((end - start) / span) * 100,
          startIso: new Date(range.startMs).toISOString(),
          endIso: new Date(range.endMs).toISOString()
        }
      })
      .filter((segment): segment is { startPct: number, widthPct: number, startIso: string, endIso: string } => Boolean(segment))

    if (
      row.startMs === null
      || row.endMs === null
      || row.endMs <= minMs
      || row.startMs >= maxMs
    ) {
      return { ...row, leftPct: 0, widthPct: 0, slotTicks, slotSegments }
    }

    const clippedStart = Math.max(row.startMs, minMs)
    const clippedEnd = Math.min(row.endMs, maxMs)
    const leftPct = ((clippedStart - minMs) / span) * 100
    const widthPct = ((clippedEnd - clippedStart) / span) * 100

    return {
      ...row,
      leftPct: Math.max(0, Math.min(100, leftPct)),
      widthPct: Math.max(0, Math.min(100 - Math.max(0, Math.min(100, leftPct)), widthPct)),
      slotTicks,
      slotSegments
    }
  })

  return {
    rows,
    rangeStartIso,
    rangeEndIso
  }
})

const ganttNowPct = computed<number | null>(() => {
  const start = Date.parse(ganttData.value.rangeStartIso)
  const end = Date.parse(ganttData.value.rangeEndIso)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null

  const now = ganttNowMs.value
  if (now < start || now > end) return null

  return ((now - start) / (end - start)) * 100
})

function ganttBarStyle(row: GanttRow): Record<string, string> {
  if (row.kind === 'sandbox') {
    const color = planColor(row.colorIndex)
    return {
      left: `${row.leftPct}%`,
      width: `${row.widthPct}%`,
      backgroundColor: `${color}33`,
      borderColor: color
    }
  }

  return {
    left: `${row.leftPct}%`,
    width: `${row.widthPct}%`,
    backgroundColor: 'var(--ui-bg-elevated)',
    borderColor: 'var(--ui-border)'
  }
}

function ganttBarTitle(row: GanttRow): string {
  const start = formatSandboxDateTime(row.dateFrom, displayTimeZone.value)
  const end = row.dateTo ? formatSandboxDateTime(row.dateTo, displayTimeZone.value) : '—'
  return `${row.title}: ${start} — ${end}`
}

function ganttPositionStyle(pct: number): Record<string, string> {
  return {
    left: `clamp(1px, ${pct}%, calc(100% - 1px))`
  }
}

function ganttTickColor(row: GanttRow): string {
  return row.kind === 'sandbox' ? planColor(row.colorIndex) : 'var(--ui-border)'
}

function ganttSegmentStyle(
  row: GanttRow,
  segment: { startPct: number, widthPct: number }
): Record<string, string> {
  return {
    left: `${segment.startPct}%`,
    width: `${Math.max(segment.widthPct, 0)}%`,
    backgroundColor: ganttTickColor(row)
  }
}

function ganttTickText(iso: string): string {
  return formatSandboxDateTimeWithWeekday(iso, displayTimeZone.value)
}

function showGanttTickTooltip(tick: { iso: string }, event: MouseEvent): void {
  if (typeof window === 'undefined') return
  const halfWidth = Math.min(160, window.innerWidth / 2)
  const x = Math.min(Math.max(halfWidth, event.clientX), window.innerWidth - halfWidth)
  const y = Math.max(60, event.clientY - 8)
  ganttTickTooltip.value = {
    text: ganttTickText(tick.iso),
    x,
    y
  }
}

function closeGanttTickTooltip(): void {
  ganttTickTooltip.value = null
}

function clearGanttHover(): void {
  ganttHoverPct.value = null
  ganttHoverIso.value = ''
}

function onGanttMouseMove(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  const track = target?.closest('[data-gantt-track]') as HTMLElement | null
  if (!track) {
    clearGanttHover()
    return
  }

  const start = Date.parse(ganttData.value.rangeStartIso)
  const end = Date.parse(ganttData.value.rangeEndIso)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    clearGanttHover()
    return
  }

  const rect = track.getBoundingClientRect()
  if (rect.width <= 0) {
    clearGanttHover()
    return
  }

  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  ganttHoverPct.value = ratio * 100
  ganttHoverIso.value = new Date(start + ratio * (end - start)).toISOString()
}

function clampGanttZoom(value: number): number {
  if (!Number.isFinite(value)) return ganttZoom.value
  return Math.max(GANTT_MIN_ZOOM, Math.min(GANTT_MAX_ZOOM, value))
}

function onGanttWheel(event: WheelEvent): void {
  closeGanttTickTooltip()
  clearGanttHover()
  if (event.shiftKey) return
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY) && ganttZoom.value > GANTT_MIN_ZOOM) return

  event.preventDefault()
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1
  const delta = event.deltaY * unit
  if (delta === 0) return

  const sensitivity = event.ctrlKey ? 0.01 : 0.0015
  const nextZoom = clampGanttZoom(ganttZoom.value * Math.exp(-delta * sensitivity))
  if (nextZoom === ganttZoom.value) return

  const scrollEl = ganttScrollRef.value
  const oldWidth = scrollEl?.scrollWidth ?? 0
  const oldLeft = scrollEl?.scrollLeft ?? 0
  const rect = scrollEl?.getBoundingClientRect()
  const pointerX = rect ? event.clientX - rect.left : 0
  const ratio = oldWidth > 0 ? (oldLeft + pointerX) / oldWidth : 0

  ganttZoom.value = nextZoom
  void nextTick(() => {
    if (!scrollEl) return
    scrollEl.scrollLeft = Math.max(0, ratio * scrollEl.scrollWidth - pointerX)
  })
}

let ganttTouchStartDistance = 0
let ganttTouchStartZoom = 1

function ganttTouchDistance(touches: TouchList): number {
  const first = touches[0]
  const second = touches[1]
  if (!first || !second) return 0
  return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)
}

function onGanttTouchStart(event: TouchEvent): void {
  closeGanttTickTooltip()
  clearGanttHover()
  if (event.touches.length !== 2) return
  ganttTouchStartDistance = ganttTouchDistance(event.touches)
  ganttTouchStartZoom = ganttZoom.value
}

function onGanttTouchMove(event: TouchEvent): void {
  if (event.touches.length !== 2 || ganttTouchStartDistance <= 0) return
  event.preventDefault()
  const distance = ganttTouchDistance(event.touches)
  if (distance <= 0) return
  ganttZoom.value = clampGanttZoom(ganttTouchStartZoom * (distance / ganttTouchStartDistance))
}

function onGanttTouchEnd(event: TouchEvent): void {
  if (event.touches.length < 2) ganttTouchStartDistance = 0
}

function syncQuery(domainId: number): void {
  if (!import.meta.client) return
  if (String(route.query.domain ?? '') === String(domainId)) return
  void router.replace({ query: { ...route.query, domain: String(domainId) } })
}

function storageKeyFor(domainId: number): string | null {
  const userId = user.value?.id
  if (!userId) return null
  return buildSandboxStorageKey(userId, domainId)
}

function persistWorkspace(): void {
  if (!import.meta.client) return
  const domainId = selectedDomainId.value
  if (!domainId) return
  const key = storageKeyFor(domainId)
  if (!key) return
  if (!isSandboxWorkspace(workspace)) return

  try {
    localStorage.setItem(key, JSON.stringify(workspace))
    hasLocalDraft = true
  } catch {
    // Не блокируем работу песочницы из-за переполнения/недоступности localStorage.
  }
}

function readWorkspace(domain: LearnDomain): SandboxWorkspace {
  const fallback = createSandboxDefaultWorkspace(domain.timezone, defaultViewPeriod())
  hasLocalDraft = false
  if (!import.meta.client) return fallback

  const key = storageKeyFor(domain.id)
  if (!key) return fallback

  let raw: string | null = null
  try {
    raw = localStorage.getItem(key)
  } catch {
    return fallback
  }

  if (!raw) return fallback

  const parsed = parseSandboxWorkspace(raw)
  if (!parsed) {
    try {
      localStorage.removeItem(key)
    } catch {
      // ignore
    }
    toast.add({
      title: 'Черновик песочницы повреждён',
      description: 'Сохранённый сценарий не удалось восстановить, он сброшен',
      color: 'warning'
    })
    return fallback
  }

  hasLocalDraft = true
  return parsed
}

async function fetchOwnTeacherDomain(): Promise<LearnDomain | null> {
  let page = 1
  let found: LearnDomain | null = null

  while (page <= 20) {
    const response = await api.get<{
      data?: LearnDomain[]
      meta?: { has_more_pages?: boolean }
    }>('/learn-domains', {
      params: { page, per_page: 100 },
      refresh: true,
      silent: true
    })

    const items = Array.isArray(response?.data) ? response.data : []
    found = items.find(item => (
      item.type === 'group.teacher' && item.user_id === user.value?.id
    )) ?? null

    if (found || !response?.meta?.has_more_pages) break
    page += 1
  }

  return found
}

async function loadDomains(): Promise<void> {
  domainsLoading.value = true
  personalError.value = null
  teacherError.value = null

  const [personalResult, teacherResult] = await Promise.allSettled([
    api.get<LearnDomain>('/learn-domains/personal', {
      refresh: true,
      silent: true
    }),
    fetchOwnTeacherDomain()
  ])

  if (personalResult.status === 'fulfilled') {
    personalDomain.value = personalResult.value
  } else {
    personalDomain.value = null
    personalError.value = getApiErrorMessage(personalResult.reason, 'Не удалось загрузить личный домен')
  }

  if (teacherResult.status === 'fulfilled') {
    teacherDomain.value = teacherResult.value
  } else {
    teacherDomain.value = null
    teacherError.value = getApiErrorMessage(teacherResult.reason, 'Не удалось загрузить домен учителя')
  }

  domainsLoading.value = false
  initializeSelection()
}

function initializeSelection(): void {
  const list = domains.value
  if (list.length === 0) {
    selectedDomainId.value = null
    return
  }

  if (selectedDomainId.value !== null && list.some(domain => domain.id === selectedDomainId.value)) {
    return
  }

  const rawQuery = route.query.domain
  const queryValue = Array.isArray(rawQuery) ? rawQuery[0] : rawQuery
  let queryId: number | null = null
  let queryWasProvided = false

  if (typeof queryValue === 'string' && queryValue.trim()) {
    queryWasProvided = true
    if (/^\d+$/.test(queryValue.trim())) {
      queryId = Number(queryValue.trim())
    }
  }

  let chosen: LearnDomain | null = null
  if (queryId !== null) {
    chosen = list.find(domain => domain.id === queryId) ?? null
    if (!chosen) {
      queryWarning.value = 'Домен из ссылки не найден среди доступных — выбран домен по умолчанию.'
    }
  } else if (queryWasProvided) {
    queryWarning.value = 'Ссылка содержит некорректный домен — выбран домен по умолчанию.'
  }

  if (!chosen) {
    chosen = personalDomain.value ?? teacherDomain.value ?? list[0] ?? null
  }

  if (!chosen) return

  selectDomain(chosen.id, {
    initial: true,
    syncQuery: queryWasProvided
  })
}

function cancelPreview(): void {
  if (previewTimer) {
    clearTimeout(previewTimer)
    previewTimer = null
  }
  previewAbort?.abort()
  previewAbort = null
  previewSeq += 1
  previewLoading.value = false
}

function selectDomain(domainId: number, options: { initial?: boolean, syncQuery?: boolean } = {}): void {
  const nextDomain = domains.value.find(domain => domain.id === domainId)
  if (!nextDomain) return
  if (!options.initial && selectedDomainId.value === domainId) return

  if (!options.initial && selectedDomainId.value !== null) {
    const previousDomain = domains.value.find(domain => domain.id === selectedDomainId.value)
    if (hasLocalDraft) persistWorkspace()

    if (workspace.plans.length > 0 && previousDomain) {
      toast.add({
        title: 'Черновик сохранён',
        description: `Виртуальные курсы остались в черновике домена «${previousDomain.title}»`,
        color: 'neutral'
      })
    }
  }

  cancelPreview()
  previewResult.value = null
  previewError.value = null
  planErrors.value = {}

  selectedDomainId.value = domainId
  selectedPlanKey.value = null
  const loaded = readWorkspace(nextDomain)
  Object.assign(workspace, loaded)

  if (options.initial) {
    if (options.syncQuery) syncQuery(domainId)
  } else {
    queryWarning.value = null
    syncQuery(domainId)
  }

  schedulePreview(0)
}

function planColor(colorIndex: number): string {
  const index = ((colorIndex % PALETTE.length) + PALETTE.length) % PALETTE.length
  return PALETTE[index] ?? '#2563eb'
}

function planTitleByKey(key: string): string {
  return workspacePlanByKey.value[key]?.title
    ?? resultPlanByKey.value[key]?.title
    ?? key
}

function entryLabel(entry: SandboxSlotEntry): string {
  if (entry.kind === 'background') {
    return entry.course_title || `Курс #${entry.object_id}`
  }
  return planTitleByKey(entry.plan_key)
}

function orderedEntries(entries: SandboxSlotEntry[]): SandboxSlotEntry[] {
  return [...entries].sort((a, b) => {
    const aWeight = a.kind === 'background' ? 0 : 1
    const bWeight = b.kind === 'background' ? 0 : 1
    return aWeight - bWeight
  })
}

function entryStyle(entry: SandboxSlotEntry): Record<string, string> | undefined {
  if (entry.kind !== 'sandbox') return undefined
  const color = planColor(workspacePlanByKey.value[entry.plan_key]?.colorIndex ?? 0)
  return { color }
}

function planRulesObject(plan: SandboxPlanDraft): SandboxPlanRulesV1 | null {
  return Array.isArray(plan.rules) ? null : plan.rules
}

function getPlanManualLessonNumbers(plan: SandboxPlanDraft): Set<number> {
  const rules = planRulesObject(plan)
  const result = new Set<number>()
  if (!rules?.manualSchedules) return result

  const prefix = `${plan.key}:`
  for (const key of Object.keys(rules.manualSchedules)) {
    if (!key.startsWith(prefix)) continue
    const lessonNumber = Number(key.slice(prefix.length))
    if (Number.isInteger(lessonNumber) && lessonNumber >= 1) {
      result.add(lessonNumber)
    }
  }
  return result
}

function isEntryManual(entry: SandboxSlotEntry): boolean {
  if (entry.manual === true) return true
  if (entry.kind !== 'sandbox') return false
  if (typeof entry.manual === 'boolean') return entry.manual

  const plan = workspacePlanByKey.value[entry.plan_key]
  if (!plan) return false
  const rules = planRulesObject(plan)
  if (!rules?.manualSchedules) return false
  return typeof rules.manualSchedules[`${entry.plan_key}:${entry.lesson_number}`] === 'string'
}

function slotEntryKey(entry: SandboxSlotEntry): string {
  if (entry.kind === 'background') {
    return `background:${entry.plane_schedule_id}:${entry.lesson_id}`
  }
  return `sandbox:${entry.plan_key}:${entry.lesson_number}`
}

function removeManualSchedule(entry: SandboxSlotEntry): void {
  if (entry.kind !== 'sandbox' || previewLoading.value) return

  const planIndex = workspace.plans.findIndex(plan => plan.key === entry.plan_key)
  const plan = workspace.plans[planIndex]
  const rules = plan ? planRulesObject(plan) : null
  if (!plan || !rules?.manualSchedules) return

  const manualKey = `${plan.key}:${entry.lesson_number}`
  if (!(manualKey in rules.manualSchedules)) return

  const base: SandboxPlanRulesV1 = JSON.parse(JSON.stringify(rules)) as SandboxPlanRulesV1
  const remaining = Object.fromEntries(
    Object.entries(base.manualSchedules ?? {})
      .filter(([key]) => key !== manualKey)
  )

  let nextRules: SandboxPlanRules
  if (Object.keys(remaining).length > 0) {
    nextRules = { ...base, manualSchedules: remaining }
  } else {
    const { manualSchedules: _removed, ...withoutManualSchedules } = base
    const hasOtherRules = Object.keys(withoutManualSchedules).some(key => key !== 'version')
    nextRules = hasOtherRules ? withoutManualSchedules : []
  }

  workspace.plans.splice(planIndex, 1, { ...plan, rules: nextRules })
  persistWorkspace()
  schedulePreview(0)

  toast.add({
    title: 'Ручная постановка снята',
    description: 'Урок снова будет размещён автоматически',
    color: 'success'
  })
}

function getPlanAggregationSize(plan: SandboxPlanDraft): number {
  const rules = planRulesObject(plan)
  const size = rules?.aggregation?.size
  return Number.isInteger(size) && size && size >= 1 ? size : 1
}

function getDragLessonNumbers(entry: SandboxSlotEntry): number[] {
  if (entry.kind !== 'sandbox') return []
  const plan = workspacePlanByKey.value[entry.plan_key]
  if (!plan) return [entry.lesson_number]
  if (isEntryManual(entry)) return [entry.lesson_number]

  const manualNumbers = getPlanManualLessonNumbers(plan)
  const autoLessons: number[] = []
  for (let lessonNumber = 1; lessonNumber <= plan.lessonsCount; lessonNumber += 1) {
    if (!manualNumbers.has(lessonNumber)) autoLessons.push(lessonNumber)
  }

  const index = autoLessons.indexOf(entry.lesson_number)
  if (index < 0) return [entry.lesson_number]

  const size = getPlanAggregationSize(plan)
  const blockStart = Math.floor(index / size) * size
  const block = autoLessons.slice(blockStart, blockStart + size)

  if (block.length > 1 && entry.lesson_number === block[block.length - 1]) {
    return [entry.lesson_number]
  }

  return block
}

const slotIndex = computed(() => {
  const map = new Map<number, { dayDate: string, slot: SandboxSlot }>()
  for (const day of previewResult.value?.days ?? []) {
    for (const slot of day.slots) {
      const startMs = Date.parse(slot.start)
      if (Number.isFinite(startMs)) {
        map.set(startMs, { dayDate: day.date, slot })
      }
    }
  }
  return map
})

function getTargetSlots(baseSlot: SandboxSlot, count: number): SandboxSlot[] | null {
  if (count <= 0) return null

  let cursor = Date.parse(baseSlot.start)
  const base = slotIndex.value.get(cursor)
  if (!base) return null

  const dayDate = base.dayDate
  const result: SandboxSlot[] = []

  for (let index = 0; index < count; index += 1) {
    const found = slotIndex.value.get(cursor)
    if (!found || found.dayDate !== dayDate) return null
    result.push(found.slot)

    const nextCursor = Date.parse(found.slot.end)
    if (!Number.isFinite(nextCursor) || nextCursor <= cursor) return null
    cursor = nextCursor
  }

  return result
}

function canDropAt(baseSlot: SandboxSlot, payload: DragPayload | null = dragPayload.value): boolean {
  if (!payload || previewLoading.value || isPeriodicalDomain.value) return false

  const plan = workspacePlanByKey.value[payload.planKey]
  if (!plan) return false

  const targetSlots = getTargetSlots(baseSlot, payload.lessonNumbers.length)
  if (!targetSlots) return false

  const planStartMs = Date.parse(plan.dateFrom)
  if (Number.isFinite(planStartMs)) {
    for (const targetSlot of targetSlots) {
      if (Date.parse(targetSlot.start) < planStartMs) return false
    }
  }

  for (const targetSlot of targetSlots) {
    for (const entry of targetSlot.entries) {
      if (isEntryManual(entry)) {
        const draggedSelf = entry.kind === 'sandbox'
          && entry.plan_key === payload.planKey
          && payload.lessonNumbers.includes(entry.lesson_number)
        if (!draggedSelf) return false
        continue
      }

      if (
        entry.kind === 'sandbox'
        && entry.plan_key === payload.planKey
        && !payload.lessonNumbers.includes(entry.lesson_number)
      ) {
        return false
      }
    }
  }

  return true
}

const dragValidBaseKeys = computed<Set<string>>(() => {
  const payload = dragPayload.value
  const result = previewResult.value
  if (!payload || !result || previewLoading.value || isPeriodicalDomain.value) return new Set()

  const keys = new Set<string>()
  for (const day of result.days) {
    for (const slot of day.slots) {
      if (canDropAt(slot, payload)) keys.add(slot.start)
    }
  }
  return keys
})

const dragHoverKeys = computed<Set<string>>(() => {
  const payload = dragPayload.value
  if (!payload || !dragHoverStartKey.value) return new Set()

  const base = slotIndex.value.get(Date.parse(dragHoverStartKey.value))?.slot
  if (!base) return new Set()

  const targetSlots = getTargetSlots(base, payload.lessonNumbers.length)
  return new Set((targetSlots ?? []).map(slot => slot.start))
})

let slotScrollTimer: ReturnType<typeof setInterval> | null = null
let slotScrollElement: HTMLElement | null = null

function stopSlotAutoScroll(): void {
  if (slotScrollTimer) {
    clearInterval(slotScrollTimer)
    slotScrollTimer = null
  }
  slotScrollElement = null
}

function onSlotContentEnter(event: MouseEvent): void {
  const element = event.currentTarget
  if (!(element instanceof HTMLElement)) return

  const overflow = element.scrollWidth - element.clientWidth
  if (overflow <= 0) return

  stopSlotAutoScroll()
  slotScrollElement = element

  if (element.scrollLeft >= overflow - 1) {
    element.scrollLeft = 0
  }

  slotScrollTimer = setInterval(() => {
    const target = slotScrollElement
    if (!target) return

    const maxScroll = target.scrollWidth - target.clientWidth
    target.scrollLeft = Math.min(target.scrollLeft + 30, maxScroll)
    if (target.scrollLeft >= maxScroll) stopSlotAutoScroll()
  }, 50)
}

function onSlotContentLeave(event: MouseEvent): void {
  const element = event.currentTarget
  stopSlotAutoScroll()
  if (element instanceof HTMLElement) {
    element.scrollTo({ left: 0, behavior: 'smooth' })
  }
}

function clearDragState(): void {
  dragPayload.value = null
  dragHoverStartKey.value = null
}

function onEntryDragStart(entry: SandboxSlotEntry, event: DragEvent): void {
  if (entry.kind !== 'sandbox' || previewLoading.value || isPeriodicalDomain.value) {
    event.preventDefault()
    return
  }

  const lessonNumbers = getDragLessonNumbers(entry)
  if (lessonNumbers.length === 0) {
    event.preventDefault()
    return
  }

  dragPayload.value = {
    planKey: entry.plan_key,
    lessonNumbers
  }
  dragHoverStartKey.value = null

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `${entry.plan_key}:${lessonNumbers.join(',')}`)
  }
}

function onSlotDragOver(slot: SandboxSlot, event: DragEvent): void {
  if (!dragPayload.value || !canDropAt(slot)) {
    if (dragHoverStartKey.value === slot.start) dragHoverStartKey.value = null
    return
  }

  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  dragHoverStartKey.value = slot.start
}

function onSlotDragLeave(event: DragEvent): void {
  if (!dragPayload.value) return
  const current = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget
  if (current && related instanceof Node && current.contains(related)) return
  dragHoverStartKey.value = null
}

function withManualSchedules(
  rules: SandboxPlanRules,
  planKey: string,
  updates: Record<string, string>
): SandboxPlanRules {
  const next: SandboxPlanRulesV1 = Array.isArray(rules)
    ? { version: 1 }
    : JSON.parse(JSON.stringify(rules)) as SandboxPlanRulesV1

  next.version = 1
  next.manualSchedules = { ...(next.manualSchedules ?? {}) }

  for (const [lessonKey, iso] of Object.entries(updates)) {
    next.manualSchedules[`${planKey}:${lessonKey}`] = iso
  }

  return next
}

function onSlotDrop(slot: SandboxSlot, event: DragEvent): void {
  event.preventDefault()
  const payload = dragPayload.value
  if (!payload || !canDropAt(slot, payload)) {
    clearDragState()
    return
  }

  const targetSlots = getTargetSlots(slot, payload.lessonNumbers.length)
  if (!targetSlots) {
    clearDragState()
    return
  }

  const planIndex = workspace.plans.findIndex(plan => plan.key === payload.planKey)
  const plan = workspace.plans[planIndex]
  if (!plan) {
    clearDragState()
    return
  }

  const updates: Record<string, string> = {}
  payload.lessonNumbers.forEach((lessonNumber, index) => {
    const targetSlot = targetSlots[index]
    if (!targetSlot) return
    updates[String(lessonNumber)] = targetSlot.start
  })

  const rules = withManualSchedules(plan.rules, plan.key, updates)
  workspace.plans.splice(planIndex, 1, { ...plan, rules })
  clearDragState()
  persistWorkspace()
  schedulePreview(0)

  toast.add({
    title: payload.lessonNumbers.length > 1 ? 'Блок уроков перенесён' : 'Урок перенесён',
    color: 'success'
  })
}

function validateWorkspaceForRequest(): string | null {
  if (!isValidSandboxLocalDate(workspace.viewFrom) || !isValidSandboxLocalDate(workspace.viewTo)) {
    return 'Укажите корректный период отображения'
  }
  if (workspace.viewFrom > workspace.viewTo) {
    return 'Дата начала периода не может быть позже даты окончания'
  }

  const windowDays = sandboxDaysBetween(workspace.viewFrom, workspace.viewTo)
  if (!Number.isFinite(windowDays) || windowDays > SANDBOX_MAX_WINDOW_DAYS) {
    return 'Период отображения не может превышать 366 дней'
  }

  if (workspace.plans.length > SANDBOX_MAX_PLANS) {
    return 'В сценарии может быть не более 20 виртуальных курсов'
  }

  const keys = new Set<string>()
  let totalLessons = 0

  for (const [index, plan] of workspace.plans.entries()) {
    if (!plan.key || plan.key.length > 64 || keys.has(plan.key)) {
      return `План №${index + 1}: некорректный или повторяющийся ключ`
    }
    keys.add(plan.key)

    if (!plan.title.trim() || plan.title.length > 120) {
      return `План №${index + 1}: проверьте название`
    }
    if (!Number.isInteger(plan.lessonsCount) || plan.lessonsCount < 1 || plan.lessonsCount > 200) {
      return `План «${plan.title}»: проверьте количество уроков`
    }
    if (Number.isNaN(Date.parse(plan.dateFrom))) {
      return `План «${plan.title}»: некорректная дата начала`
    }

    totalLessons += plan.lessonsCount
  }

  if (totalLessons > SANDBOX_MAX_LESSONS) {
    return 'Суммарное количество уроков не должно превышать 500'
  }

  return null
}

function buildVirtualPlans(): SandboxPreviewRequest['virtual_plans'] {
  return workspace.plans.map(plan => ({
    key: plan.key,
    title: plan.title,
    lessons_count: plan.lessonsCount,
    date_from: plan.dateFrom,
    rules: plan.rules
  }))
}

function buildPreviewRequest(domainId: number): SandboxPreviewRequest {
  return {
    learn_domain_id: domainId,
    date_from: workspace.viewFrom,
    date_to: workspace.viewTo,
    virtual_plans: buildVirtualPlans()
  }
}

function isAbortError(error: unknown): boolean {
  const err = (error && typeof error === 'object' ? error : {}) as { name?: string, code?: string }
  return err.name === 'AbortError' || err.code === 'ABORT_ERR'
}

function mapPreviewError(error: unknown, sentKeys: string[]): {
  state: PreviewErrorState
  planErrors: Record<string, string>
} {
  const err = (error && typeof error === 'object' ? error : {}) as ApiErrorLike
  const status = err.status ?? err.response?.status
  const data = err.data && typeof err.data === 'object' ? err.data : {}
  const code = typeof data.code === 'string' ? data.code : undefined
  const serverMessage = typeof data.message === 'string' ? data.message : ''
  const details: string[] = []
  const mappedPlanErrors: Record<string, string> = {}

  if (data.errors && typeof data.errors === 'object') {
    for (const [field, rawValue] of Object.entries(data.errors as Record<string, unknown>)) {
      const valueList = Array.isArray(rawValue) ? rawValue : [rawValue]
      const messages = valueList
        .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      if (messages.length === 0) continue

      details.push(...messages)
      const match = /^virtual_plans\.(\d+)\./.exec(field)
      if (match) {
        const index = Number(match[1])
        const key = sentKeys[index]
        if (key && messages[0]) mappedPlanErrors[key] = messages[0]
      }
    }
  }

  let fallback = 'Не удалось выполнить расчёт'
  if (status === 403 || code === 'learn_domain_access_denied') {
    fallback = 'Нет доступа к выбранному домену'
  } else if (status === 404 || code === 'learn_domain_not_found') {
    fallback = 'Домен не найден'
  } else if (status === 422) {
    fallback = code === 'invalid_schedule_constraint' || code === 'invalid_plan'
      ? 'Некорректные правила или план'
      : 'Ошибка валидации запроса'
  }

  return {
    state: {
      message: serverMessage || getApiErrorMessage(error, fallback),
      details
    },
    planErrors: mappedPlanErrors
  }
}

function openSlotConflict(dayDate: string, slot: SandboxSlot): void {
  if (!slot.conflict) return
  slotConflictContext.value = {
    date: dayDate,
    startLocal: slot.start_local,
    endLocal: slot.end_local,
    text: slot.conflict
  }
  slotConflictOpen.value = true
}

function resetExplanation(): void {
  explanationAbort?.abort()
  explanationAbort = null
  explanationSeq += 1
  explanationOpen.value = false
  explanationLoading.value = false
  explanationError.value = null
  explanationNotFound.value = false
  explanationResult.value = null
  explanationTarget.value = null
}

async function openSlotExplanation(
  day: SandboxDay,
  slot: SandboxSlot,
  entry: SandboxSlotEntry
): Promise<void> {
  const domain = selectedDomain.value
  if (!domain || previewLoading.value) return

  explanationOpen.value = true
  explanationLoading.value = true
  explanationError.value = null
  explanationNotFound.value = false
  explanationResult.value = null
  explanationTarget.value = {
    date: day.date,
    startLocal: slot.start_local,
    entryKey: slotEntryKey(entry)
  }

  explanationAbort?.abort()
  const controller = new AbortController()
  explanationAbort = controller
  const seq = ++explanationSeq

  try {
    const response = await api.post<SlotExplanationResponse>(
      '/schedule/explain-slot',
      {
        learn_domain_id: domain.id,
        date: day.date,
        start_local: slot.start_local,
        virtual_plans: buildVirtualPlans()
      },
      {
        silent: true,
        signal: controller.signal
      }
    )

    if (seq !== explanationSeq) return
    explanationResult.value = response
  } catch (error: unknown) {
    if (seq !== explanationSeq) return
    if (isAbortError(error)) return

    const err = (error && typeof error === 'object' ? error : {}) as ApiErrorLike
    const status = err.status ?? err.response?.status
    const code = typeof err.data?.code === 'string' ? err.data.code : undefined

    if (status === 404 || code === 'schedule_slot_not_found') {
      explanationNotFound.value = true
      explanationError.value = 'В этом слоте сейчас нет урока'
    } else {
      explanationError.value = getApiErrorMessage(error, 'Не удалось получить расшифровку урока')
    }
  } finally {
    if (seq === explanationSeq) {
      explanationLoading.value = false
      if (explanationAbort === controller) explanationAbort = null
    }
  }
}

function recalculateFromExplanation(): void {
  resetExplanation()
  schedulePreview(0)
}

function formatAlgorithmTrace(algorithm: Record<string, unknown>): string {
  try {
    return JSON.stringify(algorithm, null, 2)
  } catch {
    return '—'
  }
}

watch(explanationOpen, (isOpen) => {
  if (isOpen) return
  explanationAbort?.abort()
  explanationAbort = null
  explanationSeq += 1
  explanationLoading.value = false
})

function schedulePreview(delay = 0): void {
  if (previewTimer) {
    clearTimeout(previewTimer)
    previewTimer = null
  }

  if (delay > 0) {
    previewTimer = setTimeout(() => {
      previewTimer = null
      void runPreview()
    }, delay)
    return
  }

  void runPreview()
}

async function runPreview(): Promise<void> {
  const domain = selectedDomain.value
  if (!domain) return

  resetExplanation()

  const validationError = validateWorkspaceForRequest()
  if (validationError) {
    cancelPreview()
    previewResult.value = null
    planErrors.value = {}
    previewError.value = {
      message: validationError,
      details: []
    }
    return
  }

  previewAbort?.abort()
  const controller = new AbortController()
  previewAbort = controller
  const seq = ++previewSeq
  const sentKeys = workspace.plans.map(plan => plan.key)

  previewLoading.value = true
  previewError.value = null
  planErrors.value = {}

  try {
    const response = await api.post<SandboxPreviewResponse>(
      '/schedule/sandbox/preview',
      buildPreviewRequest(domain.id),
      {
        silent: true,
        signal: controller.signal
      }
    )

    if (seq !== previewSeq) return
    previewResult.value = response
  } catch (error: unknown) {
    if (seq !== previewSeq) return
    if (isAbortError(error)) return

    previewResult.value = null
    const mapped = mapPreviewError(error, sentKeys)
    previewError.value = mapped.state
    planErrors.value = mapped.planErrors
  } finally {
    if (seq === previewSeq) {
      previewLoading.value = false
      if (previewAbort === controller) previewAbort = null
    }
  }
}

function applyViewPeriodMode(mode: SandboxViewPeriod): void {
  workspace.viewMode = mode

  if (mode !== 'custom') {
    const range = resolveSandboxViewPeriod(selectedDomain.value?.timezone ?? 'UTC', mode)
    workspace.viewFrom = range.viewFrom
    workspace.viewTo = range.viewTo
  }

  persistWorkspace()
  if (mode !== 'custom') schedulePreview(400)
}

function onViewRangeChange(range: { from: string, to: string }): void {
  workspace.viewFrom = range.from
  workspace.viewTo = range.to
  workspace.viewMode = 'custom'
  persistWorkspace()
  schedulePreview(400)
}

function onDomainClick(domain: LearnDomain): void {
  if (selectedDomainId.value !== domain.id) {
    selectDomain(domain.id)
  }
  selectedPlanKey.value = null
  rightPanelKind.value = 'domain'
  rightPanelOpen.value = true
  queryWarning.value = null
}

function onPlanClick(plan: SandboxPlanDraft): void {
  selectedPlanKey.value = plan.key
  rightPanelKind.value = 'plan'
  rightPanelOpen.value = true
}

function onEntryClick(entry: SandboxSlotEntry, event: MouseEvent): void {
  if (entry.kind !== 'sandbox') return

  const plan = workspacePlanByKey.value[entry.plan_key]
  if (!plan) return

  event.stopPropagation()
  selectedPlanKey.value = plan.key
  rightPanelKind.value = 'plan'
  rightPanelOpen.value = true
}

function closeRightPanel(): void {
  rightPanelOpen.value = false
}

function openAddPlan(): void {
  if (!selectedDomain.value) return
  if (workspace.plans.length >= SANDBOX_MAX_PLANS) return
  addPlanOpen.value = true
}

function onPlanSaved(draft: SandboxPlanDraft): void {
  const index = workspace.plans.findIndex(plan => plan.key === draft.key)
  const isExisting = index >= 0
  if (isExisting) workspace.plans.splice(index, 1, draft)
  else workspace.plans.push(draft)

  workspace.colorCursor = Math.max(workspace.colorCursor, draft.colorIndex + 1)
  if (isExisting && selectedPlanKey.value === draft.key) {
    rightPanelKind.value = 'plan'
    rightPanelOpen.value = true
  }
  persistWorkspace()
  schedulePreview(0)
}

function movePlan(index: number, direction: -1 | 1): void {
  const target = index + direction
  if (target < 0 || target >= workspace.plans.length) return
  const item = workspace.plans[index]
  if (!item) return
  workspace.plans.splice(index, 1)
  workspace.plans.splice(target, 0, item)
  persistWorkspace()
  schedulePreview(0)
}

function removePlan(key: string): void {
  const index = workspace.plans.findIndex(plan => plan.key === key)
  if (index < 0) return
  workspace.plans.splice(index, 1)
  if (selectedPlanKey.value === key) {
    selectedPlanKey.value = null
    rightPanelKind.value = null
    rightPanelOpen.value = false
  }
  persistWorkspace()
  schedulePreview(0)
}

function clearScenario(): void {
  const domain = selectedDomain.value
  if (!domain) return

  if (import.meta.client) {
    const key = storageKeyFor(domain.id)
    if (key) {
      try {
        localStorage.removeItem(key)
      } catch {
        // ignore
      }
    }
  }

  hasLocalDraft = false
  const fallback = createSandboxDefaultWorkspace(domain.timezone, defaultViewPeriod())
  workspace.version = 1
  workspace.viewFrom = fallback.viewFrom
  workspace.viewTo = fallback.viewTo
  workspace.viewMode = fallback.viewMode
  workspace.plans = []
  workspace.colorCursor = 0
  selectedPlanKey.value = null
  rightPanelKind.value = null
  rightPanelOpen.value = false
  schedulePreview(0)
}

function planDateTime(iso: string | null | undefined): string {
  return formatSandboxDateTime(iso, displayTimeZone.value)
}

function planEntryDate(plan: SandboxPlanDraft): string {
  const result = resultPlanByKey.value[plan.key]
  return planDateTime(result?.date_from ?? plan.dateFrom)
}

function planEndDate(plan: SandboxPlanDraft): string {
  const result = resultPlanByKey.value[plan.key]
  return result?.date_to ? planDateTime(result.date_to) : '—'
}

function replaceDomain(updated: LearnDomain): void {
  if (personalDomain.value?.id === updated.id) personalDomain.value = updated
  if (teacherDomain.value?.id === updated.id) teacherDomain.value = updated
  if (selectedDomainId.value === updated.id) {
    schedulePreview(0)
  }
}

/**
 * Всплывающие слои (поповеры, селекты, модалки), которые логически принадлежат
 * правой панели, но телепортируются в body.
 */
const PANEL_OVERLAY_SELECTOR = [
  '[data-reka-popper-content-wrapper]',
  '[data-radix-popper-content-wrapper]',
  '[role="dialog"]',
  '[role="listbox"]',
  '[role="menu"]'
].join(', ')

function isInsideRightPanel(target: Element): boolean {
  return Boolean(target.closest('[data-panel="right"]'))
}

let pointerDownInPanelContext = false

function isPanelContextTarget(target: Element): boolean {
  if (target.closest('[data-panel-trigger]')) return true
  if (target.closest('[data-domain-row]')) return true
  if (target.closest('[data-plan-row]')) return true
  if (target.closest('[data-panel-resizer]')) return true
  if (target.closest('.cursor-col-resize')) return true
  if (isInsideRightPanel(target)) return true
  if (target.closest(PANEL_OVERLAY_SELECTOR)) return true
  return false
}

function onDocumentPointerDown(event: PointerEvent): void {
  const target = event.target
  pointerDownInPanelContext = target instanceof Element && isPanelContextTarget(target)
}

function onPanelOutsideClick(event: MouseEvent): void {
  if (!rightPanelVisible.value) return

  const target = event.target
  if (!(target instanceof Element)) return

  if (pointerDownInPanelContext) return
  if (isPanelContextTarget(target)) return

  closeRightPanel()
}

onMounted(() => {
  mounted = true
  ganttNowMs.value = Date.now()
  ganttNowTimer = setInterval(() => {
    ganttNowMs.value = Date.now()
  }, 60000)
  document.addEventListener('click', closeGanttTickTooltip)
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('click', onPanelOutsideClick)
  void loadDomains()
})

watch(
  () => user.value?.id,
  () => {
    if (!mounted) return
    selectedDomainId.value = null
    selectedPlanKey.value = null
    rightPanelKind.value = null
    rightPanelOpen.value = false
    void loadDomains()
  }
)

onBeforeUnmount(() => {
  stopSlotAutoScroll()
  document.removeEventListener('click', closeGanttTickTooltip)
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('click', onPanelOutsideClick)
  if (ganttNowTimer) {
    clearInterval(ganttNowTimer)
    ganttNowTimer = null
  }
  if (previewTimer) {
    clearTimeout(previewTimer)
    previewTimer = null
  }
  previewAbort?.abort()
  previewAbort = null
  resetExplanation()
})
</script>

<template>
  <ConstructPanels
    data-domains-panels
    left-title="Домены"
    :main-title="mainTitle"
    :right-title="rightPanelTitle"
    :display-right="rightPanelVisible"
    :display-viewport-selector="false"
    :default-left-width="320"
    :min-left-width="260"
    :max-left-width="520"
    :default-right-width="460"
    :min-right-width="360"
    :max-right-width="900"
  >
    <template #left>
      <div class="space-y-3 p-3">
        <UButton
          to="/domains"
          icon="i-lucide-arrow-left"
          label="Выйти из песочницы"
          color="success"
          size="md"
          variant="solid"
          block
        />

        <UAlert
          v-if="queryWarning"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Ссылка на домен неактуальна"
          :description="queryWarning"
        />

        <UAlert
          v-if="domainErrors.length > 0 && !domainsLoading"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Не все домены удалось загрузить"
        >
          <template #description>
            <ul class="list-inside list-disc space-y-0.5">
              <li
                v-for="message in domainErrors"
                :key="message"
              >
                {{ message }}
              </li>
            </ul>
          </template>
          <template #actions>
            <UButton
              color="neutral"
              variant="soft"
              size="xs"
              label="Повторить"
              @click="loadDomains"
            />
          </template>
        </UAlert>

        <div
          v-if="domainsLoading"
          class="space-y-2"
        >
          <USkeleton
            v-for="row in 3"
            :key="row"
            class="h-9 w-full rounded-md"
          />
        </div>

        <p
          v-else-if="domains.length === 0"
          class="py-4 text-center text-xs text-muted"
        >
          Нет доступных доменов
        </p>

        <ul
          v-else
          class="space-y-1"
        >
          <li
            v-for="domain in domains"
            :key="domain.id"
            class="space-y-1"
          >
            <button
              type="button"
              data-domain-row
              class="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-[var(--ui-bg-elevated,#f9fafb)]"
              :class="selectedDomainId === domain.id
                ? 'bg-[var(--ui-bg-elevated,#f9fafb)]'
                : ''"
              @click="onDomainClick(domain)"
            >
              <UIcon
                name="i-lucide-chevron-right"
                class="size-4 shrink-0 text-muted transition-transform"
                :class="selectedDomainId === domain.id ? 'rotate-90' : ''"
              />
              <span class="min-w-0 flex-1 truncate text-sm font-medium text-highlighted">
                {{ domain.title }}
              </span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ domain.type === 'personal' ? 'Личный' : 'Учитель' }}
              </UBadge>
            </button>

            <div
              v-if="selectedDomainId === domain.id"
              class="ms-3 space-y-1 border-s border-default ps-3 pb-1"
            >
              <p
                v-if="workspace.plans.length === 0"
                class="py-1 text-xs text-muted"
              >
                Добавьте курс, чтобы примерить его к расписанию домена
              </p>

              <ul
                v-else
                class="space-y-0.5"
              >
                <li
                  v-for="(plan, index) in workspace.plans"
                  :key="plan.key"
                >
                  <div
                    data-plan-row
                    class="flex items-center gap-0.5 rounded-md transition-colors"
                    :class="selectedPlanKey === plan.key
                      ? 'bg-primary/10 text-primary'
                      : 'text-default hover:bg-[var(--ui-bg-elevated,#f9fafb)]'"
                  >
                    <button
                      type="button"
                      class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-2 py-1.5 text-left"
                      @click="onPlanClick(plan)"
                    >
                      <span
                        class="size-2.5 shrink-0 rounded-full"
                        :style="{ backgroundColor: planColor(plan.colorIndex) }"
                        aria-hidden="true"
                      />
                      <span class="min-w-0 flex-1 truncate text-xs font-medium">
                        {{ plan.title || 'Без названия' }}
                      </span>
                      <UIcon
                        v-if="resultPlanByKey[plan.key]?.status === 'error' || planErrors[plan.key]"
                        name="i-lucide-triangle-alert"
                        class="size-3.5 shrink-0 text-error"
                      />
                      <span
                        v-else-if="resultPlanByKey[plan.key]"
                        class="shrink-0 text-[11px] text-muted"
                      >
                        {{ resultPlanByKey[plan.key]?.scheduled_lessons ?? 0 }}/{{ plan.lessonsCount }}
                      </span>
                    </button>

                    <div class="flex shrink-0 items-center">
                      <UButton
                        icon="i-lucide-arrow-up"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        square
                        title="Переместить выше"
                        aria-label="Переместить выше"
                        :disabled="index === 0"
                        @click.stop="movePlan(index, -1)"
                      />
                      <UButton
                        icon="i-lucide-arrow-down"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        square
                        title="Переместить ниже"
                        aria-label="Переместить ниже"
                        :disabled="index === workspace.plans.length - 1"
                        @click.stop="movePlan(index, 1)"
                      />
                      <UButton
                        icon="i-lucide-trash-2"
                        color="error"
                        variant="ghost"
                        size="xs"
                        square
                        title="Удалить курс"
                        aria-label="Удалить курс"
                        @click.stop="removePlan(plan.key)"
                      />
                    </div>
                  </div>
                </li>
              </ul>
            </div>
          </li>
        </ul>
      </div>
    </template>

    <template #main-header-right>
      <UButton
        icon="i-lucide-plus"
        label="Добавить курс"
        color="primary"
        variant="solid"
        size="sm"
        data-panel-trigger
        title="Добавить виртуальный курс"
        :disabled="!selectedDomain || workspace.plans.length >= SANDBOX_MAX_PLANS"
        @click="openAddPlan"
      />
    </template>

    <template #main>
      <div class="space-y-4 p-4 sm:p-6">
        <div class="space-y-2">
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              v-if="selectedDomain"
              icon="i-lucide-rotate-ccw"
              label="Очистить сценарий"
              color="neutral"
              variant="soft"
              size="sm"
              :disabled="workspace.plans.length === 0"
              @click="clearScenario"
            />
          </div>
          <p class="max-w-3xl text-sm text-muted">
            Реальные планы и курсы не изменяются. Расчёт идёт по текущим правилам
            домена и текущему фону
          </p>
        </div>

        <UCard v-if="domainsLoading">
          <div class="space-y-4">
            <USkeleton class="h-10 w-full" />
            <USkeleton class="h-64 w-full" />
          </div>
        </UCard>

        <UCard v-else-if="domains.length === 0">
          <div class="flex flex-col items-center gap-3 py-8 text-center">
            <UIcon
              name="i-lucide-flask-conical"
              class="size-8 text-muted"
            />
            <div class="space-y-1">
              <p class="text-sm font-medium text-highlighted">
                Нет доступных доменов
              </p>
              <p class="text-sm text-muted">
                Для песочницы нужен доступный личный или учительский домен.
              </p>
            </div>
            <UButton
              to="/domains"
              label="Перейти к доменам"
              color="neutral"
              variant="soft"
            />
          </div>
        </UCard>

        <template v-else>
          <UCard
            :ui="{ root: 'overflow-visible' }"
            style="overflow: visible"
          >
            <template #header>
              <div class="space-y-3">
                <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div class="flex flex-wrap items-end gap-3">
                    <UFormField label="Период">
                      <div class="w-64">
                        <USelect
                          v-model="viewModeModel"
                          :items="VIEW_PERIOD_OPTIONS"
                          value-key="value"
                          label-key="label"
                          class="w-full"
                        />
                      </div>
                    </UFormField>
                    <UFormField
                      v-if="viewModeModel === 'custom'"
                      label="Диапазон"
                    >
                      <div class="w-72">
                        <DomainsDateRangePickerField
                          v-model="viewRangeModel"
                          aria-label="Выбрать диапазон дат отображения"
                        />
                      </div>
                    </UFormField>
                    <p class="pb-1.5 text-xs text-muted">
                      {{ formatSandboxLocalDate(workspace.viewFrom) }} — {{ formatSandboxLocalDate(workspace.viewTo) }}
                      <span class="ml-1">· Локальные даты домена {{ selectedDomain?.timezone ?? '' }}</span>
                    </p>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <UBadge
                      color="neutral"
                      variant="subtle"
                    >
                      В фоне: {{ previewResult?.background_plan_count ?? '—' }} реальных планов
                    </UBadge>
                    <UButton
                      icon="i-lucide-refresh-cw"
                      label="Пересчитать"
                      :loading="previewLoading"
                      @click="schedulePreview(0)"
                    />
                    <UButton
                      v-if="sandboxComments.length > 0"
                      icon="i-lucide-message-square-text"
                      color="neutral"
                      variant="soft"
                      square
                      title="Комментарии к расчёту"
                      aria-label="Комментарии к расчёту"
                      @click="commentsOpen = true"
                    />
                  </div>
                </div>

                <p class="text-xs text-muted">
                  Расчёт использует текущие правила домена и текущие реальные
                  планы. Если реальные данные изменились в другом месте,
                  нажмите «Пересчитать».
                </p>

                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-medium text-muted">
                    Представление
                  </span>
                  <div
                    class="inline-flex rounded-lg border border-default bg-elevated p-1"
                    role="tablist"
                    aria-label="Представление расписания"
                  >
                    <button
                      type="button"
                      role="tab"
                      class="cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors"
                      :class="scheduleView === 'gantt'
                        ? 'bg-default text-highlighted shadow-sm'
                        : 'text-muted hover:text-highlighted'"
                      :aria-selected="scheduleView === 'gantt'"
                      @click="scheduleView = 'gantt'"
                    >
                      Диаграмма Ганта
                    </button>
                    <button
                      type="button"
                      role="tab"
                      class="cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors"
                      :class="scheduleView === 'grid'
                        ? 'bg-default text-highlighted shadow-sm'
                        : 'text-muted hover:text-highlighted'"
                      :aria-selected="scheduleView === 'grid'"
                      @click="scheduleView = 'grid'"
                    >
                      Расписание
                    </button>
                  </div>
                </div>
              </div>
            </template>

            <div class="space-y-4">
              <UAlert
                v-if="workspace.plans.length === 0"
                color="info"
                variant="subtle"
                icon="i-lucide-flask-conical"
                title="Добавьте курс, чтобы примерить его к расписанию домена"
              />

              <div
                v-if="previewLoading"
                class="flex items-center gap-2 text-xs text-muted"
              >
                <UIcon
                  name="i-lucide-loader-circle"
                  class="size-4 animate-spin"
                />
                Расчёт…
              </div>

              <UAlert
                v-if="previewError"
                color="error"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                title="Не удалось выполнить предпросмотр"
              >
                <template #description>
                  <div class="space-y-1">
                    <p>{{ previewError.message }}</p>
                    <ul
                      v-if="previewError.details.length > 0"
                      class="list-inside list-disc space-y-0.5"
                    >
                      <li
                        v-for="(detail, index) in previewError.details"
                        :key="index"
                      >
                        {{ detail }}
                      </li>
                    </ul>
                  </div>
                </template>
                <template #actions>
                  <UButton
                    color="neutral"
                    variant="soft"
                    size="xs"
                    label="Повторить"
                    @click="schedulePreview(0)"
                  />
                </template>
              </UAlert>

              <div
                v-if="previewResult && workspace.plans.length > 0"
                class="grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                <div
                  v-for="plan in workspace.plans"
                  :key="plan.key"
                  class="rounded-md border p-2 text-xs"
                  :class="(planErrors[plan.key] || resultPlanByKey[plan.key]?.status === 'error')
                    ? 'border-error'
                    : 'border-default'"
                >
                  <div class="flex items-center gap-2">
                    <span
                      class="size-2.5 shrink-0 rounded-full"
                      :style="{ backgroundColor: planColor(plan.colorIndex) }"
                      aria-hidden="true"
                    />
                    <span class="min-w-0 truncate font-medium text-highlighted">
                      {{ plan.title }}
                    </span>
                  </div>
                  <div class="mt-1 text-muted">
                    {{ resultPlanByKey[plan.key]?.scheduled_lessons ?? 0 }} /
                    {{ plan.lessonsCount }} уроков
                    · {{ planEntryDate(plan) }}
                    <template v-if="resultPlanByKey[plan.key]?.date_to">
                      → {{ planEndDate(plan) }}
                    </template>
                  </div>
                  <p
                    v-if="resultPlanByKey[plan.key]?.status === 'error'"
                    class="mt-1 text-error"
                  >
                    {{ resultPlanByKey[plan.key]?.error?.message ?? 'План не удалось разместить' }}
                  </p>
                  <p
                    v-else-if="planErrors[plan.key]"
                    class="mt-1 text-error"
                  >
                    {{ planErrors[plan.key] }}
                  </p>
                </div>
              </div>

              <div
                v-if="previewResult && scheduleView === 'grid'"
                :class="previewLoading ? 'opacity-60 transition-opacity' : ''"
              >
                <div
                  v-if="weeks.length === 0"
                  class="py-8 text-center text-sm text-muted"
                >
                  За выбранный период нет данных для отображения
                </div>

                <div
                  v-else
                  class="space-y-5"
                >
                  <p
                    v-if="isPeriodicalDomain"
                    class="text-xs text-muted"
                  >
                    В домене с периодичным расписанием ручной перенос уроков невозможен.
                  </p>
                  <p
                    v-else
                    class="text-xs text-muted"
                  >
                    Перетаскивайте виртуальные уроки на свободные слоты или слоты
                    других курсов. Слоты с ручными занятиями недоступны для переноса.
                    При агрегации перенос первого или среднего урока переносит весь
                    блок, а последнего урока — только этот урок.
                  </p>

                  <template v-if="isPeriodicalDomain">
                    <div
                      v-if="usesFullWeekCalendar"
                      class="grid sticky top-0 z-10 border-b border-default bg-[var(--ui-bg,#ffffff)]"
                      :style="{ gridTemplateColumns: '64px repeat(7, minmax(0, 1fr))' }"
                    >
                      <div />
                      <div
                        v-for="weekday in WEEKDAY_HEADERS"
                        :key="weekday"
                        class="px-2 py-1 text-left text-[11px] font-bold"
                        :class="weekday === 'Сб' || weekday === 'Вс' ? 'text-error' : 'text-muted'"
                      >
                        {{ weekday }}
                      </div>
                    </div>

                    <div
                      v-for="calendar in calendarWeeks"
                      :key="calendar.week.key"
                    >
                      <div
                        v-if="!usesFullWeekCalendar"
                        class="mb-2 text-xs font-medium text-muted"
                      >
                        {{ calendar.week.label }}
                      </div>

                      <div class="overflow-hidden">
                        <div
                          class="grid"
                          :style="{ gridTemplateColumns: `64px repeat(${calendar.week.days.length}, minmax(0, 1fr))` }"
                          @mouseleave="hoveredCalendarRowKey = null"
                        >
                          <div
                            class="border-b border-r border-default px-2 py-2"
                            :style="{ gridColumn: '1', gridRow: '1' }"
                            @mouseover="hoveredCalendarRowKey = null"
                          />
                          <div
                            v-for="(day, dayIndex) in calendar.week.days"
                            :key="day.date"
                            class="border-b border-default px-2 py-2"
                            :class="dayIndex === calendar.week.days.length - 1 ? '' : 'border-r'"
                            :style="{ gridColumn: `${dayIndex + 2}`, gridRow: '1' }"
                            @mouseover="hoveredCalendarRowKey = null"
                          >
                            <div class="flex min-w-0 items-baseline gap-1">
                              <span
                                v-if="!usesFullWeekCalendar"
                                class="shrink-0 text-[10px]"
                                :class="day.holiday || isSandboxWeekend(day.date) ? 'text-error' : 'text-muted'"
                              >
                                {{ sandboxWeekdayLabel(day.date) }}
                              </span>
                              <span
                                class="shrink-0 text-sm font-bold leading-none"
                                :class="day.holiday || isSandboxWeekend(day.date) ? 'text-error' : 'text-highlighted'"
                              >
                                {{ sandboxDateParts(day.date).day }}
                              </span>
                              <span class="truncate text-[10px] text-muted">
                                {{ sandboxDateParts(day.date).rest }}
                              </span>
                            </div>
                          </div>

                          <template
                            v-for="(row, rowIndex) in calendar.rows"
                            :key="row.start"
                          >
                            <div
                              class="border-r border-default px-2 py-1 text-right font-mono text-[11px] tabular-nums text-muted transition-colors"
                              :class="[
                                rowIndex === calendar.rows.length - 1 ? '' : 'border-b',
                                hoveredCalendarRowKey === slotRowKey(calendar.week.key, row.start) ? 'bg-elevated/50' : ''
                              ]"
                              :style="{ gridColumn: '1', gridRow: `${rowIndex + 2}` }"
                              @mouseover="hoveredCalendarRowKey = slotRowKey(calendar.week.key, row.start)"
                            >
                              {{ row.start }}
                            </div>
                            <div
                              v-for="(cell, cellIndex) in row.cells"
                              :key="cell.day.date"
                              class="min-w-0 border-default p-1 transition-colors"
                              :class="[
                                cellIndex === row.cells.length - 1 ? '' : 'border-r',
                                rowIndex === calendar.rows.length - 1 ? '' : 'border-b',
                                hoveredCalendarRowKey === slotRowKey(calendar.week.key, row.start) ? 'bg-elevated/50' : ''
                              ]"
                              :style="{ gridColumn: `${cellIndex + 2}`, gridRow: `${rowIndex + 2}` }"
                              @mouseover="hoveredCalendarRowKey = slotRowKey(calendar.week.key, row.start)"
                            >
                              <div
                                v-if="cell.slot && cell.slot.entries.length > 0"
                                class="flex min-w-0 items-start gap-1"
                              >
                                <div
                                  data-slot-scroll
                                  class="min-w-0 flex-1 space-y-1 overflow-x-auto"
                                  @mouseenter="onSlotContentEnter"
                                  @mouseleave="onSlotContentLeave"
                                >
                                  <div
                                    v-for="(entry, entryIndex) in orderedEntries(cell.slot.entries)"
                                    :key="entryIndex"
                                    class="flex w-max min-w-full cursor-pointer items-center gap-1 whitespace-nowrap rounded-sm px-1 py-0.5 text-xs"
                                    :class="entry.kind === 'background'
                                      ? 'text-muted'
                                      : 'text-highlighted'"
                                    :style="entryStyle(entry)"
                                    :title="entryLabel(entry)"
                                    @click="onEntryClick(entry, $event)"
                                  >
                                    <button
                                      type="button"
                                      class="inline-flex cursor-pointer items-center rounded p-0.5 text-muted transition-colors hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                                      title="Почему этот урок здесь?"
                                      aria-label="Почему этот урок здесь?"
                                      :disabled="previewLoading"
                                      @mousedown.stop
                                      @click.stop="openSlotExplanation(cell.day, cell.slot, entry)"
                                    >
                                      <UIcon
                                        name="i-lucide-message-square-text"
                                        class="size-3.5"
                                      />
                                    </button>
                                    <span class="font-medium">{{ entryLabel(entry) }}</span>
                                    <span class="opacity-70">· урок {{ entry.lesson_number }}</span>
                                    <button
                                      v-if="entry.kind === 'sandbox' && isEntryManual(entry)"
                                      type="button"
                                      class="inline-flex cursor-pointer items-center rounded p-0.5 text-error transition-colors hover:bg-error/10"
                                      title="Снять ручную постановку"
                                      aria-label="Снять ручную постановку"
                                      @mousedown.stop
                                      @click.stop="removeManualSchedule(entry)"
                                    >
                                      <UIcon
                                        name="i-lucide-pin"
                                        class="size-3"
                                      />
                                    </button>
                                  </div>
                                </div>
                                <button
                                  v-if="cell.slot.conflict"
                                  type="button"
                                  class="shrink-0 inline-flex cursor-pointer items-center rounded p-0.5 text-warning transition-colors hover:bg-warning/10"
                                  title="Конфликт в слоте"
                                  aria-label="Конфликт в слоте"
                                  @click.stop="openSlotConflict(cell.day.date, cell.slot)"
                                >
                                  <UIcon
                                    name="i-lucide-triangle-alert"
                                    class="size-3.5"
                                  />
                                </button>
                              </div>
                            </div>
                          </template>

                          <template
                            v-for="(day, dayIndex) in calendar.week.days"
                            :key="'holiday-' + day.date"
                          >
                            <div
                              v-if="day.holiday"
                              class="pointer-events-none z-[1] m-1 flex items-center justify-center rounded-md border border-error/30 bg-[var(--ui-bg,#ffffff)] px-2 text-center text-xs font-medium text-error"
                              :style="{
                                gridColumn: `${dayIndex + 2}`,
                                gridRow: `2 / span ${Math.max(calendar.rows.length, 1)}`
                              }"
                            >
                              {{ day.holiday_title || 'Праздник' }}
                            </div>
                          </template>
                        </div>
                      </div>

                      <div
                        v-if="calendar.rows.length === 0 && !calendar.week.days.some(day => day.holiday)"
                        class="mt-2 text-center text-xs text-muted"
                      >
                        Нет уроков
                      </div>
                    </div>
                  </template>

                  <template v-else>
                    <div
                      v-for="week in weeks"
                      :key="week.key"
                    >
                      <div class="mb-2 text-xs font-medium text-muted">
                        {{ week.label }}
                      </div>

                      <div
                        class="grid gap-2"
                        :class="dayGridClass(week.days.length)"
                      >
                        <div
                          v-for="day in week.days"
                          :key="day.date"
                          class="min-w-0 rounded-xl border p-2"
                          :class="day.placeholder
                            ? 'border-dashed border-default/70 bg-elevated/10'
                            : day.holiday
                              ? 'border-error/30 bg-error/5'
                              : 'border-default/60 bg-default'"
                        >
                          <template v-if="day.placeholder">
                            <div class="mb-2 text-xs font-semibold text-muted">
                              {{ formatSandboxLocalDate(day.date) }}, {{ sandboxWeekdayLabel(day.date) }}
                            </div>
                            <div class="flex min-h-20 items-center justify-center rounded-md border border-dashed border-default p-2 text-center text-xs text-muted">
                              Вне периода
                            </div>
                          </template>

                          <div
                            v-if="!day.placeholder"
                            class="mb-2 flex min-w-0 items-baseline gap-1"
                          >
                            <span
                              class="shrink-0 text-[10px]"
                              :class="day.holiday || isSandboxWeekend(day.date) ? 'text-error' : 'text-muted'"
                            >
                              {{ sandboxWeekdayLabel(day.date) }}
                            </span>
                            <span
                              class="shrink-0 text-sm font-bold leading-none"
                              :class="day.holiday || isSandboxWeekend(day.date) ? 'text-error' : 'text-highlighted'"
                            >
                              {{ sandboxDateParts(day.date).day }}
                            </span>
                            <span class="truncate text-[10px] text-muted">
                              {{ sandboxDateParts(day.date).rest }}
                            </span>
                          </div>

                          <div
                            v-if="!day.placeholder && day.holiday"
                            class="text-xs font-medium text-error"
                          >
                            {{ day.holiday_title || 'Праздник' }}
                          </div>

                          <div
                            v-else-if="!day.placeholder && day.slots.length === 0"
                            class="text-xs text-muted"
                          >
                            Нет доступных слотов
                          </div>

                          <div
                            v-else-if="!day.placeholder"
                            class="space-y-1.5"
                          >
                            <div
                              v-for="slot in day.slots"
                              :key="slot.start"
                              class="rounded-md border p-1.5 transition-shadow"
                              :class="[
                                slot.conflict
                                  ? 'border-warning/60 bg-warning/5'
                                  : slot.entries.length === 0
                                    ? 'border-transparent bg-transparent'
                                    : 'border-default/50 bg-elevated/20',
                                dragPayload && dragValidBaseKeys.has(slot.start) ? 'ring-1 ring-primary/40' : '',
                                dragHoverKeys.has(slot.start) ? 'ring-2 ring-primary bg-primary/10' : ''
                              ]"
                              @dragover="onSlotDragOver(slot, $event)"
                              @dragleave="onSlotDragLeave"
                              @drop="onSlotDrop(slot, $event)"
                            >
                              <div class="flex items-center justify-between gap-2">
                                <div class="font-mono text-xs text-muted">
                                  {{ slot.start_local }}–{{ slot.end_local }}
                                </div>
                                <button
                                  v-if="slot.conflict"
                                  type="button"
                                  class="inline-flex cursor-pointer items-center rounded p-0.5 text-warning transition-colors hover:bg-warning/10"
                                  title="Конфликт в слоте"
                                  aria-label="Конфликт в слоте"
                                  @click.stop="openSlotConflict(day.date, slot)"
                                >
                                  <UIcon
                                    name="i-lucide-triangle-alert"
                                    class="size-3.5"
                                  />
                                </button>
                              </div>

                              <div
                                v-if="slot.entries.length > 0"
                                data-slot-scroll
                                class="mt-1 space-y-1 overflow-x-auto"
                                @mouseenter="onSlotContentEnter"
                                @mouseleave="onSlotContentLeave"
                              >
                                <div
                                  v-for="(entry, entryIndex) in orderedEntries(slot.entries)"
                                  :key="entryIndex"
                                  class="w-max min-w-full whitespace-nowrap rounded-sm border px-1.5 py-1 text-xs"
                                  :class="[
                                    entry.kind === 'background'
                                      ? 'border-default bg-elevated text-muted'
                                      : 'text-highlighted',
                                    entry.kind === 'sandbox' && !previewLoading && !isPeriodicalDomain
                                      ? 'cursor-grab active:cursor-grabbing'
                                      : entry.kind === 'sandbox'
                                        ? 'cursor-pointer'
                                        : ''
                                  ]"
                                  :style="entryStyle(entry)"
                                  :title="entryLabel(entry)"
                                  :draggable="entry.kind === 'sandbox' && !previewLoading && !isPeriodicalDomain"
                                  @click="onEntryClick(entry, $event)"
                                  @dragstart="onEntryDragStart(entry, $event)"
                                  @dragend="clearDragState"
                                >
                                  <button
                                    type="button"
                                    draggable="false"
                                    class="mr-1 inline-flex cursor-pointer items-center rounded p-0.5 align-middle text-muted transition-colors hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                                    title="Почему этот урок здесь?"
                                    aria-label="Почему этот урок здесь?"
                                    :disabled="previewLoading"
                                    @mousedown.stop
                                    @dragstart.prevent.stop
                                    @click.stop="openSlotExplanation(day, slot, entry)"
                                  >
                                    <UIcon
                                      name="i-lucide-message-square-text"
                                      class="size-3.5"
                                    />
                                  </button>
                                  <span class="font-medium">{{ entryLabel(entry) }}</span>
                                  <span class="opacity-80"> · урок {{ entry.lesson_number }}</span>
                                  <button
                                    v-if="entry.kind === 'sandbox' && isEntryManual(entry)"
                                    type="button"
                                    draggable="false"
                                    class="ms-1 inline-flex cursor-pointer items-center rounded p-0.5 align-middle text-error transition-colors hover:bg-error/10"
                                    title="Снять ручную постановку"
                                    aria-label="Снять ручную постановку"
                                    @mousedown.stop
                                    @dragstart.prevent.stop
                                    @click.stop="removeManualSchedule(entry)"
                                  >
                                    <UIcon
                                      name="i-lucide-pin"
                                      class="size-3"
                                    />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </template>
                </div>
              </div>

              <div
                v-if="previewResult && scheduleView === 'gantt'"
                :class="previewLoading ? 'opacity-60 transition-opacity' : ''"
              >
                <div
                  v-if="ganttData.rows.length === 0"
                  class="py-8 text-center text-sm text-muted"
                >
                  Нет данных для диаграммы
                </div>

                <div
                  v-else
                  class="space-y-3"
                  style="touch-action: pan-x pan-y"
                  @wheel="onGanttWheel"
                  @mousemove="onGanttMouseMove"
                  @mouseleave="clearGanttHover"
                  @touchstart="onGanttTouchStart"
                  @touchmove="onGanttTouchMove"
                  @touchend="onGanttTouchEnd"
                  @touchcancel="onGanttTouchEnd"
                >
                  <div
                    v-if="ganttData.rangeStartIso"
                    class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted"
                  >
                    <span>{{ formatSandboxLocalDate(workspace.viewFrom) }}</span>
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-medium text-highlighted">Диаграмма Ганта</span>
                      <UBadge
                        v-if="ganttHoverIso"
                        color="primary"
                        variant="subtle"
                      >
                        {{ formatSandboxDateTimeWithWeekday(ganttHoverIso, displayTimeZone) }}
                      </UBadge>
                      <UBadge
                        color="neutral"
                        variant="subtle"
                      >
                        {{ ganttZoomLabel }}
                      </UBadge>
                      <UButton
                        v-if="ganttZoom > 1"
                        size="xs"
                        color="neutral"
                        variant="link"
                        class="px-0"
                        label="Сбросить масштаб"
                        @click="ganttZoom = 1"
                      />
                    </div>
                    <span>{{ formatSandboxLocalDate(workspace.viewTo) }}</span>
                  </div>

                  <p
                    v-if="ganttData.rangeStartIso"
                    class="text-[11px] text-muted"
                  >
                    Колесо мыши / пинч — масштаб. Shift+колесо, горизонтальный жест или скроллбар — прокрутка.
                  </p>

                  <div
                    ref="ganttScrollRef"
                    class="overflow-x-auto pb-1"
                  >
                    <div
                      class="space-y-2"
                      :style="ganttTrackStyle"
                    >
                      <div
                        v-for="row in ganttData.rows"
                        :key="row.id"
                        class="flex items-center gap-3"
                      >
                        <div class="sticky left-0 z-20 w-36 min-w-0 shrink-0 bg-default pr-2 sm:w-56">
                          <div class="flex items-center gap-1.5">
                            <span
                              v-if="row.kind === 'sandbox'"
                              class="size-2.5 shrink-0 rounded-full"
                              :style="{ backgroundColor: planColor(row.colorIndex) }"
                              aria-hidden="true"
                            />
                            <span
                              v-else
                              class="size-2.5 shrink-0 rounded-sm bg-elevated ring ring-default"
                              aria-hidden="true"
                            />
                            <span class="truncate text-xs font-medium text-highlighted">
                              {{ row.title }}
                            </span>
                          </div>
                          <div class="mt-0.5 truncate text-[11px] text-muted">
                            {{ row.startMs !== null ? formatSandboxDateTime(row.dateFrom, displayTimeZone) : '—' }}
                            <template v-if="row.dateTo">
                              — {{ formatSandboxDateTime(row.dateTo, displayTimeZone) }}
                            </template>
                          </div>
                          <p
                            v-if="row.status === 'error'"
                            class="truncate text-[11px] text-error"
                          >
                            {{ row.errorMessage ?? 'План не удалось разместить' }}
                          </p>
                        </div>

                        <div
                          data-gantt-track
                          class="relative isolate h-8 min-w-0 flex-1 overflow-hidden rounded-md bg-elevated/50"
                        >
                          <div
                            v-if="row.startMs !== null && row.endMs !== null && row.widthPct > 0"
                            class="absolute inset-y-1 rounded-md border"
                            :style="ganttBarStyle(row)"
                            :title="ganttBarTitle(row)"
                          />
                          <span
                            v-for="(segment, segmentIndex) in row.slotSegments"
                            :key="segmentIndex"
                            class="pointer-events-none absolute bottom-1 z-[5] h-1.5 min-w-0.5 rounded-full opacity-80"
                            :style="ganttSegmentStyle(row, segment)"
                            aria-hidden="true"
                          />
                          <button
                            v-for="(tick, tickIndex) in row.slotTicks"
                            :key="tickIndex"
                            type="button"
                            class="absolute inset-y-0 z-10 flex w-3 -translate-x-1/2 cursor-pointer items-center justify-center border-0 bg-transparent p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            :style="ganttPositionStyle(tick.pct)"
                            :aria-label="ganttTickText(tick.iso)"
                            @click.stop="showGanttTickTooltip(tick, $event)"
                          >
                            <span
                              class="block h-full w-0.5 rounded-full"
                              :style="{ backgroundColor: ganttTickColor(row) }"
                              aria-hidden="true"
                            />
                          </button>
                          <span
                            v-if="ganttHoverPct !== null"
                            class="pointer-events-none absolute inset-y-0 z-20 w-px -translate-x-1/2 bg-primary/60"
                            :style="ganttPositionStyle(ganttHoverPct)"
                            aria-hidden="true"
                          />
                          <span
                            v-if="ganttNowPct !== null"
                            class="pointer-events-none absolute inset-y-0 z-30 w-0.5 -translate-x-1/2 bg-error"
                            :style="ganttPositionStyle(ganttNowPct)"
                            aria-hidden="true"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div
                v-if="!previewResult && !previewLoading && !previewError"
                class="py-8 text-center text-sm text-muted"
              >
                Нет данных предпросмотра
              </div>

              <div
                v-if="previewResult"
                class="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-default pt-3 text-xs text-muted"
              >
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="inline-block size-2.5 rounded-sm bg-elevated ring ring-default"
                    aria-hidden="true"
                  />
                  Реальные планы (фон, не изменяются)
                </span>
                <span
                  v-for="plan in workspace.plans"
                  :key="plan.key"
                  class="inline-flex items-center gap-1.5"
                >
                  <span
                    class="inline-block size-2.5 rounded-sm"
                    :style="{ backgroundColor: planColor(plan.colorIndex) }"
                    aria-hidden="true"
                  />
                  {{ plan.title }}
                </span>
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="inline-block h-2.5 w-4 rounded-sm border border-dashed border-default"
                    aria-hidden="true"
                  />
                  Свободный слот
                </span>
              </div>
            </div>
          </UCard>
        </template>
      </div>
    </template>
    <template #right>
      <SettingsPanel
        v-if="rightPanelKind === 'domain' && selectedDomain"
        :domain="selectedDomain"
        disabled
        @updated="replaceDomain"
        @close="closeRightPanel"
      />
      <SandboxPlanPanel
        v-else-if="rightPanelKind === 'plan' && selectedPlan"
        :key="selectedPlan.key"
        :domain="selectedDomain"
        :plan="selectedPlan"
        :remaining-lessons="remainingLessonsForPanel"
        :next-color-index="workspace.colorCursor"
        @saved="onPlanSaved"
        @close="closeRightPanel"
      />
    </template>
  </ConstructPanels>

  <UModal
    v-model:open="slotConflictOpen"
    title="Конфликт в слоте"
    :description="slotConflictDescription"
    :ui="{ content: 'max-w-lg' }"
  >
    <template #body>
      <div
        v-if="slotConflictContext"
        class="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3"
      >
        <UIcon
          name="i-lucide-triangle-alert"
          class="mt-0.5 size-4 shrink-0 text-warning"
        />
        <div class="min-w-0 space-y-1.5 text-sm leading-relaxed text-highlighted">
          <p
            v-for="(paragraph, index) in slotConflictParagraphs"
            :key="index"
          >
            {{ paragraph }}
          </p>
        </div>
      </div>
    </template>

    <template #footer="{ close }">
      <div class="flex w-full justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          label="Закрыть"
          @click="close"
        />
      </div>
    </template>
  </UModal>

  <SandboxAddPlanModal
    v-model:open="addPlanOpen"
    :domain="selectedDomain"
    :remaining-lessons="remainingLessonsForNewPlan"
    :next-color-index="workspace.colorCursor"
    @saved="onPlanSaved"
  />

  <UModal
    v-model:open="commentsOpen"
    title="Комментарии к расчёту"
    :description="sandboxComments.length > 0 ? `Пояснения планировщика: ${sandboxComments.length}` : undefined"
    scrollable
    :ui="{ content: 'max-w-2xl' }"
  >
    <template #body>
      <div
        v-if="parsedSandboxComments.length > 0"
        class="space-y-3"
      >
        <div
          v-for="(comment, index) in parsedSandboxComments"
          :key="index"
          class="rounded-lg border border-default bg-elevated/30 p-3"
        >
          <div
            v-if="comment.subject"
            class="mb-1.5"
          >
            <UBadge
              color="primary"
              variant="subtle"
            >
              {{ comment.subject }}
            </UBadge>
          </div>
          <p class="whitespace-pre-line text-sm leading-relaxed text-highlighted">
            {{ comment.text }}
          </p>
        </div>
      </div>
      <div
        v-else
        class="py-4 text-sm text-muted"
      >
        Комментариев нет
      </div>
    </template>

    <template #footer="{ close }">
      <div class="flex w-full justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          label="Закрыть"
          @click="close"
        />
      </div>
    </template>
  </UModal>

  <UModal
    v-model:open="explanationOpen"
    title="Расшифровка урока"
    :description="explanationDescription || undefined"
    scrollable
    :ui="{ content: 'max-w-3xl' }"
  >
    <template #body>
      <div
        v-if="explanationLoading"
        class="flex items-center gap-2 py-4 text-sm text-muted"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="size-4 animate-spin"
        />
        Загрузка расшифровки…
      </div>

      <UAlert
        v-else-if="explanationError"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="explanationError"
      >
        <template
          v-if="explanationNotFound"
          #actions
        >
          <UButton
            color="neutral"
            variant="soft"
            size="xs"
            label="Пересчитать"
            @click="recalculateFromExplanation"
          />
        </template>
      </UAlert>

      <div
        v-else-if="displayedExplanationEntries.length > 0"
        class="space-y-4"
      >
        <div
          v-if="explainedEntries.length === 0"
          class="py-4 text-sm text-muted"
        >
          Урок стоит по расписанию.
        </div>

        <div
          v-for="(entry, index) in explainedEntries"
          :key="index"
          class="space-y-3 rounded-lg border border-default p-3"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-medium text-highlighted">
              {{ entryLabel(entry) }}
            </span>
            <UBadge
              color="neutral"
              variant="subtle"
            >
              урок {{ entry.lesson_number }}
            </UBadge>
            <UBadge
              v-if="entry.manual === true"
              color="warning"
              variant="subtle"
            >
              вручную
            </UBadge>
          </div>

          <p
            v-if="entry.explanation.summary.trim()"
            class="whitespace-pre-line text-sm leading-relaxed text-highlighted"
          >
            {{ entry.explanation.summary }}
          </p>

          <ol
            v-if="entry.explanation.steps.length > 0"
            class="list-decimal space-y-1 pl-5 text-sm text-muted"
          >
            <li
              v-for="(step, stepIndex) in entry.explanation.steps"
              :key="stepIndex"
            >
              {{ step }}
            </li>
          </ol>

          <details
            v-if="hasAlgorithmTrace(entry)"
            class="rounded-md border border-default bg-elevated/30"
          >
            <summary class="cursor-pointer px-3 py-2 text-xs font-medium text-muted">
              Трасса алгоритма
            </summary>
            <pre class="max-h-80 overflow-auto border-t border-default p-3 text-[11px] leading-relaxed text-muted">{{ formatAlgorithmTrace(entry.explanation.algorithm) }}</pre>
          </details>
        </div>
      </div>

      <div
        v-else
        class="py-4 text-sm text-muted"
      >
        В этом слоте нет уроков
      </div>
    </template>

    <template #footer="{ close }">
      <div class="flex w-full justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          label="Закрыть"
          @click="close"
        />
      </div>
    </template>
  </UModal>

  <Teleport to="body">
    <div
      v-if="ganttTickTooltip"
      class="pointer-events-none fixed z-[80] max-w-xs -translate-x-1/2 -translate-y-full rounded-md border border-default bg-default px-2 py-1 text-center text-xs text-highlighted shadow-lg"
      role="tooltip"
      :style="{
        left: ganttTickTooltip.x + 'px',
        top: ganttTickTooltip.y + 'px'
      }"
    >
      {{ ganttTickTooltip.text }}
    </div>
  </Teleport>
</template>

<style scoped>
[data-domains-panels] :deep(main > header > div:last-child) {
  grid-column: 3;
}

[data-slot-scroll] {
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

[data-slot-scroll]::-webkit-scrollbar {
  display: none;
}
</style>
