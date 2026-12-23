<script setup lang="ts">
import type { FaceAccount } from '~/composables/useFaceProfiles'

const props = withDefaults(defineProps<{
  account: FaceAccount
  loading?: boolean
  disabled?: boolean
  highlighted?: boolean
  autofocus?: boolean
}>(), {
  loading: false,
  disabled: false,
  highlighted: false,
  autofocus: false
})

const emit = defineEmits<{ click: [] }>()
const buttonRef = ref<HTMLButtonElement | null>(null)

onMounted(() => {
  if (props.autofocus) buttonRef.value?.focus()
})
</script>

<template>
  <button
    ref="buttonRef"
    type="button"
    class="flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60"
    :class="props.highlighted ? 'border-primary bg-primary/10' : 'border-default hover:bg-elevated'"
    :disabled="props.disabled"
    @click="emit('click')"
  >
    <UAvatar
      :alt="props.account.name"
      size="sm"
    />
    <span class="min-w-0 flex-1">
      <span class="block truncate text-sm font-medium">{{ props.account.name }}</span>
      <span class="block truncate text-xs text-muted">{{ maskEmail(props.account.email) }}</span>
    </span>
    <UIcon
      :name="props.loading ? 'i-lucide-loader-circle' : 'i-lucide-chevron-right'"
      class="h-4 w-4 shrink-0 text-muted"
      :class="{ 'animate-spin': props.loading }"
    />
  </button>
</template>
