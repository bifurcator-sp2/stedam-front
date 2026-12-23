<script setup lang="ts">
import type { TimeWindow } from '~/types/domain'

const windows = defineModel<TimeWindow[]>({ required: true })

function addWindow(): void {
  windows.value = [...windows.value, { from: '08:00', to: '14:00' }]
}

function removeWindow(index: number): void {
  windows.value = windows.value.filter((_, i) => i !== index)
}
</script>

<template>
  <div class="space-y-2">
    <div
      v-if="windows.length === 0"
      class="text-xs text-muted"
    >
      Окна времени не заданы
    </div>

    <div
      v-for="(timeWindow, index) in windows"
      :key="index"
      class="flex items-center gap-2"
    >
      <UInput
        v-model="timeWindow.from"
        type="time"
        size="sm"
        :max="timeWindow.to || undefined"
        class="w-32"
        aria-label="Начало окна"
      />
      <span class="text-xs text-muted">—</span>
      <UInput
        v-model="timeWindow.to"
        type="time"
        size="sm"
        :min="timeWindow.from || undefined"
        class="w-32"
        aria-label="Конец окна"
      />
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        size="xs"
        square
        aria-label="Удалить окно"
        @click="removeWindow(index)"
      />
    </div>

    <UButton
      icon="i-lucide-plus"
      color="neutral"
      variant="soft"
      size="xs"
      label="Добавить окно"
      @click="addWindow"
    />
  </div>
</template>
