<script setup lang="ts">
import type { DateValue, ZonedDateTime } from '@internationalized/date'
import { CalendarDateTime, Time, toCalendarDate, toCalendarDateTime } from '@internationalized/date'

const props = defineProps<{
  ariaLabel?: string
}>()

const model = defineModel<DateValue | null | undefined>({ required: true })

const { locale } = useI18n()
const open = ref(false)
const pickerDate = shallowRef<DateValue | undefined>(undefined)
const pickerTime = shallowRef<Time | CalendarDateTime | ZonedDateTime | null | undefined>(undefined)

function syncPickerFromValue(): void {
  const current = model.value instanceof CalendarDateTime
    ? model.value
    : model.value
      ? toCalendarDateTime(model.value)
      : null

  if (!current) {
    pickerDate.value = undefined
    pickerTime.value = undefined
    return
  }

  pickerDate.value = toCalendarDate(current)
  pickerTime.value = new Time(current.hour, current.minute)
}

function updateFromPicker(): void {
  if (!open.value) return

  const date = pickerDate.value
  const time = pickerTime.value
  if (!date || !time) return

  model.value = new CalendarDateTime(
    date.year,
    date.month,
    date.day,
    time.hour,
    time.minute
  )
}

watch(open, (isOpen) => {
  if (isOpen) syncPickerFromValue()
})

watch([pickerDate, pickerTime], updateFromPicker)

function handleFieldClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  if (!target) return
  if (target.closest('button')) return
  open.value = true
}
</script>

<template>
  <div
    role="button"
    tabindex="0"
    class="w-full cursor-pointer"
    :aria-label="props.ariaLabel ?? 'Выбрать дату и время'"
    :aria-expanded="open"
    @click="handleFieldClick"
    @keydown.enter.prevent="open = true"
    @keydown.space.prevent="open = true"
  >
    <UInputDate
      :model-value="model"
      granularity="minute"
      :locale="locale"
      :hour-cycle="24"
      leading-icon="i-lucide-calendar-clock"
      readonly
      class="w-full"
    >
      <template #trailing>
        <UPopover
          v-model:open="open"
          :ui="{ content: 'z-[60]' }"
        >
          <UButton
            icon="i-lucide-calendar"
            color="neutral"
            variant="ghost"
            size="sm"
            square
            class="px-0"
            aria-label="Открыть календарь"
          />
          <template #content>
            <div class="space-y-3 p-3">
              <UCalendar
                v-model="pickerDate"
                :locale="locale"
                class="p-2"
              />
              <UFormField label="Время">
                <UInputTime
                  v-model="pickerTime"
                  :hour-cycle="24"
                  :locale="locale"
                  class="w-full"
                />
              </UFormField>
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
    </UInputDate>
  </div>
</template>
