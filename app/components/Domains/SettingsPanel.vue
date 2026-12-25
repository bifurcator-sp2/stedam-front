<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import { parseDate } from '@internationalized/date'
import type {
  DomainConstraints,
  DomainDateRange,
  DomainException,
  DomainFillMode,
  DomainHolidaySet,
  DomainLessonDay,
  DomainLessonPeriod,
  DomainLessonSchedule,
  DomainLessonWeek,
  DomainLimits,
  DomainPeriodicityPeriod,
  DomainRuleInfo,
  DomainRuleInfoField,
  DomainScheduleRules,
  DomainSlotDifficultyProfile,
  DomainSubjectRule,
  DomainTemplate,
  DomainUnavailableRange,
  DomainUnavailableSlot,
  DomainWeekdayLimits,
  LearnDomain,
  TimeWindow,
  WeekdayCode
} from '~/types/domain'

interface AvailabilityForm {
  weekdays: WeekdayCode[]
  windows: TimeWindow[]
}

interface LessonPeriodForm {
  duration: number
  break: number
}

interface LessonGridForm {
  start_time: string
  count: number
  baseDuration: number
  baseBreak: number
  durations: Record<number, number>
  breaks: Record<number, number>
}

interface LessonWeekForm extends LessonGridForm {
  days: Partial<Record<WeekdayCode, LessonGridForm>>
}

interface LessonScheduleForm {
  weekdays: WeekdayCode[]
  weeks: LessonWeekForm[]
}

interface TimeGridForm {
  periodicalEnabled: boolean
  periodicalPeriod: DomainPeriodicityPeriod
  periodicalLength: number
  availability: AvailabilityForm[]
  lessonSchedule: LessonScheduleForm
}

interface WeekdayLimitForm {
  maxLessons?: number
  minLessons?: number
  maxWeight?: number
}

interface LimitsForm {
  maxMinutesPerDay: number
  maxLessonsPerDay: number
  maxLessonsPerWeek: number
  minLessonsPerDay: number
  maxWeightPerDay: number
  maxWeightPerWeek: number
  byWeekday: Partial<Record<WeekdayCode, WeekdayLimitForm>>
}

interface DifficultyForm {
  max: Partial<Record<WeekdayCode, Record<number, number>>>
  preferred: Partial<Record<WeekdayCode, Record<number, number>>>
}

interface SequenceForm {
  enabled: boolean
  size: number
  maxWeight: number
}

interface ConstraintsForm {
  maxConsecutive: number
  maxWindowsPerDay: number
  maxWindowsPerWeek: number
  sequence: SequenceForm
}

interface CalendarRuleForm {
  id: number
  include: boolean
  range: boolean
  from: string
  to: string
  weekdays: WeekdayCode[]
  windows: TimeWindow[] | null
}

interface RulesFormState {
  timeGrid: TimeGridForm
  limits: LimitsForm
  difficulty: DifficultyForm
  constraints: ConstraintsForm
  fillMode: DomainFillMode
  holidays: string[]
  calendarRules: CalendarRuleForm[]
  subjects: DomainSubjectRule[]
}

interface CalendarPreviewCell {
  date: string
  day: number
  weekday: WeekdayCode
  isWeekend: boolean
  isHoliday: boolean
  include: boolean
  exclude: boolean
  conflict: boolean
  partial: boolean
  title: string
}

interface GridSlot {
  number: number
  duration: number
  break: number
  start: number
  end: number
  startLabel: string
  endLabel: string
}

interface SettingsValidationErrors {
  title?: string
  timezone?: string
  timeGrid?: string
  limits?: string
  difficulty?: string
  constraints?: string
  calendar?: string
}

const WEEKDAYS: WeekdayCode[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
const WEEKDAY_ORDER: WeekdayCode[] = WEEKDAYS
const WEEKDAY_LABELS: Record<WeekdayCode, string> = {
  MO: 'Пн',
  TU: 'Вт',
  WE: 'Ср',
  TH: 'Чт',
  FR: 'Пт',
  SA: 'Сб',
  SU: 'Вс'
}
const FILL_MODE_OPTIONS: Array<{ label: string, value: DomainFillMode, description: string }> = [
  { label: 'Свободное', value: 'free', description: 'Без дополнительных предпочтений' },
  { label: 'Компактное', value: 'compact', description: 'Минимизировать окна' },
  { label: 'С начала дня', value: 'start', description: 'Приоритет первых занятий' },
  { label: 'С конца дня', value: 'end', description: 'Приоритет последних занятий' },
  { label: 'Полное', value: 'full', description: 'Заполнить все доступные слоты' }
]
const FILL_MODE_LABELS: Record<DomainFillMode, string> = {
  free: 'Свободное',
  compact: 'Компактное',
  start: 'С начала дня',
  end: 'С конца дня',
  full: 'Полное'
}
const compactNumberInputUi = { base: 'px-1 py-1 text-center text-[11px]' }
const bellsLessonInputUi = { base: 'h-8 w-full px-1 py-0 text-center text-[11px]' }
const bellsLessonInputSpecialUi = { base: 'h-8 w-full px-1 py-0 text-center text-[11px] bg-success/10 text-success' }
const bellsBreakInputUi = { base: 'h-6 w-full px-1 py-0 text-center text-[11px]' }
const bellsBreakInputSpecialUi = { base: 'h-6 w-full px-1 py-0 text-center text-[11px] bg-warning/10 text-warning' }

let nextCalendarRuleId = 1

const props = defineProps<{
  domain: LearnDomain | null
  disabled?: boolean
  /** Режим черновика песочницы: правила редактируются локально и не сохраняются в домен. */
  draft?: boolean
  /** Исходный черновик правил (например, из localStorage песочницы). */
  initialRules?: DomainScheduleRules | null
}>()

const emit = defineEmits<{
  (e: 'updated', domain: LearnDomain): void
  (e: 'draft', rules: DomainScheduleRules): void
  (e: 'close'): void
}>()

const api = useApi()
const toast = useToast()
const { locale } = useI18n()

const loading = ref(false)
const loadError = ref<string | null>(null)
const formError = ref<string | null>(null)
const saving = ref(false)
const validationErrors = reactive<SettingsValidationErrors>({})

const currentDomain = ref<LearnDomain | null>(null)
const ruleInfo = ref<DomainRuleInfo | null>(null)
const activeWeekIndex = ref(0)
const activeDayIndex = ref(0)
const activeDifficultyLayer = ref<'max' | 'pref'>('max')
const showDifficultyNumbers = ref(true)

const sections = reactive({
  main: true,
  time: true,
  grid: true,
  calendar: true,
  fill: true
})
const bellsOpen = ref(true)

const mainForm = reactive({
  title: '',
  description: '',
  timezone: ''
})

const rulesForm = reactive<RulesFormState>(createEmptyRulesForm())
const savedMain = ref({ title: '', description: '', timezone: '' })
const savedRules = ref<DomainScheduleRules | null>(null)
const initialMainSnapshot = ref('')
const initialRulesSnapshot = ref('')

const holidaySets = ref<DomainHolidaySet[]>([])
const holidaySetsLoading = ref(false)
const holidaySetsError = ref<string | null>(null)
const holidayCalendarOpen = ref(false)

const templates = ref<DomainTemplate[]>([])
const templatesLoading = ref(false)
const templatesError = ref<string | null>(null)

const calendarCursor = ref(currentMonthStartInZone('UTC'))

const ruleEditorOpen = ref(false)
const ruleEditorIndex = ref<number | null>(null)
const ruleEditorError = ref<string | null>(null)
const ruleEditorRef = ref<HTMLElement | null>(null)
const pendingDeleteRuleId = ref<number | null>(null)
const ruleEditor = reactive<CalendarRuleForm>(createEmptyRuleForm())

const cellEdit = reactive({
  active: false,
  layer: 'max' as 'max' | 'pref',
  day: 'MO' as WeekdayCode,
  lessonNumber: 1,
  value: ''
})
const cellEditInput = ref<{ inputRef?: HTMLInputElement | null } | null>(null)
const cellDrag = ref<{
  layer: 'max' | 'pref'
  day: WeekdayCode
  lessonNumber: number
  startY: number
  startValue: number
  hadValue: boolean
  moved: boolean
  pointerId: number
} | null>(null)
const rememberedValues = reactive<Record<string, number>>({})

const activeDifficultyInfo = computed(() => {
  return ruleHint(activeDifficultyLayer.value === 'max'
    ? 'slot_difficulty.fields.max'
    : 'slot_difficulty.fields.preferred')
})
const slotDifficultyInfo = computed(() => ruleHint('slot_difficulty'))
const ruleEditorInfo = computed(() => {
  if (ruleEditor.include) {
    return ruleHint(ruleEditor.range ? 'available_date_ranges' : 'exceptions')
  }
  if (ruleEditor.range) return ruleHint('unavailable_date_ranges')
  return ruleHint(ruleEditor.windows === null ? 'unavailable_dates' : 'unavailable_slots')
})

let loadSeq = 0

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function toRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

function ruleHint(path: string): DomainRuleInfoField | undefined {
  let current: unknown = ruleInfo.value
  for (const segment of path.split('.')) {
    if (!isRecord(current)) return undefined
    current = current[segment]
  }
  return isRecord(current) ? current as DomainRuleInfoField : undefined
}

function toStringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function toFiniteNumber(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function toNonNegativeInt(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback
}

function toPositiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

function normalizeTime(value: unknown, fallback: string): string {
  if (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d/.test(value)) {
    return value.slice(0, 5)
  }
  return fallback
}

function parseTimeToMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function normalizeWeekdays(days: unknown): WeekdayCode[] {
  if (!Array.isArray(days)) return []
  const selected = new Set<WeekdayCode>()
  for (const day of days) {
    if (WEEKDAY_ORDER.includes(day as WeekdayCode)) selected.add(day as WeekdayCode)
  }
  return WEEKDAY_ORDER.filter(day => selected.has(day))
}

function toTimeWindows(raw: unknown): TimeWindow[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map(item => ({
      from: typeof item.from === 'string' ? item.from.slice(0, 5) : '',
      to: typeof item.to === 'string' ? item.to.slice(0, 5) : ''
    }))
}

function windowsPayload(windows: TimeWindow[]): TimeWindow[] {
  return windows.map(item => ({ from: item.from, to: item.to }))
}

function createEmptyGrid(): LessonGridForm {
  return {
    start_time: '08:00',
    count: 6,
    baseDuration: 40,
    baseBreak: 5,
    durations: {},
    breaks: {}
  }
}

function createEmptyWeek(): LessonWeekForm {
  return {
    ...createEmptyGrid(),
    days: {}
  }
}

function createEmptyRuleForm(): CalendarRuleForm {
  return {
    id: 0,
    include: false,
    range: false,
    from: '',
    to: '',
    weekdays: [...WEEKDAYS],
    windows: null
  }
}

function createEmptyTimeGrid(): TimeGridForm {
  return {
    periodicalEnabled: true,
    periodicalPeriod: 'week',
    periodicalLength: 1,
    availability: [
      {
        weekdays: ['MO', 'TU', 'WE', 'TH', 'FR'],
        windows: [{ from: '08:00', to: '14:00' }]
      }
    ],
    lessonSchedule: {
      weekdays: ['MO', 'TU', 'WE', 'TH', 'FR'],
      weeks: [createEmptyWeek()]
    }
  }
}

function createEmptyLimits(): LimitsForm {
  return {
    maxMinutesPerDay: 0,
    maxLessonsPerDay: 6,
    maxLessonsPerWeek: 0,
    minLessonsPerDay: 0,
    maxWeightPerDay: 0,
    maxWeightPerWeek: 0,
    byWeekday: {}
  }
}

function createEmptyConstraints(): ConstraintsForm {
  return {
    maxConsecutive: 0,
    maxWindowsPerDay: 0,
    maxWindowsPerWeek: 0,
    sequence: {
      enabled: false,
      size: 3,
      maxWeight: 12
    }
  }
}

function createEmptyRulesForm(): RulesFormState {
  return {
    timeGrid: createEmptyTimeGrid(),
    limits: createEmptyLimits(),
    difficulty: { max: {}, preferred: {} },
    constraints: createEmptyConstraints(),
    fillMode: 'free',
    holidays: [],
    calendarRules: [],
    subjects: []
  }
}

function periodsFromGrid(grid: LessonGridForm): LessonPeriodForm[] {
  const result: LessonPeriodForm[] = []
  const count = Math.max(1, Math.floor(Number(grid.count) || 1))
  for (let number = 1; number <= count; number += 1) {
    result.push({
      duration: grid.durations[number] ?? grid.baseDuration,
      break: grid.breaks[number] ?? grid.baseBreak
    })
  }
  return result
}

function parseLessonGrid(source: unknown, fallback?: LessonGridForm): LessonGridForm {
  const raw = isRecord(source) ? source : {}
  const fallbackGrid = fallback ?? createEmptyGrid()
  const periodsRaw = toRecordArray(raw.lessons)
  const periods: LessonPeriodForm[] = periodsRaw.length > 0
    ? periodsRaw.map(lesson => ({
        duration: toPositiveInt(lesson.duration, 40),
        break: toNonNegativeInt(lesson.break, 5)
      }))
    : periodsFromGrid(fallbackGrid)

  const baseDuration = periods[0]?.duration ?? fallbackGrid.baseDuration
  const baseBreak = periods[0]?.break ?? fallbackGrid.baseBreak
  const durations: Record<number, number> = {}
  const breaks: Record<number, number> = {}
  periods.forEach((period, index) => {
    if (period.duration !== baseDuration) durations[index + 1] = period.duration
    if (period.break !== baseBreak) breaks[index + 1] = period.break
  })

  return {
    start_time: normalizeTime(raw.start_time, fallbackGrid.start_time),
    count: periods.length,
    baseDuration,
    baseBreak,
    durations,
    breaks
  }
}

function parseLessonWeek(source: unknown): LessonWeekForm {
  const raw = isRecord(source) ? source : {}
  const base = parseLessonGrid(raw)
  const days: Partial<Record<WeekdayCode, LessonGridForm>> = {}
  if (isRecord(raw.days)) {
    for (const day of WEEKDAYS) {
      const dayRaw = raw.days[day]
      if (isRecord(dayRaw)) days[day] = parseLessonGrid(dayRaw, base)
    }
  }
  return { ...base, days }
}

function availabilityWeekdays(availability: AvailabilityForm[]): WeekdayCode[] {
  const selected = new Set<WeekdayCode>()
  for (const row of availability) {
    for (const day of row.weekdays) selected.add(day)
  }
  return WEEKDAY_ORDER.filter(day => selected.has(day))
}

function availabilityStartTime(availability: AvailabilityForm[]): string {
  for (const row of availability) {
    for (const window of row.windows) {
      if (parseTimeToMinutes(window.from) !== null) return window.from
    }
  }
  return '08:00'
}

function createDefaultLessonSchedule(availability: AvailabilityForm[]): LessonScheduleForm {
  const weekdays = availabilityWeekdays(availability)
  const grid = createEmptyGrid()
  grid.start_time = availabilityStartTime(availability)
  return {
    weekdays: weekdays.length > 0 ? weekdays : ['MO', 'TU', 'WE', 'TH', 'FR'],
    weeks: [{ ...grid, days: {} }]
  }
}

function parseLessonSchedule(source: unknown, availability: AvailabilityForm[]): LessonScheduleForm {
  const fallback = createDefaultLessonSchedule(availability)
  if (!isRecord(source)) return fallback
  const parsedWeekdays = normalizeWeekdays(source.weekdays)
  const weekdays = parsedWeekdays.length > 0 ? parsedWeekdays : fallback.weekdays
  const weeksRaw = toRecordArray(source.weeks)
  const weeks = weeksRaw.length > 0 ? weeksRaw.map(parseLessonWeek) : fallback.weeks
  return { weekdays, weeks }
}

function parseTimeGrid(rules: Record<string, unknown>): TimeGridForm {
  const availability: AvailabilityForm[] = toRecordArray(rules.availability).map(row => ({
    weekdays: normalizeWeekdays(row.weekdays),
    windows: toTimeWindows(row.windows)
  }))
  const rawPeriodical = isRecord(rules.periodical) ? rules.periodical : {}
  const periodicalEnabled = typeof rawPeriodical.enabled === 'boolean' ? rawPeriodical.enabled : true
  const rawPeriod = rawPeriodical.period
  const periodicalPeriod: DomainPeriodicityPeriod = rawPeriod === 'month' || rawPeriod === 'year'
    ? rawPeriod
    : 'week'
  const rawLength = Number(rawPeriodical.periodLength)
  const periodicalLength = Number.isInteger(rawLength) && rawLength > 0 ? rawLength : 1

  return {
    periodicalEnabled,
    periodicalPeriod,
    periodicalLength,
    availability,
    lessonSchedule: parseLessonSchedule(rules.lesson_schedule, availability)
  }
}

function parseLimits(source: unknown): LimitsForm {
  const raw = isRecord(source) ? source : {}
  const rawByWeekday = isRecord(raw.by_weekday) ? raw.by_weekday : {}
  const byWeekday: Partial<Record<WeekdayCode, WeekdayLimitForm>> = {}
  for (const day of WEEKDAYS) {
    const entryRaw = rawByWeekday[day]
    if (!isRecord(entryRaw)) continue
    const entry: WeekdayLimitForm = {}
    if (Object.prototype.hasOwnProperty.call(entryRaw, 'max_lessons')) {
      entry.maxLessons = toNonNegativeInt(entryRaw.max_lessons, 0)
    }
    if (Object.prototype.hasOwnProperty.call(entryRaw, 'min_lessons')) {
      entry.minLessons = toNonNegativeInt(entryRaw.min_lessons, 0)
    }
    if (Object.prototype.hasOwnProperty.call(entryRaw, 'max_weight')) {
      entry.maxWeight = Math.max(0, toFiniteNumber(entryRaw.max_weight, 0))
    }
    if (Object.keys(entry).length > 0) byWeekday[day] = entry
  }

  return {
    maxMinutesPerDay: toNonNegativeInt(raw.max_minutes_per_day, 0),
    maxLessonsPerDay: toNonNegativeInt(raw.max_lessons_per_day, 6),
    maxLessonsPerWeek: toNonNegativeInt(raw.max_lessons_per_week, 0),
    minLessonsPerDay: toNonNegativeInt(raw.min_lessons_per_day, 0),
    maxWeightPerDay: Math.max(0, toFiniteNumber(raw.max_weight_per_day, 0)),
    maxWeightPerWeek: Math.max(0, toFiniteNumber(raw.max_weight_per_week, 0)),
    byWeekday
  }
}

function parseDifficultyMap(source: unknown): Partial<Record<WeekdayCode, Record<number, number>>> {
  if (!isRecord(source)) return {}
  const result: Partial<Record<WeekdayCode, Record<number, number>>> = {}
  for (const day of WEEKDAYS) {
    const dayRaw = source[day]
    if (!isRecord(dayRaw)) continue
    const entries: Record<number, number> = {}
    for (const [key, value] of Object.entries(dayRaw)) {
      const lessonNumber = Number(key)
      const number = Number(value)
      if (!Number.isInteger(lessonNumber) || lessonNumber < 1 || lessonNumber > 48) continue
      if (!Number.isFinite(number) || number < 0) continue
      entries[lessonNumber] = number
    }
    if (Object.keys(entries).length > 0) result[day] = entries
  }
  return result
}

function parseDifficulty(source: unknown): DifficultyForm {
  const raw = isRecord(source) ? source : {}
  return {
    max: parseDifficultyMap(raw.max),
    preferred: parseDifficultyMap(raw.preferred)
  }
}

function parseConstraints(source: unknown): ConstraintsForm {
  const raw = isRecord(source) ? source : {}
  const rawSequence = isRecord(raw.sequence) ? raw.sequence : null
  return {
    maxConsecutive: toNonNegativeInt(raw.max_consecutive_lessons, 0),
    maxWindowsPerDay: toNonNegativeInt(raw.max_windows_per_day, 0),
    maxWindowsPerWeek: toNonNegativeInt(raw.max_windows_per_week, 0),
    sequence: {
      enabled: rawSequence ? rawSequence.enabled !== false : false,
      size: rawSequence ? Math.min(4, Math.max(2, toPositiveInt(rawSequence.size, 3))) : 3,
      maxWeight: rawSequence
        ? Math.max(0.1, toFiniteNumber(rawSequence.max_weight, 12))
        : 12
    }
  }
}

function parseFillMode(value: unknown): DomainFillMode {
  return value === 'compact' || value === 'start' || value === 'end' || value === 'full'
    ? value
    : 'free'
}

function parseHolidays(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function parseSubjects(value: unknown): DomainSubjectRule[] {
  return toRecordArray(value).map(row => ({
    object: toStringValue(row.object) || 'course',
    object_id: toFiniteNumber(row.object_id, 0),
    weekdays: normalizeWeekdays(row.weekdays),
    windows: toTimeWindows(row.windows)
  }))
}

function newCalendarRule(
  include: boolean,
  range: boolean,
  from: string,
  to: string,
  weekdays: WeekdayCode[] = [...WEEKDAYS],
  windows: TimeWindow[] | null = null
): CalendarRuleForm {
  return { id: nextCalendarRuleId++, include, range, from, to, weekdays, windows }
}

function parseCalendarRules(rules: Record<string, unknown>): CalendarRuleForm[] {
  const items: CalendarRuleForm[] = []

  for (const row of toRecordArray(rules.available_date_ranges)) {
    items.push(newCalendarRule(
      true,
      true,
      toStringValue(row.from),
      toStringValue(row.to),
      Array.isArray(row.weekdays) ? normalizeWeekdays(row.weekdays) : [...WEEKDAYS],
      Array.isArray(row.windows) ? toTimeWindows(row.windows) : null
    ))
  }

  for (const row of toRecordArray(rules.exceptions)) {
    const date = toStringValue(row.date)
    items.push(newCalendarRule(
      true,
      false,
      date,
      date,
      [...WEEKDAYS],
      Array.isArray(row.windows) ? toTimeWindows(row.windows) : null
    ))
  }

  for (const row of toRecordArray(rules.unavailable_date_ranges)) {
    items.push(newCalendarRule(
      false,
      true,
      toStringValue(row.from),
      toStringValue(row.to),
      Array.isArray(row.weekdays) ? normalizeWeekdays(row.weekdays) : [...WEEKDAYS],
      Array.isArray(row.windows) ? toTimeWindows(row.windows) : null
    ))
  }

  for (const date of parseHolidays(rules.unavailable_dates)) {
    items.push(newCalendarRule(false, false, date, date, [...WEEKDAYS], null))
  }

  for (const row of toRecordArray(rules.unavailable_slots)) {
    const date = toStringValue(row.date)
    items.push(newCalendarRule(
      false,
      false,
      date,
      date,
      [...WEEKDAYS],
      toTimeWindows(row.windows)
    ))
  }

  return items
}

function rulesToForm(source: unknown): RulesFormState {
  const rules = isRecord(source) ? source : {}
  return {
    timeGrid: parseTimeGrid(rules),
    limits: parseLimits(rules.limits),
    difficulty: parseDifficulty(rules.slot_difficulty),
    constraints: parseConstraints(rules.constraints),
    fillMode: parseFillMode(rules.fill_mode),
    holidays: parseHolidays(rules.holidays),
    calendarRules: parseCalendarRules(rules),
    subjects: parseSubjects(rules.subjects)
  }
}

function lessonsFromGrid(grid: LessonGridForm): DomainLessonPeriod[] {
  return periodsFromGrid(grid).map(period => ({
    duration: period.duration,
    break: period.break
  }))
}

function difficultyMapToPayload(
  source: Partial<Record<WeekdayCode, Record<number, number>>>,
  keepZero: boolean
): Partial<Record<WeekdayCode, Record<string, number>>> {
  const result: Partial<Record<WeekdayCode, Record<string, number>>> = {}
  for (const day of WEEKDAYS) {
    const entries = source[day]
    if (!entries) continue
    const dayResult: Record<string, number> = {}
    for (const [key, value] of Object.entries(entries)) {
      const lessonNumber = Number(key)
      const number = Number(value)
      if (!Number.isInteger(lessonNumber) || lessonNumber < 1) continue
      if (!Number.isFinite(number) || number < 0) continue
      if (!keepZero && number <= 0) continue
      dayResult[String(lessonNumber)] = number
    }
    if (Object.keys(dayResult).length > 0) result[day] = dayResult
  }
  return result
}

function applyCalendarRulesPayload(rules: CalendarRuleForm[], result: DomainScheduleRules): void {
  const availableDateRanges: DomainDateRange[] = []
  const exceptions: DomainException[] = []
  const unavailableDateRanges: DomainUnavailableRange[] = []
  const unavailableDates: string[] = []
  const unavailableSlots: DomainUnavailableSlot[] = []

  for (const rule of rules) {
    const from = rule.from.trim()
    if (!from) continue
    const to = rule.range ? rule.to.trim() : from

    if (rule.include) {
      if (rule.range) {
        const item: DomainDateRange = { from, to }
        if (rule.windows !== null) item.windows = windowsPayload(rule.windows)
        if (rule.weekdays.length !== 7) item.weekdays = normalizeWeekdays(rule.weekdays)
        availableDateRanges.push(item)
      } else {
        const item: DomainException = { date: from }
        if (rule.windows !== null) item.windows = windowsPayload(rule.windows)
        exceptions.push(item)
      }
      continue
    }

    if (rule.range) {
      const item: DomainUnavailableRange = { from, to }
      if (rule.windows !== null) item.windows = windowsPayload(rule.windows)
      if (rule.weekdays.length !== 7) item.weekdays = normalizeWeekdays(rule.weekdays)
      unavailableDateRanges.push(item)
    } else if (rule.windows === null) {
      unavailableDates.push(from)
    } else {
      unavailableSlots.push({ date: from, windows: windowsPayload(rule.windows) })
    }
  }

  if (availableDateRanges.length > 0) result.available_date_ranges = availableDateRanges
  if (exceptions.length > 0) result.exceptions = exceptions
  if (unavailableDateRanges.length > 0) result.unavailable_date_ranges = unavailableDateRanges
  if (unavailableDates.length > 0) result.unavailable_dates = unavailableDates
  if (unavailableSlots.length > 0) result.unavailable_slots = unavailableSlots
}

function rulesToPayload(state: RulesFormState): DomainScheduleRules {
  const result: DomainScheduleRules = { version: 1 }
  const timeGrid = state.timeGrid

  if (timeGrid.availability.length > 0) {
    result.availability = timeGrid.availability.map(row => ({
      weekdays: normalizeWeekdays(row.weekdays),
      windows: windowsPayload(row.windows)
    }))
  }

  result.availability_mode = timeGrid.periodicalEnabled ? 'lessons_breaks' : 'windows'
  const weekCount = timeGrid.lessonSchedule.weeks.length
  result.periodical = {
    enabled: timeGrid.periodicalEnabled,
    period: weekCount > 1 ? 'week' : timeGrid.periodicalPeriod,
    periodLength: weekCount > 1
      ? weekCount
      : (Number.isInteger(timeGrid.periodicalLength) && timeGrid.periodicalLength > 0
          ? timeGrid.periodicalLength
          : 1)
  }

  if (timeGrid.periodicalEnabled) {
    const schedule: DomainLessonSchedule = {
      weeks: timeGrid.lessonSchedule.weeks.map((week) => {
        const item: DomainLessonWeek = {
          start_time: week.start_time,
          lessons: lessonsFromGrid(week)
        }
        const days: Partial<Record<WeekdayCode, DomainLessonDay>> = {}
        for (const day of WEEKDAYS) {
          const grid = week.days[day]
          if (!grid) continue
          days[day] = {
            start_time: grid.start_time,
            lessons: lessonsFromGrid(grid)
          }
        }
        if (Object.keys(days).length > 0) item.days = days
        return item
      })
    }
    const weekdays = normalizeWeekdays(timeGrid.lessonSchedule.weekdays)
    if (weekdays.length > 0) schedule.weekdays = weekdays
    result.lesson_schedule = schedule
  }

  const limits: DomainLimits = {
    max_minutes_per_day: toFiniteNumber(state.limits.maxMinutesPerDay, 0),
    max_lessons_per_day: toNonNegativeInt(state.limits.maxLessonsPerDay, 0),
    max_lessons_per_week: toNonNegativeInt(state.limits.maxLessonsPerWeek, 0),
    min_lessons_per_day: toNonNegativeInt(state.limits.minLessonsPerDay, 0),
    max_weight_per_day: Math.max(0, toFiniteNumber(state.limits.maxWeightPerDay, 0)),
    max_weight_per_week: Math.max(0, toFiniteNumber(state.limits.maxWeightPerWeek, 0))
  }
  const byWeekday: Partial<Record<WeekdayCode, DomainWeekdayLimits>> = {}
  for (const day of WEEKDAYS) {
    const source = state.limits.byWeekday[day]
    if (!source) continue
    const entry: DomainWeekdayLimits = {}
    if (source.maxLessons !== undefined) entry.max_lessons = toNonNegativeInt(source.maxLessons, 0)
    if (source.minLessons !== undefined) entry.min_lessons = toNonNegativeInt(source.minLessons, 0)
    if (source.maxWeight !== undefined) entry.max_weight = Math.max(0, toFiniteNumber(source.maxWeight, 0))
    if (Object.keys(entry).length > 0) byWeekday[day] = entry
  }
  if (Object.keys(byWeekday).length > 0) limits.by_weekday = byWeekday
  result.limits = limits

  const difficulty: DomainSlotDifficultyProfile = {}
  const max = difficultyMapToPayload(state.difficulty.max, true)
  if (Object.keys(max).length > 0) difficulty.max = max
  const preferred = difficultyMapToPayload(state.difficulty.preferred, false)
  if (Object.keys(preferred).length > 0) difficulty.preferred = preferred
  if (Object.keys(difficulty).length > 0) result.slot_difficulty = difficulty

  const constraints: DomainConstraints = {}
  if (state.constraints.maxConsecutive > 0) {
    constraints.max_consecutive_lessons = toNonNegativeInt(state.constraints.maxConsecutive, 0)
  }
  if (state.constraints.maxWindowsPerDay > 0) {
    constraints.max_windows_per_day = toNonNegativeInt(state.constraints.maxWindowsPerDay, 0)
  }
  if (state.constraints.maxWindowsPerWeek > 0) {
    constraints.max_windows_per_week = toNonNegativeInt(state.constraints.maxWindowsPerWeek, 0)
  }
  if (state.constraints.sequence.enabled) {
    constraints.sequence = {
      enabled: true,
      size: toPositiveInt(state.constraints.sequence.size, 3),
      max_weight: toFiniteNumber(state.constraints.sequence.maxWeight, 0)
    }
  }
  if (Object.keys(constraints).length > 0) result.constraints = constraints

  if (state.fillMode !== 'free') result.fill_mode = state.fillMode

  const holidays = Array.from(new Set(
    state.holidays.map(item => item.trim()).filter(Boolean)
  ))
  if (holidays.length > 0) result.holidays = holidays

  applyCalendarRulesPayload(state.calendarRules, result)

  if (state.subjects.length > 0) {
    result.subjects = state.subjects.map(subject => ({
      object: subject.object || 'course',
      object_id: Number(subject.object_id),
      weekdays: normalizeWeekdays(subject.weekdays),
      windows: windowsPayload(subject.windows)
    }))
  }

  return result
}

function mainSnapshot(): string {
  const description = mainForm.description.trim()
  return JSON.stringify({
    title: mainForm.title.trim(),
    description: description || null,
    timezone: mainForm.timezone.trim()
  })
}

function rulesSnapshot(): string {
  return JSON.stringify(rulesToPayload(rulesForm))
}

function currentMonthStartInZone(timeZone: string): string {
  const today = todayInTimeZone(timeZone || 'UTC')
  try {
    return parseDate(today).set({ day: 1 }).toString()
  } catch {
    return today.slice(0, 7) + '-01'
  }
}

function isLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  try {
    parseDate(value)
    return true
  } catch {
    return false
  }
}

function weekdayCodeOfDate(value: string): WeekdayCode {
  try {
    const index = (parseDate(value).toDate('UTC').getUTCDay() + 6) % 7
    return WEEKDAYS[index] ?? 'MO'
  } catch {
    return 'MO'
  }
}

function validateWindows(windows: TimeWindow[]): string | null {
  for (const window of windows) {
    const from = parseTimeToMinutes(window.from)
    const to = parseTimeToMinutes(window.to)
    if (from === null || to === null) return 'заполните время начала и окончания окна'
    if (from >= to) return 'время начала окна должно быть раньше окончания'
  }
  return null
}

function validateLessonGrid(grid: LessonGridForm, label: string): string | null {
  const start = parseTimeToMinutes(grid.start_time)
  if (start === null) return label + ': укажите время начала в формате ЧЧ:ММ'
  if (!Number.isInteger(grid.count) || grid.count < 1) return label + ': количество занятий должно быть больше 0'
  const periods = periodsFromGrid(grid)
  let cursor = start
  for (let index = 0; index < periods.length; index += 1) {
    const period = periods[index]
    if (!period) continue
    if (!Number.isInteger(period.duration) || period.duration < 1) {
      return label + ', урок ' + (index + 1) + ': длительность должна быть целым числом больше 0'
    }
    if (!Number.isInteger(period.break) || period.break < 0) {
      return label + ', урок ' + (index + 1) + ': перерыв должен быть целым числом не меньше 0'
    }
    cursor += period.duration + period.break
  }
  if (cursor > 1440) return label + ': расписание не помещается в сутки'
  return null
}

function validateTimeGrid(): string | null {
  const timeGrid = rulesForm.timeGrid
  for (const [index, row] of timeGrid.availability.entries()) {
    if (row.weekdays.length === 0) {
      return 'Строка доступности ' + (index + 1) + ': выберите хотя бы один день недели'
    }
    const windowsError = validateWindows(row.windows)
    if (windowsError) return 'Строка доступности ' + (index + 1) + ': ' + windowsError
  }

  if (!timeGrid.periodicalEnabled) return null

  if (timeGrid.lessonSchedule.weekdays.length === 0) {
    return 'Выберите хотя бы один день недели для расписания уроков'
  }
  if (timeGrid.lessonSchedule.weeks.length === 0) {
    return 'Добавьте хотя бы одну неделю цикла'
  }

  for (const [weekIndex, week] of timeGrid.lessonSchedule.weeks.entries()) {
    const label = 'Неделя ' + (weekIndex + 1)
    const weekError = validateLessonGrid(week, label)
    if (weekError) return weekError
    for (const day of WEEKDAYS) {
      const grid = week.days[day]
      if (!grid) continue
      const dayError = validateLessonGrid(grid, label + ', ' + WEEKDAY_LABELS[day])
      if (dayError) return dayError
    }
  }

  return null
}

function dayLimitValue(day: WeekdayCode, key: 'maxLessons' | 'maxWeight' | 'minLessons'): number {
  const override = rulesForm.limits.byWeekday[day]
  if (key === 'maxWeight') {
    return override?.maxWeight ?? rulesForm.limits.maxWeightPerDay
  }
  if (key === 'maxLessons') {
    return override?.maxLessons ?? rulesForm.limits.maxLessonsPerDay
  }
  return override?.minLessons ?? rulesForm.limits.minLessonsPerDay
}

function hasActiveMax(): boolean {
  const limits = rulesForm.limits
  if (limits.maxMinutesPerDay > 0) return true
  if (limits.maxLessonsPerDay > 0) return true
  if (limits.maxLessonsPerWeek > 0) return true
  if (limits.maxWeightPerDay > 0) return true
  if (limits.maxWeightPerWeek > 0) return true
  for (const day of WEEKDAYS) {
    const override = limits.byWeekday[day]
    if ((override?.maxLessons ?? 0) > 0) return true
    if ((override?.maxWeight ?? 0) > 0) return true
  }
  return false
}

function validateLimits(): string | null {
  const limits = rulesForm.limits
  if (!Number.isInteger(limits.maxMinutesPerDay) || limits.maxMinutesPerDay < 0 || limits.maxMinutesPerDay > 720) {
    return 'Максимум минут в день должен быть целым числом от 0 до 720'
  }
  if (!Number.isInteger(limits.maxLessonsPerDay) || limits.maxLessonsPerDay < 0) {
    return 'Максимум уроков в день должен быть целым числом не меньше 0'
  }
  if (!Number.isInteger(limits.maxLessonsPerWeek) || limits.maxLessonsPerWeek < 0) {
    return 'Максимум уроков в неделю должен быть целым числом не меньше 0'
  }
  if (!Number.isInteger(limits.minLessonsPerDay) || limits.minLessonsPerDay < 0) {
    return 'Минимум уроков в день должен быть целым числом не меньше 0'
  }
  if (!Number.isFinite(limits.maxWeightPerDay) || limits.maxWeightPerDay < 0) {
    return 'Предел нагрузки в день должен быть неотрицательным числом'
  }
  if (!Number.isFinite(limits.maxWeightPerWeek) || limits.maxWeightPerWeek < 0) {
    return 'Предел нагрузки в неделю должен быть неотрицательным числом'
  }
  for (const day of WEEKDAYS) {
    const maxLessons = dayLimitValue(day, 'maxLessons')
    const minLessons = dayLimitValue(day, 'minLessons')
    if (!Number.isInteger(maxLessons) || maxLessons < 0 || !Number.isInteger(minLessons) || minLessons < 0) {
      return WEEKDAY_LABELS[day] + ': лимиты уроков должны быть целыми неотрицательными числами'
    }
    if (maxLessons > 0 && minLessons > maxLessons) {
      return WEEKDAY_LABELS[day] + ': минимум уроков превышает максимум'
    }
  }
  if (!hasActiveMax()) {
    return 'Укажите хотя бы один активный максимум: минуты, уроки или предел нагрузки'
  }
  return null
}

function validateDifficulty(): string | null {
  const difficulty = rulesForm.difficulty
  for (const day of WEEKDAYS) {
    const maxEntries = difficulty.max[day] ?? {}
    const preferredEntries = difficulty.preferred[day] ?? {}
    for (const [lessonNumber, value] of Object.entries(maxEntries)) {
      if (!Number.isFinite(value) || value < 0) {
        return WEEKDAY_LABELS[day] + ', урок ' + lessonNumber + ': допустимая сложность должна быть неотрицательным числом'
      }
    }
    for (const [lessonNumber, value] of Object.entries(preferredEntries)) {
      if (!Number.isFinite(value) || value < 0) {
        return WEEKDAY_LABELS[day] + ', урок ' + lessonNumber + ': предпочтительная сложность должна быть неотрицательным числом'
      }
      const max = maxEntries[Number(lessonNumber)]
      if (value > 0 && max !== undefined) {
        if (max <= 0) {
          return WEEKDAY_LABELS[day] + ', урок ' + lessonNumber + ': слот запрещён, предпочтение задать нельзя'
        }
        if (value > max) {
          return WEEKDAY_LABELS[day] + ', урок ' + lessonNumber + ': предпочтение не может превышать максимум'
        }
      }
    }
  }
  return null
}

function validateConstraints(): string | null {
  const constraints = rulesForm.constraints
  if (!Number.isInteger(constraints.maxConsecutive) || constraints.maxConsecutive < 0) {
    return 'Максимум уроков подряд должен быть целым числом не меньше 0'
  }
  if (!Number.isInteger(constraints.maxWindowsPerDay) || constraints.maxWindowsPerDay < 0) {
    return 'Максимум окон в день должен быть целым числом не меньше 0'
  }
  if (!Number.isInteger(constraints.maxWindowsPerWeek) || constraints.maxWindowsPerWeek < 0) {
    return 'Максимум окон в неделю должен быть целым числом не меньше 0'
  }
  if (constraints.sequence.enabled) {
    if (!Number.isInteger(constraints.sequence.size) || constraints.sequence.size < 2 || constraints.sequence.size > 4) {
      return 'Размер последовательной нагрузки должен быть от 2 до 4 уроков'
    }
    if (!Number.isFinite(constraints.sequence.maxWeight) || constraints.sequence.maxWeight <= 0) {
      return 'Максимальная суммарная сложность должна быть больше 0'
    }
  }
  return null
}

function hasMatchingWeekday(from: string, to: string, weekdays: WeekdayCode[]): boolean {
  let cursor = from
  for (let index = 0; index < 7; index += 1) {
    if (cursor > to) return false
    if (weekdays.includes(weekdayCodeOfDate(cursor))) return true
    cursor = addDaysToSandboxLocalDate(cursor, 1)
  }
  return false
}

function validateCalendar(): string | null {
  for (const [index, rule] of rulesForm.calendarRules.entries()) {
    const label = 'Правило ' + (index + 1)
    const from = rule.from.trim()
    const to = rule.range ? rule.to.trim() : from
    if (!isLocalDate(from)) return label + ': укажите корректную дату'
    if (rule.range && !isLocalDate(to)) return label + ': укажите корректную дату окончания'
    if (rule.range && from > to) return label + ': дата начала должна быть раньше даты окончания'
    if (rule.range && rule.weekdays.length === 0) return label + ': выберите хотя бы один день недели'
    if (rule.range && !hasMatchingWeekday(from, to, rule.weekdays)) {
      return label + ': в интервале нет выбранных дней недели'
    }
    if (rule.windows !== null) {
      if (rule.windows.length === 0) return label + ': добавьте окно времени или включите «Весь день»'
      const windowsError = validateWindows(rule.windows)
      if (windowsError) return label + ': ' + windowsError
    }
  }

  const exceptionDates = new Set<string>()
  const unavailableDates = new Set<string>()
  for (const rule of rulesForm.calendarRules) {
    if (rule.include && !rule.range) {
      if (exceptionDates.has(rule.from)) return 'Дата ' + rule.from + ' уже открыта отдельным правилом'
      exceptionDates.add(rule.from)
    }
    if (!rule.include && !rule.range && rule.windows === null) {
      if (unavailableDates.has(rule.from)) return 'Дата ' + rule.from + ' уже закрыта отдельным правилом'
      unavailableDates.add(rule.from)
    }
  }

  return null
}

function clearValidationErrors(): void {
  validationErrors.title = undefined
  validationErrors.timezone = undefined
  validationErrors.timeGrid = undefined
  validationErrors.limits = undefined
  validationErrors.difficulty = undefined
  validationErrors.constraints = undefined
  validationErrors.calendar = undefined
}

function validateMainForm(): boolean {
  if (!mainForm.title.trim()) validationErrors.title = 'Укажите название домена'
  if (!mainForm.timezone.trim()) validationErrors.timezone = 'Укажите часовой пояс домена'
  return !validationErrors.title && !validationErrors.timezone
}

function validateRulesForm(): boolean {
  const timeError = validateTimeGrid()
  if (timeError) validationErrors.timeGrid = timeError

  const limitsError = validateLimits()
  if (limitsError) validationErrors.limits = limitsError

  const difficultyError = validateDifficulty()
  if (difficultyError) validationErrors.difficulty = difficultyError

  const constraintsError = validateConstraints()
  if (constraintsError) validationErrors.constraints = constraintsError

  const calendarError = validateCalendar()
  if (calendarError) validationErrors.calendar = calendarError

  return !validationErrors.timeGrid
    && !validationErrors.limits
    && !validationErrors.difficulty
    && !validationErrors.constraints
    && !validationErrors.calendar
}

function firstValidationMessage(): string {
  return validationErrors.title
    || validationErrors.timezone
    || validationErrors.timeGrid
    || validationErrors.limits
    || validationErrors.difficulty
    || validationErrors.constraints
    || validationErrors.calendar
    || 'Проверьте заполнение настроек домена'
}

const isPersonal = computed(() => currentDomain.value?.type === 'personal')

const gridEditorLink = computed(() => {
  const id = currentDomain.value?.id
  const path = props.draft ? '/domains/sandbox/grid' : '/domains/grid'
  return id ? `${path}?domain=${id}` : path
})

const showGridEditorButton = computed(() => (
  (props.draft === true || !props.disabled)
  && savedRules.value?.periodical?.enabled === true
))

const timezoneOptions = computed(() => {
  const zones = new Set<string>(['UTC'])
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  const supported = intl.supportedValuesOf
  if (typeof supported === 'function') {
    for (const zone of supported('timeZone')) zones.add(zone)
  }
  const current = currentDomain.value?.timezone
  if (current) zones.add(current)
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (browserZone) zones.add(browserZone)
  return Array.from(zones)
    .sort((a, b) => a.localeCompare(b))
    .map(zone => ({ label: zone, value: zone }))
})

const mainDirty = computed(() => mainSnapshot() !== initialMainSnapshot.value)
const rulesDirty = computed(() => {
  if (loading.value) return false
  return rulesSnapshot() !== initialRulesSnapshot.value
})
const isDirty = computed(() => mainDirty.value || rulesDirty.value)
const canSave = computed(() => (
  !loading.value
  && !loadError.value
  && !saving.value
  && !props.disabled
  && isDirty.value
))

const weeks = computed(() => rulesForm.timeGrid.lessonSchedule.weeks)
const currentWeek = computed<LessonWeekForm>(() => {
  const list = weeks.value
  const index = Math.min(Math.max(activeWeekIndex.value, 0), Math.max(list.length - 1, 0))
  return list[index] ?? createEmptyWeek()
})
const activeWeekday = computed<WeekdayCode>(() => WEEKDAYS[activeDayIndex.value] ?? 'MO')
const currentGrid = computed<LessonGridForm>(() => {
  const override = currentWeek.value.days[activeWeekday.value]
  return override ?? currentWeek.value
})
const currentDayOverrideEnabled = computed<boolean>(() => Boolean(currentWeek.value.days[activeWeekday.value]))

function setCurrentDayOverride(value: boolean): void {
  const day = activeWeekday.value
  if (value) {
    currentWeek.value.days[day] = cloneGrid(currentWeek.value)
    return
  }

  const nextDays = { ...currentWeek.value.days }
  Reflect.deleteProperty(nextDays, day)
  currentWeek.value.days = nextDays
}

const dayEditorKey = computed(() => {
  return activeWeekIndex.value + '-' + activeDayIndex.value + '-' + (currentDayOverrideEnabled.value ? 'own' : 'base')
})
const dayInGeneralSchedule = computed(() => {
  return rulesForm.timeGrid.lessonSchedule.weekdays.includes(activeWeekday.value)
})
const scopeText = computed(() => {
  if (currentDayOverrideEnabled.value) return 'Настройки только для ' + WEEKDAY_LABELS[activeWeekday.value]
  return 'Общие параметры для всех дней без индивидуальной сетки'
})

const weekTabItems = computed(() => weeks.value.map((_, index) => ({
  label: 'Неделя ' + (index + 1),
  value: index
})))
const dayTabItems = computed(() => WEEKDAYS.map((day, index) => ({
  label: WEEKDAY_LABELS[day] + (currentWeek.value.days[day] ? ' •' : ''),
  value: index
})))

function cloneGrid(grid: LessonGridForm): LessonGridForm {
  return {
    start_time: grid.start_time,
    count: grid.count,
    baseDuration: grid.baseDuration,
    baseBreak: grid.baseBreak,
    durations: { ...grid.durations },
    breaks: { ...grid.breaks }
  }
}

function cloneWeek(week: LessonWeekForm): LessonWeekForm {
  const days: Partial<Record<WeekdayCode, LessonGridForm>> = {}
  for (const day of WEEKDAYS) {
    const grid = week.days[day]
    if (grid) days[day] = cloneGrid(grid)
  }
  return { ...cloneGrid(week), days }
}

function addWeek(): void {
  const source = weeks.value[weeks.value.length - 1]
  if (!source) return
  weeks.value.push(cloneWeek(source))
  activeWeekIndex.value = weeks.value.length - 1
  rulesForm.timeGrid.periodicalLength = weeks.value.length
  if (rulesForm.timeGrid.periodicalPeriod !== 'week') rulesForm.timeGrid.periodicalPeriod = 'week'
}

function removeWeek(index: number): void {
  if (weeks.value.length <= 1) return
  weeks.value.splice(index, 1)
  rulesForm.timeGrid.periodicalLength = weeks.value.length
  if (activeWeekIndex.value >= weeks.value.length) activeWeekIndex.value = weeks.value.length - 1
}

function setGridCount(grid: LessonGridForm, value: number | null): void {
  const parsed = Number(value)
  const count = Number.isFinite(parsed) ? Math.min(24, Math.max(1, Math.round(parsed))) : 1
  grid.count = count
  for (const key of Object.keys(grid.durations)) {
    if (Number(key) > count) Reflect.deleteProperty(grid.durations, Number(key))
  }
  for (const key of Object.keys(grid.breaks)) {
    if (Number(key) > count) Reflect.deleteProperty(grid.breaks, Number(key))
  }
}

function setGridBaseDuration(grid: LessonGridForm, value: number | null): void {
  const parsed = Number(value)
  const duration = Number.isFinite(parsed) ? Math.min(720, Math.max(1, Math.round(parsed))) : grid.baseDuration
  grid.baseDuration = duration
  for (const [key, current] of Object.entries(grid.durations)) {
    if (current === duration) Reflect.deleteProperty(grid.durations, Number(key))
  }
}

function setGridBaseBreak(grid: LessonGridForm, value: number | null): void {
  const parsed = Number(value)
  const breakMinutes = Number.isFinite(parsed) ? Math.min(720, Math.max(0, Math.round(parsed))) : grid.baseBreak
  grid.baseBreak = breakMinutes
  for (const [key, current] of Object.entries(grid.breaks)) {
    if (current === breakMinutes) Reflect.deleteProperty(grid.breaks, Number(key))
  }
}

function setGridLessonDuration(grid: LessonGridForm, lessonNumber: number, value: number | null): void {
  const parsed = Number(value)
  const duration = Number.isFinite(parsed) ? Math.min(720, Math.max(1, Math.round(parsed))) : grid.baseDuration
  if (duration === grid.baseDuration) Reflect.deleteProperty(grid.durations, lessonNumber)
  else grid.durations[lessonNumber] = duration
}

function setGridLessonBreak(grid: LessonGridForm, lessonNumber: number, value: number | null): void {
  const parsed = Number(value)
  const breakMinutes = Number.isFinite(parsed) ? Math.min(720, Math.max(0, Math.round(parsed))) : grid.baseBreak
  if (breakMinutes === grid.baseBreak) Reflect.deleteProperty(grid.breaks, lessonNumber)
  else grid.breaks[lessonNumber] = breakMinutes
}

function resetGridBells(grid: LessonGridForm): void {
  grid.durations = {}
  grid.breaks = {}
}

function clockLabel(minutes: number): string {
  const dayOffset = Math.floor(minutes / 1440)
  const normalized = ((minutes % 1440) + 1440) % 1440
  const hours = Math.floor(normalized / 60)
  const mins = normalized % 60
  return pad2(hours) + ':' + pad2(mins) + (dayOffset > 0 ? ' +' + dayOffset : '')
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function durationLabel(minutes: number): string {
  return Math.floor(minutes / 60) + ' ч ' + pad2(minutes % 60) + ' м'
}

function gridSlots(grid: LessonGridForm): GridSlot[] {
  const start = parseTimeToMinutes(grid.start_time)
  if (start === null) return []
  const periods = periodsFromGrid(grid)
  const slots: GridSlot[] = []
  let cursor = start
  periods.forEach((period, index) => {
    const duration = period.duration
    const breakMinutes = index === periods.length - 1 ? 0 : period.break
    const end = cursor + duration
    slots.push({
      number: index + 1,
      duration,
      break: periods[index]?.break ?? 0,
      start: cursor,
      end,
      startLabel: clockLabel(cursor),
      endLabel: clockLabel(end)
    })
    cursor = end + breakMinutes
  })
  return slots
}

const currentSlots = computed(() => gridSlots(currentGrid.value))
const currentTotals = computed(() => {
  const slots = currentSlots.value
  if (slots.length === 0) return []
  const study = slots.reduce((sum, slot) => sum + slot.duration, 0)
  const rest = slots.slice(0, -1).reduce((sum, slot) => sum + slot.break, 0)
  const total = (slots[slots.length - 1]?.end ?? 0) - (slots[0]?.start ?? 0)
  return [
    { label: 'Занятия', value: durationLabel(study) },
    { label: 'Перерывы', value: durationLabel(rest) },
    { label: 'Всего', value: durationLabel(total) }
  ]
})

const timeGridBadge = computed(() => {
  if (!rulesForm.timeGrid.periodicalEnabled) {
    return rulesForm.timeGrid.availability.length > 0
      ? 'Окна: ' + rulesForm.timeGrid.availability.length
      : 'Без окон'
  }
  const specialDays = weeks.value.reduce((sum, week) => sum + Object.keys(week.days).length, 0)
  return specialDays > 0 ? 'Особых дней: ' + specialDays : 'Общая сетка'
})

function resetTimeGrid(): void {
  if (!savedRules.value) return
  const saved = rulesToForm(savedRules.value)
  rulesForm.timeGrid = saved.timeGrid
  activeWeekIndex.value = 0
  activeDayIndex.value = 0
  validationErrors.timeGrid = undefined
}

function resetScheduleGrid(): void {
  if (props.disabled || !savedRules.value) return
  const saved = rulesToForm(savedRules.value)
  rulesForm.limits = saved.limits
  rulesForm.difficulty = saved.difficulty
  validationErrors.limits = undefined
  validationErrors.difficulty = undefined
}

function addAvailability(): void {
  rulesForm.timeGrid.availability.push({
    weekdays: ['MO', 'TU', 'WE', 'TH', 'FR'],
    windows: [{ from: '08:00', to: '14:00' }]
  })
}

function removeAvailability(index: number): void {
  rulesForm.timeGrid.availability.splice(index, 1)
}

function applyTemplate(value: string | number | undefined): void {
  if (typeof value !== 'string') return
  const template = templates.value.find(item => item.key === value)
  if (!template) return
  const state = rulesToForm(template.rules)
  rulesForm.timeGrid = state.timeGrid
  activeWeekIndex.value = 0
  activeDayIndex.value = 0
  validationErrors.timeGrid = undefined
}

const templateItems = computed(() => templates.value.map(template => ({
  label: template.title,
  value: template.key
})))
const templateFingerprints = computed(() => templates.value.map(template => ({
  key: template.key,
  fingerprint: JSON.stringify(rulesToForm(template.rules).timeGrid)
})))
const currentTimeGridFingerprint = computed(() => JSON.stringify(rulesForm.timeGrid))
const selectedTemplateKey = computed(() => {
  const match = templateFingerprints.value.find(item => item.fingerprint === currentTimeGridFingerprint.value)
  return match?.key
})
const selectedTemplate = computed(() => {
  if (!selectedTemplateKey.value) return null
  return templates.value.find(template => template.key === selectedTemplateKey.value) ?? null
})

function diffMapValue(day: WeekdayCode): number | undefined {
  const max = rulesForm.difficulty.max[day] ?? {}
  const preferred = rulesForm.difficulty.preferred[day] ?? {}
  const values = [...Object.values(max), ...Object.values(preferred)]
  return values.length > 0 ? Math.max(...values) : undefined
}

const slotWeightCap = computed(() => {
  let cap = 5
  for (const day of WEEKDAYS) {
    const value = diffMapValue(day)
    if (value !== undefined) cap = Math.max(cap, value)
  }
  return Math.max(5, Math.ceil(cap * 10) / 10)
})

function cellMemoryKey(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number): string {
  return layer + ':' + day + ':' + lessonNumber
}

function defaultCellValue(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number): number {
  const remembered = rememberedValues[cellMemoryKey(layer, day, lessonNumber)]
  if (remembered !== undefined) return remembered
  return layer === 'max' ? Math.min(5, slotWeightCap.value) : Math.min(2.5, slotWeightCap.value)
}

function difficultyValue(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number): number | undefined {
  const map = layer === 'max' ? rulesForm.difficulty.max : rulesForm.difficulty.preferred
  return map[day]?.[lessonNumber]
}

function isCellForbidden(day: WeekdayCode, lessonNumber: number): boolean {
  return rulesForm.difficulty.max[day]?.[lessonNumber] === 0
}

function isWeekendDay(day: WeekdayCode): boolean {
  return day === 'SA' || day === 'SU'
}

function isCellDisabled(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number, available: boolean): boolean {
  if (!available) return true
  return layer === 'pref' && isCellForbidden(day, lessonNumber)
}

function cellDisplayValue(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number): string {
  if (!showDifficultyNumbers.value) return ''
  const value = difficultyValue(layer, day, lessonNumber)
  if (value === undefined) return ''
  if (layer === 'pref' && value <= 0) return ''
  return value.toFixed(1)
}

function rememberCell(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number, value: number): void {
  if (value > 0) rememberedValues[cellMemoryKey(layer, day, lessonNumber)] = value
}

function setCellValue(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number, rawValue: number): void {
  if (props.disabled) return
  let value = Number.isFinite(rawValue) ? rawValue : 0
  value = Math.min(slotWeightCap.value, Math.max(0, Math.round(value * 10) / 10))

  if (layer === 'max') {
    const dayMap = rulesForm.difficulty.max[day] ?? (rulesForm.difficulty.max[day] = {})
    dayMap[lessonNumber] = value
    rememberCell('max', day, lessonNumber, value)
    if (value === 0) {
      const preferredMap = rulesForm.difficulty.preferred[day]
      if (preferredMap) Reflect.deleteProperty(preferredMap, lessonNumber)
    } else {
      const preferredMap = rulesForm.difficulty.preferred[day]
      const preferred = preferredMap?.[lessonNumber]
      if (preferred !== undefined && preferred > value) preferredMap![lessonNumber] = value
    }
    return
  }

  if (isCellForbidden(day, lessonNumber)) return
  const max = rulesForm.difficulty.max[day]?.[lessonNumber]
  if (max !== undefined && max > 0) value = Math.min(value, max)
  const dayMap = rulesForm.difficulty.preferred[day] ?? (rulesForm.difficulty.preferred[day] = {})
  if (value <= 0) {
    Reflect.deleteProperty(dayMap, lessonNumber)
    return
  }
  dayMap[lessonNumber] = value
  rememberCell('pref', day, lessonNumber, value)
}

function deleteCellValue(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number): void {
  if (props.disabled) return
  const map = layer === 'max' ? rulesForm.difficulty.max : rulesForm.difficulty.preferred
  const dayMap = map[day]
  if (!dayMap) return
  Reflect.deleteProperty(dayMap, lessonNumber)
}

function toggleCellValue(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number): void {
  if (props.disabled) return
  if (layer === 'max') {
    const current = difficultyValue('max', day, lessonNumber)
    if (current === undefined) setCellValue('max', day, lessonNumber, defaultCellValue('max', day, lessonNumber))
    else if (current === 0) deleteCellValue('max', day, lessonNumber)
    else setCellValue('max', day, lessonNumber, 0)
    return
  }

  if (isCellForbidden(day, lessonNumber)) return
  const current = difficultyValue('pref', day, lessonNumber)
  if (current === undefined || current <= 0) setCellValue('pref', day, lessonNumber, defaultCellValue('pref', day, lessonNumber))
  else deleteCellValue('pref', day, lessonNumber)
}

function isEditingCell(day: WeekdayCode, lessonNumber: number): boolean {
  return cellEdit.active
    && cellEdit.day === day
    && cellEdit.lessonNumber === lessonNumber
    && cellEdit.layer === activeDifficultyLayer.value
}

function setCellEditInput(value: unknown): void {
  cellEditInput.value = (value as { inputRef?: HTMLInputElement | null } | null)
}

async function startCellEdit(day: WeekdayCode, lessonNumber: number): Promise<void> {
  if (props.disabled) return
  const layer = activeDifficultyLayer.value
  const value = difficultyValue(layer, day, lessonNumber)
  cellEdit.active = true
  cellEdit.layer = layer
  cellEdit.day = day
  cellEdit.lessonNumber = lessonNumber
  cellEdit.value = value === undefined || (layer === 'pref' && value <= 0) ? '' : value.toFixed(1)
  await nextTick()
  const input = cellEditInput.value?.inputRef
  if (input) {
    input.focus()
    input.select()
  }
}

function commitCellEdit(): void {
  if (!cellEdit.active) return
  if (props.disabled) {
    cellEdit.active = false
    return
  }
  const raw = cellEdit.value.trim().replace(',', '.')
  const layer = cellEdit.layer
  const day = cellEdit.day
  const lessonNumber = cellEdit.lessonNumber
  cellEdit.active = false
  if (!raw) {
    deleteCellValue(layer, day, lessonNumber)
    return
  }
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return
  setCellValue(layer, day, lessonNumber, parsed)
}

function cancelCellEdit(): void {
  cellEdit.active = false
}

function onCellClick(day: WeekdayCode, lessonNumber: number, event: MouseEvent): void {
  if (props.disabled || event.detail !== 0) return
  toggleCellValue(activeDifficultyLayer.value, day, lessonNumber)
}

function onCellPointerDown(day: WeekdayCode, lessonNumber: number, event: PointerEvent): void {
  if (props.disabled || event.button !== 0) return
  if (activeDifficultyLayer.value === 'pref' && isCellForbidden(day, lessonNumber)) return
  const current = difficultyValue(activeDifficultyLayer.value, day, lessonNumber)
  cellDrag.value = {
    layer: activeDifficultyLayer.value,
    day,
    lessonNumber,
    startY: event.clientY,
    startValue: current ?? 0,
    hadValue: current !== undefined,
    moved: false,
    pointerId: event.pointerId
  }
  try {
    ;(event.currentTarget as HTMLElement | null)?.setPointerCapture(event.pointerId)
  } catch {
    // ignore capture errors
  }
}

function onCellPointerMove(day: WeekdayCode, lessonNumber: number, event: PointerEvent): void {
  if (props.disabled) return
  const drag = cellDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  if (drag.day !== day || drag.lessonNumber !== lessonNumber) return
  const deltaY = drag.startY - event.clientY
  if (!drag.moved && Math.abs(deltaY) < 5) return
  drag.moved = true
  const next = drag.startValue + Math.round(deltaY / 3) * 0.1
  setCellValue(drag.layer, day, lessonNumber, next)
}

function onCellPointerUp(day: WeekdayCode, lessonNumber: number, event: PointerEvent): void {
  if (props.disabled) {
    cellDrag.value = null
    return
  }
  const drag = cellDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  cellDrag.value = null
  try {
    ;(event.currentTarget as HTMLElement | null)?.releasePointerCapture(event.pointerId)
  } catch {
    // ignore capture errors
  }
  if (!drag.moved) toggleCellValue(drag.layer, day, lessonNumber)
}

function onCellPointerCancel(): void {
  if (props.disabled) {
    cellDrag.value = null
    return
  }
  const drag = cellDrag.value
  if (!drag) return
  cellDrag.value = null
  if (drag.hadValue) setCellValue(drag.layer, drag.day, drag.lessonNumber, drag.startValue)
  else deleteCellValue(drag.layer, drag.day, drag.lessonNumber)
}

function onCellKeydown(day: WeekdayCode, lessonNumber: number, event: KeyboardEvent): void {
  if (props.disabled) return
  const layer = activeDifficultyLayer.value
  if (event.key === 'F2') {
    event.preventDefault()
    void startCellEdit(day, lessonNumber)
    return
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    deleteCellValue(layer, day, lessonNumber)
    return
  }
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  event.preventDefault()
  if (layer === 'pref' && isCellForbidden(day, lessonNumber)) return
  const current = difficultyValue(layer, day, lessonNumber)
  const delta = event.key === 'ArrowUp' ? 0.1 : -0.1
  if (current === undefined && delta < 0) return
  setCellValue(layer, day, lessonNumber, (current ?? 0) + delta)
}

function onCellWheel(day: WeekdayCode, lessonNumber: number, event: WheelEvent): void {
  if (props.disabled || event.ctrlKey) return
  if (document.activeElement !== event.currentTarget) return
  event.preventDefault()
  const layer = activeDifficultyLayer.value
  if (layer === 'pref' && isCellForbidden(day, lessonNumber)) return
  const current = difficultyValue(layer, day, lessonNumber)
  const delta = -Math.sign(event.deltaY) * 0.1
  if (current === undefined && delta < 0) return
  setCellValue(layer, day, lessonNumber, (current ?? 0) + delta)
}

function cellBackground(layer: 'max' | 'pref', day: WeekdayCode, lessonNumber: number): string | undefined {
  const value = difficultyValue(layer, day, lessonNumber)
  if (value === undefined) return undefined
  if (value <= 0) return 'rgba(239, 68, 68, 0.16)'
  return difficultyColor(value)
}

function difficultyColor(value: number): string {
  const stops: Array<[number, number, number]> = [
    [0, 220, 130],
    [132, 204, 22],
    [234, 179, 8],
    [249, 115, 22],
    [239, 68, 68]
  ]
  const x = Math.min(1, Math.max(0, (value - 0.1) / Math.max(slotWeightCap.value - 0.1, 0.1))) * 4
  const index = Math.min(3, Math.floor(x))
  const from = stops[index] ?? [0, 220, 130]
  const to = stops[index + 1] ?? [239, 68, 68]
  const ratio = x - index
  const red = Math.round(from[0] + (to[0] - from[0]) * ratio)
  const green = Math.round(from[1] + (to[1] - from[1]) * ratio)
  const blue = Math.round(from[2] + (to[2] - from[2]) * ratio)
  return 'rgb(' + red + ', ' + green + ', ' + blue + ')'
}

function cellAriaLabel(day: WeekdayCode, lessonNumber: number): string {
  const value = cellDisplayValue(activeDifficultyLayer.value, day, lessonNumber)
  const time = difficultyColumns.value.find(column => column.day === day)?.slots[lessonNumber - 1]
  const timeLabel = time ? time.startLabel + '–' + time.endLabel : 'нет занятия'
  return WEEKDAY_LABELS[day] + ', урок ' + lessonNumber + ', ' + timeLabel + ', ' + (value || '—')
}

function difficultyColumnStatsFor(layer: 'max' | 'pref', day: WeekdayCode): { count: number, sum: number } {
  const column = difficultyColumns.value.find(item => item.day === day)
  if (!column) return { count: 0, sum: 0 }
  let count = 0
  let sum = 0
  for (const slot of column.slots) {
    if (isCellForbidden(day, slot.number)) continue
    count += 1
    sum += difficultyValue(layer, day, slot.number) ?? 0
  }
  return { count, sum: Math.round(sum * 10) / 10 }
}

const difficultyColumns = computed(() => {
  const baseWeekdays = rulesForm.timeGrid.lessonSchedule.weekdays
  const week = currentWeek.value
  return WEEKDAYS.map((day) => {
    const override = week.days[day]
    const scheduled = Boolean(override) || baseWeekdays.includes(day)
    const grid = override ?? week
    const slots = scheduled ? gridSlots(grid) : []
    return { day, label: WEEKDAY_LABELS[day], slots }
  })
})

const difficultyRowCount = computed(() => {
  let max = 0
  for (const column of difficultyColumns.value) max = Math.max(max, column.slots.length)
  return max
})

const difficultyRows = computed(() => Array.from({ length: difficultyRowCount.value }, (_, index) => index + 1))

const difficultyColumnStats = computed(() => difficultyColumns.value.map(column => ({
  ...difficultyColumnStatsFor(activeDifficultyLayer.value, column.day),
  day: column.day
})))

const difficultyTotalStats = computed(() => {
  let count = 0
  let sum = 0
  for (const stat of difficultyColumnStats.value) {
    count += stat.count
    sum += stat.sum
  }
  return { count, sum: Math.round(sum * 10) / 10 }
})

const difficultyLayerItems = [
  { label: 'Допустимая', value: 'max' },
  { label: 'Предпочтительная', value: 'pref' }
]

const layerHelp = computed(() => {
  if (activeDifficultyLayer.value === 'max') {
    return 'Пусто — без ограничения, 0 — слот запрещён. Нажмите, чтобы выбрать, 0 или снять ограничение. Потяните ↕ для изменения, двойной щелчок — ввод числа.'
  }
  return 'Целевой вес урока. Значение ограничено допустимой сложностью. Пустая ячейка означает отсутствие предпочтения.'
})

function scheduleGridBadgeText(): string {
  return difficultyTotalStats.value.count + ' ' + pluralize(difficultyTotalStats.value.count, 'слот', 'слота', 'слотов')
}

function pluralize(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

const fillModeDescription = computed(() => {
  return FILL_MODE_OPTIONS.find(item => item.value === rulesForm.fillMode)?.description ?? ''
})
const fillModeOptions = computed(() => FILL_MODE_OPTIONS.map(item => ({ label: item.label, value: item.value })))
const fillBadge = computed(() => FILL_MODE_LABELS[rulesForm.fillMode] ?? 'Свободное')

watch(() => rulesForm.fillMode, () => {
  sections.fill = true
})

const sequenceSizeTabs = computed(() => [2, 3, 4].map(size => ({
  label: String(size),
  value: size
})))
const sequenceMaxWeightCap = computed(() => {
  return Math.max(
    slotWeightCap.value * rulesForm.constraints.sequence.size,
    rulesForm.constraints.sequence.maxWeight
  )
})

function setLimitField(field: 'maxMinutesPerDay' | 'maxLessonsPerDay' | 'maxLessonsPerWeek' | 'minLessonsPerDay' | 'maxWeightPerDay' | 'maxWeightPerWeek', value: number | string | null): void {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    rulesForm.limits[field] = 0
    return
  }
  if (field === 'maxMinutesPerDay') {
    rulesForm.limits[field] = Math.min(720, Math.max(0, Math.round(parsed)))
    return
  }
  if (field === 'maxWeightPerDay' || field === 'maxWeightPerWeek') {
    const cap = field === 'maxWeightPerWeek' ? 168 * slotWeightCap.value : 24 * slotWeightCap.value
    rulesForm.limits[field] = Math.min(cap, Math.max(0, Math.round(parsed * 10) / 10))
    return
  }
  rulesForm.limits[field] = Math.round(parsed)
}

function setDayLimit(day: WeekdayCode, key: 'maxLessons' | 'maxWeight' | 'minLessons', value: number | string | null): void {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return
  const clean = key === 'maxWeight'
    ? Math.min(24 * slotWeightCap.value, Math.round(parsed * 10) / 10)
    : Math.round(parsed)
  const generalValue = key === 'maxWeight'
    ? rulesForm.limits.maxWeightPerDay
    : key === 'maxLessons'
      ? rulesForm.limits.maxLessonsPerDay
      : rulesForm.limits.minLessonsPerDay

  const override = { ...(rulesForm.limits.byWeekday[day] ?? {}) }
  if (clean === generalValue) Reflect.deleteProperty(override, key)
  else override[key] = clean

  if (Object.keys(override).length === 0) Reflect.deleteProperty(rulesForm.limits.byWeekday, day)
  else rulesForm.limits.byWeekday[day] = override
}

function setConstraintsField(field: 'maxConsecutive' | 'maxWindowsPerDay' | 'maxWindowsPerWeek', value: number | null): void {
  const parsed = Number(value)
  const max = field === 'maxWindowsPerWeek' ? 168 : 24
  rulesForm.constraints[field] = Number.isFinite(parsed)
    ? Math.min(max, Math.max(0, Math.round(parsed)))
    : 0
}

function setSequenceSize(value: number | string): void {
  const size = Number(value)
  if (!Number.isInteger(size) || size < 2 || size > 4) return
  rulesForm.constraints.sequence.size = size
  const cap = slotWeightCap.value * size
  if (rulesForm.constraints.sequence.maxWeight > cap) {
    rulesForm.constraints.sequence.maxWeight = cap
  }
}

function setSequenceMaxWeight(value: number | null): void {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    rulesForm.constraints.sequence.maxWeight = sequenceMaxWeightCap.value
    return
  }
  rulesForm.constraints.sequence.maxWeight = Math.min(
    sequenceMaxWeightCap.value,
    Math.max(0.1, Math.round(parsed * 10) / 10)
  )
}

const holidayDateLabel = (date: string): string => {
  if (isRecurringHoliday(date)) {
    const [month, day] = date.split('-')
    return day + '.' + month
  }
  return formatSandboxLocalDate(date)
}

function isRecurringHoliday(date: string): boolean {
  return /^\d{2}-\d{2}$/.test(date)
}

function holidayTitleFor(date: string): string | null {
  const key = isRecurringHoliday(date) ? date : date.slice(5)
  for (const set of holidaySets.value) {
    const match = set.dates.find(item => item.date === key)
    if (match?.title) return match.title
  }
  return null
}

function isHolidaySetApplied(set: DomainHolidaySet): boolean {
  return set.dates.length > 0 && set.dates.every(item => rulesForm.holidays.includes(item.date))
}

function toggleHolidaySet(set: DomainHolidaySet, enabled: boolean | string): void {
  if (set.dates.length === 0) return
  if (enabled === true) {
    for (const item of set.dates) {
      if (!rulesForm.holidays.includes(item.date)) rulesForm.holidays.push(item.date)
    }
    return
  }
  const setDates = new Set(set.dates.map(item => item.date))
  const otherSetDates = new Set(
    holidaySets.value
      .filter(other => other.key !== set.key && isHolidaySetApplied(other))
      .flatMap(other => other.dates.map(item => item.date))
  )
  rulesForm.holidays = rulesForm.holidays.filter(date => !setDates.has(date) || otherSetDates.has(date))
}

function removeHoliday(index: number): void {
  rulesForm.holidays.splice(index, 1)
}

const explicitHolidayDates = computed<DateValue[]>({
  get() {
    const dates: DateValue[] = []
    for (const date of rulesForm.holidays) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
      try {
        dates.push(parseDate(date))
      } catch {
        // ignore malformed legacy value
      }
    }
    return dates
  },
  set(values) {
    const list = Array.isArray(values) ? values : []
    const recurring = rulesForm.holidays.filter(date => isRecurringHoliday(date))
    const explicit = list
      .map(value => String(value.year).padStart(4, '0') + '-' + String(value.month).padStart(2, '0') + '-' + String(value.day).padStart(2, '0'))
    rulesForm.holidays = [...recurring, ...Array.from(new Set(explicit)).sort((a, b) => a.localeCompare(b))]
  }
})

const enabledHolidaySetsCount = computed(() => {
  return holidaySets.value.filter(set => isHolidaySetApplied(set)).length
})

const holidayBadge = computed(() => enabledHolidaySetsCount.value + ' из ' + holidaySets.value.length)

const calendarYearOptions = computed(() => {
  const years: Array<{ label: string, value: number }> = []
  for (let year = 2024; year <= 2040; year += 1) {
    years.push({ label: String(year), value: year })
  }
  return years
})

const calendarYear = computed<number>({
  get() {
    try {
      return parseDate(calendarCursor.value).year
    } catch {
      return new Date().getFullYear()
    }
  },
  set(year) {
    try {
      calendarCursor.value = parseDate(calendarCursor.value).set({ year: Number(year), day: 1 }).toString()
    } catch {
      // ignore
    }
  }
})

const calendarMonthLabel = computed(() => {
  try {
    const date = parseDate(calendarCursor.value).toDate('UTC')
    return new Intl.DateTimeFormat(locale.value, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(date)
  } catch {
    return calendarCursor.value
  }
})

function shiftCalendarMonth(delta: number): void {
  try {
    calendarCursor.value = parseDate(calendarCursor.value).add({ months: delta }).set({ day: 1 }).toString()
  } catch {
    // ignore
  }
}

function ruleCoversDate(rule: CalendarRuleForm, date: string): boolean {
  if (date < rule.from || date > rule.to) return false
  if (rule.range) return rule.weekdays.includes(weekdayCodeOfDate(date))
  return date === rule.from
}

function buildPreviewCell(date: string): CalendarPreviewCell {
  const weekday = weekdayCodeOfDate(date)
  const day = parseDate(date)
  const weekend = weekday === 'SA' || weekday === 'SU'
  const holiday = rulesForm.holidays.some(item => item === date || item === date.slice(5))
  const matching = rulesForm.calendarRules.filter(rule => ruleCoversDate(rule, date))
  const include = matching.some(rule => rule.include)
  const exclude = matching.some(rule => !rule.include)
  const conflict = include && exclude
  const partial = matching.some(rule => rule.windows !== null)
  const titleParts = [formatSandboxLocalDate(date), WEEKDAY_LABELS[weekday]]
  if (holiday) titleParts.push(holidayTitleFor(date) ?? 'Праздник')
  for (const rule of matching) {
    titleParts.push(rule.include ? 'Включение' : 'Исключение')
  }
  return {
    date,
    day: day.day,
    weekday,
    isWeekend: weekend,
    isHoliday: holiday,
    include,
    exclude,
    conflict,
    partial,
    title: titleParts.join(' · ')
  }
}

const calendarCells = computed<Array<CalendarPreviewCell | null>>(() => {
  let cursor = parseDate(calendarCursor.value)
  try {
    cursor = cursor.set({ day: 1 })
  } catch {
    return []
  }
  const year = cursor.year
  const month = cursor.month
  const firstWeekday = (cursor.toDate('UTC').getUTCDay() + 6) % 7
  const daysInMonth = cursor.add({ months: 1 }).subtract({ days: 1 }).day
  const cells: Array<CalendarPreviewCell | null> = []
  for (let index = 0; index < firstWeekday; index += 1) cells.push(null)
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = String(year).padStart(4, '0') + '-' + pad2(month) + '-' + pad2(day)
    cells.push(buildPreviewCell(date))
  }
  return cells
})

const calendarConflictCount = computed(() => {
  return calendarCells.value.filter(cell => Boolean(cell?.conflict)).length
})

const calendarHint = computed(() => {
  const base = 'Нажмите на дату, чтобы добавить правило.'
  return calendarConflictCount.value > 0
    ? base + ' Жёлтая рамка — пересечение включения и исключения (' + calendarConflictCount.value + ').'
    : base
})

function calendarCellColor(cell: CalendarPreviewCell): 'primary' | 'error' | 'warning' | 'neutral' {
  if (cell.conflict) return 'warning'
  if (cell.exclude) return 'error'
  if (cell.include) return 'primary'
  if (cell.isHoliday) return 'warning'
  return 'neutral'
}

function calendarCellVariant(cell: CalendarPreviewCell): 'soft' | 'ghost' {
  return cell.conflict || cell.exclude || cell.include || cell.isHoliday ? 'soft' : 'ghost'
}

function ruleDateSummary(rule: CalendarRuleForm): string {
  if (!rule.range) return formatSandboxLocalDate(rule.from)
  if (rule.from === rule.to) return formatSandboxLocalDate(rule.from)
  return formatSandboxLocalDate(rule.from) + ' — ' + formatSandboxLocalDate(rule.to)
}

function ruleTimeSummary(rule: CalendarRuleForm): string {
  if (rule.windows === null) return 'Весь день'
  if (rule.windows.length === 0) return 'Без окон'
  return rule.windows.map(window => window.from + '–' + window.to).join(', ')
}

function weekdayList(weekdays: WeekdayCode[]): string {
  return weekdays.map(day => WEEKDAY_LABELS[day]).join(', ')
}

function defaultRuleDate(): string {
  const today = todayInTimeZone(mainForm.timezone || currentDomain.value?.timezone || 'UTC')
  const monthPrefix = calendarCursor.value.slice(0, 7)
  return today.startsWith(monthPrefix) ? today : calendarCursor.value
}

function openNewRule(date?: string): void {
  const value = date && isLocalDate(date) ? date : defaultRuleDate()
  Object.assign(ruleEditor, {
    id: 0,
    include: false,
    range: false,
    from: value,
    to: value,
    weekdays: [...WEEKDAYS],
    windows: null
  })
  ruleEditorIndex.value = null
  ruleEditorError.value = null
  ruleEditorOpen.value = true
  pendingDeleteRuleId.value = null
  nextTick(() => {
    ruleEditorRef.value?.scrollIntoView({ block: 'nearest' })
  })
}

function openEditRule(index: number): void {
  const rule = rulesForm.calendarRules[index]
  if (!rule) return
  Object.assign(ruleEditor, {
    id: rule.id,
    include: rule.include,
    range: rule.range,
    from: rule.from,
    to: rule.to,
    weekdays: [...rule.weekdays],
    windows: rule.windows === null ? null : windowsPayload(rule.windows)
  })
  ruleEditorIndex.value = index
  ruleEditorError.value = null
  ruleEditorOpen.value = true
  pendingDeleteRuleId.value = null
  nextTick(() => {
    ruleEditorRef.value?.scrollIntoView({ block: 'nearest' })
  })
}

function closeRuleEditor(): void {
  ruleEditorOpen.value = false
  ruleEditorIndex.value = null
  ruleEditorError.value = null
}

function applyRuleEditor(): void {
  const from = ruleEditor.from.trim()
  const to = ruleEditor.range ? ruleEditor.to.trim() : from
  const error = (() => {
    if (!isLocalDate(from)) return 'Укажите корректную дату'
    if (ruleEditor.range && !isLocalDate(to)) return 'Укажите корректную дату окончания'
    if (ruleEditor.range && from > to) return 'Дата начала должна быть раньше даты окончания'
    if (ruleEditor.range && ruleEditor.weekdays.length === 0) return 'Выберите хотя бы один день недели'
    if (ruleEditor.range && !hasMatchingWeekday(from, to, ruleEditor.weekdays)) return 'В интервале нет выбранных дней недели'
    if (ruleEditor.windows !== null) {
      if (ruleEditor.windows.length === 0) return 'Добавьте окно времени или включите «Весь день»'
      const windowsError = validateWindows(ruleEditor.windows)
      if (windowsError) return windowsError
    }
    const index = ruleEditorIndex.value
    const duplicateException = ruleEditor.include && !ruleEditor.range && rulesForm.calendarRules.some((rule, ruleIndex) => (
      ruleIndex !== index && rule.include && !rule.range && rule.from === from
    ))
    if (duplicateException) return 'Дата ' + from + ' уже открыта отдельным правилом'
    const duplicateUnavailable = !ruleEditor.include && !ruleEditor.range && ruleEditor.windows === null && rulesForm.calendarRules.some((rule, ruleIndex) => (
      ruleIndex !== index && !rule.include && !rule.range && rule.windows === null && rule.from === from
    ))
    if (duplicateUnavailable) return 'Дата ' + from + ' уже закрыта отдельным правилом'
    return null
  })()

  if (error) {
    ruleEditorError.value = error
    return
  }

  const nextRule: CalendarRuleForm = {
    id: ruleEditor.id || nextCalendarRuleId++,
    include: ruleEditor.include,
    range: ruleEditor.range,
    from,
    to,
    weekdays: [...WEEKDAYS].filter(day => ruleEditor.weekdays.includes(day)),
    windows: ruleEditor.windows === null ? null : windowsPayload(ruleEditor.windows)
  }

  if (ruleEditorIndex.value === null) {
    rulesForm.calendarRules.push(nextRule)
  } else {
    rulesForm.calendarRules.splice(ruleEditorIndex.value, 1, nextRule)
  }

  try {
    calendarCursor.value = parseDate(from).set({ day: 1 }).toString()
  } catch {
    // ignore
  }
  closeRuleEditor()
  validationErrors.calendar = undefined
}

function requestDeleteRule(ruleId: number): void {
  pendingDeleteRuleId.value = ruleId
}

function confirmDeleteRule(ruleId: number): void {
  const index = rulesForm.calendarRules.findIndex(rule => rule.id === ruleId)
  if (index !== -1) rulesForm.calendarRules.splice(index, 1)
  pendingDeleteRuleId.value = null
  if (ruleEditorOpen.value && ruleEditorIndex.value === index) closeRuleEditor()
  validationErrors.calendar = undefined
}

const ruleEditorWholeDay = computed<boolean>({
  get: () => ruleEditor.windows === null,
  set: (value) => {
    ruleEditor.windows = value ? null : [{ from: '09:00', to: '12:00' }]
  }
})

const ruleEditorWindowsModel = computed<TimeWindow[]>({
  get: () => ruleEditor.windows ?? [],
  set: (value) => {
    ruleEditor.windows = value
  }
})

const ruleEditorTypeItems = [
  { label: 'Включение', value: 'include' },
  { label: 'Исключение', value: 'exclude' }
]
const ruleEditorType = computed<string | number>({
  get: () => ruleEditor.include ? 'include' : 'exclude',
  set: (value) => {
    ruleEditor.include = value === 'include'
  }
})
const ruleEditorRangeItems = [
  { label: 'Один день', value: 'single' },
  { label: 'Интервал', value: 'range' }
]
const ruleEditorRange = computed<string | number>({
  get: () => ruleEditor.range ? 'range' : 'single',
  set: (value) => {
    const range = value === 'range'
    if (range === ruleEditor.range) return
    ruleEditor.range = range
    if (!range) ruleEditor.to = ruleEditor.from
    else if (!ruleEditor.to || ruleEditor.to < ruleEditor.from) ruleEditor.to = ruleEditor.from
  }
})

watch(() => ruleEditor.from, (value) => {
  if (!ruleEditor.range && value) ruleEditor.to = value
})

watch(activeDifficultyLayer, () => {
  cancelCellEdit()
})

watch(() => props.disabled, (disabled) => {
  if (!disabled) return
  cancelCellEdit()
  cellDrag.value = null
})

async function loadHolidaySets(): Promise<void> {
  holidaySetsLoading.value = true
  holidaySetsError.value = null
  try {
    const response = await api.get<{ data?: DomainHolidaySet[] } | DomainHolidaySet[]>(
      '/schedule/holiday-sets',
      { silent: true }
    )
    const items = Array.isArray(response) ? response : response?.data ?? []
    holidaySets.value = Array.isArray(items)
      ? items.filter((item): item is DomainHolidaySet => (
          Boolean(item)
          && typeof item.key === 'string'
          && typeof item.title === 'string'
          && Array.isArray(item.dates)
        ))
      : []
  } catch (error: unknown) {
    holidaySetsError.value = getApiErrorMessage(error, 'Не удалось загрузить наборы праздников')
  } finally {
    holidaySetsLoading.value = false
  }
}

async function loadTemplates(): Promise<void> {
  templatesLoading.value = true
  templatesError.value = null
  try {
    const response = await api.get<{ data?: DomainTemplate[] } | DomainTemplate[]>(
      '/schedule/domain-templates',
      { silent: true }
    )
    const items = Array.isArray(response) ? response : response?.data ?? []
    templates.value = Array.isArray(items)
      ? items.filter(item => (
          Boolean(item)
          && typeof item.key === 'string'
          && typeof item.title === 'string'
          && isRecord(item.rules)
        ))
      : []
  } catch (error: unknown) {
    templatesError.value = getApiErrorMessage(error, 'Не удалось загрузить шаблоны временной сетки')
  } finally {
    templatesLoading.value = false
  }
}

function applyDomain(domain: LearnDomain, rules: DomainScheduleRules | null, info: DomainRuleInfo | null): void {
  currentDomain.value = domain
  ruleInfo.value = info
  mainForm.title = domain.title ?? ''
  mainForm.description = domain.description ?? ''
  mainForm.timezone = domain.timezone ?? ''

  savedMain.value = {
    title: mainForm.title,
    description: mainForm.description,
    timezone: mainForm.timezone
  }

  const state = rulesToForm(rules ?? { version: 1 })
  Object.assign(rulesForm, state)
  savedRules.value = rules ? cloneValue(rules) : rulesToPayload(state)
  initialMainSnapshot.value = mainSnapshot()
  initialRulesSnapshot.value = JSON.stringify(rulesToPayload(state))

  activeWeekIndex.value = 0
  activeDayIndex.value = 0
  calendarCursor.value = currentMonthStartInZone(domain.timezone)
  closeRuleEditor()
  cellEdit.active = false
  pendingDeleteRuleId.value = null
  clearValidationErrors()
}

function resetAll(): void {
  if (saving.value) return
  mainForm.title = savedMain.value.title
  mainForm.description = savedMain.value.description
  mainForm.timezone = savedMain.value.timezone
  const state = rulesToForm(savedRules.value ?? { version: 1 })
  Object.assign(rulesForm, state)
  activeWeekIndex.value = 0
  activeDayIndex.value = 0
  calendarCursor.value = currentMonthStartInZone(mainForm.timezone)
  closeRuleEditor()
  cellEdit.active = false
  pendingDeleteRuleId.value = null
  clearValidationErrors()
  formError.value = null
}

async function loadDomain(): Promise<void> {
  const target = props.domain
  if (!target) return

  const seq = ++loadSeq
  loading.value = true
  loadError.value = null
  formError.value = null
  clearValidationErrors()

  try {
    if (props.draft) {
      const domain = target
      const rules = props.initialRules ?? domain.rules ?? { version: 1 }
      const ruleResponse = await api.get<{ info?: DomainRuleInfo }>(
        '/learn-domains/' + target.id + '/rule',
        { refresh: true, silent: true }
      ).catch(() => null)
      if (seq !== loadSeq) return
      applyDomain(domain, cloneValue(rules), ruleResponse?.info ?? null)
      return
    }

    const [domain, ruleResponse] = await Promise.all([
      api.get<LearnDomain>('/learn-domains/' + target.id, { refresh: true, silent: true }),
      api.get<{ rules: DomainScheduleRules | null, info?: DomainRuleInfo }>('/learn-domains/' + target.id + '/rule', { refresh: true, silent: true })
    ])

    if (seq !== loadSeq) return
    applyDomain(domain, ruleResponse?.rules ?? domain.rules ?? null, ruleResponse?.info ?? null)
  } catch (error: unknown) {
    if (seq !== loadSeq) return
    loadError.value = getApiErrorMessage(error, 'Не удалось загрузить настройки домена')
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

watch(() => props.domain?.id, (id) => {
  if (!id) return
  formError.value = null
  void loadDomain()
}, { immediate: true })

onMounted(() => {
  void loadHolidaySets()
  void loadTemplates()
})

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function rulesPayloadWithOverrides(): { rules: DomainScheduleRules, snapshot: string } {
  const base = rulesToPayload(rulesForm)
  const rules = cloneValue(base)
  const preservesCycleOverrides = (
    rules.periodical?.enabled === true
    && rules.periodical.period === 'week'
  )
  if (preservesCycleOverrides && savedRules.value?.cycleOverrides !== undefined) {
    rules.cycleOverrides = cloneValue(savedRules.value.cycleOverrides)
  }
  return { rules, snapshot: JSON.stringify(base) }
}

async function save(): Promise<void> {
  const domain = currentDomain.value
  if (!domain || saving.value || props.disabled) return

  formError.value = null
  clearValidationErrors()

  const wantsMain = !props.draft && mainDirty.value
  const wantsRules = rulesDirty.value
  if (!wantsMain && !wantsRules) return

  const mainValid = wantsMain ? validateMainForm() : true
  const rulesValid = wantsRules ? validateRulesForm() : true
  if (!mainValid || !rulesValid) {
    formError.value = firstValidationMessage()
    toast.add({ title: 'Проверьте настройки', description: formError.value, color: 'error' })
    sections.main = true
    if (!rulesValid) {
      sections.time = true
      sections.grid = true
      sections.calendar = true
      sections.fill = true
    }
    return
  }

  saving.value = true
  let updatedDomain = domain

  try {
    if (props.draft) {
      const { rules, snapshot } = rulesPayloadWithOverrides()
      currentDomain.value = { ...domain, rules: cloneValue(rules) }
      savedRules.value = cloneValue(rules)
      initialRulesSnapshot.value = snapshot
      emit('draft', cloneValue(rules))
      toast.add({
        title: 'Черновик правил обновлён',
        description: 'Изменения не записаны в реальный домен',
        color: 'success'
      })
      return
    }

    if (wantsMain) {
      updatedDomain = await api.patch<LearnDomain>('/learn-domains/' + domain.id, {
        title: mainForm.title.trim(),
        description: mainForm.description.trim() || null,
        timezone: mainForm.timezone.trim()
      })
      currentDomain.value = updatedDomain
      savedMain.value = {
        title: mainForm.title,
        description: mainForm.description,
        timezone: mainForm.timezone
      }
      initialMainSnapshot.value = mainSnapshot()
      emit('updated', updatedDomain)
    }

    if (wantsRules) {
      const { rules, snapshot } = rulesPayloadWithOverrides()
      const response = await api.put<{ rules?: DomainScheduleRules, info?: DomainRuleInfo, changed_plan_ids?: number[] }>(
        '/learn-domains/' + domain.id + '/rule',
        { rules }
      )
      if (response?.info) ruleInfo.value = response.info
      const savedRulesPayload = response?.rules ?? rules
      updatedDomain = { ...updatedDomain, rules: savedRulesPayload }
      currentDomain.value = updatedDomain
      savedRules.value = cloneValue(savedRulesPayload)
      initialRulesSnapshot.value = snapshot
      emit('updated', updatedDomain)
      if (response?.changed_plan_ids?.length) {
        toast.add({
          title: 'Настройки домена сохранены',
          description: 'Пересчитано планов: ' + response.changed_plan_ids.length,
          color: 'success'
        })
      } else {
        toast.add({ title: 'Настройки домена сохранены', color: 'success' })
      }
    }

    if (!wantsRules) {
      toast.add({ title: 'Настройки домена сохранены', color: 'success' })
    }
  } catch (error: unknown) {
    formError.value = getApiErrorMessage(error, 'Не удалось сохранить настройки домена')
    toast.add({ title: 'Не удалось сохранить', description: formError.value, color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col overflow-hidden">
    <div class="flex-auto min-h-0 overflow-y-auto">
      <div
        v-if="loading"
        class="space-y-3 p-3"
      >
        <USkeleton class="h-5 w-40" />
        <USkeleton class="h-10 w-full" />
        <USkeleton class="h-20 w-full" />
        <USkeleton class="h-10 w-full" />
      </div>

      <div
        v-else-if="loadError"
        class="p-3"
      >
        <UAlert
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Не удалось загрузить настройки"
          :description="loadError"
        >
          <template #actions>
            <UButton
              color="neutral"
              variant="soft"
              size="xs"
              label="Повторить"
              @click="loadDomain"
            />
          </template>
        </UAlert>
      </div>

      <form
        v-else
        class="space-y-3 p-3"
        @submit.prevent="save"
      >
        <div class="sticky top-0 z-10 -mx-3 -mt-3 flex flex-wrap items-center gap-2 border-b border-default bg-default/95 px-3 py-2 backdrop-blur">
          <UBadge
            v-if="currentDomain"
            :color="isPersonal ? 'neutral' : 'primary'"
            variant="subtle"
          >
            {{ isPersonal ? 'Личный домен' : 'Домен учителя' }}
          </UBadge>
          <UBadge
            :color="isDirty ? 'warning' : 'neutral'"
            variant="subtle"
          >
            {{ isDirty ? 'Есть изменения' : 'Без изменений' }}
          </UBadge>
          <div class="ml-auto flex items-center gap-1.5">
            <UButton
              v-if="showGridEditorButton"
              :to="gridEditorLink"
              icon="i-lucide-grid-3x3"
              color="primary"
              variant="soft"
              size="xs"
              label="Редактировать сетку"
            />
            <UButton
              icon="i-lucide-undo-2"
              color="neutral"
              variant="ghost"
              size="xs"
              label="Отменить изменения"
              :disabled="!isDirty || saving || props.disabled"
              @click="resetAll"
            />
          </div>
        </div>

        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="formError"
        />

        <fieldset
          :disabled="props.disabled"
          :class="props.disabled ? 'opacity-60' : ''"
          class="m-0 min-w-0 space-y-3 border-0 p-0"
        >
          <UCollapsible
            v-if="!props.draft"
            v-model:open="sections.main"
            class="rounded-lg border border-default"
          >
            <button
              type="button"
              class="flex w-full cursor-pointer flex-wrap items-center gap-2 px-2.5 py-2 text-left"
            >
              <UIcon
                name="i-lucide-sliders-horizontal"
                class="size-4 shrink-0 text-primary"
              />
              <span class="text-sm font-semibold text-highlighted">Основные параметры</span>
              <span class="min-w-0 truncate text-xs text-muted">{{ currentDomain?.title }}</span>
              <UIcon
                name="i-lucide-chevron-down"
                class="ml-auto size-4 shrink-0 transition-transform"
                :class="sections.main ? 'rotate-180' : ''"
              />
            </button>

            <template #content>
              <div class="space-y-3 px-2.5 pb-2.5 pt-0.5">
                <UFormField
                  label="Название"
                  required
                  :error="validationErrors.title"
                >
                  <UInput
                    v-model="mainForm.title"
                    class="w-full min-w-0"
                  />
                </UFormField>

                <UFormField label="Описание">
                  <UTextarea
                    v-model="mainForm.description"
                    :rows="3"
                    class="w-full min-w-0"
                  />
                </UFormField>

                <UFormField
                  label="Часовой пояс"
                  required
                  :error="validationErrors.timezone"
                >
                  <USelectMenu
                    v-model="mainForm.timezone"
                    :items="timezoneOptions"
                    value-key="value"
                    label-key="label"
                    searchable
                    class="w-full min-w-0"
                    :search-input="{ placeholder: 'Найти часовой пояс' }"
                  />
                </UFormField>
              </div>
            </template>
          </UCollapsible>

          <UCollapsible
            v-model:open="sections.time"
            class="rounded-lg border border-default"
          >
            <button
              type="button"
              class="flex w-full cursor-pointer flex-wrap items-center gap-2 px-2.5 py-2 text-left"
            >
              <UIcon
                name="i-lucide-clock-3"
                class="size-4 shrink-0 text-primary"
              />
              <span class="text-sm font-semibold text-highlighted">Временная сетка</span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ timeGridBadge }}
              </UBadge>
              <UIcon
                name="i-lucide-chevron-down"
                class="ml-auto size-4 shrink-0 transition-transform"
                :class="sections.time ? 'rotate-180' : ''"
              />
            </button>

            <template #content>
              <div class="space-y-3 px-2.5 pb-2.5 pt-0.5">
                <p class="text-xs text-muted">
                  Время в окнах и расписании уроков — локальное время домена
                  ({{ mainForm.timezone || currentDomain?.timezone || '—' }}).
                </p>

                <UAlert
                  v-if="validationErrors.timeGrid"
                  color="error"
                  variant="subtle"
                  :title="validationErrors.timeGrid"
                />

                <div class="flex items-start justify-between gap-3 rounded-md border border-default bg-elevated/40 px-3 py-2">
                  <div class="min-w-0">
                    <p class="flex flex-wrap items-center gap-1 text-sm font-medium">
                      Периодичное расписание
                      <DomainsInfoHint
                        :info="ruleHint('periodical')"
                        label="Периодичность расписания"
                      />
                      <DomainsInfoHint
                        :info="ruleHint('availability_mode')"
                        label="Способ построения слотов"
                      />
                    </p>
                    <p class="text-xs text-muted">
                      {{ rulesForm.timeGrid.periodicalEnabled
                        ? 'Уроки и перемены; сетка повторяется циклами.'
                        : 'Доступность задаётся окнами времени без расписания звонков.' }}
                    </p>
                  </div>
                  <USwitch v-model="rulesForm.timeGrid.periodicalEnabled" />
                </div>

                <template v-if="rulesForm.timeGrid.periodicalEnabled">
                  <div class="space-y-2">
                    <UFormField
                      label="Шаблон временной сетки"
                      help="Из шаблона применяется только временная сетка; лимиты и календарные правила не меняются."
                    >
                      <USelectMenu
                        :model-value="selectedTemplateKey"
                        :items="templateItems"
                        value-key="value"
                        label-key="label"
                        placeholder="Свой режим"
                        class="w-full min-w-0"
                        :disabled="templatesLoading || templates.length === 0"
                        @update:model-value="applyTemplate"
                      />
                    </UFormField>
                    <p
                      v-if="selectedTemplate?.description"
                      class="text-xs text-muted"
                    >
                      {{ selectedTemplate.description }}
                    </p>
                    <UAlert
                      v-if="templatesError"
                      color="warning"
                      variant="subtle"
                      :title="templatesError"
                    >
                      <template #actions>
                        <UButton
                          color="neutral"
                          variant="soft"
                          size="xs"
                          label="Повторить"
                          @click="loadTemplates"
                        />
                      </template>
                    </UAlert>
                  </div>

                  <div
                    v-if="weeks.length > 1"
                    class="flex flex-wrap items-center gap-2"
                  >
                    <span class="inline-flex items-center gap-1 text-xs font-medium text-muted">
                      Неделя цикла
                      <DomainsInfoHint
                        :info="ruleHint('lesson_schedule.fields.weeks')"
                        label="Недели цикла расписания"
                      />
                    </span>
                    <USelect
                      v-model="activeWeekIndex"
                      :items="weekTabItems"
                      value-key="value"
                      label-key="label"
                      size="xs"
                      class="w-32"
                    />
                  </div>

                  <div>
                    <p class="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted">
                      Дни недели
                      <DomainsInfoHint
                        :info="ruleHint('lesson_schedule.fields.weekdays')"
                        label="Дни недели расписания"
                      />
                    </p>
                    <DomainsWeekdayPicker v-model="rulesForm.timeGrid.lessonSchedule.weekdays" />
                  </div>

                  <div class="space-y-2">
                    <UTabs
                      v-model="activeDayIndex"
                      :items="dayTabItems"
                      size="xs"
                      color="neutral"
                    />
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <p class="text-xs text-muted">
                        {{ scopeText }}
                      </p>
                      <div class="flex items-center gap-1">
                        <USwitch
                          :model-value="currentDayOverrideEnabled"
                          label="Индивидуальная сетка дня"
                          @update:model-value="setCurrentDayOverride"
                        />
                        <DomainsInfoHint
                          :info="ruleHint('lesson_schedule.fields.weeks.items.fields.days')"
                          label="Индивидуальная сетка дня"
                        />
                      </div>
                    </div>
                    <p
                      v-if="!currentDayOverrideEnabled && !dayInGeneralSchedule"
                      class="text-xs text-warning"
                    >
                      День не входит в общую сетку. Включите индивидуальную сетку,
                      чтобы сделать его учебным.
                    </p>
                  </div>

                  <div
                    :key="'base-' + dayEditorKey"
                    class="grid grid-cols-2 gap-2"
                  >
                    <UFormField>
                      <template #label>
                        <span class="inline-flex items-center gap-1">
                          Начало занятий
                          <DomainsInfoHint
                            :info="ruleHint('lesson_schedule.fields.weeks.items.fields.start_time')"
                            label="Время начала первого урока"
                          />
                        </span>
                      </template>
                      <UInput
                        v-model="currentGrid.start_time"
                        type="time"
                        class="w-full min-w-0"
                      />
                    </UFormField>
                    <UFormField label="Количество занятий">
                      <UInputNumber
                        :model-value="currentGrid.count"
                        :min="1"
                        :max="24"
                        :increment="false"
                        :decrement="false"
                        class="w-full min-w-0"
                        @update:model-value="setGridCount(currentGrid, $event)"
                      />
                    </UFormField>
                    <UFormField>
                      <template #label>
                        <span class="inline-flex items-center gap-1">
                          Занятие, мин
                          <DomainsInfoHint
                            :info="ruleHint('lesson_schedule.fields.weeks.items.fields.lessons.items.fields.duration')"
                            label="Длительность урока"
                          />
                        </span>
                      </template>
                      <UInputNumber
                        :model-value="currentGrid.baseDuration"
                        :min="1"
                        :max="720"
                        :increment="false"
                        :decrement="false"
                        class="w-full min-w-0"
                        @update:model-value="setGridBaseDuration(currentGrid, $event)"
                      />
                    </UFormField>
                    <UFormField>
                      <template #label>
                        <span class="inline-flex items-center gap-1">
                          Перерыв, мин
                          <DomainsInfoHint
                            :info="ruleHint('lesson_schedule.fields.weeks.items.fields.lessons.items.fields.break')"
                            label="Перерыв после урока"
                          />
                        </span>
                      </template>
                      <UInputNumber
                        :model-value="currentGrid.baseBreak"
                        :min="0"
                        :max="720"
                        :increment="false"
                        :decrement="false"
                        class="w-full min-w-0"
                        @update:model-value="setGridBaseBreak(currentGrid, $event)"
                      />
                    </UFormField>
                  </div>

                  <div
                    :key="'bells-' + dayEditorKey"
                    class="space-y-2 border-t border-default pt-2"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex min-w-0 items-center gap-1">
                        <button
                          type="button"
                          class="flex min-w-0 cursor-pointer items-center gap-1.5 text-left"
                          :aria-expanded="bellsOpen"
                          @click="bellsOpen = !bellsOpen"
                        >
                          <UIcon
                            name="i-lucide-chevron-down"
                            class="size-4 shrink-0 text-muted transition-transform"
                            :class="bellsOpen ? 'rotate-180' : ''"
                          />
                          <span class="text-sm font-medium text-highlighted">Расписание звонков</span>
                        </button>
                        <DomainsInfoHint
                          :info="ruleHint('lesson_schedule')"
                          label="Расписание уроков и перерывов"
                        />
                      </div>
                      <UButton
                        icon="i-lucide-rotate-ccw"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        label="Сбросить изменения"
                        @click="resetGridBells(currentGrid)"
                      />
                    </div>

                    <div
                      v-if="bellsOpen"
                      class="space-y-2"
                    >
                      <div
                        v-if="currentSlots.length === 0"
                        class="text-xs text-muted"
                      >
                        Занятий нет.
                      </div>
                      <template v-else>
                        <div class="grid grid-cols-[20px_minmax(0,1fr)_56px] items-center gap-2 text-[11px] text-muted">
                          <span>№</span>
                          <span class="text-center">Время</span>
                          <span class="text-right">Минуты</span>
                        </div>

                        <div class="space-y-0.5">
                          <template
                            v-for="slot in currentSlots"
                            :key="slot.number"
                          >
                            <div class="grid grid-cols-[20px_minmax(0,1fr)_56px] items-center gap-2">
                              <span class="text-center text-xs text-muted">{{ slot.number }}</span>
                              <div class="flex h-8 min-w-0 items-center justify-between rounded-md border border-success/30 bg-success/10 px-2 text-xs text-success">
                                <span class="tabular-nums">{{ slot.startLabel }}</span>
                                <span class="mx-2 h-px flex-1 bg-success/25" />
                                <span class="tabular-nums">{{ slot.endLabel }}</span>
                              </div>
                              <UInputNumber
                                :model-value="slot.duration"
                                :min="1"
                                :max="720"
                                size="xs"
                                class="w-full min-w-0"
                                :ui="slot.duration !== currentGrid.baseDuration ? bellsLessonInputSpecialUi : bellsLessonInputUi"
                                :increment="false"
                                :decrement="false"
                                title="Длительность занятия, мин"
                                @update:model-value="setGridLessonDuration(currentGrid, slot.number, $event)"
                              />
                            </div>

                            <div
                              v-if="slot.number < currentGrid.count"
                              class="grid grid-cols-[20px_minmax(0,1fr)_56px] items-center gap-2"
                            >
                              <span />
                              <div
                                class="flex h-6 min-w-0 items-center gap-1 px-2 text-[10px]"
                                :class="slot.break !== currentGrid.baseBreak ? 'text-warning' : 'text-muted'"
                              >
                                <span class="h-3.5 w-px bg-default" />
                                <span class="tabular-nums">{{ slot.endLabel }}</span>
                                <span class="mx-1 h-px flex-1 bg-default" />
                                <span class="tabular-nums">{{ clockLabel(slot.end + slot.break) }}</span>
                              </div>
                              <UInputNumber
                                :model-value="slot.break"
                                :min="0"
                                :max="720"
                                size="xs"
                                variant="ghost"
                                class="w-full min-w-0"
                                :ui="slot.break !== currentGrid.baseBreak ? bellsBreakInputSpecialUi : bellsBreakInputUi"
                                :increment="false"
                                :decrement="false"
                                title="Перерыв после занятия, мин"
                                @update:model-value="setGridLessonBreak(currentGrid, slot.number, $event)"
                              />
                            </div>
                          </template>
                        </div>

                        <div class="flex h-1.5 items-center gap-0.5">
                          <template
                            v-for="slot in currentSlots"
                            :key="'bar-' + slot.number"
                          >
                            <span
                              class="h-full rounded-full bg-success"
                              :style="{ flexGrow: Math.max(slot.duration, 1), flexBasis: '0px' }"
                            />
                            <span
                              v-if="slot.number < currentGrid.count && slot.break > 0"
                              class="h-full rounded-full"
                              :class="slot.break > currentGrid.baseBreak ? 'bg-warning' : 'bg-default'"
                              :style="{ flexGrow: slot.break, flexBasis: '0px' }"
                            />
                          </template>
                        </div>
                      </template>

                      <div class="grid grid-cols-3 gap-2 pt-1">
                        <div
                          v-for="total in currentTotals"
                          :key="total.label"
                          class="rounded-lg border border-default bg-elevated/30 px-2 py-2 text-center"
                        >
                          <p class="text-[11px] text-muted">
                            {{ total.label }}
                          </p>
                          <p class="text-sm font-semibold text-highlighted">
                            {{ total.value }}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <UButton
                      icon="i-lucide-plus"
                      color="neutral"
                      variant="soft"
                      size="xs"
                      label="Добавить неделю цикла"
                      @click="addWeek"
                    />
                    <UButton
                      v-if="weeks.length > 1"
                      icon="i-lucide-trash-2"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      label="Удалить неделю"
                      @click="removeWeek(activeWeekIndex)"
                    />
                    <span class="text-xs text-muted">Описано недель: {{ weeks.length }}</span>
                  </div>

                  <div>
                    <UButton
                      icon="i-lucide-rotate-ccw"
                      color="neutral"
                      variant="soft"
                      size="xs"
                      label="Сбросить временную сетку"
                      @click="resetTimeGrid"
                    />
                  </div>
                </template>

                <template v-else>
                  <div class="space-y-3">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <p class="flex items-center gap-1 text-xs font-medium text-muted">
                          Доступность по дням недели
                          <DomainsInfoHint
                            :info="ruleHint('availability')"
                            label="Недельная доступность"
                          />
                        </p>
                        <p class="text-xs text-muted">
                          Если строки не заданы, используется базовый календарь.
                        </p>
                      </div>
                      <UButton
                        icon="i-lucide-plus"
                        color="neutral"
                        variant="soft"
                        size="xs"
                        label="Добавить"
                        @click="addAvailability"
                      />
                    </div>

                    <div
                      v-if="rulesForm.timeGrid.availability.length === 0"
                      class="text-xs text-muted"
                    >
                      Строки доступности не заданы.
                    </div>

                    <div
                      v-for="(row, index) in rulesForm.timeGrid.availability"
                      :key="index"
                      class="space-y-2 rounded-md border border-default p-2.5"
                    >
                      <div class="flex items-start justify-between gap-2">
                        <DomainsWeekdayPicker v-model="row.weekdays" />
                        <UButton
                          icon="i-lucide-trash-2"
                          color="neutral"
                          variant="ghost"
                          size="xs"
                          square
                          aria-label="Удалить правило доступности"
                          @click="removeAvailability(index)"
                        />
                      </div>
                      <DomainsWindowsEditor v-model="row.windows" />
                    </div>
                  </div>
                </template>
              </div>
            </template>
          </UCollapsible>

          <UCollapsible
            v-model:open="sections.grid"
            class="rounded-lg border border-default"
          >
            <button
              type="button"
              class="flex w-full cursor-pointer flex-wrap items-center gap-2 px-2.5 py-2 text-left"
            >
              <UIcon
                name="i-lucide-layout-grid"
                class="size-4 shrink-0 text-primary"
              />
              <span class="text-sm font-semibold text-highlighted">Сетка расписания</span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ scheduleGridBadgeText() }}
              </UBadge>
              <UIcon
                name="i-lucide-chevron-down"
                class="ml-auto size-4 shrink-0 transition-transform"
                :class="sections.grid ? 'rotate-180' : ''"
              />
            </button>

            <template #content>
              <div class="space-y-3 px-2.5 pb-2.5 pt-0.5">
                <UAlert
                  v-if="!rulesForm.timeGrid.periodicalEnabled"
                  color="neutral"
                  variant="subtle"
                  title="Сетка слотов доступна для расписания уроков"
                  description="Включите периодичное расписание, чтобы задать доступность слотов и сложность уроков."
                />

                <template v-else>
                  <div class="flex flex-wrap items-center gap-2">
                    <UTabs
                      v-model="activeDifficultyLayer"
                      :items="difficultyLayerItems"
                      size="xs"
                      color="neutral"
                    />
                    <DomainsInfoHint
                      :info="slotDifficultyInfo"
                      label="Профиль сложности слотов"
                    />
                    <UButton
                      icon="i-lucide-rotate-ccw"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      label="Сбросить"
                      :disabled="props.disabled"
                      @click="resetScheduleGrid"
                    />
                  </div>

                  <p class="flex items-start gap-1 text-xs text-muted">
                    <DomainsInfoHint
                      :info="activeDifficultyInfo"
                      label="Выбранный слой сложности"
                    />
                    <span>{{ layerHelp }}</span>
                  </p>

                  <div
                    v-if="weeks.length > 1"
                    class="flex flex-wrap items-center gap-2"
                  >
                    <span class="inline-flex items-center gap-1 text-xs font-medium text-muted">
                      Неделя цикла
                      <DomainsInfoHint
                        :info="ruleHint('lesson_schedule.fields.weeks')"
                        label="Недели цикла расписания"
                      />
                    </span>
                    <USelect
                      v-model="activeWeekIndex"
                      :items="weekTabItems"
                      value-key="value"
                      label-key="label"
                      size="xs"
                      class="w-32"
                    />
                  </div>

                  <div
                    v-if="difficultyRows.length === 0"
                    class="rounded-md border border-dashed border-default p-3 text-center text-xs text-muted"
                  >
                    В текущей сетке нет доступных уроков.
                  </div>

                  <div v-else>
                    <div
                      class="grid w-full max-w-[400px] gap-1"
                      style="grid-template-columns: 24px repeat(7, minmax(0, 1fr)) 44px"
                    >
                      <UButton
                        :variant="showDifficultyNumbers ? 'solid' : 'soft'"
                        size="xs"
                        label="#"
                        class="size-6 justify-center p-0 text-[11px] font-semibold"
                        title="Показывать значения"
                        aria-label="Показывать значения"
                        role="checkbox"
                        :aria-checked="showDifficultyNumbers"
                        :color="showDifficultyNumbers ? 'primary' : 'neutral'"
                        @click="showDifficultyNumbers = !showDifficultyNumbers"
                      />
                      <span
                        v-for="column in difficultyColumns"
                        :key="column.day"
                        class="text-center text-xs font-medium"
                        :class="isWeekendDay(column.day) ? 'text-error/70' : 'text-muted'"
                      >
                        {{ column.label }}
                      </span>
                      <span class="text-center text-[10px] font-medium text-muted">Неделя</span>

                      <template
                        v-for="row in difficultyRows"
                        :key="row"
                      >
                        <span class="flex items-center justify-center text-xs text-muted">{{ row }}</span>
                        <template
                          v-for="column in difficultyColumns"
                          :key="column.day"
                        >
                          <UInput
                            v-if="isEditingCell(column.day, row)"
                            :ref="setCellEditInput"
                            v-model="cellEdit.value"
                            inputmode="decimal"
                            size="xs"
                            class="flex aspect-square w-full min-w-0 items-center"
                            :ui="{ base: 'h-full w-full px-0 text-center text-[11px]' }"
                            @blur="commitCellEdit"
                            @keydown.enter.prevent="commitCellEdit"
                            @keydown.esc.prevent="cancelCellEdit"
                          />
                          <UButton
                            v-else
                            color="neutral"
                            variant="soft"
                            size="xs"
                            class="aspect-square w-full min-w-0 justify-center rounded-md p-0 text-[11px]"
                            :class="isWeekendDay(column.day) ? 'bg-error/5 hover:bg-error/10' : 'bg-elevated hover:bg-accented'"
                            :style="{ backgroundColor: cellBackground(activeDifficultyLayer, column.day, row) }"
                            :disabled="props.disabled || isCellDisabled(activeDifficultyLayer, column.day, row, column.slots.length >= row)"
                            :aria-label="cellAriaLabel(column.day, row)"
                            :title="cellAriaLabel(column.day, row)"
                            :label="cellDisplayValue(activeDifficultyLayer, column.day, row)"
                            @click="onCellClick(column.day, row, $event)"
                            @dblclick="startCellEdit(column.day, row)"
                            @pointerdown="onCellPointerDown(column.day, row, $event)"
                            @pointermove="onCellPointerMove(column.day, row, $event)"
                            @pointerup="onCellPointerUp(column.day, row, $event)"
                            @pointercancel="onCellPointerCancel"
                            @keydown="onCellKeydown(column.day, row, $event)"
                            @wheel="onCellWheel(column.day, row, $event)"
                          />
                        </template>
                        <span />
                      </template>

                      <span />
                      <output
                        v-for="stat in difficultyColumnStats"
                        :key="'count-' + stat.day"
                        class="text-center text-xs font-medium text-muted"
                      >
                        {{ stat.count }}
                      </output>
                      <output class="text-center text-xs font-medium text-muted">{{ difficultyTotalStats.count }}</output>

                      <span class="text-xs text-muted">Σ</span>
                      <output
                        v-for="stat in difficultyColumnStats"
                        :key="'sum-' + stat.day"
                        class="text-center text-xs font-medium text-muted"
                      >
                        {{ stat.sum.toFixed(1) }}
                      </output>
                      <output class="text-center text-xs font-medium text-muted">{{ difficultyTotalStats.sum.toFixed(1) }}</output>
                    </div>
                  </div>

                  <p class="text-[11px] text-muted">
                    N — доступные занятия · Σ — сумма сложностей
                  </p>

                  <div class="space-y-3 rounded-md border border-default p-2.5">
                    <div class="space-y-1">
                      <p class="flex items-center gap-1 text-xs font-medium text-muted">
                        Лимиты
                        <DomainsInfoHint
                          :info="ruleHint('limits')"
                          label="Лимиты и цели домена"
                        />
                      </p>
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                        <span class="inline-flex items-center gap-0.5">
                          W
                          <DomainsInfoHint
                            :info="ruleHint('limits.fields.max_weight_per_day')"
                            label="Предел нагрузки в день"
                          />
                          нагрузка/день
                        </span>
                        <span class="inline-flex items-center gap-0.5">
                          ↑
                          <DomainsInfoHint
                            :info="ruleHint('limits.fields.max_lessons_per_day')"
                            label="Максимум уроков в день"
                          />
                          уроков/день
                        </span>
                        <span class="inline-flex items-center gap-0.5">
                          ↓
                          <DomainsInfoHint
                            :info="ruleHint('limits.fields.min_lessons_per_day')"
                            label="Минимум уроков в день"
                          />
                          цель/день
                        </span>
                      </div>
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                        <span class="inline-flex items-center gap-0.5">
                          W
                          <DomainsInfoHint
                            :info="ruleHint('limits.fields.max_weight_per_week')"
                            label="Предел нагрузки в неделю"
                          />
                          нагрузка/неделя
                        </span>
                        <span class="inline-flex items-center gap-0.5">
                          ↑
                          <DomainsInfoHint
                            :info="ruleHint('limits.fields.max_lessons_per_week')"
                            label="Максимум уроков в неделю"
                          />
                          уроков/неделя
                        </span>
                      </div>
                    </div>

                    <UFormField help="0 — не учитывать, не более 720">
                      <template #label>
                        <span class="inline-flex items-center gap-1">
                          Максимум минут в день
                          <DomainsInfoHint
                            :info="ruleHint('limits.fields.max_minutes_per_day')"
                            label="Максимум минут в день"
                          />
                        </span>
                      </template>
                      <UInputNumber
                        :model-value="rulesForm.limits.maxMinutesPerDay"
                        :min="0"
                        :max="720"
                        size="xs"
                        class="w-24 min-w-0"
                        :ui="compactNumberInputUi"
                        :increment="false"
                        :decrement="false"
                        @update:model-value="setLimitField('maxMinutesPerDay', $event)"
                      />
                    </UFormField>

                    <div>
                      <div
                        class="grid w-full max-w-[400px] gap-1"
                        style="grid-template-columns: 24px repeat(7, minmax(0, 1fr)) 44px"
                      >
                        <span />
                        <span
                          v-for="day in WEEKDAYS"
                          :key="'limit-head-' + day"
                          class="text-center text-xs font-medium"
                          :class="isWeekendDay(day) ? 'text-error/70' : 'text-muted'"
                        >
                          {{ WEEKDAY_LABELS[day] }}
                        </span>
                        <span class="text-center text-[10px] font-medium text-muted">Неделя</span>

                        <span
                          class="flex items-center justify-center text-xs font-medium text-muted"
                          title="Максимальная нагрузка"
                        >
                          W
                        </span>
                        <UInputNumber
                          v-for="day in WEEKDAYS"
                          :key="'limit-w-' + day"
                          :model-value="dayLimitValue(day, 'maxWeight')"
                          :min="0"
                          :max="24 * slotWeightCap"
                          :step="0.1"
                          size="xs"
                          class="w-full min-w-0"
                          :ui="compactNumberInputUi"
                          :increment="false"
                          :decrement="false"
                          @update:model-value="setDayLimit(day, 'maxWeight', $event)"
                        />
                        <UInputNumber
                          :model-value="rulesForm.limits.maxWeightPerWeek"
                          :min="0"
                          :max="168 * slotWeightCap"
                          :step="0.1"
                          size="xs"
                          class="w-full min-w-0"
                          :ui="compactNumberInputUi"
                          :increment="false"
                          :decrement="false"
                          @update:model-value="setLimitField('maxWeightPerWeek', $event)"
                        />

                        <span
                          class="flex items-center justify-center text-xs font-medium text-muted"
                          title="Максимум занятий"
                        >
                          ↑
                        </span>
                        <UInputNumber
                          v-for="day in WEEKDAYS"
                          :key="'limit-hi-' + day"
                          :model-value="dayLimitValue(day, 'maxLessons')"
                          :min="0"
                          :max="24"
                          size="xs"
                          class="w-full min-w-0"
                          :ui="compactNumberInputUi"
                          :increment="false"
                          :decrement="false"
                          @update:model-value="setDayLimit(day, 'maxLessons', $event)"
                        />
                        <UInputNumber
                          :model-value="rulesForm.limits.maxLessonsPerWeek"
                          :min="0"
                          :max="168"
                          size="xs"
                          class="w-full min-w-0"
                          :ui="compactNumberInputUi"
                          :increment="false"
                          :decrement="false"
                          @update:model-value="setLimitField('maxLessonsPerWeek', $event)"
                        />

                        <span
                          class="flex items-center justify-center text-xs font-medium text-muted"
                          title="Минимум занятий"
                        >
                          ↓
                        </span>
                        <UInputNumber
                          v-for="day in WEEKDAYS"
                          :key="'limit-lo-' + day"
                          :model-value="dayLimitValue(day, 'minLessons')"
                          :min="0"
                          :max="24"
                          size="xs"
                          class="w-full min-w-0"
                          :ui="compactNumberInputUi"
                          :increment="false"
                          :decrement="false"
                          @update:model-value="setDayLimit(day, 'minLessons', $event)"
                        />
                        <span class="flex items-center justify-center text-xs text-muted">—</span>
                      </div>
                    </div>

                    <p class="flex items-start gap-1 text-[11px] text-muted">
                      <span>
                        Лимит по умолчанию: уроков в день — {{ rulesForm.limits.maxLessonsPerDay }},
                        нагрузка в день — {{ rulesForm.limits.maxWeightPerDay }}.
                        Изменение дня создаёт переопределение.
                      </span>
                      <DomainsInfoHint
                        :info="ruleHint('limits.fields.by_weekday')"
                        label="Переопределения лимитов по дням"
                      />
                    </p>
                  </div>

                  <UAlert
                    v-if="validationErrors.limits"
                    color="error"
                    variant="subtle"
                    :title="validationErrors.limits"
                  />
                  <UAlert
                    v-if="validationErrors.difficulty"
                    color="error"
                    variant="subtle"
                    :title="validationErrors.difficulty"
                  />
                </template>
              </div>
            </template>
          </UCollapsible>

          <UCollapsible
            v-model:open="sections.calendar"
            class="rounded-lg border border-default"
          >
            <button
              type="button"
              class="flex w-full cursor-pointer flex-wrap items-center gap-2 px-2.5 py-2 text-left"
            >
              <UIcon
                name="i-lucide-calendar-days"
                class="size-4 shrink-0 text-primary"
              />
              <span class="text-sm font-semibold text-highlighted">Календарные правила</span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ holidayBadge }}
              </UBadge>
              <UBadge
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ rulesForm.calendarRules.length }} {{ pluralize(rulesForm.calendarRules.length, 'правило', 'правила', 'правил') }}
              </UBadge>
              <UIcon
                name="i-lucide-chevron-down"
                class="ml-auto size-4 shrink-0 transition-transform"
                :class="sections.calendar ? 'rotate-180' : ''"
              />
            </button>

            <template #content>
              <div class="space-y-3 px-2.5 pb-2.5 pt-0.5">
                <UAlert
                  v-if="validationErrors.calendar"
                  color="error"
                  variant="subtle"
                  :title="validationErrors.calendar"
                />

                <div class="space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <p class="flex items-center gap-1 text-xs font-medium text-muted">
                      Глобальные календари
                      <DomainsInfoHint
                        :info="ruleHint('holidays')"
                        label="Праздничные дни домена"
                      />
                    </p>
                    <UBadge
                      color="neutral"
                      variant="subtle"
                      size="sm"
                    >
                      {{ holidayBadge }}
                    </UBadge>
                  </div>

                  <div
                    v-if="holidaySetsLoading"
                    class="space-y-1.5"
                  >
                    <USkeleton class="h-5 w-2/3" />
                    <USkeleton class="h-5 w-1/2" />
                  </div>
                  <div
                    v-else-if="holidaySetsError"
                    class="flex flex-wrap items-center gap-2 text-xs text-error"
                  >
                    <span>{{ holidaySetsError }}</span>
                    <UButton
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      label="Повторить"
                      @click="loadHolidaySets"
                    />
                  </div>
                  <p
                    v-else-if="holidaySets.length === 0"
                    class="text-xs text-muted"
                  >
                    Наборы праздников не найдены.
                  </p>
                  <div
                    v-else
                    class="space-y-2"
                  >
                    <div
                      v-for="set in holidaySets"
                      :key="set.key"
                      class="flex items-start justify-between gap-3 rounded-md border border-default px-3 py-2"
                    >
                      <div class="min-w-0">
                        <p class="text-sm">
                          {{ set.title }}
                        </p>
                        <p class="text-[11px] text-muted">
                          {{ set.dates.length > 0
                            ? set.dates.length + ' ' + pluralize(set.dates.length, 'дата', 'даты', 'дат')
                            : 'Нет праздников с фиксированной датой' }}
                        </p>
                      </div>
                      <USwitch
                        :model-value="isHolidaySetApplied(set)"
                        :disabled="set.dates.length === 0"
                        @update:model-value="toggleHolidaySet(set, $event)"
                      />
                    </div>
                  </div>
                  <p class="text-[11px] text-muted">
                    Наборы добавляют праздники в домен. Они закрывают дни, пока дата не открыта явным правилом.
                  </p>
                </div>

                <div class="space-y-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <p class="flex items-center gap-1 text-xs font-medium text-muted">
                      Праздники домена
                      <DomainsInfoHint
                        :info="ruleHint('holidays')"
                        label="Праздничные дни домена"
                      />
                    </p>
                    <UPopover
                      v-model:open="holidayCalendarOpen"
                      :ui="{ content: 'z-[60]' }"
                    >
                      <UButton
                        icon="i-lucide-calendar-plus"
                        color="neutral"
                        variant="soft"
                        size="xs"
                        label="Выбрать даты"
                      />
                      <template #content>
                        <div class="space-y-3 p-3">
                          <UCalendar
                            v-model="explicitHolidayDates"
                            multiple
                            :locale="locale"
                            class="p-2"
                          />
                          <div class="flex justify-end">
                            <UButton
                              size="sm"
                              label="Готово"
                              @click="holidayCalendarOpen = false"
                            />
                          </div>
                        </div>
                      </template>
                    </UPopover>
                    <span class="text-[11px] text-muted">
                      Можно добавить отдельные даты или ежегодные даты из наборов.
                    </span>
                  </div>

                  <div
                    v-if="rulesForm.holidays.length > 0"
                    class="max-h-40 space-y-1 overflow-y-auto pr-1"
                  >
                    <div
                      v-for="(date, index) in rulesForm.holidays"
                      :key="date + '-' + index"
                      class="flex items-center gap-2 rounded-md border border-default px-2 py-1.5"
                    >
                      <span class="min-w-0 flex-1 truncate text-xs text-highlighted">
                        {{ holidayDateLabel(date) }}
                        <template v-if="holidayTitleFor(date)"> — {{ holidayTitleFor(date) }}</template>
                      </span>
                      <UBadge
                        v-if="isRecurringHoliday(date)"
                        color="neutral"
                        variant="subtle"
                        size="sm"
                      >
                        ежегодно
                      </UBadge>
                      <UButton
                        icon="i-lucide-x"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        square
                        aria-label="Удалить праздник"
                        @click="removeHoliday(index)"
                      />
                    </div>
                  </div>
                  <p
                    v-else
                    class="text-xs text-muted"
                  >
                    Праздники не выбраны.
                  </p>
                </div>

                <div class="space-y-2 rounded-md border border-default p-2.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <USelect
                      v-model="calendarYear"
                      :items="calendarYearOptions"
                      value-key="value"
                      label-key="label"
                      size="xs"
                      class="w-24"
                    />
                    <div class="ml-auto flex items-center gap-1">
                      <UButton
                        icon="i-lucide-chevron-left"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        square
                        aria-label="Предыдущий месяц"
                        @click="shiftCalendarMonth(-1)"
                      />
                      <span class="min-w-32 text-center text-xs font-medium capitalize">
                        {{ calendarMonthLabel }}
                      </span>
                      <UButton
                        icon="i-lucide-chevron-right"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        square
                        aria-label="Следующий месяц"
                        @click="shiftCalendarMonth(1)"
                      />
                    </div>
                  </div>

                  <div class="grid max-w-[360px] grid-cols-7 gap-1">
                    <span
                      v-for="day in WEEKDAYS"
                      :key="'weekday-' + day"
                      class="text-center text-[11px] text-muted"
                    >
                      {{ WEEKDAY_LABELS[day] }}
                    </span>
                    <template
                      v-for="(cell, index) in calendarCells"
                      :key="cell?.date ?? 'blank-' + index"
                    >
                      <span v-if="!cell" />
                      <UTooltip
                        v-else
                        :text="cell.title"
                      >
                        <UButton
                          size="xs"
                          class="aspect-square w-full min-w-0 justify-center rounded-md p-0 text-[11px]"
                          :variant="calendarCellVariant(cell)"
                          :color="calendarCellColor(cell)"
                          :label="String(cell.day)"
                          :class="cell.isWeekend && !cell.include && !cell.exclude ? 'text-error' : ''"
                          :aria-label="cell.title"
                          @click="openNewRule(cell.date)"
                        />
                      </UTooltip>
                    </template>
                  </div>

                  <p class="text-[11px] text-muted">
                    {{ calendarHint }}
                  </p>
                  <div class="flex flex-wrap gap-3 text-[11px] text-muted">
                    <span class="inline-flex items-center gap-1">
                      <span class="size-2 rounded-full bg-primary" />Включение
                    </span>
                    <span class="inline-flex items-center gap-1">
                      <span class="size-2 rounded-full bg-error" />Исключение
                    </span>
                    <span class="inline-flex items-center gap-1">
                      <span class="size-2 rounded-full bg-warning" />Праздник
                    </span>
                    <span class="inline-flex items-center gap-1">
                      <span class="size-2 rounded-full bg-warning" />Пересечение
                    </span>
                  </div>
                </div>

                <div class="space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <p class="text-xs font-medium text-muted">
                      Включения и исключения
                    </p>
                    <UButton
                      icon="i-lucide-plus"
                      color="neutral"
                      variant="soft"
                      size="xs"
                      label="Добавить правило"
                      @click="openNewRule()"
                    />
                  </div>

                  <div ref="ruleEditorRef">
                    <UCard
                      v-if="ruleEditorOpen"
                      :ui="{ body: 'p-2.5' }"
                    >
                      <div class="space-y-3">
                        <div class="flex items-center justify-between gap-2">
                          <div class="flex min-w-0 items-center gap-1">
                            <p class="text-sm font-medium">
                              {{ ruleEditorIndex === null ? 'Новое правило' : 'Изменить правило' }}
                            </p>
                            <DomainsInfoHint
                              :info="ruleEditorInfo"
                              label="Описание правила"
                            />
                          </div>
                          <UButton
                            icon="i-lucide-x"
                            color="neutral"
                            variant="ghost"
                            size="xs"
                            square
                            aria-label="Закрыть правило"
                            @click="closeRuleEditor"
                          />
                        </div>

                        <UTabs
                          v-model="ruleEditorType"
                          :items="ruleEditorTypeItems"
                          size="xs"
                          color="neutral"
                          class="w-full min-w-0"
                        />
                        <UTabs
                          v-model="ruleEditorRange"
                          :items="ruleEditorRangeItems"
                          size="xs"
                          color="neutral"
                          class="w-full min-w-0"
                        />

                        <div class="grid grid-cols-2 gap-2">
                          <UFormField :label="ruleEditor.range ? 'С' : 'Дата'">
                            <DomainsDatePickerField
                              v-model="ruleEditor.from"
                              :disabled="props.disabled"
                            />
                          </UFormField>
                          <UFormField
                            v-if="ruleEditor.range"
                            label="По включительно"
                          >
                            <DomainsDatePickerField
                              v-model="ruleEditor.to"
                              :disabled="props.disabled"
                            />
                          </UFormField>
                        </div>

                        <div v-if="ruleEditor.range">
                          <p class="mb-1.5 text-xs font-medium text-muted">
                            Дни недели
                          </p>
                          <DomainsWeekdayPicker v-model="ruleEditor.weekdays" />
                        </div>

                        <div class="flex items-center justify-between gap-2">
                          <span class="text-xs text-muted">Весь день</span>
                          <USwitch v-model="ruleEditorWholeDay" />
                        </div>

                        <DomainsWindowsEditor
                          v-if="!ruleEditorWholeDay"
                          v-model="ruleEditorWindowsModel"
                        />

                        <p
                          v-if="ruleEditorError"
                          class="text-xs text-error"
                        >
                          {{ ruleEditorError }}
                        </p>

                        <div class="flex justify-end gap-2">
                          <UButton
                            type="button"
                            color="neutral"
                            variant="ghost"
                            label="Отмена"
                            @click="closeRuleEditor"
                          />
                          <UButton
                            type="button"
                            label="Применить"
                            @click="applyRuleEditor"
                          />
                        </div>
                      </div>
                    </UCard>
                  </div>

                  <div
                    v-if="rulesForm.calendarRules.length === 0"
                    class="text-xs text-muted"
                  >
                    Правил пока нет.
                  </div>

                  <div
                    v-for="(rule, index) in rulesForm.calendarRules"
                    :key="rule.id"
                    class="rounded-md border border-default p-2.5"
                  >
                    <div class="flex items-start gap-2">
                      <span
                        class="mt-1 size-2.5 shrink-0 rounded-full"
                        :class="rule.include ? 'bg-primary' : 'bg-error'"
                      />
                      <div class="min-w-0 flex-1 space-y-0.5">
                        <div class="flex flex-wrap items-center gap-1.5">
                          <span class="text-xs font-medium">
                            {{ rule.include ? 'Включение' : 'Исключение' }}
                          </span>
                          <UBadge
                            v-if="rule.range"
                            size="sm"
                            variant="subtle"
                            color="neutral"
                          >
                            интервал
                          </UBadge>
                          <UBadge
                            v-if="rule.range && rule.weekdays.length < 7"
                            size="sm"
                            variant="subtle"
                            color="neutral"
                          >
                            {{ weekdayList(rule.weekdays) }}
                          </UBadge>
                          <UBadge
                            v-if="rule.windows !== null"
                            size="sm"
                            variant="subtle"
                            color="neutral"
                          >
                            с временем
                          </UBadge>
                        </div>
                        <p class="text-xs text-muted">
                          {{ ruleDateSummary(rule) }} · {{ ruleTimeSummary(rule) }}
                        </p>
                      </div>

                      <template v-if="pendingDeleteRuleId === rule.id">
                        <UButton
                          size="xs"
                          color="error"
                          label="Удалить"
                          @click="confirmDeleteRule(rule.id)"
                        />
                        <UButton
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          label="Отмена"
                          @click="pendingDeleteRuleId = null"
                        />
                      </template>
                      <template v-else>
                        <UButton
                          icon="i-lucide-pencil"
                          color="neutral"
                          variant="ghost"
                          size="xs"
                          square
                          aria-label="Изменить правило"
                          @click="openEditRule(index)"
                        />
                        <UButton
                          icon="i-lucide-trash-2"
                          color="neutral"
                          variant="ghost"
                          size="xs"
                          square
                          aria-label="Удалить правило"
                          @click="requestDeleteRule(rule.id)"
                        />
                      </template>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </UCollapsible>

          <UCollapsible
            v-model:open="sections.fill"
            class="rounded-lg border border-default"
          >
            <button
              type="button"
              class="flex w-full cursor-pointer flex-wrap items-center gap-2 px-2.5 py-2 text-left"
            >
              <UIcon
                name="i-lucide-chart-line"
                class="size-4 shrink-0 text-primary"
              />
              <span class="text-sm font-semibold text-highlighted">Правила заполнения</span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ fillBadge }}
              </UBadge>
              <UIcon
                name="i-lucide-chevron-down"
                class="ml-auto size-4 shrink-0 transition-transform"
                :class="sections.fill ? 'rotate-180' : ''"
              />
            </button>

            <template #content>
              <div class="space-y-4 px-2.5 pb-2.5 pt-0.5">
                <UAlert
                  v-if="validationErrors.constraints"
                  color="error"
                  variant="subtle"
                  :title="validationErrors.constraints"
                />

                <UFormField :help="fillModeDescription">
                  <template #label>
                    <span class="inline-flex items-center gap-1">
                      Режим заполнения
                      <DomainsInfoHint
                        :info="ruleHint('fill_mode')"
                        label="Режим заполнения"
                      />
                    </span>
                  </template>
                  <USelect
                    v-model="rulesForm.fillMode"
                    :items="fillModeOptions"
                    value-key="value"
                    label-key="label"
                    size="sm"
                    class="w-full min-w-0"
                  />
                </UFormField>

                <div class="space-y-2">
                  <div class="flex items-center justify-between gap-3">
                    <span class="inline-flex min-w-0 items-center gap-1 text-xs">
                      Максимум уроков подряд
                      <DomainsInfoHint
                        :info="ruleHint('constraints.fields.max_consecutive_lessons')"
                        label="Максимум уроков подряд"
                      />
                    </span>
                    <UInputNumber
                      :model-value="rulesForm.constraints.maxConsecutive"
                      :min="0"
                      :max="24"
                      :increment="false"
                      :decrement="false"
                      size="sm"
                      class="w-20 shrink-0"
                      @update:model-value="setConstraintsField('maxConsecutive', $event)"
                    />
                  </div>
                  <div class="flex items-center justify-between gap-3">
                    <span class="inline-flex min-w-0 items-center gap-1 text-xs">
                      Максимум окон в день
                      <DomainsInfoHint
                        :info="ruleHint('constraints.fields.max_windows_per_day')"
                        label="Максимум окон в день"
                      />
                    </span>
                    <UInputNumber
                      :model-value="rulesForm.constraints.maxWindowsPerDay"
                      :min="0"
                      :max="24"
                      :increment="false"
                      :decrement="false"
                      size="sm"
                      class="w-20 shrink-0"
                      @update:model-value="setConstraintsField('maxWindowsPerDay', $event)"
                    />
                  </div>
                  <div class="flex items-center justify-between gap-3">
                    <span class="inline-flex min-w-0 items-center gap-1 text-xs">
                      Максимум окон в неделю
                      <DomainsInfoHint
                        :info="ruleHint('constraints.fields.max_windows_per_week')"
                        label="Максимум окон в неделю"
                      />
                    </span>
                    <UInputNumber
                      :model-value="rulesForm.constraints.maxWindowsPerWeek"
                      :min="0"
                      :max="168"
                      :increment="false"
                      :decrement="false"
                      size="sm"
                      class="w-20 shrink-0"
                      @update:model-value="setConstraintsField('maxWindowsPerWeek', $event)"
                    />
                  </div>
                </div>

                <p class="flex items-start gap-1 text-xs text-muted">
                  <span>Окно — свободный учебный слот между назначенными занятиями.</span>
                  <DomainsInfoHint
                    :info="ruleHint('constraints')"
                    label="Структурные ограничения"
                  />
                </p>

                <USeparator />

                <div class="space-y-3">
                  <div class="flex items-center justify-between gap-2">
                    <p class="flex items-center gap-1 text-sm font-medium">
                      Последовательная нагрузка
                      <DomainsInfoHint
                        :info="ruleHint('constraints.fields.sequence')"
                        label="Предел последовательной нагрузки"
                      />
                    </p>
                    <div class="flex items-center gap-1">
                      <USwitch v-model="rulesForm.constraints.sequence.enabled" />
                      <DomainsInfoHint
                        :info="ruleHint('constraints.fields.sequence.fields.enabled')"
                        label="Включение последовательной нагрузки"
                      />
                    </div>
                  </div>

                  <template v-if="rulesForm.constraints.sequence.enabled">
                    <div class="flex items-center justify-between gap-3">
                      <span class="inline-flex min-w-0 items-center gap-1 text-xs">
                        Количество уроков подряд
                        <DomainsInfoHint
                          :info="ruleHint('constraints.fields.sequence.fields.size')"
                          label="Длина скользящего окна"
                        />
                      </span>
                      <UTabs
                        :model-value="rulesForm.constraints.sequence.size"
                        :items="sequenceSizeTabs"
                        size="xs"
                        color="primary"
                        class="shrink-0"
                        :ui="{
                          list: 'w-28 rounded-lg bg-elevated p-1',
                          indicator: 'rounded-md bg-primary/15 ring ring-inset ring-primary/30',
                          trigger: 'px-2'
                        }"
                        @update:model-value="setSequenceSize"
                      />
                    </div>

                    <div class="space-y-1.5">
                      <div class="flex items-center justify-between gap-3">
                        <span class="inline-flex min-w-0 items-center gap-1 text-xs">
                          Максимальная суммарная сложность
                          <DomainsInfoHint
                            :info="ruleHint('constraints.fields.sequence.fields.max_weight')"
                            label="Максимальная суммарная сложность"
                          />
                        </span>
                        <div class="flex shrink-0 items-center gap-1.5">
                          <UInputNumber
                            :model-value="rulesForm.constraints.sequence.maxWeight"
                            :min="0.1"
                            :max="sequenceMaxWeightCap"
                            :step="0.1"
                            :increment="false"
                            :decrement="false"
                            size="sm"
                            class="w-20"
                            @update:model-value="setSequenceMaxWeight"
                          />
                          <span class="text-[11px] text-muted">/ {{ sequenceMaxWeightCap.toFixed(1) }}</span>
                        </div>
                      </div>
                      <p class="text-[11px] text-muted">
                        Предел для каждого отрезка из {{ rulesForm.constraints.sequence.size }} последовательных уроков в течение дня.
                      </p>
                    </div>
                  </template>
                </div>
              </div>
            </template>
          </UCollapsible>
        </fieldset>
      </form>
    </div>

    <div
      v-if="!loading && !loadError"
      class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-default p-3"
    >
      <p class="text-xs text-muted">
        <template v-if="props.draft">
          {{ isDirty ? 'Есть неприменённые изменения черновика' : 'Черновик применён' }}
        </template>
        <template v-else>
          {{ isDirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены' }}
        </template>
      </p>
      <div class="flex items-center gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          label="Закрыть"
          @click="emit('close')"
        />
        <UButton
          icon="i-lucide-save"
          :label="props.draft ? 'Применить черновик' : 'Сохранить'"
          :loading="saving"
          :disabled="!canSave"
          @click="save"
        />
      </div>
    </div>
  </div>
</template>
