<script setup lang="ts">
import type { WeekdayCode } from '~/types/domain'

const weekdays = defineModel<WeekdayCode[]>({ required: true })

const WEEKDAY_OPTIONS: { value: WeekdayCode, label: string }[] = [
  { value: 'MO', label: 'Пн' },
  { value: 'TU', label: 'Вт' },
  { value: 'WE', label: 'Ср' },
  { value: 'TH', label: 'Чт' },
  { value: 'FR', label: 'Пт' },
  { value: 'SA', label: 'Сб' },
  { value: 'SU', label: 'Вс' }
]

function isSelected(day: WeekdayCode): boolean {
  return weekdays.value.includes(day)
}

function toggle(day: WeekdayCode): void {
  if (isSelected(day)) {
    weekdays.value = weekdays.value.filter(item => item !== day)
    return
  }

  weekdays.value = WEEKDAY_OPTIONS
    .filter(item => item.value === day || weekdays.value.includes(item.value))
    .map(item => item.value)
}
</script>

<template>
  <div
    class="flex flex-wrap gap-1"
    role="group"
    aria-label="Дни недели"
  >
    <UButton
      v-for="day in WEEKDAY_OPTIONS"
      :key="day.value"
      :label="day.label"
      size="xs"
      :color="isSelected(day.value) ? 'primary' : 'neutral'"
      :variant="isSelected(day.value) ? 'solid' : 'soft'"
      :aria-pressed="isSelected(day.value)"
      @click="toggle(day.value)"
    />
  </div>
</template>
