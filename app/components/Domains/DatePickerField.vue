<script setup lang="ts">
import type { CalendarDate, DateValue } from '@internationalized/date'
import { parseDate } from '@internationalized/date'

const props = defineProps<{
  ariaLabel?: string
  minDate?: string | null
  maxDate?: string | null
  disabled?: boolean
}>()

const model = defineModel<string>({ required: true })

const { locale } = useI18n()
const open = ref(false)
const selected = shallowRef<DateValue | undefined>(undefined)

function parseValue(value: string | null | undefined): CalendarDate | undefined {
  if (!value) return undefined
  try {
    return parseDate(value)
  } catch {
    return undefined
  }
}

const displayValue = computed<CalendarDate | undefined>(() => parseValue(model.value))
const minValue = computed<CalendarDate | undefined>(() => parseValue(props.minDate))
const maxValue = computed<CalendarDate | undefined>(() => parseValue(props.maxDate))

function syncSelected(): void {
  selected.value = displayValue.value
}

function formatDate(value: DateValue): string {
  return `${String(value.year).padStart(4, '0')}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`
}

watch(open, (isOpen) => {
  if (isOpen) syncSelected()
})

watch(() => props.disabled, (disabled) => {
  if (disabled) open.value = false
})

function toggleOpen(): void {
  if (props.disabled) return
  open.value = !open.value
}

function onCalendarUpdate(value: unknown): void {
  if (!value || typeof value !== 'object') return

  const date = value as { year?: unknown, month?: unknown, day?: unknown }
  if (
    typeof date.year !== 'number'
    || typeof date.month !== 'number'
    || typeof date.day !== 'number'
  ) {
    return
  }

  const calendarDate = value as DateValue
  selected.value = calendarDate
  model.value = formatDate(calendarDate)
}

function clearValue(): void {
  model.value = ''
  selected.value = undefined
  open.value = false
}
</script>

<template>
  <UPopover
    v-model:open="open"
    :ui="{ content: 'z-[60]' }"
  >
    <div
      role="button"
      :tabindex="props.disabled ? -1 : 0"
      class="w-full"
      :class="props.disabled ? 'pointer-events-none opacity-60' : 'cursor-pointer'"
      :aria-label="props.ariaLabel ?? 'Выбрать дату'"
      :aria-disabled="props.disabled ? 'true' : undefined"
      :aria-expanded="open"
      @keydown.enter.prevent="toggleOpen"
      @keydown.space.prevent="toggleOpen"
    >
      <UInputDate
        :model-value="displayValue"
        granularity="day"
        :locale="locale"
        leading-icon="i-lucide-calendar"
        trailing-icon="i-lucide-chevron-down"
        readonly
        class="pointer-events-none w-full"
      />
    </div>

    <template #content>
      <div class="space-y-3 p-3">
        <UCalendar
          :model-value="selected"
          :locale="locale"
          :min-value="minValue"
          :max-value="maxValue"
          class="p-2"
          @update:model-value="onCalendarUpdate"
        />

        <div class="flex justify-end gap-2">
          <UButton
            v-if="model"
            color="neutral"
            variant="ghost"
            size="sm"
            label="Очистить"
            @click="clearValue"
          />
          <UButton
            size="sm"
            label="Готово"
            @click="open = false"
          />
        </div>
      </div>
    </template>
  </UPopover>
</template>
