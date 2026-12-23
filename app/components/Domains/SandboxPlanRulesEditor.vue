<script setup lang="ts">
import type { SandboxPlanRules, SandboxPlanRulesV1 } from '~/types/sandbox'
import type { TimeWindow, WeekdayCode } from '~/types/domain'

interface ExceptionForm {
  date: string
  mode: 'closed' | 'windows'
  windows: TimeWindow[]
}

interface RhythmDayForm {
  enabled: boolean
  positions: string
}

type WeeklyRhythmForm = Record<WeekdayCode, RhythmDayForm>

interface RulesFormState {
  exceptions: ExceptionForm[]
  maxLessonsPerDay: string
  maxLessonsPerWeek: string
  aggregationSize: string
  minDaysBetween: string
  minLessonsBetween: string
  useDayPosition: boolean
  dayPositionValue: string
  dayPositionWeight: string
  useWeekPosition: boolean
  weekPositionValue: string
  weekPositionWeight: string
  weeklyRhythm: WeeklyRhythmForm
  manualSchedules: Record<string, string>
  showAdvanced: boolean
}

const model = defineModel<SandboxPlanRules>({ required: true })

const exceptionModeOptions: Array<{ label: string, value: 'closed' | 'windows' }> = [
  { label: 'Закрыть день', value: 'closed' },
  { label: 'Свои окна', value: 'windows' }
]

const WEEKDAY_FORM_OPTIONS: Array<{ value: WeekdayCode, label: string }> = [
  { value: 'MO', label: 'Пн' },
  { value: 'TU', label: 'Вт' },
  { value: 'WE', label: 'Ср' },
  { value: 'TH', label: 'Чт' },
  { value: 'FR', label: 'Пт' },
  { value: 'SA', label: 'Сб' },
  { value: 'SU', label: 'Вс' }
]

function createEmptyWeeklyRhythm(): WeeklyRhythmForm {
  const result = {} as WeeklyRhythmForm
  for (const day of WEEKDAY_FORM_OPTIONS) {
    result[day.value] = { enabled: false, positions: '' }
  }
  return result
}

function parseRhythmPositions(value: string): number[] | null {
  const tokens = value
    .split(/[\s,;]+/)
    .map(token => token.trim())
    .filter(Boolean)

  if (tokens.length === 0) return []

  const numbers: number[] = []
  const seen = new Set<number>()

  for (const token of tokens) {
    if (!/^\d+$/.test(token)) return null
    const number = Number(token)
    if (!Number.isSafeInteger(number) || number < 1 || seen.has(number)) return null
    seen.add(number)
    numbers.push(number)
  }

  return numbers.sort((a, b) => a - b)
}

function createEmptyForm(): RulesFormState {
  return {
    exceptions: [],
    maxLessonsPerDay: '',
    maxLessonsPerWeek: '',
    aggregationSize: '1',
    minDaysBetween: '0',
    minLessonsBetween: '0',
    useDayPosition: false,
    dayPositionValue: '0.5',
    dayPositionWeight: '1',
    useWeekPosition: false,
    weekPositionValue: '0.5',
    weekPositionWeight: '1',
    weeklyRhythm: createEmptyWeeklyRhythm(),
    manualSchedules: {},
    showAdvanced: false
  }
}

function cloneWindows(windows: unknown): TimeWindow[] {
  if (!Array.isArray(windows)) return []
  return windows
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map(item => ({
      from: typeof item.from === 'string' ? item.from : '',
      to: typeof item.to === 'string' ? item.to : ''
    }))
}

function rulesToForm(rules: SandboxPlanRules): RulesFormState {
  const form = createEmptyForm()
  if (Array.isArray(rules)) return form
  if (!rules || typeof rules !== 'object' || rules.version !== 1) return form

  if (Array.isArray(rules.exceptions)) {
    form.exceptions = rules.exceptions.map((row) => {
      const windows = cloneWindows(row.windows)
      const hasWindows = Array.isArray(row.windows) && windows.length > 0
      return {
        date: typeof row.date === 'string' ? row.date : '',
        mode: hasWindows ? 'windows' : 'closed',
        windows: hasWindows ? windows : []
      }
    })
  }

  if (typeof rules.limits?.max_lessons_per_day === 'number') {
    form.maxLessonsPerDay = String(rules.limits.max_lessons_per_day)
  }
  if (typeof rules.limits?.max_lessons_per_week === 'number') {
    form.maxLessonsPerWeek = String(rules.limits.max_lessons_per_week)
  }

  if (rules.aggregation) {
    if (typeof rules.aggregation.size === 'number') {
      form.aggregationSize = String(rules.aggregation.size)
    }
    if (typeof rules.aggregation.min_days_between === 'number') {
      form.minDaysBetween = String(rules.aggregation.min_days_between)
    }
    if (typeof rules.aggregation.min_lessons_between === 'number') {
      form.minLessonsBetween = String(rules.aggregation.min_lessons_between)
    }
    if ((rules.aggregation.size !== undefined && rules.aggregation.size !== 1)
      || (rules.aggregation.min_days_between !== undefined && rules.aggregation.min_days_between !== 0)
      || (rules.aggregation.min_lessons_between !== undefined && rules.aggregation.min_lessons_between !== 0)) {
      form.showAdvanced = true
    }
  }

  if (rules.preferences?.day_position) {
    form.useDayPosition = true
    form.dayPositionValue = String(rules.preferences.day_position.value)
    form.dayPositionWeight = String(rules.preferences.day_position.weight ?? 1)
    form.showAdvanced = true
  }
  if (rules.preferences?.week_position) {
    form.useWeekPosition = true
    form.weekPositionValue = String(rules.preferences.week_position.value)
    form.weekPositionWeight = String(rules.preferences.week_position.weight ?? 1)
    form.showAdvanced = true
  }

  if (rules.weeklyRhythm) {
    for (const day of WEEKDAY_FORM_OPTIONS) {
      const positions = rules.weeklyRhythm[day.value]
      if (Array.isArray(positions)) {
        form.weeklyRhythm[day.value] = {
          enabled: true,
          positions: positions.join(', ')
        }
      }
    }
  }

  if (rules.manualSchedules) {
    const schedules: Record<string, string> = {}
    for (const [key, value] of Object.entries(rules.manualSchedules)) {
      if (typeof value === 'string') schedules[key] = value
    }
    form.manualSchedules = schedules
  }

  return form
}

function parseInteger(value: string | number): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value : null
  }
  const trimmed = value.trim()
  if (!/^-?\d+$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : null
}

function parseNumber(value: string | number): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  const trimmed = value.trim().replace(',', '.')
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

function hasValue(value: string | number): boolean {
  return typeof value === 'number' || value.trim().length > 0
}

function windowsPayload(windows: TimeWindow[]): TimeWindow[] {
  return windows.map(item => ({ from: item.from, to: item.to }))
}

function serializeForm(form: RulesFormState): SandboxPlanRules {
  const rules: SandboxPlanRulesV1 = { version: 1 }

  const exceptions = form.exceptions
    .filter(row => row.date)
    .map(row => ({
      date: row.date,
      windows: row.mode === 'windows' ? windowsPayload(row.windows) : []
    }))
  if (exceptions.length > 0) rules.exceptions = exceptions

  const dayLimit = parseInteger(form.maxLessonsPerDay)
  const weekLimit = parseInteger(form.maxLessonsPerWeek)
  const limits: NonNullable<SandboxPlanRulesV1['limits']> = {}
  if (dayLimit !== null && dayLimit >= 1) limits.max_lessons_per_day = dayLimit
  if (weekLimit !== null && weekLimit >= 1) limits.max_lessons_per_week = weekLimit
  if (Object.keys(limits).length > 0) rules.limits = limits

  const size = parseInteger(form.aggregationSize) ?? 1
  const minDays = parseInteger(form.minDaysBetween) ?? 0
  const minLessons = parseInteger(form.minLessonsBetween) ?? 0
  if (size !== 1 || minDays !== 0 || minLessons !== 0) {
    rules.aggregation = {
      size,
      min_days_between: minDays,
      min_lessons_between: minLessons
    }
  }

  const preferences: NonNullable<SandboxPlanRulesV1['preferences']> = {}
  if (form.useDayPosition) {
    preferences.day_position = {
      value: parseNumber(form.dayPositionValue) ?? 0.5,
      weight: parseNumber(form.dayPositionWeight) ?? 1
    }
  }
  if (form.useWeekPosition) {
    preferences.week_position = {
      value: parseNumber(form.weekPositionValue) ?? 0.5,
      weight: parseNumber(form.weekPositionWeight) ?? 1
    }
  }
  if (Object.keys(preferences).length > 0) rules.preferences = preferences

  const weeklyRhythm: Partial<Record<WeekdayCode, number[]>> = {}
  for (const day of WEEKDAY_FORM_OPTIONS) {
    const state = form.weeklyRhythm[day.value]
    if (!state.enabled) continue
    const positions = parseRhythmPositions(state.positions)
    if (positions) {
      weeklyRhythm[day.value] = positions
    }
  }
  if (Object.keys(weeklyRhythm).length > 0) rules.weeklyRhythm = weeklyRhythm

  const manualSchedules = Object.entries(form.manualSchedules)
    .filter(([, value]) => typeof value === 'string')
  if (manualSchedules.length > 0) {
    rules.manualSchedules = Object.fromEntries(manualSchedules)
  }

  const hasContent = Object.keys(rules).some(key => key !== 'version')
  return hasContent ? rules : []
}

const form = reactive<RulesFormState>(createEmptyForm())
Object.assign(form, rulesToForm(model.value))

type NumericFormField
  = | 'maxLessonsPerDay'
    | 'maxLessonsPerWeek'
    | 'aggregationSize'
    | 'minDaysBetween'
    | 'minLessonsBetween'
    | 'dayPositionValue'
    | 'dayPositionWeight'
    | 'weekPositionValue'
    | 'weekPositionWeight'

function setNumericField(field: NumericFormField, value: unknown): void {
  form[field] = value === null || value === undefined ? '' : String(value)
}

function setRhythmEnabled(day: WeekdayCode, value: unknown): void {
  form.weeklyRhythm[day].enabled = Boolean(value)
}

function setRhythmPositions(day: WeekdayCode, value: unknown): void {
  form.weeklyRhythm[day].positions = value === null || value === undefined ? '' : String(value)
}

interface ExceptionRowError {
  date?: string
  windows?: string
}

interface RuleErrors {
  exceptions?: Record<number, ExceptionRowError>
  limitsDay?: string
  limitsWeek?: string
  aggregationSize?: string
  minDaysBetween?: string
  minLessonsBetween?: string
  dayPositionValue?: string
  dayPositionWeight?: string
  weekPositionValue?: string
  weekPositionWeight?: string
  weeklyRhythm?: Partial<Record<WeekdayCode, string>>
}

const errors = reactive<RuleErrors>({})

let syncing = false

function clearErrors(): void {
  errors.exceptions = undefined
  errors.limitsDay = undefined
  errors.limitsWeek = undefined
  errors.aggregationSize = undefined
  errors.minDaysBetween = undefined
  errors.minLessonsBetween = undefined
  errors.dayPositionValue = undefined
  errors.dayPositionWeight = undefined
  errors.weekPositionValue = undefined
  errors.weekPositionWeight = undefined
  errors.weeklyRhythm = undefined
}

function addException(): void {
  form.exceptions.push({
    date: '',
    mode: 'closed',
    windows: []
  })
}

function removeException(index: number): void {
  form.exceptions.splice(index, 1)
}

watch(form, () => {
  if (syncing) return
  const next = serializeForm(form)
  if (JSON.stringify(next) !== JSON.stringify(model.value)) {
    model.value = next
  }
}, { deep: true })

watch(model, (value) => {
  if (syncing) return
  if (JSON.stringify(serializeForm(form)) === JSON.stringify(value)) return
  syncing = true
  Object.assign(form, rulesToForm(value))
  syncing = false
}, { deep: true })

function validateWindowsList(windows: TimeWindow[]): string | null {
  for (const window of windows) {
    if (!window.from || !window.to) return 'заполните начало и конец окна времени'
    if (window.from >= window.to) return 'начало окна должно быть раньше окончания'
  }
  return null
}

function validate(): boolean {
  clearErrors()

  if (form.exceptions.length > 0) {
    const dates = new Set<string>()
    const exceptionErrors: Record<number, ExceptionRowError> = {}

    for (const [index, row] of form.exceptions.entries()) {
      const rowError: ExceptionRowError = {}

      if (!row.date || !isValidSandboxLocalDate(row.date)) {
        rowError.date = 'Укажите корректную дату'
      } else if (dates.has(row.date)) {
        rowError.date = 'Такая дата уже добавлена в исключения'
      } else {
        dates.add(row.date)
        if (row.mode === 'windows') {
          if (row.windows.length === 0) {
            rowError.windows = 'Добавьте хотя бы одно окно времени'
          } else {
            const error = validateWindowsList(row.windows)
            if (error) rowError.windows = error
          }
        }
      }

      if (Object.keys(rowError).length > 0) {
        exceptionErrors[index] = rowError
      }
    }

    if (Object.keys(exceptionErrors).length > 0) {
      errors.exceptions = exceptionErrors
    }
  }

  if (hasValue(form.maxLessonsPerDay)) {
    const value = parseInteger(form.maxLessonsPerDay)
    if (value === null || value < 1) {
      errors.limitsDay = 'Укажите целое число ≥ 1 или оставьте поле пустым'
    }
  }
  if (hasValue(form.maxLessonsPerWeek)) {
    const value = parseInteger(form.maxLessonsPerWeek)
    if (value === null || value < 1) {
      errors.limitsWeek = 'Укажите целое число ≥ 1 или оставьте поле пустым'
    }
  }

  const size = parseInteger(form.aggregationSize)
  if (size === null || size < 1) errors.aggregationSize = 'Укажите целое число ≥ 1'
  const minDays = parseInteger(form.minDaysBetween)
  if (minDays === null || minDays < 0) errors.minDaysBetween = 'Укажите целое число ≥ 0'
  const minLessons = parseInteger(form.minLessonsBetween)
  if (minLessons === null || minLessons < 0) errors.minLessonsBetween = 'Укажите целое число ≥ 0'

  if (form.useDayPosition) {
    const value = parseNumber(form.dayPositionValue)
    if (value === null || value < 0 || value > 1) {
      errors.dayPositionValue = 'Укажите число от 0 до 1'
    }
    const weight = parseNumber(form.dayPositionWeight)
    if (weight === null || weight < 0) errors.dayPositionWeight = 'Укажите число ≥ 0'
  }
  if (form.useWeekPosition) {
    const value = parseNumber(form.weekPositionValue)
    if (value === null || value < 0 || value > 1) {
      errors.weekPositionValue = 'Укажите число от 0 до 1'
    }
    const weight = parseNumber(form.weekPositionWeight)
    if (weight === null || weight < 0) errors.weekPositionWeight = 'Укажите число ≥ 0'
  }

  const rhythmErrors: Partial<Record<WeekdayCode, string>> = {}
  for (const day of WEEKDAY_FORM_OPTIONS) {
    const state = form.weeklyRhythm[day.value]
    if (!state.enabled) continue
    const positions = parseRhythmPositions(state.positions)
    if (!positions) {
      rhythmErrors[day.value] = 'Укажите уникальные положительные целые номера уроков через запятую или оставьте поле пустым'
    }
  }
  if (Object.keys(rhythmErrors).length > 0) {
    errors.weeklyRhythm = rhythmErrors
  }

  if (Object.values(errors).some(Boolean)) return false

  const serialized = serializeForm(form)
  if (JSON.stringify(serialized) !== JSON.stringify(model.value)) {
    syncing = true
    model.value = serialized
    syncing = false
  }
  return true
}

function getRules(): SandboxPlanRules {
  return serializeForm(form)
}

defineExpose({ validate, getRules })
</script>

<template>
  <div class="space-y-5">
    <section class="space-y-3">
      <div>
        <h3 class="text-sm font-semibold text-highlighted">
          Исключения по датам
        </h3>
        <p class="text-xs text-muted">
          Это правила плана, а не правила домена: открыть день или часы,
          закрытые доменом, они не могут.
        </p>
      </div>

      <div
        v-for="(row, index) in form.exceptions"
        :key="index"
        class="space-y-3 rounded-lg border border-default p-3"
      >
        <div class="flex items-start gap-2">
          <UFormField
            label="Дата"
            class="min-w-0 flex-1"
          >
            <DomainsDatePickerField v-model="row.date" />
            <p
              v-if="errors.exceptions?.[index]?.date"
              class="mt-1 text-xs text-error"
            >
              {{ errors.exceptions[index]?.date }}
            </p>
          </UFormField>
          <UButton
            icon="i-lucide-trash-2"
            color="neutral"
            variant="ghost"
            size="xs"
            square
            class="mt-6"
            aria-label="Удалить исключение"
            @click="removeException(index)"
          />
        </div>

        <UFormField label="Правило на дату">
          <USelect
            v-model="row.mode"
            :items="exceptionModeOptions"
            value-key="value"
            label-key="label"
            class="w-full"
          />
        </UFormField>

        <div v-if="row.mode === 'windows'">
          <p class="mb-1.5 text-xs font-medium text-muted">
            Свои окна времени
          </p>
          <DomainsWindowsEditor v-model="row.windows" />
          <p
            v-if="errors.exceptions?.[index]?.windows"
            class="mt-1 text-xs text-error"
          >
            {{ errors.exceptions[index]?.windows }}
          </p>
        </div>
      </div>

      <UButton
        icon="i-lucide-plus"
        color="neutral"
        variant="soft"
        size="xs"
        label="Добавить исключение"
        @click="addException"
      />
    </section>

    <section class="space-y-3">
      <div>
        <h3 class="text-sm font-semibold text-highlighted">
          Лимиты
        </h3>
        <p class="text-xs text-muted">
          Пустое поле означает отсутствие ограничения. Неделя — Пн–Вс,
          таймзона домена.
        </p>
      </div>

      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <UFormField label="Максимум уроков в день">
          <UInput
            :model-value="form.maxLessonsPerDay"
            type="number"
            min="1"
            step="1"
            placeholder="Без ограничения"
            class="w-full"
            @update:model-value="setNumericField('maxLessonsPerDay', $event)"
          />
          <p
            v-if="errors.limitsDay"
            class="mt-1 text-xs text-error"
          >
            {{ errors.limitsDay }}
          </p>
        </UFormField>

        <UFormField label="Максимум уроков в неделю">
          <UInput
            :model-value="form.maxLessonsPerWeek"
            type="number"
            min="1"
            step="1"
            placeholder="Без ограничения"
            class="w-full"
            @update:model-value="setNumericField('maxLessonsPerWeek', $event)"
          />
          <p
            v-if="errors.limitsWeek"
            class="mt-1 text-xs text-error"
          >
            {{ errors.limitsWeek }}
          </p>
        </UFormField>
      </div>
    </section>

    <section class="space-y-3">
      <div>
        <h3 class="text-sm font-semibold text-highlighted">
          Недельная ритмичность
        </h3>
        <p class="text-xs text-muted">
          День недели → допустимые номера уроков дня (с 1), с которых может
          начинаться автоматический агрегат. Если номера не указаны, день
          разрешён без фиксации номера — уроки ставятся по остальным правилам.
          Ритм повторяется каждую неделю; ручные постановки его игнорируют.
          Свободная недельная ёмкость вне ритма не заполняется.
        </p>
      </div>

      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div
          v-for="day in WEEKDAY_FORM_OPTIONS"
          :key="day.value"
          class="flex items-start gap-2 rounded-md border border-default px-2.5 py-1.5"
        >
          <UCheckbox
            class="mt-0.5"
            :model-value="form.weeklyRhythm[day.value].enabled"
            :aria-label="`Включить ритмичность для ${day.label}`"
            @update:model-value="setRhythmEnabled(day.value, $event)"
          />
          <span class="mt-0.5 w-7 shrink-0 text-xs font-medium text-muted">
            {{ day.label }}
          </span>
          <div class="min-w-0 flex-1">
            <UInput
              :model-value="form.weeklyRhythm[day.value].positions"
              :disabled="!form.weeklyRhythm[day.value].enabled"
              size="sm"
              placeholder="например, 3, 5 или пусто"
              class="w-full"
              :aria-label="`Номера уроков дня для ${day.label}`"
              @update:model-value="setRhythmPositions(day.value, $event)"
            />
            <p
              v-if="errors.weeklyRhythm?.[day.value]"
              class="mt-1 text-xs text-error"
            >
              {{ errors.weeklyRhythm[day.value] }}
            </p>
          </div>
        </div>
      </div>
    </section>

    <section class="space-y-3">
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        :icon="form.showAdvanced ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
        :label="form.showAdvanced ? 'Скрыть дополнительные настройки' : 'Дополнительно: агрегация и предпочтения'"
        @click="form.showAdvanced = !form.showAdvanced"
      />

      <div
        v-if="form.showAdvanced"
        class="space-y-5"
      >
        <div class="space-y-3">
          <div>
            <h3 class="text-sm font-semibold text-highlighted">
              Агрегация
            </h3>
            <p class="text-xs text-muted">
              Блок переносится целиком, если не помещается; неполным может быть
              только последний блок курса.
            </p>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <UFormField
              label="Размер блока"
              :ui="{ label: 'min-h-[3.75rem]' }"
            >
              <UInput
                :model-value="form.aggregationSize"
                type="number"
                min="1"
                step="1"
                class="w-full"
                @update:model-value="setNumericField('aggregationSize', $event)"
              />
              <p
                v-if="errors.aggregationSize"
                class="mt-1 text-xs text-error"
              >
                {{ errors.aggregationSize }}
              </p>
            </UFormField>

            <UFormField
              label="Минимум свободных дней между блоками"
              :ui="{ label: 'min-h-[3.75rem]' }"
            >
              <UInput
                :model-value="form.minDaysBetween"
                type="number"
                min="0"
                step="1"
                class="w-full"
                @update:model-value="setNumericField('minDaysBetween', $event)"
              />
              <p
                v-if="errors.minDaysBetween"
                class="mt-1 text-xs text-error"
              >
                {{ errors.minDaysBetween }}
              </p>
            </UFormField>

            <UFormField
              label="Минимум слотов между блоками внутри дня"
              :ui="{ label: 'min-h-[3.75rem]' }"
            >
              <UInput
                :model-value="form.minLessonsBetween"
                type="number"
                min="0"
                step="1"
                class="w-full"
                @update:model-value="setNumericField('minLessonsBetween', $event)"
              />
              <p
                v-if="errors.minLessonsBetween"
                class="mt-1 text-xs text-error"
              >
                {{ errors.minLessonsBetween }}
              </p>
            </UFormField>
          </div>
        </div>

        <div class="space-y-3">
          <div>
            <h3 class="text-sm font-semibold text-highlighted">
              Мягкие предпочтения
            </h3>
            <p class="text-xs text-muted">
              Это мягкие предпочтения: hard-ограничения сильнее.
              0 — начало дня/недели, 1 — конец; вес 0 отключает вклад.
            </p>
          </div>

          <div class="space-y-3 rounded-lg border border-default p-3">
            <UCheckbox
              v-model="form.useDayPosition"
              label="Предпочтение по дню"
            />
            <div
              v-if="form.useDayPosition"
              class="grid grid-cols-1 gap-3 sm:grid-cols-2"
            >
              <UFormField label="Позиция в дне (0..1)">
                <UInput
                  :model-value="form.dayPositionValue"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  class="w-full"
                  @update:model-value="setNumericField('dayPositionValue', $event)"
                />
                <p
                  v-if="errors.dayPositionValue"
                  class="mt-1 text-xs text-error"
                >
                  {{ errors.dayPositionValue }}
                </p>
              </UFormField>
              <UFormField label="Вес (≥ 0)">
                <UInput
                  :model-value="form.dayPositionWeight"
                  type="number"
                  min="0"
                  step="0.1"
                  class="w-full"
                  @update:model-value="setNumericField('dayPositionWeight', $event)"
                />
                <p
                  v-if="errors.dayPositionWeight"
                  class="mt-1 text-xs text-error"
                >
                  {{ errors.dayPositionWeight }}
                </p>
              </UFormField>
            </div>
          </div>

          <div class="space-y-3 rounded-lg border border-default p-3">
            <UCheckbox
              v-model="form.useWeekPosition"
              label="Предпочтение по неделе"
            />
            <div
              v-if="form.useWeekPosition"
              class="grid grid-cols-1 gap-3 sm:grid-cols-2"
            >
              <UFormField label="Позиция в неделе (0..1)">
                <UInput
                  :model-value="form.weekPositionValue"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  class="w-full"
                  @update:model-value="setNumericField('weekPositionValue', $event)"
                />
                <p
                  v-if="errors.weekPositionValue"
                  class="mt-1 text-xs text-error"
                >
                  {{ errors.weekPositionValue }}
                </p>
              </UFormField>
              <UFormField label="Вес (≥ 0)">
                <UInput
                  :model-value="form.weekPositionWeight"
                  type="number"
                  min="0"
                  step="0.1"
                  class="w-full"
                  @update:model-value="setNumericField('weekPositionWeight', $event)"
                />
                <p
                  v-if="errors.weekPositionWeight"
                  class="mt-1 text-xs text-error"
                >
                  {{ errors.weekPositionWeight }}
                </p>
              </UFormField>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
