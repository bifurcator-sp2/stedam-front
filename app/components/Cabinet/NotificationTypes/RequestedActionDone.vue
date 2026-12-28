<script setup lang="ts">
import type { RequestedActionNotificationItem } from '~/types/notification'

const props = defineProps<{
  item: RequestedActionNotificationItem
  actionTypes?: Record<string, string>
}>()

const emit = defineEmits<{
  read: [id: string]
}>()

const status = computed(() => (
  typeof props.item.data?.status === 'string' ? props.item.data.status : ''
))

const decision = computed(() => (
  props.item.data?.decision === 'accepted' || props.item.data?.decision === 'declined'
    ? props.item.data.decision
    : null
))
</script>

<template>
  <CabinetNotificationTypesRequestedActionMessage
    :item="item"
    :action-types="actionTypes"
    tone="success"
    @read="emit('read', $event)"
  >
    <div
      v-if="status === 'done'"
      class="mt-3"
    >
      <CabinetQueryStatus
        status="done"
        :decision="decision"
      />
    </div>
  </CabinetNotificationTypesRequestedActionMessage>
</template>
