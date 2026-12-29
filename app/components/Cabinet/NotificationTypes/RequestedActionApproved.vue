<script setup lang="ts">
import type { RequestedActionNotificationItem } from '~/types/notification'

defineProps<{
  item: RequestedActionNotificationItem
}>()
</script>

<template>
  <CabinetNotificationTypesRequestedActionMessage :item="item" />
</template>
