<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import { parseDate } from '@internationalized/date'
import type {
  DomainDateRange,
  DomainException,
  DomainHolidaySet,
  DomainPeriodicalRules,
  DomainPeriodicityPeriod,
  DomainScheduleRules,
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

interface LessonWeekForm {
  start_time: string
  lessons: LessonPeriodForm[]
}

interface LessonScheduleForm {
  weekdays: WeekdayCode[]
  weeks: LessonWeekForm[]
}

interface DateRangeForm {
  from: string
  to: string
  windows: TimeWindow[]
  withWindows: boolean
}

interface ExceptionForm {
  date: string
  windows: TimeWindow[]
  withWindows: boolean
}

interface UnavailableRangeForm {
  from: string
  to: string
}

interface UnavailableSlotForm {
  date: string
  windows: TimeWindow[]
}

interface SubjectForm {
  object: string
  object_id: number | null
  weekdays: WeekdayCode[]
  windows: TimeWindow[]
}

interface RulesFormState {
  holidays: string[]
  maxMinutesPerDay: number
  maxLessonsPerDay: number
  maxLessonsPerWeek: number
  periodical: DomainPeriodicalRules
  availability: AvailabilityForm[]
  lessonSchedule: LessonScheduleForm
  availableDateRanges: DateRangeForm[]
  exceptions: ExceptionForm[]
  unavailableDateRanges: UnavailableRangeForm[]
  unavailableDates: string[]
  unavailableSlots: UnavailableSlotForm[]
  subjects: SubjectForm[]
}

type SettingsTab = 'general' | 'rules'

interface SettingsValidationErrors {
  title?: string
  timezone?: string
  periodLength?: string
  maxHours?: string
  maxLessonsPerDay?: string
  maxLessonsPerWeek?: string
  limits?: string
  availability?: string
  lessonSchedule?: string
  availableDateRanges?: string
  exceptions?: string
  unavailableDateRanges?: string
  unavailableDates?: string
  unavailableSlots?: string
}

const props = defineProps<{
  domain: LearnDomain | null
  disabled?: boolean
}>()

const emit = defineEmits<{
  (e: 'updated', domain: LearnDomain): void
  (e: 'close'): void
}>()

const api = useApi()
const toast = useToast()
const { locale } = useI18n()

const activeTab = ref<SettingsTab>('general')
const loading = ref(false)
const loadError = ref<string | null>(null)
const formError = ref<string | null>(null)
const validationErrors = reactive<SettingsValidationErrors>({})
const saving = ref(false)

const currentDomain = ref<LearnDomain | null>(null)

const holidaySets = ref<DomainHolidaySet[]>([])
const holidaySetsLoading = ref(false)
const holidaySetsError = ref<string | null>(null)
const holidayCalendarOpen = ref(false)

const WEEKDAY_ORDER: WeekdayCode[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']

// Месячная и годовая периодичность пока скрыты в выборе.
const PERIOD_OPTIONS: Array<{ label: string, value: DomainPeriodicityPeriod }> = [
  { label: 'Неделя', value: 'week' }
]

const mainForm = reactive({
  title: '',
  description: '',
  timezone: ''
})

const rulesForm = reactive<RulesFormState>(createEmptyRulesForm())
const multiWeekSchedule = computed(() => {
  return rulesForm.periodical.enabled && rulesForm.lessonSchedule.weeks.length > 1
})

const lessonCycleWeeks = computed(() => {
  const length = Number(rulesForm.periodical.periodLength)
  return Number.isInteger(length) && length > 0 ? length : 0
})

const canAddLessonWeek = computed(() => {
  return rulesForm.periodical.enabled
    && rulesForm.periodical.period === 'week'
    && rulesForm.lessonSchedule.weeks.length < lessonCycleWeeks.value
})

const initialMainSnapshot = ref('')
const initialRulesSnapshot = ref('')

let loadSeq = 0

function createEmptyRulesForm(): RulesFormState {
  return {
    holidays: [],
    maxMinutesPerDay: 720,
    maxLessonsPerDay: 0,
    maxLessonsPerWeek: 0,
    periodical: {
      enabled: true,
      period: 'week',
      periodLength: 1
    },
    availability: [],
    lessonSchedule: createDefaultLessonSchedule([]),
    availableDateRanges: [],
    exceptions: [],
    unavailableDateRanges: [],
    unavailableDates: [],
    unavailableSlots: [],
    subjects: []
  }
}

function normalizeWeekdays(days: unknown): WeekdayCode[] {
  if (!Array.isArray(days)) return []

  const selected = new Set<WeekdayCode>()
  for (const day of days) {
    if (WEEKDAY_ORDER.includes(day as WeekdayCode)) {
      selected.add(day as WeekdayCode)
    }
  }

  return WEEKDAY_ORDER.filter(day => selected.has(day))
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
    for (const timeWindow of row.windows) {
      if (/^\d{2}:\d{2}$/.test(timeWindow.from)) return timeWindow.from
    }
  }
  return '08:00'
}

function createDefaultLessonSchedule(availability: AvailabilityForm[] = []): LessonScheduleForm {
  const weekdays = availabilityWeekdays(availability)
  return {
    weekdays: weekdays.length > 0 ? weekdays : ['MO', 'TU', 'WE', 'TH', 'FR'],
    weeks: [
      {
        start_time: availabilityStartTime(availability),
        lessons: Array.from({ length: 6 }, () => ({ duration: 60, break: 0 }))
      }
    ]
  }
}

function parseLessonSchedule(source: unknown, availability: AvailabilityForm[]): LessonScheduleForm {
  if (!isRecord(source)) return createDefaultLessonSchedule(availability)

  const parsedWeekdays = normalizeWeekdays(source.weekdays)
  const fallback = createDefaultLessonSchedule(availability)
  const weekdays = parsedWeekdays.length > 0 ? parsedWeekdays : fallback.weekdays

  const weeks = toRecordArray(source.weeks)
    .map((week) => {
      const lessons = toRecordArray(week.lessons).map((lesson) => {
        const duration = Number(lesson.duration)
        const breakValue = Number(lesson.break)
        return {
          duration: Number.isInteger(duration) && duration > 0 ? duration : 60,
          break: Number.isInteger(breakValue) && breakValue >= 0 ? breakValue : 0
        }
      })

      return {
        start_time: typeof week.start_time === 'string'
          ? week.start_time.slice(0, 5)
          : '08:00',
        lessons
      }
    })
    .filter(week => week.lessons.length > 0)

  return {
    weekdays,
    weeks: weeks.length > 0 ? weeks : fallback.weeks
  }
}

function parseTimeToMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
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

function toStringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function toPositiveNumber(value: unknown): number | null {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function toRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

function rulesToForm(source: unknown): RulesFormState {
  const rules: Record<string, unknown> = isRecord(source) ? source : {}

  const availability: AvailabilityForm[] = toRecordArray(rules.availability).map(row => ({
    weekdays: normalizeWeekdays(row.weekdays),
    windows: toTimeWindows(row.windows)
  }))
  const lessonSchedule = parseLessonSchedule(rules.lesson_schedule, availability)

  const availableDateRanges: DateRangeForm[] = toRecordArray(rules.available_date_ranges).map(row => ({
    from: toStringValue(row.from),
    to: toStringValue(row.to),
    windows: toTimeWindows(row.windows),
    withWindows: Array.isArray(row.windows)
  }))

  const exceptions: ExceptionForm[] = toRecordArray(rules.exceptions).map(row => ({
    date: toStringValue(row.date),
    windows: toTimeWindows(row.windows),
    withWindows: Array.isArray(row.windows)
  }))

  const unavailableDateRanges: UnavailableRangeForm[] = toRecordArray(rules.unavailable_date_ranges).map(row => ({
    from: toStringValue(row.from),
    to: toStringValue(row.to)
  }))

  const unavailableDates: string[] = Array.isArray(rules.unavailable_dates)
    ? rules.unavailable_dates.filter((date): date is string => typeof date === 'string')
    : []

  const holidays: string[] = Array.isArray(rules.holidays)
    ? rules.holidays.filter((date): date is string => typeof date === 'string')
    : []

  const unavailableSlots: UnavailableSlotForm[] = toRecordArray(rules.unavailable_slots).map(row => ({
    date: toStringValue(row.date),
    windows: toTimeWindows(row.windows)
  }))

  const subjects: SubjectForm[] = toRecordArray(rules.subjects).map(row => ({
    object: toStringValue(row.object) || 'course',
    object_id: toPositiveNumber(row.object_id),
    weekdays: normalizeWeekdays(row.weekdays),
    windows: toTimeWindows(row.windows)
  }))

  const limits = isRecord(rules.limits) ? rules.limits : {}
  const rawMax = Number(limits.max_minutes_per_day)
  const maxMinutesPerDay = Number.isFinite(rawMax) && rawMax >= 0 ? rawMax : 720

  const rawMaxLessonsPerDay = Number(limits.max_lessons_per_day)
  const maxLessonsPerDay = Number.isInteger(rawMaxLessonsPerDay) && rawMaxLessonsPerDay >= 0
    ? rawMaxLessonsPerDay
    : 0

  const rawMaxLessonsPerWeek = Number(limits.max_lessons_per_week)
  const maxLessonsPerWeek = Number.isInteger(rawMaxLessonsPerWeek) && rawMaxLessonsPerWeek >= 0
    ? rawMaxLessonsPerWeek
    : 0

  const rawPeriodical = isRecord(rules.periodical) ? rules.periodical : {}
  const periodicalEnabled = typeof rawPeriodical.enabled === 'boolean'
    ? rawPeriodical.enabled
    : true
  const rawPeriod = rawPeriodical.period
  const periodicalPeriod: DomainPeriodicityPeriod = rawPeriod === 'month' || rawPeriod === 'year'
    ? rawPeriod
    : 'week'
  const rawPeriodLength = Number(rawPeriodical.periodLength)
  const periodicalLength = Number.isInteger(rawPeriodLength) && rawPeriodLength > 0
    ? rawPeriodLength
    : 1

  return {
    holidays,
    maxMinutesPerDay,
    maxLessonsPerDay,
    maxLessonsPerWeek,
    periodical: {
      enabled: periodicalEnabled,
      period: periodicalPeriod,
      periodLength: periodicalLength
    },
    availability,
    lessonSchedule,
    availableDateRanges,
    exceptions,
    unavailableDateRanges,
    unavailableDates,
    unavailableSlots,
    subjects
  }
}

function windowsPayload(windows: TimeWindow[]): TimeWindow[] {
  return windows.map(item => ({ from: item.from, to: item.to }))
}

function formToRules(): DomainScheduleRules {
  const rules: DomainScheduleRules = { version: 1 }

  if (!rulesForm.periodical.enabled && rulesForm.availability.length > 0) {
    rules.availability = rulesForm.availability.map(row => ({
      weekdays: normalizeWeekdays(row.weekdays),
      windows: windowsPayload(row.windows)
    }))
  }

  rules.availability_mode = rulesForm.periodical.enabled ? 'lessons_breaks' : 'windows'

  if (rulesForm.availableDateRanges.length > 0) {
    rules.available_date_ranges = rulesForm.availableDateRanges.map((row) => {
      const item: DomainDateRange = { from: row.from, to: row.to }
      if (row.withWindows) item.windows = windowsPayload(row.windows)
      return item
    })
  }

  if (rulesForm.exceptions.length > 0) {
    rules.exceptions = rulesForm.exceptions.map((row) => {
      const item: DomainException = { date: row.date }
      if (row.withWindows) item.windows = windowsPayload(row.windows)
      return item
    })
  }

  if (rulesForm.unavailableDateRanges.length > 0) {
    rules.unavailable_date_ranges = rulesForm.unavailableDateRanges.map(row => ({
      from: row.from,
      to: row.to
    }))
  }

  const unavailableDates = rulesForm.unavailableDates
    .map(date => date.trim())
    .filter(Boolean)
  if (unavailableDates.length > 0) {
    rules.unavailable_dates = unavailableDates
  }

  const holidays = rulesForm.holidays
    .map(date => date.trim())
    .filter(Boolean)
  if (holidays.length > 0) {
    rules.holidays = Array.from(new Set(holidays))
  }

  if (rulesForm.unavailableSlots.length > 0) {
    rules.unavailable_slots = rulesForm.unavailableSlots.map(row => ({
      date: row.date,
      windows: windowsPayload(row.windows)
    }))
  }

  if (rulesForm.periodical.enabled) {
    rules.lesson_schedule = {
      weekdays: normalizeWeekdays(rulesForm.lessonSchedule.weekdays),
      weeks: rulesForm.lessonSchedule.weeks.map(week => ({
        start_time: week.start_time,
        lessons: week.lessons.map(lesson => ({
          duration: Number(lesson.duration),
          break: Number(lesson.break)
        }))
      }))
    }
  }

  const multiWeek = rulesForm.periodical.enabled && rulesForm.lessonSchedule.weeks.length > 1
  rules.periodical = {
    enabled: rulesForm.periodical.enabled,
    period: multiWeek ? 'week' : rulesForm.periodical.period,
    periodLength: multiWeek
      ? rulesForm.lessonSchedule.weeks.length
      : Number(rulesForm.periodical.periodLength)
  }

  rules.limits = {
    max_minutes_per_day: Number(rulesForm.maxMinutesPerDay),
    max_lessons_per_day: Number(rulesForm.maxLessonsPerDay),
    max_lessons_per_week: Number(rulesForm.maxLessonsPerWeek)
  }

  if (rulesForm.subjects.length > 0) {
    rules.subjects = rulesForm.subjects.map(row => ({
      object: row.object || 'course',
      object_id: Number(row.object_id),
      weekdays: normalizeWeekdays(row.weekdays),
      windows: windowsPayload(row.windows)
    }))
  }

  return rules
}

function mainSnapshot(): string {
  const description = mainForm.description.trim()
  return JSON.stringify({
    title: mainForm.title.trim(),
    description: description || null,
    timezone: mainForm.timezone.trim()
  })
}

function applyDomain(domain: LearnDomain, rules: DomainScheduleRules | null): void {
  currentDomain.value = domain
  mainForm.title = domain.title ?? ''
  mainForm.description = domain.description ?? ''
  mainForm.timezone = domain.timezone ?? ''

  Object.assign(rulesForm, rulesToForm(rules))

  initialMainSnapshot.value = mainSnapshot()
  initialRulesSnapshot.value = JSON.stringify(formToRules())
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
    const [domain, ruleResponse] = await Promise.all([
      api.get<LearnDomain>(`/learn-domains/${target.id}`, { refresh: true, silent: true }),
      api.get<{ rules: DomainScheduleRules | null }>(`/learn-domains/${target.id}/rule`, { refresh: true, silent: true })
    ])

    if (seq !== loadSeq) return

    applyDomain(domain, ruleResponse?.rules ?? domain.rules ?? null)
  } catch (error: unknown) {
    if (seq !== loadSeq) return
    loadError.value = getApiErrorMessage(error, 'Не удалось загрузить настройки домена')
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

watch(() => props.domain?.id, (id) => {
  if (!id) return
  activeTab.value = 'general'
  formError.value = null
  void loadDomain()
}, { immediate: true })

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

onMounted(() => {
  void loadHolidaySets()
})

const isPersonal = computed(() => currentDomain.value?.type === 'personal')

/** Пользователь редактирует лимит в целых часах, в API уходит значение в минутах. */
const maxHoursPerDay = computed<number>({
  get() {
    const minutes = Number(rulesForm.maxMinutesPerDay)
    if (!Number.isFinite(minutes) || minutes <= 0) return 0
    return Math.round(minutes / 60)
  },
  set(hours) {
    const parsed = Number(hours)
    rulesForm.maxMinutesPerDay = Number.isFinite(parsed) && parsed > 0
      ? Math.trunc(parsed) * 60
      : 0
  }
})

const timezoneOptions = computed(() => {
  const zones = new Set<string>(['UTC'])

  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  const supported = intl.supportedValuesOf
  if (typeof supported === 'function') {
    for (const zone of supported('timeZone')) {
      zones.add(zone)
    }
  }

  const current = currentDomain.value?.timezone
  if (current) zones.add(current)

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (browserZone) zones.add(browserZone)

  return Array.from(zones)
    .sort((a, b) => a.localeCompare(b))
    .map(zone => ({ label: zone, value: zone }))
})

const mainDirty = computed(() => {
  return mainSnapshot() !== initialMainSnapshot.value
})

const rulesDirty = computed(() => {
  if (loading.value) return false
  return JSON.stringify(formToRules()) !== initialRulesSnapshot.value
})

const canSave = computed(() => (
  !loading.value
  && !loadError.value
  && !saving.value
  && (mainDirty.value || rulesDirty.value)
))

function addAvailability(): void {
  rulesForm.availability.push({
    weekdays: ['MO', 'TU', 'WE', 'TH', 'FR'],
    windows: [{ from: '08:00', to: '14:00' }]
  })
}

function removeAvailability(index: number): void {
  rulesForm.availability.splice(index, 1)
}

function addAvailableDateRange(): void {
  rulesForm.availableDateRanges.push({
    from: '',
    to: '',
    windows: [],
    withWindows: false
  })
}

function removeAvailableDateRange(index: number): void {
  rulesForm.availableDateRanges.splice(index, 1)
}

function addException(): void {
  rulesForm.exceptions.push({
    date: '',
    windows: [],
    withWindows: false
  })
}

function removeException(index: number): void {
  rulesForm.exceptions.splice(index, 1)
}

function addUnavailableDateRange(): void {
  rulesForm.unavailableDateRanges.push({ from: '', to: '' })
}

function removeUnavailableDateRange(index: number): void {
  rulesForm.unavailableDateRanges.splice(index, 1)
}

function addUnavailableDate(): void {
  rulesForm.unavailableDates.push('')
}

function setUnavailableDate(index: number, value: string): void {
  rulesForm.unavailableDates[index] = value
}

function removeUnavailableDate(index: number): void {
  rulesForm.unavailableDates.splice(index, 1)
}

function formatHolidayDateValue(value: DateValue): string {
  return `${String(value.year).padStart(4, '0')}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`
}

function isRecurringHoliday(date: string): boolean {
  return /^\d{2}-\d{2}$/.test(date)
}

function holidayDateLabel(date: string): string {
  if (isRecurringHoliday(date)) {
    const [month, day] = date.split('-')
    return `${day}.${month}`
  }
  return formatSandboxLocalDate(date)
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

  if (enabled === true || enabled === 'true') {
    for (const item of set.dates) {
      if (!rulesForm.holidays.includes(item.date)) {
        rulesForm.holidays.push(item.date)
      }
    }
    return
  }

  const setDates = new Set(set.dates.map(item => item.date))
  rulesForm.holidays = rulesForm.holidays.filter(date => !setDates.has(date))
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
    const explicit = Array.from(new Set(list.map(formatHolidayDateValue))).sort((a, b) => a.localeCompare(b))
    rulesForm.holidays = [...recurring, ...explicit]
  }
})

function addUnavailableSlot(): void {
  rulesForm.unavailableSlots.push({
    date: '',
    windows: [{ from: '08:00', to: '09:00' }]
  })
}

function removeUnavailableSlot(index: number): void {
  rulesForm.unavailableSlots.splice(index, 1)
}

function addLessonWeek(): void {
  if (!canAddLessonWeek.value) return

  const weeks = rulesForm.lessonSchedule.weeks
  const previous = weeks[weeks.length - 1]

  if (weeks.length >= 1) {
    rulesForm.periodical.period = 'week'
  }

  weeks.push({
    start_time: previous?.start_time ?? '08:00',
    lessons: previous
      ? previous.lessons.map(lesson => ({ ...lesson }))
      : [{ duration: 60, break: 0 }]
  })
}

function removeLessonWeek(index: number): void {
  if (rulesForm.lessonSchedule.weeks.length <= 1) return
  rulesForm.lessonSchedule.weeks.splice(index, 1)
}

function addLessonPeriod(weekIndex: number): void {
  const week = rulesForm.lessonSchedule.weeks[weekIndex]
  if (!week) return
  const previous = week.lessons[week.lessons.length - 1]
  week.lessons.push({
    duration: previous?.duration ?? 60,
    break: previous?.break ?? 0
  })
}

function removeLessonPeriod(weekIndex: number, lessonIndex: number): void {
  const week = rulesForm.lessonSchedule.weeks[weekIndex]
  if (!week || week.lessons.length <= 1) return
  week.lessons.splice(lessonIndex, 1)
}

function lessonLimitWarning(weekIndex: number, lessonIndex: number): string | null {
  const week = rulesForm.lessonSchedule.weeks[weekIndex]
  const lesson = week?.lessons[lessonIndex]
  if (!week || !lesson) return null

  const reasons: string[] = []

  const maxLessonsPerDay = Number(rulesForm.maxLessonsPerDay)
  if (Number.isInteger(maxLessonsPerDay) && maxLessonsPerDay > 0 && lessonIndex >= maxLessonsPerDay) {
    reasons.push(`лимит уроков в день — ${maxLessonsPerDay}`)
  }

  const maxMinutesPerDay = Number(rulesForm.maxMinutesPerDay)
  if (Number.isInteger(maxMinutesPerDay) && maxMinutesPerDay > 0) {
    let usedMinutes = 0
    for (let index = 0; index <= lessonIndex; index += 1) {
      const duration = Number(week.lessons[index]?.duration)
      if (Number.isFinite(duration) && duration > 0) usedMinutes += duration
    }
    if (usedMinutes > maxMinutesPerDay) {
      reasons.push(`лимит часов в день — ${maxMinutesPerDay} мин`)
    }
  }

  const maxLessonsPerWeek = Number(rulesForm.maxLessonsPerWeek)
  const weekdaysCount = rulesForm.lessonSchedule.weekdays.length
  if (
    Number.isInteger(maxLessonsPerWeek)
    && maxLessonsPerWeek > 0
    && weekdaysCount > 0
  ) {
    const perDayLimit = Math.floor(maxLessonsPerWeek / weekdaysCount)
    if (lessonIndex >= perDayLimit) {
      reasons.push(`лимит уроков в неделю — ${maxLessonsPerWeek}`)
    }
  }

  return reasons.length > 0 ? `Урок выходит за ${reasons.join('; ')}` : null
}

const hasLessonLimitWarnings = computed(() => {
  for (const [weekIndex, week] of rulesForm.lessonSchedule.weeks.entries()) {
    for (let lessonIndex = 0; lessonIndex < week.lessons.length; lessonIndex += 1) {
      if (lessonLimitWarning(weekIndex, lessonIndex)) return true
    }
  }
  return false
})

watch(
  () => rulesForm.lessonSchedule.weeks.length,
  (count) => {
    if (rulesForm.periodical.enabled && count > 1) {
      rulesForm.periodical.period = 'week'
    }
  }
)

watch(
  () => rulesForm.periodical.enabled,
  (enabled) => {
    if (!enabled) return
    if (rulesForm.lessonSchedule.weeks.length === 0) {
      rulesForm.lessonSchedule = createDefaultLessonSchedule(rulesForm.availability)
    }
    if (rulesForm.lessonSchedule.weekdays.length === 0) {
      rulesForm.lessonSchedule.weekdays = createDefaultLessonSchedule(rulesForm.availability).weekdays
    }
  }
)

function clearValidationErrors(): void {
  validationErrors.title = undefined
  validationErrors.timezone = undefined
  validationErrors.periodLength = undefined
  validationErrors.maxHours = undefined
  validationErrors.maxLessonsPerDay = undefined
  validationErrors.maxLessonsPerWeek = undefined
  validationErrors.limits = undefined
  validationErrors.availability = undefined
  validationErrors.lessonSchedule = undefined
  validationErrors.availableDateRanges = undefined
  validationErrors.exceptions = undefined
  validationErrors.unavailableDateRanges = undefined
  validationErrors.unavailableDates = undefined
  validationErrors.unavailableSlots = undefined
}

function validateMainForm(): boolean {
  if (!mainForm.title.trim()) validationErrors.title = 'Укажите название домена'
  if (!mainForm.timezone.trim()) validationErrors.timezone = 'Укажите часовой пояс домена'
  return !validationErrors.title && !validationErrors.timezone
}

function validateWindows(windows: TimeWindow[], label: string): string | null {
  for (const window of windows) {
    if (!window.from || !window.to) {
      return `${label}: заполните начало и конец окна времени`
    }
    if (window.from >= window.to) {
      return `${label}: время начала окна должно быть раньше окончания`
    }
  }
  return null
}

function validateDateRange(from: string, to: string, label: string): string | null {
  if (!from || !to) return `${label}: укажите обе даты`
  if (from >= to) return `${label}: дата начала должна быть раньше даты окончания`
  return null
}

function validateRulesForm(): boolean {
  const periodLength = Number(rulesForm.periodical.periodLength)
  if (!Number.isInteger(periodLength) || periodLength < 1) {
    validationErrors.periodLength = 'Длина периода должна быть целым числом больше 0'
  }

  const maxHours = maxHoursPerDay.value
  const maxHoursValid = Number.isInteger(maxHours) && maxHours >= 0 && maxHours <= 12
  if (!maxHoursValid) {
    validationErrors.maxHours = 'Максимум часов в день должен быть целым числом от 0 до 12'
  }

  const maxLessonsPerDay = Number(rulesForm.maxLessonsPerDay)
  const maxLessonsPerDayValid = Number.isInteger(maxLessonsPerDay) && maxLessonsPerDay >= 0
  if (!maxLessonsPerDayValid) {
    validationErrors.maxLessonsPerDay = 'Максимум уроков в день должен быть целым числом не меньше 0'
  }

  const maxLessonsPerWeek = Number(rulesForm.maxLessonsPerWeek)
  const maxLessonsPerWeekValid = Number.isInteger(maxLessonsPerWeek) && maxLessonsPerWeek >= 0
  if (!maxLessonsPerWeekValid) {
    validationErrors.maxLessonsPerWeek = 'Максимум уроков в неделю должен быть целым числом не меньше 0'
  }

  const maxMinutesPerDay = Number(rulesForm.maxMinutesPerDay)
  if (
    maxHoursValid
    && maxLessonsPerDayValid
    && maxLessonsPerWeekValid
    && maxMinutesPerDay <= 0
    && maxLessonsPerDay <= 0
    && maxLessonsPerWeek <= 0
  ) {
    validationErrors.limits = 'Укажите хотя бы один лимит: максимум часов в день, уроков в день или уроков в неделю'
  }

  if (!rulesForm.periodical.enabled) {
    for (const [index, row] of rulesForm.availability.entries()) {
      let error: string | null = null
      if (row.weekdays.length === 0) {
        error = `Строка ${index + 1}: выберите хотя бы один день`
      } else if (row.windows.length === 0) {
        error = `Строка ${index + 1}: добавьте хотя бы одно окно времени`
      } else {
        error = validateWindows(row.windows, `Строка ${index + 1}`)
      }
      if (error) {
        validationErrors.availability = error
        break
      }
    }
  } else {
    const schedule = rulesForm.lessonSchedule
    let scheduleError: string | null = null

    if (schedule.weekdays.length === 0) {
      scheduleError = 'Выберите хотя бы один день недели'
    } else if (schedule.weeks.length === 0) {
      scheduleError = 'Добавьте хотя бы одну неделю'
    } else {
      for (const [weekIndex, week] of schedule.weeks.entries()) {
        const startMinutes = parseTimeToMinutes(week.start_time)
        if (startMinutes === null) {
          scheduleError = `Неделя ${weekIndex + 1}: укажите время начала уроков`
          break
        }
        if (week.lessons.length === 0) {
          scheduleError = `Неделя ${weekIndex + 1}: добавьте хотя бы один урок`
          break
        }

        let cursor = startMinutes
        for (const [lessonIndex, lesson] of week.lessons.entries()) {
          const duration = Number(lesson.duration)
          const breakMinutes = Number(lesson.break)

          if (!Number.isInteger(duration) || duration < 1) {
            scheduleError = `Неделя ${weekIndex + 1}, урок ${lessonIndex + 1}: длительность должна быть целым числом больше 0`
            break
          }
          if (!Number.isInteger(breakMinutes) || breakMinutes < 0) {
            scheduleError = `Неделя ${weekIndex + 1}, урок ${lessonIndex + 1}: перерыв должен быть целым числом не меньше 0`
            break
          }

          cursor += duration + breakMinutes
        }

        if (scheduleError) break
        if (cursor > 1440) {
          scheduleError = `Неделя ${weekIndex + 1}: расписание уроков не помещается в сутки`
          break
        }
      }
    }

    if (scheduleError) validationErrors.lessonSchedule = scheduleError
  }

  for (const [index, row] of rulesForm.availableDateRanges.entries()) {
    let error = validateDateRange(row.from, row.to, `Строка ${index + 1}`)
    if (!error && row.withWindows) {
      error = row.windows.length === 0
        ? `Строка ${index + 1}: добавьте хотя бы одно окно времени`
        : validateWindows(row.windows, `Строка ${index + 1}`)
    }
    if (error) {
      validationErrors.availableDateRanges = error
      break
    }
  }

  for (const [index, row] of rulesForm.exceptions.entries()) {
    let error: string | null = null
    if (!row.date) {
      error = `Строка ${index + 1}: укажите дату`
    } else if (row.withWindows) {
      error = row.windows.length === 0
        ? `Строка ${index + 1}: добавьте хотя бы одно окно времени`
        : validateWindows(row.windows, `Строка ${index + 1}`)
    }
    if (error) {
      validationErrors.exceptions = error
      break
    }
  }

  for (const [index, row] of rulesForm.unavailableDateRanges.entries()) {
    const error = validateDateRange(row.from, row.to, `Строка ${index + 1}`)
    if (error) {
      validationErrors.unavailableDateRanges = error
      break
    }
  }

  for (const [index, date] of rulesForm.unavailableDates.entries()) {
    if (!date) {
      validationErrors.unavailableDates = `Строка ${index + 1}: заполните дату`
      break
    }
  }

  for (const [index, row] of rulesForm.unavailableSlots.entries()) {
    let error: string | null = null
    if (!row.date) {
      error = `Строка ${index + 1}: укажите дату`
    } else if (row.windows.length === 0) {
      error = `Строка ${index + 1}: добавьте хотя бы одно окно времени`
    } else {
      error = validateWindows(row.windows, `Строка ${index + 1}`)
    }
    if (error) {
      validationErrors.unavailableSlots = error
      break
    }
  }

  return !Object.values(validationErrors).some(Boolean)
}

async function save(): Promise<void> {
  const domain = currentDomain.value
  if (!domain || saving.value || props.disabled) return

  formError.value = null
  clearValidationErrors()

  const mainValid = validateMainForm()
  const rulesValid = validateRulesForm()
  if (!mainValid || !rulesValid) {
    activeTab.value = mainValid ? 'rules' : 'general'
    return
  }

  const wantsMain = mainDirty.value
  const wantsRules = rulesDirty.value
  if (!wantsMain && !wantsRules) return

  formError.value = null
  saving.value = true
  let updatedDomain = domain

  try {
    if (wantsMain) {
      updatedDomain = await api.patch<LearnDomain>(`/learn-domains/${domain.id}`, {
        title: mainForm.title.trim(),
        description: mainForm.description.trim() || null,
        timezone: mainForm.timezone.trim()
      })
      currentDomain.value = updatedDomain
      initialMainSnapshot.value = mainSnapshot()
      emit('updated', updatedDomain)
    }

    if (wantsRules) {
      const rules = formToRules()
      const response = await api.put<{ rules?: DomainScheduleRules, changed_plan_ids?: number[] }>(
        `/learn-domains/${domain.id}/rule`,
        { rules }
      )
      const savedRules = response?.rules ?? rules
      updatedDomain = { ...updatedDomain, rules: savedRules }
      currentDomain.value = updatedDomain
      initialRulesSnapshot.value = JSON.stringify(rules)
      emit('updated', updatedDomain)
    }

    toast.add({ title: 'Настройки домена сохранены', color: 'success' })
  } catch (error: unknown) {
    formError.value = getApiErrorMessage(error, 'Не удалось сохранить настройки домена')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col overflow-hidden">
    <div class="flex-auto min-h-0 overflow-y-auto p-4">
      <div
        v-if="loading"
        class="space-y-4 py-2"
      >
        <USkeleton class="h-5 w-40" />
        <USkeleton class="h-10 w-full" />
        <USkeleton class="h-20 w-full" />
        <USkeleton class="h-10 w-full" />
      </div>

      <UAlert
        v-else-if="loadError"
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

      <form
        v-else
        class="space-y-4"
        @submit.prevent="save"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex gap-1 border-b border-default">
            <button
              type="button"
              class="cursor-pointer border-b-2 px-3 py-2 text-sm font-medium transition-colors"
              :class="activeTab === 'general'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-highlighted'"
              @click="activeTab = 'general'"
            >
              Основное
            </button>
            <button
              type="button"
              class="cursor-pointer border-b-2 px-3 py-2 text-sm font-medium transition-colors"
              :class="activeTab === 'rules'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-highlighted'"
              @click="activeTab = 'rules'"
            >
              Правила расписания
            </button>
          </div>

          <UBadge
            v-if="currentDomain"
            :color="isPersonal ? 'neutral' : 'primary'"
            variant="subtle"
          >
            {{ isPersonal ? 'Личный домен' : 'Домен учителя' }}
          </UBadge>
        </div>

        <div
          :inert="props.disabled ? true : undefined"
          :class="props.disabled ? 'opacity-60' : ''"
          class="space-y-4"
        >
          <div
            v-if="activeTab === 'general'"
            class="space-y-4"
          >
            <UFormField
              label="Название"
              required
            >
              <UInput
                v-model="mainForm.title"
                class="w-full"
              />
              <p
                v-if="validationErrors.title"
                class="mt-1 text-xs text-error"
              >
                {{ validationErrors.title }}
              </p>
            </UFormField>

            <UFormField
              label="Описание"
            >
              <UTextarea
                v-model="mainForm.description"
                :rows="3"
                class="w-full"
              />
            </UFormField>

            <UFormField
              label="Часовой пояс"
              required
            >
              <USelectMenu
                v-model="mainForm.timezone"
                :items="timezoneOptions"
                value-key="value"
                label-key="label"
                searchable
                class="w-full"
                :search-input="{ placeholder: 'Найти часовой пояс' }"
              />
              <p
                v-if="validationErrors.timezone"
                class="mt-1 text-xs text-error"
              >
                {{ validationErrors.timezone }}
              </p>
            </UFormField>
          </div>

          <div
            v-else
            class="space-y-5"
          >
            <p class="text-xs text-muted">
              Время в окнах и расписании уроков — локальное время домена
              ({{ mainForm.timezone || currentDomain?.timezone || '—' }}).
            </p>

            <section class="space-y-3 rounded-lg border border-default p-3">
              <div>
                <h3 class="text-sm font-semibold text-highlighted">
                  Лимиты
                  <span
                    class="text-error"
                    aria-hidden="true"
                  >*</span>
                </h3>
                <p class="text-xs text-muted">
                  Ограничения домена на количество занятий. Значение 0 означает «не учитывать»;
                  хотя бы один из лимитов должен быть больше 0.
                </p>
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <UFormField
                  label="Максимум часов в день"
                  help="От 0 до 12 (720 минут)"
                >
                  <UInput
                    v-model.number="maxHoursPerDay"
                    type="number"
                    min="0"
                    max="12"
                    step="1"
                    class="w-full"
                  />
                  <p
                    v-if="validationErrors.maxHours"
                    class="mt-1 text-xs text-error"
                  >
                    {{ validationErrors.maxHours }}
                  </p>
                </UFormField>

                <UFormField
                  label="Максимум уроков в день"
                  help="Целое число, 0 — не учитывать"
                >
                  <UInput
                    v-model.number="rulesForm.maxLessonsPerDay"
                    type="number"
                    min="0"
                    step="1"
                    class="w-full"
                  />
                  <p
                    v-if="validationErrors.maxLessonsPerDay"
                    class="mt-1 text-xs text-error"
                  >
                    {{ validationErrors.maxLessonsPerDay }}
                  </p>
                </UFormField>

                <UFormField
                  label="Максимум уроков в неделю"
                  help="Календарная неделя Пн–Вс, 0 — не учитывать"
                >
                  <UInput
                    v-model.number="rulesForm.maxLessonsPerWeek"
                    type="number"
                    min="0"
                    step="1"
                    class="w-full"
                  />
                  <p
                    v-if="validationErrors.maxLessonsPerWeek"
                    class="mt-1 text-xs text-error"
                  >
                    {{ validationErrors.maxLessonsPerWeek }}
                  </p>
                </UFormField>
              </div>

              <p
                v-if="validationErrors.limits"
                class="text-xs text-error"
              >
                {{ validationErrors.limits }}
              </p>
            </section>

            <section class="space-y-3 rounded-lg border border-default p-3">
              <div>
                <h3 class="text-sm font-semibold text-highlighted">
                  Периодичность
                </h3>
                <p class="text-xs text-muted">
                  Повторяемость расписания домена. При включённой периодичности используется
                  расписание уроков с перерывами, при выключенной — окна доступности.
                </p>
              </div>

              <UCheckbox
                v-model="rulesForm.periodical.enabled"
                label="Периодичность включена"
              />

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <UFormField label="Период">
                  <USelect
                    v-model="rulesForm.periodical.period"
                    :items="PERIOD_OPTIONS"
                    value-key="value"
                    label-key="label"
                    class="w-full"
                    :disabled="!rulesForm.periodical.enabled || multiWeekSchedule"
                  />
                </UFormField>

                <UFormField
                  label="Длина периода"
                  :help="rulesForm.periodical.period === 'week'
                    ? 'Количество недель в цикле'
                    : 'Длина цикла'"
                >
                  <UInput
                    v-model.number="rulesForm.periodical.periodLength"
                    type="number"
                    min="1"
                    step="1"
                    class="w-full"
                    :disabled="!rulesForm.periodical.enabled"
                  />
                  <p
                    v-if="validationErrors.periodLength"
                    class="mt-1 text-xs text-error"
                  >
                    {{ validationErrors.periodLength }}
                  </p>
                </UFormField>
              </div>
            </section>

            <section
              v-if="!rulesForm.periodical.enabled"
              class="space-y-3"
            >
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h3 class="text-sm font-semibold text-highlighted">
                    Доступность по дням недели
                  </h3>
                  <p class="text-xs text-muted">
                    Если не задано, используется базовый календарь.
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

              <p
                v-if="validationErrors.availability"
                class="text-xs text-error"
              >
                {{ validationErrors.availability }}
              </p>

              <div
                v-for="(row, index) in rulesForm.availability"
                :key="index"
                class="space-y-3 rounded-lg border border-default p-3"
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

                <div>
                  <p class="mb-1.5 text-xs font-medium text-muted">
                    Окна времени
                  </p>
                  <DomainsWindowsEditor v-model="row.windows" />
                </div>
              </div>
            </section>

            <section
              v-else
              class="space-y-3 rounded-lg border border-default p-3"
            >
              <div>
                <h3 class="text-sm font-semibold text-highlighted">
                  Расписание уроков
                </h3>
                <p class="text-xs text-muted">
                  Длительность уроков и перерыв после каждого. Одна неделя применяется
                  ко всем неделям цикла; несколько недель задают цикличность расписания.
                </p>
                <p
                  v-if="hasLessonLimitWarnings"
                  class="mt-1.5 flex items-start gap-1.5 text-xs text-warning"
                >
                  <UIcon
                    name="i-lucide-triangle-alert"
                    class="mt-0.5 size-3.5 shrink-0"
                  />
                  <span>Некоторые уроки выходят за лимиты домена — они отмечены предупреждением.</span>
                </p>
              </div>

              <div>
                <p class="mb-1.5 text-xs font-medium text-muted">
                  Дни недели
                </p>
                <DomainsWeekdayPicker v-model="rulesForm.lessonSchedule.weekdays" />
              </div>

              <div
                v-for="(week, weekIndex) in rulesForm.lessonSchedule.weeks"
                :key="weekIndex"
                class="space-y-3 rounded-lg border border-default p-3"
              >
                <div class="flex items-center justify-between gap-2">
                  <h4 class="text-xs font-semibold uppercase tracking-wider text-muted">
                    Неделя {{ weekIndex + 1 }}
                  </h4>
                  <UButton
                    icon="i-lucide-trash-2"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    square
                    aria-label="Удалить неделю"
                    :disabled="rulesForm.lessonSchedule.weeks.length <= 1"
                    @click="removeLessonWeek(weekIndex)"
                  />
                </div>

                <UFormField label="Начало уроков">
                  <UInput
                    v-model="week.start_time"
                    type="time"
                    size="sm"
                    class="w-32"
                  />
                </UFormField>

                <div class="space-y-2">
                  <div
                    v-for="(lesson, lessonIndex) in week.lessons"
                    :key="lessonIndex"
                    class="flex flex-wrap items-end gap-2"
                    :class="lessonLimitWarning(weekIndex, lessonIndex)
                      ? 'rounded-md border border-warning/50 bg-warning/5 p-2'
                      : ''"
                  >
                    <UFormField label="Длительность, мин">
                      <UInput
                        v-model.number="lesson.duration"
                        type="number"
                        min="1"
                        step="1"
                        class="w-32"
                      />
                    </UFormField>

                    <UFormField label="Перерыв после, мин">
                      <UInput
                        v-model.number="lesson.break"
                        type="number"
                        min="0"
                        step="1"
                        class="w-32"
                      />
                    </UFormField>

                    <UButton
                      icon="i-lucide-trash-2"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      square
                      aria-label="Удалить урок"
                      :disabled="week.lessons.length <= 1"
                      @click="removeLessonPeriod(weekIndex, lessonIndex)"
                    />

                    <div
                      v-if="lessonLimitWarning(weekIndex, lessonIndex)"
                      class="flex basis-full items-start gap-1.5 text-xs text-warning"
                    >
                      <UIcon
                        name="i-lucide-triangle-alert"
                        class="mt-0.5 size-3.5 shrink-0"
                      />
                      <span>{{ lessonLimitWarning(weekIndex, lessonIndex) }}</span>
                    </div>
                  </div>

                  <UButton
                    icon="i-lucide-plus"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    label="Добавить урок"
                    @click="addLessonPeriod(weekIndex)"
                  />
                </div>
              </div>

              <UButton
                icon="i-lucide-plus"
                color="neutral"
                variant="soft"
                size="xs"
                label="Добавить неделю"
                :disabled="!canAddLessonWeek"
                @click="addLessonWeek"
              />

              <p
                v-if="!canAddLessonWeek && rulesForm.periodical.period !== 'week'"
                class="text-xs text-muted"
              >
                Чтобы добавлять недели, выберите период «Неделя».
              </p>

              <p
                v-else-if="!canAddLessonWeek"
                class="text-xs text-muted"
              >
                Чтобы добавить неделю, увеличьте длину периода: она должна быть больше
                числа уже описанных недель.
              </p>

              <p
                v-if="validationErrors.lessonSchedule"
                class="text-xs text-error"
              >
                {{ validationErrors.lessonSchedule }}
              </p>
            </section>

            <section class="space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h3 class="text-sm font-semibold text-highlighted">
                    Доступные диапазоны дат
                  </h3>
                  <p class="text-xs text-muted">
                    Дополнительно открывают даты и могут задать свои окна.
                  </p>
                </div>
                <UButton
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Добавить"
                  @click="addAvailableDateRange"
                />
              </div>

              <p
                v-if="validationErrors.availableDateRanges"
                class="text-xs text-error"
              >
                {{ validationErrors.availableDateRanges }}
              </p>

              <div
                v-for="(row, index) in rulesForm.availableDateRanges"
                :key="index"
                class="space-y-3 rounded-lg border border-default p-3"
              >
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <UFormField label="С">
                    <DomainsDatePickerField
                      v-model="row.from"
                      :max-date="row.to ? addDaysToSandboxLocalDate(row.to, -1) : undefined"
                    />
                  </UFormField>
                  <UFormField label="По">
                    <DomainsDatePickerField
                      v-model="row.to"
                      :min-date="row.from ? addDaysToSandboxLocalDate(row.from, 1) : undefined"
                    />
                  </UFormField>
                </div>

                <UCheckbox
                  v-model="row.withWindows"
                  label="Задать окна времени"
                />

                <DomainsWindowsEditor
                  v-if="row.withWindows"
                  v-model="row.windows"
                />

                <div class="flex justify-end">
                  <UButton
                    icon="i-lucide-trash-2"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    label="Удалить диапазон"
                    @click="removeAvailableDateRange(index)"
                  />
                </div>
              </div>
            </section>

            <section class="space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h3 class="text-sm font-semibold text-highlighted">
                    Исключения
                  </h3>
                  <p class="text-xs text-muted">
                    Открывают конкретную дату; при необходимости — с доп. окнами.
                  </p>
                </div>
                <UButton
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Добавить"
                  @click="addException"
                />
              </div>

              <p
                v-if="validationErrors.exceptions"
                class="text-xs text-error"
              >
                {{ validationErrors.exceptions }}
              </p>

              <div
                v-for="(row, index) in rulesForm.exceptions"
                :key="index"
                class="space-y-3 rounded-lg border border-default p-3"
              >
                <UFormField label="Дата">
                  <DomainsDatePickerField v-model="row.date" />
                </UFormField>

                <UCheckbox
                  v-model="row.withWindows"
                  label="Задать окна времени"
                />

                <DomainsWindowsEditor
                  v-if="row.withWindows"
                  v-model="row.windows"
                />

                <div class="flex justify-end">
                  <UButton
                    icon="i-lucide-trash-2"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    label="Удалить исключение"
                    @click="removeException(index)"
                  />
                </div>
              </div>
            </section>

            <section class="space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h3 class="text-sm font-semibold text-highlighted">
                    Недоступные диапазоны дат
                  </h3>
                  <p class="text-xs text-muted">
                    Даты внутри диапазонов закрыты для планирования.
                  </p>
                </div>
                <UButton
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Добавить"
                  @click="addUnavailableDateRange"
                />
              </div>

              <p
                v-if="validationErrors.unavailableDateRanges"
                class="text-xs text-error"
              >
                {{ validationErrors.unavailableDateRanges }}
              </p>

              <div
                v-for="(row, index) in rulesForm.unavailableDateRanges"
                :key="index"
                class="space-y-3 rounded-lg border border-default p-3"
              >
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <UFormField label="С">
                    <DomainsDatePickerField
                      v-model="row.from"
                      :max-date="row.to ? addDaysToSandboxLocalDate(row.to, -1) : undefined"
                    />
                  </UFormField>
                  <UFormField label="По">
                    <DomainsDatePickerField
                      v-model="row.to"
                      :min-date="row.from ? addDaysToSandboxLocalDate(row.from, 1) : undefined"
                    />
                  </UFormField>
                </div>

                <div class="flex justify-end">
                  <UButton
                    icon="i-lucide-trash-2"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    label="Удалить диапазон"
                    @click="removeUnavailableDateRange(index)"
                  />
                </div>
              </div>
            </section>

            <section class="space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h3 class="text-sm font-semibold text-highlighted">
                    Недоступные даты
                  </h3>
                  <p class="text-xs text-muted">
                    Конкретные закрытые даты.
                  </p>
                </div>
                <UButton
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Добавить"
                  @click="addUnavailableDate"
                />
              </div>

              <p
                v-if="validationErrors.unavailableDates"
                class="text-xs text-error"
              >
                {{ validationErrors.unavailableDates }}
              </p>

              <div
                v-for="(date, index) in rulesForm.unavailableDates"
                :key="index"
                class="flex items-center gap-2"
              >
                <div class="min-w-0 flex-1">
                  <DomainsDatePickerField
                    :model-value="date"
                    @update:model-value="setUnavailableDate(index, $event)"
                  />
                </div>
                <UButton
                  icon="i-lucide-x"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  square
                  aria-label="Удалить дату"
                  @click="removeUnavailableDate(index)"
                />
              </div>
            </section>

            <section class="space-y-3">
              <div>
                <h3 class="text-sm font-semibold text-highlighted">
                  Праздники
                </h3>
                <p class="text-xs text-muted">
                  Праздничные дни закрывают домен. Примените готовый набор или выберите даты вручную.
                </p>
              </div>

              <div class="space-y-2">
                <p class="text-xs font-medium text-muted">
                  Наборы праздников
                </p>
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
                    class="flex items-start justify-between gap-2"
                  >
                    <UCheckbox
                      :model-value="isHolidaySetApplied(set)"
                      :label="set.title"
                      :disabled="set.dates.length === 0"
                      @update:model-value="toggleHolidaySet(set, $event)"
                    />
                    <span class="mt-0.5 shrink-0 text-[11px] text-muted">
                      {{ set.dates.length > 0 ? `${set.dates.length} дат` : 'нет фиксированных дат' }}
                    </span>
                  </div>
                </div>
              </div>

              <div class="space-y-2">
                <div class="flex flex-wrap items-center gap-2">
                  <UPopover
                    v-model:open="holidayCalendarOpen"
                    :ui="{ content: 'z-[60]' }"
                  >
                    <UButton
                      icon="i-lucide-calendar-plus"
                      color="neutral"
                      variant="soft"
                      size="xs"
                      label="Выбрать даты на календаре"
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
                    Отдельные даты — по календарю, ежегодные — из наборов.
                  </span>
                </div>

                <div
                  v-if="rulesForm.holidays.length > 0"
                  class="space-y-1"
                >
                  <div
                    v-for="(date, index) in rulesForm.holidays"
                    :key="date + '-' + index"
                    class="flex items-center gap-2 rounded-md border border-default px-2 py-1.5"
                  >
                    <span class="min-w-0 flex-1 truncate text-xs text-highlighted">
                      {{ holidayDateLabel(date) }}
                      <template v-if="holidayTitleFor(date)">
                        — {{ holidayTitleFor(date) }}
                      </template>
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
            </section>

            <section class="space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h3 class="text-sm font-semibold text-highlighted">
                    Недоступные слоты
                  </h3>
                  <p class="text-xs text-muted">
                    Слоты конкретной даты, которые нужно вычесть из доступности.
                  </p>
                </div>
                <UButton
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Добавить"
                  @click="addUnavailableSlot"
                />
              </div>

              <p
                v-if="validationErrors.unavailableSlots"
                class="text-xs text-error"
              >
                {{ validationErrors.unavailableSlots }}
              </p>

              <div
                v-for="(row, index) in rulesForm.unavailableSlots"
                :key="index"
                class="space-y-3 rounded-lg border border-default p-3"
              >
                <UFormField label="Дата">
                  <DomainsDatePickerField v-model="row.date" />
                </UFormField>

                <div>
                  <p class="mb-1.5 text-xs font-medium text-muted">
                    Окна времени
                  </p>
                  <DomainsWindowsEditor v-model="row.windows" />
                </div>

                <div class="flex justify-end">
                  <UButton
                    icon="i-lucide-trash-2"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    label="Удалить слот"
                    @click="removeUnavailableSlot(index)"
                  />
                </div>
              </div>
            </section>
          </div>

          <UAlert
            v-if="formError"
            color="error"
            variant="subtle"
            :title="formError"
          />
        </div>
      </form>
    </div>

    <div
      v-if="!loading && !loadError"
      class="flex shrink-0 items-center justify-end gap-2 border-t border-default p-4"
    >
      <UButton
        color="neutral"
        variant="ghost"
        label="Закрыть"
        @click="emit('close')"
      />
      <UButton
        icon="i-lucide-save"
        label="Сохранить"
        :loading="saving"
        :disabled="props.disabled || !canSave"
        @click="save"
      />
    </div>
  </div>
</template>
