<!-- app/components/Education/TaxonomyBreadcrumbs.vue -->
<script setup lang="ts">
import { useLearnApi } from '~/composables/useLearnApi'
import type { LearnTaxonomyNode } from '~/composables/useLearnApi'

const props = defineProps<{ taxId: number | null | undefined }>()

const learnApi = useLearnApi()

// Дерево таксономии: GET /taxonomies/tree (кэш на уровне модуля не нужен —
// компонент живёт в шапке прохождения).
const tree = ref<LearnTaxonomyNode[]>([])

const loaded = ref(false)

async function loadTree() {
  try {
    tree.value = await learnApi.taxonomyTree()
  } catch {
    tree.value = []
  } finally {
    loaded.value = true
  }
}

function findPath(nodes: LearnTaxonomyNode[], targetId: number): LearnTaxonomyNode[] | null {
  for (const node of nodes) {
    if (node.id === targetId) return [node]
    const path = node.children?.length ? findPath(node.children, targetId) : null
    if (path) return [node, ...path]
  }
  return null
}

// «Курс / Раздел / ...» — путь от корня до узла taxId.
const crumbs = computed<LearnTaxonomyNode[]>(() => {
  const id = props.taxId
  if (!id || !tree.value.length) return []
  return findPath(tree.value, id) ?? []
})

watch(() => props.taxId, (id) => {
  if (id && !loaded.value) loadTree()
}, { immediate: true })

// ==================== Прокрутка при переполнении ====================

const listRef = ref<HTMLElement | null>(null)
let scrollTimer: ReturnType<typeof setInterval> | null = null

function stopScroll() {
  if (scrollTimer) {
    clearInterval(scrollTimer)
    scrollTimer = null
  }
}

// Наведение: если крошки не помещаются — плавно листаем вправо до конца.
function onEnter() {
  const el = listRef.value
  if (!el) return
  const max = el.scrollWidth - el.clientWidth
  if (max <= 0) return
  if (el.scrollLeft >= max - 1) el.scrollLeft = 0

  stopScroll()
  const speed = 30 // px за шаг (~60px/сек)
  scrollTimer = setInterval(() => {
    el.scrollLeft = Math.min(el.scrollLeft + speed, el.scrollWidth - el.clientWidth)
    if (el.scrollLeft >= el.scrollWidth - el.clientWidth) stopScroll()
  }, 50)
}

// Уход курсора: плавно возвращаемся к началу.
function onLeave() {
  const el = listRef.value
  if (!el) return
  stopScroll()
  el.scrollTo({ left: 0, behavior: 'smooth' })
}

onBeforeUnmount(stopScroll)
</script>

<template>
  <nav v-if="crumbs.length" aria-label="Хлебные крошки">
    <ol
      ref="listRef"
      class="breadcrumbs flex items-center gap-x-0.5 text-[11px] leading-tight whitespace-nowrap text-[var(--ui-text-muted,#9ca3af)]"
      @mouseenter="onEnter"
      @mouseleave="onLeave"
    >
      <li
        v-for="(crumb, i) in crumbs"
        :key="crumb.id"
        class="inline-flex items-center gap-0.5"
      >
        <span
          class="max-w-[14rem] truncate"
          :class="i === crumbs.length - 1 ? 'font-medium text-[var(--ui-text,#111827)]' : ''"
          :title="crumb.title ?? ''"
        >
          {{ crumb.title || '—' }}
        </span>

        <UIcon
          v-if="i < crumbs.length - 1"
          name="i-lucide-chevron-right"
          class="h-3 w-3 shrink-0 opacity-50"
          aria-hidden="true"
        />
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.breadcrumbs {
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.breadcrumbs::-webkit-scrollbar {
  display: none;
}
</style>
