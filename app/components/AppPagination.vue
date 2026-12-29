<script setup lang="ts">
import { computed } from 'vue'

interface PaginationMeta {
  current_page?: number | null
  per_page?: number | null
  total?: number | null
  last_page?: number | null
  has_more_pages?: boolean | null
}

const props = withDefaults(defineProps<{
  meta?: PaginationMeta | null
  page?: number
  perPage?: number
}>(), {
  meta: null,
  perPage: 20
})

const emit = defineEmits<{
  (e: 'update:page', page: number): void
}>()

const currentPage = computed(() => {
  const value = Number(props.page ?? props.meta?.current_page ?? 1)
  return Number.isFinite(value) && value > 0 ? value : 1
})

const perPage = computed(() => {
  const value = Number(props.meta?.per_page ?? props.perPage)
  return Number.isFinite(value) && value > 0 ? value : props.perPage
})

// Полное число страниц известно только у API, который отдаёт total/last_page.
// simplePaginate (has_more_pages) такого не даёт — для него ниже fallback.
const lastPage = computed(() => {
  const meta = props.meta
  if (!meta) return 0

  if (
    typeof meta.last_page === 'number'
    && Number.isFinite(meta.last_page)
    && meta.last_page > 0
  ) {
    return meta.last_page
  }

  if (typeof meta.total === 'number' && Number.isFinite(meta.total)) {
    return Math.max(1, Math.ceil(meta.total / perPage.value))
  }

  return 0
})

const hasKnownPages = computed(() => lastPage.value > 0)

const visible = computed(() => {
  if (!props.meta) return false
  if (hasKnownPages.value) return lastPage.value > 1
  return currentPage.value > 1 || Boolean(props.meta.has_more_pages)
})

const total = computed(() => {
  const value = props.meta?.total
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return lastPage.value * perPage.value
})

function goTo(page: number) {
  if (page < 1 || page === currentPage.value) return
  emit('update:page', page)
}
</script>

<template>
  <div
    v-if="visible"
    class="flex justify-center pt-4 border-t border-slate-200 dark:border-slate-800"
  >
    <UPagination
      v-if="hasKnownPages"
      :page="currentPage"
      :total="total"
      :items-per-page="perPage"
      :sibling-count="1"
      show-edges
      @update:page="goTo"
    />

    <div
      v-else
      class="flex items-center gap-1"
    >
      <UButton
        icon="i-lucide-chevron-left"
        color="neutral"
        variant="outline"
        aria-label="Предыдущая страница"
        :disabled="currentPage <= 1"
        @click="goTo(currentPage - 1)"
      />

      <UButton
        as="span"
        :label="String(currentPage)"
        color="primary"
        variant="solid"
        square
        aria-current="page"
      />

      <UButton
        icon="i-lucide-chevron-right"
        color="neutral"
        variant="outline"
        aria-label="Следующая страница"
        :disabled="!meta?.has_more_pages"
        @click="goTo(currentPage + 1)"
      />
    </div>
  </div>
</template>
