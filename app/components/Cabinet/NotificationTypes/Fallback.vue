<script setup lang="ts">
/**
 * Универсальный шаблон уведомления.
 * Для типов без собственного шаблона: в data всегда есть title и text.
 */
interface FallbackNotification {
  id: string
  type: string
  data: Record<string, unknown>
  /** Локализованная дата уведомления («только что»). */
  date?: string
  read?: boolean
}

const props = defineProps<{
  item: FallbackNotification
}>()

const text = computed(() => {
  const value = props.item.data?.text
  return typeof value === 'string' ? value : ''
})
</script>

<template>
  <p
    v-if="text"
    class="mt-0.5 text-sm leading-relaxed text-[var(--ui-text,#374151)]"
  >
    {{ text }}
  </p>
</template>
