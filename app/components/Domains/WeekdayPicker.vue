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
    <button
      v-for="day in WEEKDAY_OPTIONS"
      :key="day.value"
      type="button"
      class="cursor-pointer rounded-md border border-default px-2 py-1 text-xs font-medium transition-colors"
      :class="isSelected(day.value)
        ? 'bg-primary text-inverted'
        : 'bg-elevated text-muted hover:bg-accented hover:text-highlighted'"
      :aria-pressed="isSelected(day.value)"
      @click="toggle(day.value)"
    >
      {{ day.label }}
    </button>
  </div>
</template>
