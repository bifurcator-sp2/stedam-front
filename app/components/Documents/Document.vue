<script setup lang="ts">
interface DocumentData {
  id: number
  parent_id: number
  slug: string
  path: string
  title: string | null
  description: string | null
  htmltext: string | null
}

const slug = defineModel<string>({ default: '' })

const props = withDefaults(defineProps<{
  setPageTitle?: boolean
}>(), {
  setPageTitle: true
})

const api = useApi()
const { locale } = useI18n()

const doc = ref<DocumentData | null>(null)
const loading = ref(false)
const error = ref(false)
let requestId = 0

useHead({
  title: () => (props.setPageTitle ? doc.value?.title || undefined : undefined)
})

watch([slug, locale], async ([value]) => {
  const current = ++requestId
  error.value = false

  const path = value.split('/').filter(Boolean).map(encodeURIComponent).join('/')
  if (!path) {
    doc.value = null
    loading.value = false
    return
  }

  loading.value = true
  try {
    const data = await api.get<DocumentData>(`/documents/${path}`, { silent: true })
    if (current === requestId) doc.value = data
  } catch {
    if (current === requestId) {
      doc.value = null
      error.value = true
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}, { immediate: true })
</script>

<template>
  <LoadingOverlay :loading="loading">
    <article
      v-if="doc"
      class="prose prose-zinc dark:prose-invert max-w-none"
    >
      <h1 class="text-2xl font-bold mb-6 text-highlighted">
        {{ doc.title }}
      </h1>
      <p
        v-if="doc.description"
        class="text-muted mb-6"
      >
        {{ doc.description }}
      </p>
      <div v-html="doc.htmltext" />
    </article>
    <p v-else-if="error">
      Документ не найден
    </p>
    <div
      v-else
      class="min-h-24"
    />
  </LoadingOverlay>
</template>

<style scoped>

</style>
