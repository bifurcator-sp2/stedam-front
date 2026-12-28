<script setup lang="ts">
import type { RequestedActionNotificationItem } from '~/types/notification'

const props = withDefaults(defineProps<{
  item: RequestedActionNotificationItem
  actionTypes?: Record<string, string>
  message?: string
  tone?: 'neutral' | 'success' | 'error'
}>(), {
  actionTypes: () => ({}),
  message: '',
  tone: 'neutral'
})

const emit = defineEmits<{
  read: [id: string]
}>()

const { target: rootEl } = useWasRead({
  onRead: () => emit('read', props.item.id)
})

const PHASE_ICONS: Record<string, string> = {
  request: 'i-lucide-send',
  approved: 'i-lucide-circle-check',
  rejected: 'i-lucide-circle-x',
  done: 'i-lucide-check-check',
  error: 'i-lucide-triangle-alert'
}

const phase = computed(() => (
  typeof props.item.data?.type === 'string' ? props.item.data.type : ''
))

const phaseIcon = computed(() => PHASE_ICONS[phase.value] || 'i-lucide-send')

const phaseLabel = computed(() => props.actionTypes?.[phase.value] || 'Заявка')

const title = computed(() => {
  const value = props.item.data?.title
  return typeof value === 'string' && value ? value : 'Уведомление'
})

const text = computed(() => {
  if (props.message) return props.message
  const value = props.item.data?.text
  return typeof value === 'string' ? value : ''
})

const notificationUser = computed(() => (
  props.item.data?.user as { name?: unknown, [key: string]: unknown } | undefined
))

const notificationDate = computed(() => (
  typeof props.item.date === 'string' ? props.item.date : ''
))

const titleClass = computed(() => {
  if (props.tone === 'success') return 'text-[var(--ui-color-success,#16a34a)]'
  if (props.tone === 'error') return 'text-[var(--ui-color-error,#dc2626)]'

  const status = props.item.data?.status
  const decision = props.item.data?.decision
  if (status === 'error' || decision === 'declined') {
    return 'text-[var(--ui-color-error,#dc2626)]'
  }
  if (decision === 'accepted') return 'text-[var(--ui-color-success,#16a34a)]'
  return 'text-[var(--ui-text-highlighted,#111827)]'
})
</script>

<template>
  <div ref="rootEl">
    <div class="flex items-center gap-2">
      <span class="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--ui-text-muted,#6b7280)]">
        <UIcon
          :name="phaseIcon"
          class="size-4"
        />
        {{ phaseLabel }}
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
    </div>
    <p
      v-if="text"
      class="mt-1 text-sm leading-relaxed text-[var(--ui-text,#374151)]"
    >
      <CabinetUserInfoLink
        :text="text"
        :user="notificationUser"
      />
    </p>
    <slot />
  </div>
</template>
