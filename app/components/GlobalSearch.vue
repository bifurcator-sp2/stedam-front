<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

const SEARCH_DEBOUNCE_MS = 500
const MIN_SEARCH_LENGTH = 3
const DEFAULT_PLACEHOLDER = 'Найти:'

const route = useRoute()
const router = useRouter()
const globalSearch = useGlobalSearch()

const searchInput = ref('')
const searchOpen = ref(false)
const isFocused = ref(false)
const inputEl = ref<HTMLInputElement | null>(null)
let debounceTimer: ReturnType<typeof setTimeout> | null = null

// Пока ни один страничный поиск не зарегистрировался, GlobalSearch скрыт.
const visible = computed(() => globalSearch?.visible.value ?? false)
const placeholder = computed(() => globalSearch?.placeholder.value || DEFAULT_PLACEHOLDER)

function normalizeSearch(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' ? raw : ''
}

const querySearch = computed(() => normalizeSearch(route.query.search))

function focusInput() {
  nextTick(() => inputEl.value?.focus())
}

function openSearch() {
  searchOpen.value = true
  focusInput()
}

function clearDebounce() {
  if (!debounceTimer) return
  clearTimeout(debounceTimer)
  debounceTimer = null
}

function setQuerySearch(value: string | undefined, replace = false) {
  const next = value || undefined
  if (querySearch.value === (next ?? '')) return

  const query = { ...route.query, search: next, page: undefined }
  if (replace) router.replace({ query })
  else router.push({ query })
}

function submitSearch() {
  const value = searchInput.value.trim()
  if (!value) return

  searchInput.value = value
  clearDebounce()
  setQuerySearch(value)
}

function clearQuerySearch(replace = false) {
  setQuerySearch(undefined, replace)
}

function clearSearch() {
  searchInput.value = ''
  clearDebounce()
  focusInput()
  clearQuerySearch()
}

function onSearchButtonClick() {
  if (!searchOpen.value) {
    openSearch()
    return
  }

  if (searchInput.value.trim()) {
    submitSearch()
    return
  }

  focusInput()
}

function onFocus() {
  isFocused.value = true
}

function onBlur() {
  isFocused.value = false
  if (searchInput.value.trim()) return

  clearDebounce()
  searchOpen.value = false
  searchInput.value = ''
  clearQuerySearch()
}

// Автопоиск: обновляем ?search через 500 мс после ввода,
// когда набрано минимум 3 символа или поиск очищен.
watch(searchInput, (value) => {
  clearDebounce()

  const trimmed = value.trim()
  if (trimmed === querySearch.value) return
  if (trimmed.length > 0 && trimmed.length < MIN_SEARCH_LENGTH) return

  debounceTimer = setTimeout(() => {
    debounceTimer = null

    const next = searchInput.value.trim()
    if (next === querySearch.value) return
    if (next.length > 0 && next.length < MIN_SEARCH_LENGTH) return

    setQuerySearch(next || undefined, true)
  }, SEARCH_DEBOUNCE_MS)
})

// ?search — источник истины: при появлении разворачиваем и заполняем поиск,
// при исчезновении — сворачиваем. Пока инпут в фокусе, не мешаем пользователю
// набирать текст (например, сразу после очистки крестиком).
watch(querySearch, (value) => {
  if (value) {
    searchInput.value = value
    searchOpen.value = true
    return
  }

  if (!isFocused.value) {
    searchInput.value = ''
    searchOpen.value = false
  }
}, { immediate: true })

// При переходе на другую страницу сбрасываем неотправленный ввод
// и забираем ?search нового маршрута.
watch(() => route.path, () => {
  clearDebounce()
  isFocused.value = false

  if (querySearch.value) {
    searchInput.value = querySearch.value
    searchOpen.value = true
    return
  }

  searchInput.value = ''
  searchOpen.value = false
})

// GlobalSearch скрыт по умолчанию и появляется только после регистрации
// страничного поиска. При скрытии сбрасываем локальное состояние,
// при появлении — забираем актуальный ?search.
watch(visible, (isVisible) => {
  if (!isVisible) {
    clearDebounce()
    searchOpen.value = false
    searchInput.value = ''
    isFocused.value = false
    return
  }

  if (querySearch.value) {
    searchInput.value = querySearch.value
    searchOpen.value = true
  }
})

onBeforeUnmount(clearDebounce)
</script>

<template>
  <div
    v-if="visible"
    class="flex min-w-0 flex-1 items-center gap-1"
  >
    <button
      type="button"
      class="flex shrink-0 items-center justify-center rounded-md p-0.5 text-slate-400 transition-colors hover:text-slate-800 dark:hover:text-slate-100"
      :aria-label="searchOpen ? 'Найти' : 'Открыть поиск'"
      :aria-expanded="searchOpen"
      :title="searchOpen ? 'Найти' : 'Поиск'"
      @mousedown.prevent
      @click="onSearchButtonClick"
    >
      <UIcon
        name="i-lucide-search"
        class="size-4"
      />
    </button>

    <div
      v-if="searchOpen"
      class="relative min-w-0 flex-1"
    >
      <input
        ref="inputEl"
        v-model="searchInput"
        type="text"
        inputmode="search"
        :placeholder="placeholder"
        class="w-full min-w-0 border-0 border-b border-slate-200 bg-transparent py-1 pr-7 text-xs leading-4 text-slate-800 outline-none transition focus:border-b-[var(--ui-primary,#3b82f6)] dark:border-slate-800 dark:text-slate-100"
        @focus="onFocus"
        @blur="onBlur"
        @keydown.enter.prevent="submitSearch"
      >

      <button
        v-if="searchInput.trim()"
        type="button"
        class="absolute right-0 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
        aria-label="Очистить поиск"
        title="Очистить поиск"
        @mousedown.prevent
        @click="clearSearch"
      >
        <UIcon
          name="i-lucide-x"
          class="size-3.5"
        />
      </button>
    </div>
  </div>
</template>
