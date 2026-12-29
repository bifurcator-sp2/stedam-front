<script setup lang="ts">
import type { RequestedActionNotificationItem } from '~/types/notification'
import RequestedActionApproved from '~/components/Cabinet/NotificationTypes/RequestedActionApproved.vue'
import RequestedActionError from '~/components/Cabinet/NotificationTypes/RequestedActionError.vue'
import RequestedActionRejected from '~/components/Cabinet/NotificationTypes/RequestedActionRejected.vue'
import RequestedActionRequest from '~/components/Cabinet/NotificationTypes/RequestedActionRequest.vue'
import RequestedActionDone from '~/components/Cabinet/NotificationTypes/RequestedActionDone.vue'

const props = defineProps<{
  item: RequestedActionNotificationItem
}>()

const emit = defineEmits<{
  decided: [id: string]
}>()

const phase = computed(() => (
  typeof props.item.data?.type === 'string' ? props.item.data.type : 'request'
))
</script>

<template>
  <RequestedActionRequest
    v-if="phase === 'request'"
    :item="item"
    @decided="emit('decided', $event)"
  />
  <RequestedActionApproved
    v-else-if="phase === 'approved'"
    :item="item"
  />
  <RequestedActionRejected
    v-else-if="phase === 'rejected'"
    :item="item"
  />
  <RequestedActionDone
    v-else-if="phase === 'done'"
    :item="item"
  />
  <RequestedActionError
    v-else-if="phase === 'error'"
    :item="item"
  />
  <RequestedActionRequest
    v-else
    :item="item"
    @decided="emit('decided', $event)"
  />
</template>
