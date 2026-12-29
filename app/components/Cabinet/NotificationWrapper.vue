<script setup lang="ts">
import { computed, ref } from 'vue'

interface NotificationItem {
  id: string
  type?: string | null
  data: Record<string, unknown>
  /** Локализованная дата уведомления («10 минут назад»). */
  date?: string
  read?: boolean
}

const props = withDefaults(defineProps<{
  item: NotificationItem
  /** Справочник типов действий (data.type => локализованное название). */
  actionTypes?: Record<string, string>
  /** Справочник типов уведомлений (type => локализованное название). */
  types?: Record<string, string>
}>(), {
  actionTypes: () => ({}),
  types: () => ({})
})

const emit = defineEmits<{
  read: [id: string]
  deleted: [id: string]
}>()

const api = useApi()
const deleting = ref(false)

// Уведомление пробыло видимым достаточно долго — сообщаем родителю.
const { target: rootEl } = useWasRead({
  onRead: () => {
    if (!props.item.read && !deleting.value) emit('read', props.item.id)
  }
})

const PHASE_ICONS: Record<string, string> = {
  request: 'i-lucide-send',
  approved: 'i-lucide-circle-check',
  rejected: 'i-lucide-circle-x',
  done: 'i-lucide-check-check',
  error: 'i-lucide-triangle-alert'
}

const notificationType = computed(() => (
  typeof props.item.type === 'string' ? props.item.type : ''
))

const isScheduleReport = computed(() => (
  notificationType.value === 'ScheduleConflictsReport'
  || props.item.data?.type === 'ScheduleConflictsReport'
))

const actionPhase = computed(() => {
  if (notificationType.value !== 'RequestedAction') return ''
  const value = props.item.data?.type
  return typeof value === 'string' ? value : 'request'
})

const label = computed(() => {
  if (notificationType.value === 'RequestedAction') {
    if (actionPhase.value === 'request') return 'Заявка'
    return props.actionTypes?.[actionPhase.value] || 'Заявка'
  }
  if (notificationType.value === 'CourseAssignment') return 'Курс'
  if (notificationType.value === 'CourseDone') return 'Достижение'
  if (notificationType.value === 'studentDoneLearn') return 'Урок'
  if (notificationType.value === 'studentGradedLearn') return 'Оценка'
  if (isScheduleReport.value) return 'Расписание'
  return props.types?.[notificationType.value] || 'Уведомление'
})

const icon = computed(() => {
  if (notificationType.value === 'RequestedAction') {
    return PHASE_ICONS[actionPhase.value] || 'i-lucide-send'
  }
  if (notificationType.value === 'CourseAssignment') return 'i-lucide-graduation-cap'
  if (notificationType.value === 'CourseDone') return 'i-lucide-trophy'
  if (notificationType.value === 'studentDoneLearn') return 'i-lucide-book-open-check'
  if (notificationType.value === 'studentGradedLearn') return 'i-lucide-award'
  if (isScheduleReport.value) return 'i-lucide-triangle-alert'
  return 'i-lucide-bell'
})

const title = computed(() => {
  const value = props.item.data?.title
  if (typeof value === 'string' && value) return value
  if (isScheduleReport.value) return 'Пересечения в расписании'
  if (notificationType.value === 'CourseDone') return 'Курс пройден'
  return 'Уведомление'
})

const notificationDate = computed(() => (
  typeof props.item.date === 'string' ? props.item.date : ''
))

const tone = computed<'neutral' | 'success' | 'error'>(() => {
  if (notificationType.value !== 'RequestedAction') return 'neutral'

  if (actionPhase.value === 'approved' || actionPhase.value === 'done') return 'success'
  if (actionPhase.value === 'rejected' || actionPhase.value === 'error') return 'error'

  const status = props.item.data?.status
  const decision = props.item.data?.decision
  if (status === 'error' || decision === 'declined') return 'error'
  if (decision === 'accepted') return 'success'
  return 'neutral'
})

const titleClass = computed(() => {
  if (tone.value === 'success') return 'text-[var(--ui-color-success,#16a34a)]'
  if (tone.value === 'error') return 'text-[var(--ui-color-error,#dc2626)]'
  return 'text-[var(--ui-text-highlighted,#111827)]'
})

const labelClass = computed(() => (
  isScheduleReport.value
    ? 'text-[var(--ui-color-error,#dc2626)]'
    : 'text-[var(--ui-text-muted,#6b7280)]'
))

async function remove() {
  if (deleting.value) return
  deleting.value = true

  try {
    await api.delete<{ deleted: number }>(`/notifications/${encodeURIComponent(props.item.id)}`)
    emit('deleted', props.item.id)
  } catch {
    // Ошибка уже показана тостом в useApi.
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <article
    ref="rootEl"
    class="bg-[var(--ui-bg,#ffffff)] px-4 py-3"
    :class="item.read
      ? 'rounded-2xl'
      : 'rounded-r-2xl border-l-2 border-[var(--ui-primary,#4f46e5)]'"
  >
    <div class="flex items-center gap-2">
      <span
        class="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium"
        :class="labelClass"
      >
        <UIcon
          :name="icon"
          class="size-4"
        />
        {{ label }}
      </span>

      <p
        class="min-w-0 flex-1 truncate text-[15px] font-medium leading-snug"
        :class="titleClass"
      >
        {{ title }}
      </p>

      <span
        v-if="notificationDate"
        class="shrink-0 text-xs text-[var(--ui-text-muted,#6b7280)]"
      >
        {{ notificationDate }}
      </span>

      <UButton
        icon="i-lucide-trash-2"
        color="neutral"
        variant="ghost"
        size="xs"
        square
        class="-my-1 -me-1 shrink-0"
        aria-label="Удалить уведомление"
        title="Удалить уведомление"
        :loading="deleting"
        :disabled="deleting"
        @click.stop="remove"
      />
    </div>

    <slot />
  </article>
</template>
