<!-- app/components/Education/GradeProcessor.vue -->
<script setup lang="ts">
import GradeRender from '~/components/Education/GradeRender.vue'

const props = defineProps<{ id: number | string }>()

const api = useApi()

const data = ref<unknown>(null)
const pending = ref(true)
const error = ref<unknown>(null)

async function load(id: number | string) {
  pending.value = true
  error.value = null
  data.value = null

  try {
    // Через request, а не get: JSON прохождения не должен браться из GET-кэша.
    data.value = await api.request<unknown>('GET', `/learns/${id}`, { silent: true })
  } catch (e) {
    error.value = e
  } finally {
    pending.value = false
  }
}

watch(() => props.id, (id) => load(id), { immediate: true })
</script>

<template>
  <div class="flex flex-col gap-2 p-2 max-w-3xl mx-auto w-full">
    <LoadingOverlay :loading="pending">
      <div v-if="error" class="py-8 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]">
        Не удалось загрузить прохождение
      </div>
      <GradeRender v-else-if="data != null" :data="data" commentator-mode />
    </LoadingOverlay>
  </div>
</template>
