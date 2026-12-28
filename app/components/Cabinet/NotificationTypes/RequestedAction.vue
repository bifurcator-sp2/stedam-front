<script setup lang="ts">
import type { RequestedActionNotificationItem } from '~/types/notification'
import RequestedActionApproved from '~/components/Cabinet/NotificationTypes/RequestedActionApproved.vue'
import RequestedActionError from '~/components/Cabinet/NotificationTypes/RequestedActionError.vue'
import RequestedActionRejected from '~/components/Cabinet/NotificationTypes/RequestedActionRejected.vue'
import RequestedActionRequest from '~/components/Cabinet/NotificationTypes/RequestedActionRequest.vue'
import RequestedActionDone from '~/components/Cabinet/NotificationTypes/RequestedActionDone.vue'

const props = defineProps<{
  item: RequestedActionNotificationItem
  actionTypes: Record<string, string>
}>()

const emit = defineEmits<{
  decided: [id: string]
  read: [id: string]
}>()

const phase = computed(() => (
  typeof props.item.data?.type === 'string' ? props.item.data.type : 'request'
))
</script>

<template>
  <RequestedActionRequest
    v-if="phase === 'request'"
    :item="item"
    :action-types="actionTypes"
    @decided="emit('decided', $event)"
    @read="emit('read', $event)"
  />
  <RequestedActionApproved
    v-else-if="phase === 'approved'"
    :item="item"
    :action-types="actionTypes"
    @read="emit('read', $event)"
  />
  <RequestedActionRejected
    v-else-if="phase === 'rejected'"
    :item="item"
    :action-types="actionTypes"
    @read="emit('read', $event)"
  />
  <RequestedActionDone
    v-else-if="phase === 'done'"
    :item="item"
    :action-types="actionTypes"
    @read="emit('read', $event)"
  />
  <RequestedActionError
    v-else-if="phase === 'error'"
    :item="item"
    :action-types="actionTypes"
    @read="emit('read', $event)"
  />
  <RequestedActionRequest
    v-else
    :item="item"
    :action-types="actionTypes"
    @decided="emit('decided', $event)"
    @read="emit('read', $event)"
  />
</template>
