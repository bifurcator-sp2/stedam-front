<!-- app/components/Education/LearnGradesSearch.vue -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useLearnApi } from '~/composables/useLearnApi'
import { gradeMarkColor, normalizeGradeToRuScale } from '~/types/lesson'
import type {
  LearnResource,
  LearnTaxonomyNode,
  LearnsPage,
  LearnStatus,
  LearnUser,
} from '~/composables/useLearnApi'

// ==================== Зависимости ====================

const learnApi = useLearnApi()
const route = useRoute()
const router = useRouter()

// ==================== Статусы ====================

const STATUS_OPTIONS: { value: LearnStatus; label: string; icon: string }[] = [
  { value: 'created', label: 'Создано', icon: 'i-lucide-file-plus' },
  { value: 'scheduled', label: 'Запланировано', icon: 'i-lucide-calendar-clock' },
  { value: 'in_progress', label: 'В процессе', icon: 'i-lucide-loader' },
  { value: 'done', label: 'Завершено', icon: 'i-lucide-check' },
  { value: 'pre_graded', label: 'Требуется оценка', icon: 'i-lucide-clipboard-check' },
  { value: 'graded', label: 'Оценено', icon: 'i-lucide-award' },
]

// ==================== Чтение фильтров из query ====================

function queryValue(key: string): string | undefined {
  const raw = route.query[key] as string | string[] | undefined
  const v = Array.isArray(raw) ? raw[0] : raw
  return v || undefined
}

function queryArray(key: string): string[] {
  const raw = route.query[key]
  if (raw === undefined) return []
  return (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === 'string' && v !== '')
}

const currentSearch = computed<string>(() => queryValue('search') || '')

const currentStatuses = computed<LearnStatus[]>(() =>
  queryArray('status').filter((s): s is LearnStatus =>
    STATUS_OPTIONS.some(opt => opt.value === s),
  ),
)

const currentDateFrom = computed<string>(() => queryValue('date_from') || '')
const currentDateTo = computed<string>(() => queryValue('date_to') || '')

const PER_PAGE = 20

const currentPage = computed<number>({
  get() {
    const n = Number(queryValue('page'))
    return Number.isFinite(n) && n > 0 ? n : 1
  },
  set(page: number) {
    router.replace({ query: { ...route.query, page: String(page) } })
  },
})

// ==================== Поиск (Debounce, как в LessonsSearch) ====================

const searchInput = ref(currentSearch.value)

watch(currentSearch, (val) => {
  if (val !== searchInput.value) searchInput.value = val
})

let debounceTimer: ReturnType<typeof setTimeout> | null = null

function setQuery(patch: Record<string, unknown>) {
  router.replace({
    query: { ...route.query, page: undefined, ...patch },
  })
}

watch(searchInput, (val) => {
  if (debounceTimer) clearTimeout(debounceTimer)

  debounceTimer = setTimeout(() => {
    if (val === currentSearch.value) return
    if (val.length > 2 || val.length === 0) {
      setQuery({ search: val || undefined })
    }
  }, 500)
})

// Очистка поиска по клику на крестик (мгновенно)
function clearSearch() {
  searchInput.value = ''
  if (debounceTimer) clearTimeout(debounceTimer)
  if (currentSearch.value) setQuery({ search: undefined })
}

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
})

// ==================== Фильтры ====================

function toggleStatus(status: LearnStatus) {
  const set = new Set(currentStatuses.value)
  if (set.has(status)) set.delete(status)
  else set.add(status)
  const arr = Array.from(set)
  setQuery({ status: arr.length ? arr : undefined })
}

function isStatusActive(status: LearnStatus): boolean {
  return currentStatuses.value.includes(status)
}

// Даты: <input type="date"> → ISO-8601 (начало / конец дня).
function dateToIso(value: string, endOfDay: boolean): string | undefined {
  if (!value) return undefined
  const d = new Date(`${value}T${endOfDay ? '23:59:59' : '00:00:00'}`)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

// <input type="date"> работает с YYYY-MM-DD, а в query лежит ISO-8601 — конвертируем.
function isoToDateInput(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const dateFromInput = ref<string>(isoToDateInput(currentDateFrom.value))
const dateToInput = ref<string>(isoToDateInput(currentDateTo.value))

watch(currentDateFrom, (val) => {
  const next = isoToDateInput(val)
  if (next !== dateFromInput.value) dateFromInput.value = next
})
watch(currentDateTo, (val) => {
  const next = isoToDateInput(val)
  if (next !== dateToInput.value) dateToInput.value = next
})

function applyDateFrom(val: string) {
  setQuery({ date_from: dateToIso(val, false) })
}

function applyDateTo(val: string) {
  setQuery({ date_to: dateToIso(val, true) })
}

watch(dateFromInput, (val) => applyDateFrom(val))
watch(dateToInput, (val) => applyDateTo(val))

const hasActiveFilters = computed<boolean>(() =>
  currentSearch.value !== ''
  || currentStatuses.value.length > 0
  || currentDateFrom.value !== ''
  || currentDateTo.value !== '',
)

function resetFilters() {
  searchInput.value = ''
  dateFromInput.value = ''
  dateToInput.value = ''
  if (debounceTimer) clearTimeout(debounceTimer)
  router.replace({
    query: {
      ...route.query,
      search: undefined,
      status: undefined,
      date_from: undefined,
      date_to: undefined,
      page: undefined,
    },
  })
}

// ==================== Загрузка ====================

const data = ref<LearnsPage | null>(null)
const pending = ref(true)
const error = ref<unknown>(null)

// Защита от гонки: обрабатываем только ответ последнего запроса
let requestSeq = 0

async function loadLearns(opts: { refresh?: boolean } = {}) {
  const seq = ++requestSeq
  pending.value = true
  error.value = null

  try {
    const res = await learnApi.teacherLearns({
      search: currentSearch.value || undefined,
      status: currentStatuses.value,
      date_from: dateToIso(currentDateFrom.value, false),
      date_to: dateToIso(currentDateTo.value, true),
      page: currentPage.value,
      per_page: PER_PAGE,
    }, { refresh: opts.refresh })

    if (seq === requestSeq) data.value = res
  } catch (e) {
    if (seq === requestSeq) error.value = e
  } finally {
    if (seq === requestSeq) pending.value = false
  }
}

watch(
  [currentPage, currentSearch, currentStatuses, currentDateFrom, currentDateTo],
  () => loadLearns(),
  { immediate: true },
)

// Принудительное обновление списка (игнорируя кэш useApi)
function refresh() {
  return loadLearns({ refresh: true })
}

defineExpose({ refresh })

const learns = computed<LearnResource[]>(() => data.value?.data ?? [])
const meta = computed(() => data.value?.meta ?? null)

// ==================== Таксономия (хлебные крошки) ====================

const taxonomy = ref<LearnTaxonomyNode[]>([])

async function loadTaxonomy() {
  try {
    taxonomy.value = await learnApi.taxonomyTree()
  } catch {
    taxonomy.value = []
  }
}

loadTaxonomy()

function findPath(nodes: LearnTaxonomyNode[], targetId: number): LearnTaxonomyNode[] | null {
  for (const node of nodes) {
    if (node.id === targetId) return [node]
    const path = node.children?.length ? findPath(node.children, targetId) : null
    if (path) return [node, ...path]
  }
  return null
}

const pathCache = computed<Map<number, LearnTaxonomyNode[]>>(() => {
  const map = new Map<number, LearnTaxonomyNode[]>()
  const walk = (nodes: LearnTaxonomyNode[], trail: LearnTaxonomyNode[]) => {
    for (const node of nodes) {
      const path = [...trail, node]
      map.set(node.id, path)
      if (node.children?.length) walk(node.children, path)
    }
  }
  walk(taxonomy.value, [])
  return map
})

// «Курс / Раздел / ...» по tax_id — путь от корня до узла.
function taxonomyPath(learn: LearnResource): string {
  if (!learn.tax_id) return ''
  const path = pathCache.value.get(learn.tax_id) ?? findPath(taxonomy.value, learn.tax_id)
  return (path ?? []).map(n => n.title).filter(Boolean).join(' / ')
}

// ==================== Прокрутка крошек ====================

const scrollTimers = new WeakMap<HTMLElement, ReturnType<typeof setInterval>>()

// Наведение: если крошки не помещаются — плавно листаем вправо до конца.
function onBreadcrumbsEnter(e: MouseEvent) {
  const el = e.currentTarget as HTMLElement
  const max = el.scrollWidth - el.clientWidth
  if (max <= 0) return
  if (el.scrollLeft >= max - 1) el.scrollLeft = 0

  stopScroll(el)
  const speed = 30 // px за шаг (~60px/сек)
  const timer = setInterval(() => {
    el.scrollLeft = Math.min(el.scrollLeft + speed, el.scrollWidth - el.clientWidth)
    if (el.scrollLeft >= el.scrollWidth - el.clientWidth) stopScroll(el)
  }, 50)
  scrollTimers.set(el, timer)
}

// Уход курсора: плавно возвращаемся к началу.
function onBreadcrumbsLeave(e: MouseEvent) {
  const el = e.currentTarget as HTMLElement
  stopScroll(el)
  el.scrollTo({ left: 0, behavior: 'smooth' })
}

function stopScroll(el: HTMLElement) {
  const timer = scrollTimers.get(el)
  if (timer) {
    clearInterval(timer)
    scrollTimers.delete(el)
  }
}

// ==================== Отображение ====================

const STATUS_LABELS: Record<LearnStatus, string> = {
  created: 'Создано',
  scheduled: 'Запланировано',
  in_progress: 'В процессе',
  done: 'Завершено',
  pre_graded: 'Требуется оценка',
  graded: 'Оценено',
}

const STATUS_CLASSES: Record<LearnStatus, string> = {
  created: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  scheduled: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
  in_progress: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  done: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  pre_graded: 'bg-slate-300 text-slate-800 dark:bg-slate-500 dark:text-white',
  graded: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
}

// Имя ученика для ссылки: имя из сервера (user.name) → full_name → ФИО → логин.
function userFullName(user?: LearnUser | null): string {
  if (!user) return ''
  return user.name
    || user.full_name
    || [user.last_name, user.first_name, user.middle_name].filter(Boolean).join(' ')
    || ''
}

// CabinetUserInfoLink ждёт user.name и `$user` в тексте.
function userForLink(user?: LearnUser | null) {
  if (!user) return null
  return { ...user, name: userFullName(user) }
}

function statusLabel(status?: string | null): string {
  return (status && STATUS_LABELS[status as LearnStatus]) || '—'
}

// status_date — серверное значение статуса (пришло вместе с LearnResource).
function statusDate(learn: LearnResource): string | null {
  const raw = learn.status_date
  return typeof raw === 'string' && raw ? raw : null
}

function lessonTitle(learn: LearnResource): string {
  return learn.lesson_title?.trim() || learn.lesson?.title?.trim() || `Урок #${learn.lesson_id}`
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

// Предварительная оценка (0.0…1.0); null — нет данных.
function preGradeOf(learn: LearnResource): number | null {
  const v = learn.pre_grade
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

// Итоговая оценка преподавателя (0.0…1.0): grade может быть числом или объектом.
function gradeOf(learn: LearnResource): number | null {
  const g = typeof learn.grade === 'object' && learn.grade !== null
    ? learn.grade.grade
    : learn.grade
  return typeof g === 'number' && Number.isFinite(g) ? g : null
}

function goToPage(page: number) {
  if (page < 1) return
  currentPage.value = page
}

// ==================== Переход на подробную страницу ====================

function openLearn(learn: LearnResource) {
  router.push(`/grade/${learn.id}`)
}
</script>

<template>
  <div class="flex flex-col gap-2 p-2 max-w-3xl mx-auto w-full">

    <!-- === Поиск (как в LessonsSearch) === -->
    <div class="relative mb-2">
      <UIcon
        name="i-lucide-search"
        class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
      />
      <input
        v-model="searchInput"
        type="text"
        placeholder="Поиск по ученику или уроку (от 3-х букв)..."
        class="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:ring-indigo-900"
      >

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
    <div class="flex flex-col gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 mb-2 text-xs">
      <!-- Статусы -->
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="mr-1 text-slate-400">Статус:</span>
        <button
          v-for="opt in STATUS_OPTIONS"
          :key="opt.value"
          type="button"
          class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition"
          :class="isStatusActive(opt.value)
            ? `${STATUS_CLASSES[opt.value]} border-transparent`
            : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-slate-700 dark:text-slate-400'"
          @click="toggleStatus(opt.value)"
        >
          <UIcon :name="opt.icon" class="w-3 h-3" />
          {{ opt.label }}
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <!-- Дата от -->
        <label class="inline-flex items-center gap-1 text-slate-400">
          С:
          <input
            v-model="dateFromInput"
            type="date"
            class="rounded border border-slate-200 bg-transparent px-1.5 py-0.5 text-xs text-slate-700 outline-none focus:border-indigo-400 dark:border-slate-700 dark:text-slate-200"
          >
        </label>

        <!-- Дата до -->
        <label class="inline-flex items-center gap-1 text-slate-400">
          По:
          <input
            v-model="dateToInput"
            type="date"
            class="rounded border border-slate-200 bg-transparent px-1.5 py-0.5 text-xs text-slate-700 outline-none focus:border-indigo-400 dark:border-slate-700 dark:text-slate-200"
          >
        </label>

        <button
          v-if="hasActiveFilters"
          type="button"
          class="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition"
          @click="resetFilters"
        >
          <UIcon name="i-lucide-rotate-ccw" class="w-3 h-3" />
          Сбросить
        </button>
      </div>
    </div>

    <!-- === Контент с оверлеем === -->
    <LoadingOverlay :loading="pending">
      <div v-if="error" class="py-8 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]">
        Не удалось загрузить прохождения
      </div>
      <div v-else-if="!pending && learns.length === 0" class="py-8 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]">
        {{ hasActiveFilters ? 'Ничего не найдено' : 'Прохождений пока нет' }}
      </div>

      <div v-else class="flex flex-col gap-5">
        <ul class="flex flex-col gap-2">
          <li
            v-for="learn in learns"
            :key="learn.id"
            class="group flex cursor-pointer items-stretch gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-sm transition hover:border-slate-300 dark:hover:border-slate-700"
            @dblclick="openLearn(learn)"
          >
            <!-- Колонка 1: ученик, урок, статус -->
            <div class="min-w-0 flex-1 flex flex-col items-start gap-1 text-left">
              <CabinetUserInfoLink
                class="text-xs text-slate-500 dark:text-slate-400"
                text="$user"
                :user="userForLink(learn.user)"
              />

              <span class="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                #{{ learn.lesson_id }} · {{ lessonTitle(learn) }}
              </span>

              <span v-if="taxonomyPath(learn)" class="flex min-w-0 max-w-full items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500">
                <UIcon name="i-lucide-folder-tree" class="h-3 w-3 shrink-0" />
                <span
                  class="breadcrumbs max-w-full overflow-x-auto whitespace-nowrap"
                  @mouseenter="onBreadcrumbsEnter"
                  @mouseleave="onBreadcrumbsLeave"
                >{{ taxonomyPath(learn) }}</span>
              </span>
            </div>

            <!-- Колонка 2: статус + дата, предварительная / итоговая оценка -->
            <div class="flex w-36 shrink-0 flex-col items-center justify-center gap-1 border-l border-slate-100 pl-3 dark:border-slate-800">
              <div class="flex items-center justify-center gap-1 whitespace-nowrap">
                <span
                  class="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium"
                  :class="STATUS_CLASSES[learn.status as LearnStatus]"
                >
                  {{ statusLabel(learn.status) }}
                </span>
                <span v-if="statusDate(learn)" class="text-[10px] text-slate-400">
                  {{ formatDate(statusDate(learn)) }}
                </span>
              </div>

              <div class="flex items-center justify-center gap-1">
                <span
                  class="inline-flex min-w-10 items-center justify-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums"
                  :class="preGradeOf(learn) === null
                    ? 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
                    : 'text-white'"
                  :style="preGradeOf(learn) === null ? undefined : { backgroundColor: gradeMarkColor(normalizeGradeToRuScale(preGradeOf(learn)!)) }"
                >
                  {{ preGradeOf(learn) === null ? '—' : normalizeGradeToRuScale(preGradeOf(learn)!).toFixed(1) }}
                </span>
                <span class="text-[10px] text-slate-400">/</span>
                <span
                  class="inline-flex min-w-10 items-center justify-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums"
                  :class="gradeOf(learn) === null
                    ? 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
                    : 'text-white'"
                  :style="gradeOf(learn) === null ? undefined : { backgroundColor: gradeMarkColor(normalizeGradeToRuScale(gradeOf(learn)!)) }"
                >
                  {{ gradeOf(learn) === null ? '—' : normalizeGradeToRuScale(gradeOf(learn)!).toFixed(1) }}
                </span>
              </div>
              <span class="text-[10px] uppercase tracking-wide text-slate-400">
                предв. / итог
              </span>
            </div>

            <!-- Индикатор перехода -->
            <div class="flex shrink-0 items-center rounded-lg bg-[var(--ui-bg,#ffffff)] px-1.5">
              <UIcon
                name="i-lucide-chevron-right"
                class="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 dark:text-slate-600 dark:group-hover:text-slate-300"
              />
            </div>
          </li>
        </ul>

        <!-- === Пагинация === -->
        <div class="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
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
            Страница {{ meta?.current_page || 1 }}<template v-if="meta?.last_page"> / {{ meta.last_page }}</template>
          </span>

          <UButton
            icon="i-lucide-chevron-right"
            trailing
            color="neutral"
            variant="outline"
            :disabled="!meta?.has_more_pages"
            @click="goToPage(currentPage + 1)"
          >
            Вперёд
          </UButton>
        </div>
      </div>
    </LoadingOverlay>

  </div>
</template>

<style scoped>
.breadcrumbs {
  scrollbar-width: none;
  overflow-y: hidden;
}

.breadcrumbs::-webkit-scrollbar {
  display: none;
}
</style>
