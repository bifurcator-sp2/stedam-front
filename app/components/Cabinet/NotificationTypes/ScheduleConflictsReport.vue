<script setup lang="ts">
import type { ScheduleConflictDetail } from '~/types/domain'
import { conflictSummaryLine } from '~/utils/scheduleConflicts'

/**
 * Шаблон уведомления об итогах проверки пересечений расписания
 * (ScheduleNotification, data.type === 'ScheduleConflictsReport').
 *
 * data: { type, title, text, conflicts: ScheduleConflictDetail[] }.
 */
interface ScheduleConflictsReportNotification {
  id: string
  type: string
  data: Record<string, unknown>
  /** Локализованная дата уведомления («5 минут назад»). */
  date?: string
  read?: boolean
}

const props = defineProps<{
  item: ScheduleConflictsReportNotification
}>()

const emit = defineEmits<{ read: [id: string] }>()

// Уведомление пробыло видимым достаточно долго — сообщаем родителю.
const { target: rootEl } = useWasRead({
  onRead: () => emit('read', props.item.id)
})

const title = computed(() => {
  const value = props.item.data?.title
  return typeof value === 'string' && value ? value : 'Пересечения в расписании'
})

const text = computed(() => {
  const value = props.item.data?.text
  return typeof value === 'string' ? value : ''
})

const notificationDate = computed(() =>
  typeof props.item.date === 'string' ? props.item.date : ''
)

const conflicts = computed<ScheduleConflictDetail[]>(() => {
  const raw = props.item.data?.conflicts
  return Array.isArray(raw) ? raw as ScheduleConflictDetail[] : []
})

const previewConflicts = computed(() => conflicts.value.slice(0, 2))

const timeZone = computed(() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
})
</script>

<template>
  <div ref="rootEl">
    <div class="flex items-center gap-2">
      <span class="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--ui-color-error,#dc2626)]">
        <UIcon
          name="i-lucide-triangle-alert"
          class="size-4"
        />
        Расписание
      </span>
      <p class="min-w-0 flex-1 truncate text-[15px] font-medium leading-snug text-[var(--ui-text-highlighted,#111827)]">
        {{ title }}
      </p>
      <span
        v-if="notificationDate"
        class="shrink-0 text-xs text-[var(--ui-text-muted,#6b7280)]"
      >
        {{ notificationDate }}
      </span>
    </div>

    <p
      v-if="text"
      class="mt-1 text-sm leading-relaxed text-[var(--ui-text,#374151)]"
    >
      {{ text }}
    </p>

    <div
      v-if="previewConflicts.length"
      class="mt-2 space-y-1.5 rounded-lg border border-error/30 bg-error/5 p-2.5"
    >
      <p
        v-for="(conflict, index) in previewConflicts"
        :key="index"
        class="text-xs leading-relaxed text-[var(--ui-text,#374151)]"
      >
        {{ conflictSummaryLine(conflict, timeZone) }}
      </p>
      <p
        v-if="conflicts.length > previewConflicts.length"
        class="text-xs text-[var(--ui-text-muted,#6b7280)]"
      >
        И ещё {{ conflicts.length - previewConflicts.length }}.
      </p>
    </div>

    <NuxtLink
      v-if="conflicts.length"
      to="/domains/conflicts"
      class="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ui-primary,#2563eb)] hover:underline"
    >
      <UIcon
        name="i-lucide-arrow-right"
        class="size-4"
      />
      Открыть конфликты
    </NuxtLink>
  </div>
</template>
