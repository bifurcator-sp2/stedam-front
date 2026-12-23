<!-- app/components/Education/ActualLessonsList.vue -->
<!-- depricated -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ACTUAL_LESSON_SCOPES, gradeMarkColor, normalizeGradeToRuScale, resolveActualLessonScopeMeta } from '~/types/lesson'
import type { ActualLessonScope, ActualLessonScopeMeta, LessonListItem, LessonsPage, LessonTypeOption } from '~/types/lesson'

// ==================== Зависимости ====================

const api = useApi()
const route = useRoute()
const router = useRouter()

// ==================== Поиск (из query) ====================

function getSearchFromQuery(): string {
  const raw = route.query.search as string | string[] | undefined
  return (Array.isArray(raw) ? raw[0] : raw) || ''
}

const currentSearch = computed<string>(() => getSearchFromQuery())

// ==================== Фильтр (из query) ====================

// Цвет/иконка берутся из ACTUAL_LESSON_SCOPES — чтобы кнопки фильтров
// совпадали с кнопками уроков в списке
const FILTERS = [
  { value: 'unassigned', label: 'Выбрать урок' },
  { value: 'assigned', label: 'Нужно пройти' },
  { value: 'continue', label: 'Продолжить прохождение' },
  { value: 'grades', label: 'Мои оценки' },
].map(f => ({
  ...f,
  ...ACTUAL_LESSON_SCOPES[f.value as ActualLessonScope],
})) as { value: ActualLessonScope; label: string; icon: string; color: ActualLessonScopeMeta['color'] }[]

type FilterValue = ActualLessonScope

function getFilterFromQuery(): FilterValue | '' {
  const raw = route.query.filter as string | string[] | undefined
  const v = (Array.isArray(raw) ? raw[0] : raw) || ''
  return FILTERS.some(f => f.value === v) ? (v as FilterValue) : ''
}

const currentFilter = computed<FilterValue | ''>(() => getFilterFromQuery())

// Переключение фильтра: ставим свой параметр, убираем page, сохраняем поиск
function setFilter(value: FilterValue) {
  const next: FilterValue | '' = currentFilter.value === value ? '' : value
  router.push({
    query: { ...route.query, filter: next || undefined, page: undefined },
  })
}

// ==================== Пагинация (из query) ====================

const PER_PAGE = 20
const currentPage = computed<number>({
  get() {
    const raw = route.query.page
    const v = Array.isArray(raw) ? raw[0] : raw
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : 1
  },
  set(page: number) {
    router.replace({ query: { ...route.query, page: String(page) } })
  },
})

// ==================== Debounce поиска ====================

const searchInput = ref(currentSearch.value)

watch(currentSearch, (val) => {
  if (val !== searchInput.value) {
    searchInput.value = val
  }
})

let debounceTimer: ReturnType<typeof setTimeout> | null = null

watch(searchInput, (val) => {
  if (debounceTimer) clearTimeout(debounceTimer)

  debounceTimer = setTimeout(() => {
    if (val === currentSearch.value) return

    if (val.length > 2 || val.length === 0) {
      router.push({
        query: { ...route.query, search: val || undefined, page: undefined },
      })
    }
  }, 500)
})

// Очистка поиска по клику на крестик (мгновенно)
function clearSearch() {
  searchInput.value = ''
  if (debounceTimer) clearTimeout(debounceTimer)

  if (currentSearch.value) {
    router.push({
      query: { ...route.query, search: undefined, page: undefined },
    })
  }
}

// ==================== Загрузка ====================

const data = ref<LessonsPage | null>(null)
const pending = ref(true)
const error = ref<unknown>(null)

// Защита от гонки: обрабатываем только ответ последнего запроса
let requestSeq = 0

async function loadLessons(opts: { refresh?: boolean } = {}) {
  const seq = ++requestSeq
  pending.value = true
  error.value = null

  try {
    const res = await api.get<LessonsPage>('/lessons/actual', {
      params: {
        page: currentPage.value,
        per_page: PER_PAGE,
        search: currentSearch.value || undefined,
        filter: currentFilter.value || undefined,
      },
      refresh: opts.refresh,
    })

    if (seq === requestSeq) data.value = res
  } catch (e) {
    if (seq === requestSeq) error.value = e
  } finally {
    if (seq === requestSeq) pending.value = false
  }
}

watch([currentPage, currentSearch, currentFilter], () => loadLessons(), { immediate: true })

// Принудительное обновление списка (игнорируя кэш useApi)
function refresh() {
  return loadLessons({ refresh: true })
}

defineExpose({ refresh })

const lessons = computed<LessonListItem[]>(() => data.value?.data ?? [])
const meta = computed(() => data.value?.meta ?? null)

// Справочник типов уроков (для цвета контура/бейджа): сначала из ответа списка,
// иначе — тот же кэш, что в CourseTheme
const { data: lessonTypesCatalog } = await useAsyncData('lesson-types-catalog', async () => {
  try {
    const res = await api.get<{ data?: LessonTypeOption[] }>('/lessons/types', { silent: true })
    return res?.data ?? []
  } catch {
    return []
  }
})

const lessonTypes = computed<LessonTypeOption[]>(() =>
  data.value?.lesson_types?.length ? data.value.lesson_types : (lessonTypesCatalog.value ?? []),
)

// ==================== Переходы ====================

function goToPage(page: number) {
  if (page < 1) return
  currentPage.value = page
}

// Роль урока (unassigned/assigned/continue/grades) → цвет, иконка, подпись, ссылка
function scopeMeta(l: LessonListItem) {
  return resolveActualLessonScopeMeta(l.actual_lesson_scope, l.id)
}

function onLessonOpen(l: LessonListItem) {
  const meta = scopeMeta(l)
  if (!meta.href) return
  router.push(meta.href)
}

// Оценка (0.0…1.0) → шкала 0.0…5.0 с округлением до 1 знака
function lessonMark(l: LessonListItem): number | null {
  if (l.grade?.grade == null) return null
  return normalizeGradeToRuScale(l.grade.grade)
}

// Цвет фона по округлению вверх до целой оценки; текст всегда белый
function lessonMarkStyle(l: LessonListItem): { backgroundColor: string } | undefined {
  const mark = lessonMark(l)
  return mark ? { backgroundColor: gradeMarkColor(mark) } : undefined
}

// Валидный learn_id из grade для перехода к просмотру оценки; null — переходить некуда.
function gradeLearnId(l: LessonListItem): number | null {
  const id = Number(l.grade?.learn_id)
  return Number.isInteger(id) && id > 0 ? id : null
}

// Переход к работе (просмотр/проверка оценки) по grade.learn_id.
function onGradeOpen(l: LessonListItem) {
  const id = gradeLearnId(l)
  if (id === null) return
  router.push(`/grade/${id}`)
}
</script>

<template>
  <div class="flex flex-col gap-4 sm:gap-5 p-3 sm:p-6 max-w-3xl mx-auto w-full">
    <!-- === Поиск === -->
    <div class="relative">
      <UIcon
        name="i-lucide-search"
        class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
      />
      <input
        v-model="searchInput"
        type="text"
        placeholder="Поиск по урокам (от 3-х букв)..."
        class="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-9 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:ring-indigo-900"
      />

      <!-- Кнопка очистки поиска (появляется, если есть текст) -->
      <button
        v-if="searchInput.length > 0"
        type="button"
        class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors focus:outline-none"
        title="Очистить поиск"
        @click="clearSearch"
      >
        <UIcon name="i-lucide-x" class="h-4 w-4" />
      </button>
    </div>

    <!-- === Фильтры === -->
    <div class="grid grid-cols-2 gap-2 sm:flex sm:flex-nowrap">
      <UButton
        v-for="f in FILTERS"
        :key="f.value"
        :label="f.label"
        :icon="f.icon"
        size="sm"
        class="w-full min-w-0 justify-center sm:flex-1"
        :ui="{ base: 'whitespace-normal', label: 'whitespace-normal text-center leading-tight' }"
        :color="f.color"
        :variant="currentFilter === f.value ? 'solid' : 'subtle'"
        @click="setFilter(f.value)"
      />
    </div>

    <!-- === Контент с оверлеем === -->
    <LoadingOverlay :loading="pending">
      <!-- === Ошибка === -->
      <div
        v-if="error"
        class="py-8 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]"
      >
        Не удалось загрузить уроки
      </div>

      <!-- === Пусто === -->
      <div
        v-else-if="!pending && lessons.length === 0"
        class="py-8 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]"
      >
        {{ currentSearch ? 'Ничего не найдено' : 'Уроков пока нет' }}
      </div>

      <!-- === Список + пагинация === -->
      <div v-else class="flex flex-col gap-5">
        <ul class="flex flex-col gap-2">
          <li v-for="l in lessons" :key="l.id">
            <EducationLessonListElement
              :lesson="l"
              :lesson-types="lessonTypes"
              :disabled="scopeMeta(l).href === null"
              card-readonly
              @open="onLessonOpen(l)"
            >
              <!-- Кнопка справа зависит от actual_lesson_scope -->
              <template #actions>
                <!-- grades: статус + нормализованная оценка -->
                <UButton
                  v-if="l.actual_lesson_scope === 'grades'"
                  :icon="scopeMeta(l).icon"
                  color="neutral"
                  variant="solid"
                  class="w-full flex-row justify-center gap-2 px-3 py-2 text-white sm:w-auto sm:flex-col sm:gap-1"
                  :ui="{ label: 'whitespace-normal text-center leading-tight' }"
                  :style="lessonMarkStyle(l)"
                  :aria-disabled="gradeLearnId(l) === null"
                  :class="gradeLearnId(l) === null ? 'cursor-default' : 'cursor-pointer'"
                  @click="onGradeOpen(l)"
                >
                  <span class="text-[11px] leading-none font-medium">
                    {{ l.grade?.status ?? scopeMeta(l).label }}
                  </span>
                  <span
                    v-if="lessonMark(l)"
                    class="text-2xl leading-none font-bold"
                  >
                    {{ lessonMark(l) }}
                  </span>
                </UButton>

                <UButton
                  v-else
                  :icon="scopeMeta(l).icon"
                  :label="scopeMeta(l).label"
                  :color="scopeMeta(l).color"
                  variant="subtle"
                  class="w-full flex-row justify-center gap-2 px-3 py-2 text-[11px] sm:w-auto sm:flex-col sm:gap-1"
                  :ui="{ label: 'whitespace-normal text-center leading-tight' }"
                  :aria-disabled="scopeMeta(l).href === null"
                  @click="onLessonOpen(l)"
                />
              </template>
            </EducationLessonListElement>
          </li>
        </ul>

        <!-- === Простая пагинация === -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-200 dark:border-slate-800 sm:gap-3">
          <UButton
            icon="i-lucide-chevron-left"
            color="neutral"
            variant="outline"
            :disabled="currentPage <= 1"
            @click="goToPage(currentPage - 1)"
          >
            Назад
          </UButton>

          <span class="text-xs font-medium text-slate-500 font-mono">
            Страница {{ meta?.current_page || 1 }}
          </span>

          <UButton
            icon="i-lucide-chevron-right"
            trailing
            color="neutral"
            variant="outline"
            :disabled="!meta?.has_more_pages"
            @click="goToPage(currentPage + 1)"
          >
            Вперед
          </UButton>
        </div>
      </div>
    </LoadingOverlay>
  </div>
</template>
