<script setup lang="ts">
import type { SandboxPlanDraft } from '~/types/sandbox'
import type { LearnDomain } from '~/types/domain'
import SandboxPlanPanel from '~/components/Domains/SandboxPlanPanel.vue'

const props = defineProps<{
  domain: LearnDomain | null
  plan: SandboxPlanDraft | null
  remainingLessons: number
  nextColorIndex: number
  disabled?: boolean
}>()

const emit = defineEmits<{
  (e: 'saved', draft: SandboxPlanDraft): void
  (e: 'close'): void
}>()

const open = defineModel<boolean>('open', { required: true })

function close(): void {
  open.value = false
  emit('close')
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="props.plan ? 'Редактировать виртуальный курс' : 'Виртуальный курс'"
    :description="props.domain?.title ?? undefined"
    scrollable
    :ui="{ content: 'max-w-3xl' }"
  >
    <template #body>
      <div class="h-[70vh]">
        <SandboxPlanPanel
          :domain="props.domain"
          :plan="props.plan"
          :remaining-lessons="props.remainingLessons"
          :next-color-index="props.nextColorIndex"
          :disabled="props.disabled"
          @saved="emit('saved', $event)"
          @close="close"
        />
      </div>
    </template>
  </UModal>
</template>
