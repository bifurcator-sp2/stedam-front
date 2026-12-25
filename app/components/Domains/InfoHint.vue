<script setup lang="ts">
import type { DomainRuleInfoField } from '~/types/domain'

const props = defineProps<{
  info?: DomainRuleInfoField | null
  label?: string
}>()

const open = ref(false)
const hasContent = computed(() => Boolean(props.info?.description || props.info?.affects))
</script>

<template>
  <UPopover
    v-if="hasContent"
    v-model:open="open"
    :ui="{ content: 'z-[70] max-h-[70vh] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto p-2.5' }"
  >
    <UButton
      as="span"
      icon="i-lucide-info"
      color="neutral"
      variant="ghost"
      size="xs"
      class="size-4 shrink-0 cursor-pointer p-0 text-muted hover:text-highlighted"
      role="button"
      tabindex="0"
      :aria-label="props.label ?? 'Описание параметра'"
      :title="props.label ?? 'Описание параметра'"
      @click.prevent.stop
      @pointerdown.stop
      @keydown.enter.prevent.stop="open = !open"
      @keydown.space.prevent.stop="open = !open"
    />
    <template #content>
      <div class="space-y-1.5 text-xs leading-relaxed">
        <p
          v-if="props.info?.description"
          class="text-highlighted"
        >
          {{ props.info.description }}
        </p>
        <p
          v-if="props.info?.affects"
          class="text-muted"
        >
          <span class="font-medium text-highlighted">Влияние:</span>
          {{ props.info.affects }}
        </p>
      </div>
    </template>
  </UPopover>
</template>
