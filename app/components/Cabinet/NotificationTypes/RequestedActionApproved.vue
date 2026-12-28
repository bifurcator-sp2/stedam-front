<script setup lang="ts">
import type { RequestedActionNotificationItem } from '~/types/notification'

defineProps<{
  item: RequestedActionNotificationItem
  actionTypes?: Record<string, string>
}>()

const emit = defineEmits<{
  read: [id: string]
}>()
</script>

<template>
  <CabinetNotificationTypesRequestedActionMessage
    :item="item"
    :action-types="actionTypes"
    tone="success"
    @read="emit('read', $event)"
  />
</template>
