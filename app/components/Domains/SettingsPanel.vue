<script setup lang="ts">
import type {
  DomainDateRange,
  DomainException,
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
  maxMinutesPerDay: number
  maxLessonsPerDay: number
  maxLessonsPerWeek: number
  periodical: DomainPeriodicalRules
  availability: AvailabilityForm[]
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
  availableDateRanges?: string
  exceptions?: string
  unavailableDateRanges?: string
  unavailableDates?: string
  unavailableSlots?: string
}

const props = defineProps<{
  domain: LearnDomain | null
}>()

const emit = defineEmits<{
  (e: 'updated', domain: LearnDomain): void
  (e: 'close'): void
}>()

const api = useApi()
const toast = useToast()

const activeTab = ref<SettingsTab>('general')
const loading = ref(false)
const loadError = ref<string | null>(null)
const formError = ref<string | null>(null)
const validationErrors = reactive<SettingsValidationErrors>({})
const saving = ref(false)

const currentDomain = ref<LearnDomain | null>(null)

const mainForm = reactive({
  title: '',
  description: '',
  timezone: ''
})

const rulesForm = reactive<RulesFormState>(createEmptyRulesForm())

const initialMainSnapshot = ref('')
const initialRulesSnapshot = ref('')

let loadSeq = 0

const WEEKDAY_ORDER: WeekdayCode[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']

const PERIOD_OPTIONS: Array<{ label: string, value: DomainPeriodicityPeriod }> = [
  { label: 'Неделя', value: 'week' },
  { label: 'Месяц', value: 'month' },
  { label: 'Год', value: 'year' }
]

function createEmptyRulesForm(): RulesFormState {
  return {
    maxMinutesPerDay: 720,
    maxLessonsPerDay: 0,
    maxLessonsPerWeek: 0,
    periodical: {
      enabled: true,
      period: 'week',
      periodLength: 1
    },
    availability: [],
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
    maxMinutesPerDay,
    maxLessonsPerDay,
    maxLessonsPerWeek,
    periodical: {
      enabled: periodicalEnabled,
      period: periodicalPeriod,
      periodLength: periodicalLength
    },
    availability,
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

  if (rulesForm.availability.length > 0) {
    rules.availability = rulesForm.availability.map(row => ({
      weekdays: normalizeWeekdays(row.weekdays),
      windows: windowsPayload(row.windows)
    }))
  }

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

  if (rulesForm.unavailableSlots.length > 0) {
    rules.unavailable_slots = rulesForm.unavailableSlots.map(row => ({
      date: row.date,
      windows: windowsPayload(row.windows)
    }))
  }

  rules.periodical = {
    enabled: rulesForm.periodical.enabled,
    period: rulesForm.periodical.period,
    periodLength: Number(rulesForm.periodical.periodLength)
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

function addUnavailableSlot(): void {
  rulesForm.unavailableSlots.push({
    date: '',
    windows: [{ from: '08:00', to: '09:00' }]
  })
}

function removeUnavailableSlot(index: number): void {
  rulesForm.unavailableSlots.splice(index, 1)
}

function clearValidationErrors(): void {
  validationErrors.title = undefined
  validationErrors.timezone = undefined
  validationErrors.periodLength = undefined
  validationErrors.maxHours = undefined
  validationErrors.maxLessonsPerDay = undefined
  validationErrors.maxLessonsPerWeek = undefined
  validationErrors.limits = undefined
  validationErrors.availability = undefined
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
  if (!domain || saving.value) return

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
            Время в окнах — локальное время домена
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
                Повторяемость расписания домена. Сохраняется в правилах домена и пока не влияет на расчёт.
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
                  :disabled="!rulesForm.periodical.enabled"
                />
              </UFormField>

              <UFormField
                label="Длина периода"
                help="Целое число больше 0"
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

          <section class="space-y-3">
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
        :disabled="!canSave"
        @click="save"
      />
    </div>
  </div>
</template>
