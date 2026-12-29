<script setup lang="ts">
import type { RequestedActionNotificationItem } from '~/types/notification'

const props = withDefaults(defineProps<{
  item: RequestedActionNotificationItem
  message?: string
}>(), {
  message: ''
})

const text = computed(() => {
  if (props.message) return props.message
  const value = props.item.data?.text
  return typeof value === 'string' ? value : ''
})

const notificationUser = computed(() => (
  props.item.data?.user as { name?: unknown, [key: string]: unknown } | undefined
))
</script>

<template>
  <p
    v-if="text"
    class="mt-0.5 text-sm leading-relaxed text-[var(--ui-text,#374151)]"
  >
    <CabinetUserInfoLink
      :text="text"
      :user="notificationUser"
    />
  </p>
  <slot />
</template>
