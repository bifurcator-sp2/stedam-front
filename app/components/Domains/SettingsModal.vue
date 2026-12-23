<script setup lang="ts">
import type { LearnDomain } from '~/types/domain'
import SettingsPanel from '~/components/Domains/SettingsPanel.vue'

const props = defineProps<{
  domain: LearnDomain | null
}>()

const emit = defineEmits<{
  (e: 'updated', domain: LearnDomain): void
}>()

const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <UModal
    v-model:open="open"
    title="Настройки домена"
    :description="props.domain?.title ?? undefined"
    scrollable
    :ui="{ content: 'max-w-2xl' }"
  >
    <template #body>
      <div class="h-[70vh]">
        <SettingsPanel
          :domain="props.domain"
          @updated="emit('updated', $event)"
          @close="open = false"
        />
      </div>
    </template>
  </UModal>
</template>
