<script setup lang="ts">
import type { DateRange } from 'reka-ui'
import type { DateValue } from '@internationalized/date'
import { parseDate } from '@internationalized/date'

interface DateRangeValue {
  from: string
  to: string
}

const props = defineProps<{
  ariaLabel?: string
}>()

const model = defineModel<DateRangeValue>({ required: true })

const { locale } = useI18n()
const open = ref(false)
const selected = shallowRef<DateRange | undefined>(undefined)

function parseValue(value: string | null | undefined): DateValue | undefined {
  if (!value) return undefined
  try {
    return parseDate(value)
  } catch {
    return undefined
  }
}

function formatDate(value: DateValue): string {
  return `${String(value.year).padStart(4, '0')}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`
}

const displayRange = computed<DateRange | undefined>(() => {
  const start = parseValue(model.value.from)
  const end = parseValue(model.value.to)
  if (!start || !end) return undefined
  return { start, end }
})

function syncSelected(): void {
  selected.value = displayRange.value
    ? { start: displayRange.value.start, end: displayRange.value.end }
    : undefined
}

watch(open, (isOpen) => {
  if (isOpen) syncSelected()
})

function onCalendarUpdate(value: unknown): void {
  if (!value || typeof value !== 'object') return

  const range = value as { start?: unknown, end?: unknown }
  const start = range.start && typeof range.start === 'object'
    ? range.start as DateValue
    : undefined
  const end = range.end && typeof range.end === 'object'
    ? range.end as DateValue
    : undefined

  selected.value = { start, end }

  if (!start || !end) return

  let from = formatDate(start)
  let to = formatDate(end)
  if (from > to) [from, to] = [to, from]

  model.value = { from, to }
}
</script>

<template>
  <UPopover
    v-model:open="open"
    :ui="{ content: 'z-[60]' }"
  >
    <div
      role="button"
      tabindex="0"
      class="w-full cursor-pointer"
      :aria-label="props.ariaLabel ?? 'Выбрать диапазон дат'"
      :aria-expanded="open"
      @keydown.enter.prevent="open = !open"
      @keydown.space.prevent="open = !open"
    >
      <UInputDate
        :model-value="displayRange"
        range
        granularity="day"
        :locale="locale"
        leading-icon="i-lucide-calendar-range"
        trailing-icon="i-lucide-chevron-down"
        readonly
        class="pointer-events-none w-full"
      />
    </div>

    <template #content>
      <div class="space-y-3 p-3">
        <UCalendar
          :model-value="selected"
          range
          :locale="locale"
          class="p-2"
          @update:model-value="onCalendarUpdate"
        />

        <div class="flex justify-end">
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
