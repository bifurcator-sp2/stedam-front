<!-- app/components/Education/StudentCoursesSearch.vue -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { CoursePlanItem, CoursePlansPage } from '~/types/course'

interface TaxonomyNode {
  id: number
  parent_id: number | null
  title: string | null
  description: string | null
  children: TaxonomyNode[]
}

const props = withDefaults(defineProps<{
  selectedTaxonomyId?: number | null
  taxonomyData?: TaxonomyNode[]
  autoRefresh?: boolean
}>(), {
  autoRefresh: false
})

const api = useApi()
const route = useRoute()
const router = useRouter()

// Единственное событие компонента: нажатие на курс.
// Наружу отдаётся весь объект экземпляра курса из текущего списка.
const emit = defineEmits<{
  (e: 'course-pressed', course: CoursePlanItem): void
}>()

// Каталог экземпляров опубликованных курсов из планов расписаний
// публичных group.teacher-доменов (CoursePlanItem, см. course-api-spec §2.1.1).
// Внимание: в URL именно дефис — courses/student-courses (не student_courses).
const STUDENT_COURSES_ENDPOINT = 'courses/student-courses'

const currentTaxId = computed<number | undefined>(() => {
  if (props.selectedTaxonomyId != null) return props.selectedTaxonomyId

  const raw = route.query.tax
  const v = Array.isArray(raw) ? raw[0] : raw
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
})

const currentSearch = computed(() => {
  const raw = route.query.search
  const v = Array.isArray(raw) ? raw[0] : raw
  return (v ?? '') as string
})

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
  }
})

// ==================== Данные Таксономии ====================

const internalTaxonomyData = ref<TaxonomyNode[] | null>(null)

async function loadTaxonomy() {
  const res = await api.get<{ data: TaxonomyNode[] }>('/taxonomies/tree', { silent: true })
  internalTaxonomyData.value = res.data
}

onMounted(() => {
  if (!props.taxonomyData) loadTaxonomy()
  if (props.autoRefresh) refresh()
})

const resolvedTaxonomy = computed<TaxonomyNode[]>(() => {
  return props.taxonomyData ?? internalTaxonomyData.value ?? []
})

// ==================== Вычисление хлебных крошек ====================

function findPath(nodes: TaxonomyNode[], targetId: number): TaxonomyNode[] | null {
  for (const node of nodes) {
    if (node.id === targetId) return [node]
    if (node.children) {
      const path = findPath(node.children, targetId)
      if (path) return [node, ...path]
    }
  }
  return null
}

const currentPath = computed(() => {
  if (!currentTaxId.value || !resolvedTaxonomy.value.length) return []
  return findPath(resolvedTaxonomy.value, currentTaxId.value) || []
})

const breadcrumbsText = computed(() => {
  return currentPath.value.map(node => node.title).filter(Boolean).join(' / ')
})

// ==================== Поиск (Debounce с защитой от дублей) ====================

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
        query: { ...route.query, search: val || undefined, page: undefined }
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
      query: { ...route.query, search: undefined, page: undefined }
    })
  }
}

// ==================== Загрузка Курсов Ученика ====================

const data = ref<CoursePlansPage | null>(null)
const pending = ref(false)
const error = ref<unknown>(null)

// Защита от гонки: обрабатываем только ответ последнего запроса
let requestSeq = 0

async function loadCourses(opts: { refresh?: boolean } = {}) {
  const seq = ++requestSeq
  pending.value = true
  error.value = null

  try {
    const res = await api.get<CoursePlansPage>(STUDENT_COURSES_ENDPOINT, {
      params: {
        page: currentPage.value,
        per_page: PER_PAGE,
        tax_id: currentTaxId.value,
        search: currentSearch.value || undefined
      },
      refresh: opts.refresh
    })

    if (seq === requestSeq) data.value = res
  } catch (e) {
    if (seq === requestSeq) error.value = e
  } finally {
    if (seq === requestSeq) pending.value = false
  }
}

watch([currentPage, currentTaxId, currentSearch], () => loadCourses(), { immediate: true })

// Принудительное обновление списка (игнорируя кэш useApi)
function refresh() {
  return loadCourses({ refresh: true })
}

defineExpose({ refresh })

const courses = computed<CoursePlanItem[]>(() => data.value?.data ?? [])
const meta = computed(() => data.value?.meta ?? null)

// ==================== Нажатие на курс ====================

// Отдаём наружу единственное событие course-pressed
// с полным объектом экземпляра курса из текущего списка.
function onCoursePress(course: CoursePlanItem) {
  emit('course-pressed', course)
}

// Клик по разделу в хлебных крошках карточки: фильтруем список по разделу.
// Отдельного события нет — раздел живёт в query-параметре tax.
function onOpenTaxonomy(id: number) {
  router.push({ query: { ...route.query, tax: String(id), page: undefined } })
}

function goToPage(page: number) {
  if (page < 1) return
  currentPage.value = page
}

// ==================== Запись на экземпляр плана ====================

interface RequestActionFormField {
  type?: string
  value?: unknown
}

interface RequestActionUserRef {
  id?: number | string
  name?: unknown
  [key: string]: unknown
}

interface RequestActionForm {
  title?: RequestActionFormField
  text?: RequestActionFormField
  approve?: RequestActionFormField
  user?: RequestActionUserRef
}

interface RequestActionErrorResponse {
  error?: string
  message?: string
  code?: string
  user?: RequestActionUserRef
}

const toast = useToast()

const enrollOpen = ref(false)
const enrollPlan = ref<CoursePlanItem | null>(null)
const enrollForm = ref<RequestActionForm | null>(null)
const enrollFormError = ref<{ text: string, user?: RequestActionUserRef } | null>(null)
const enrollFormLoading = ref(false)
const enrolling = ref(false)
let enrollSeq = 0

// Планы, по которым заявка уже отправлена (или уже существует активная),
// чтобы не предлагать повторную отправку.
const requestedPlanIds = ref<Set<number>>(new Set())

function isRequested(plan: CoursePlanItem): boolean {
  const id = plan.plane_schedule_id
  return Boolean(plan.has_pending_request || (id != null && requestedPlanIds.value.has(id)))
}

function markRequested(planeScheduleId: number) {
  const next = new Set(requestedPlanIds.value)
  next.add(planeScheduleId)
  requestedPlanIds.value = next

  // Сразу отражаем признак в текущем элементе списка (как его отдаёт API).
  const item = data.value?.data?.find(p => p.plane_schedule_id === planeScheduleId)
  if (item) item.has_pending_request = true
}

function errorStatus(error: unknown): number | undefined {
  const err = (error && typeof error === 'object' ? error : {}) as {
    status?: number
    response?: { status?: number }
  }
  return err.status ?? err.response?.status
}

const enrollFormTitle = computed(() => String(enrollForm.value?.title?.value ?? 'Запись на курс'))
const enrollFormText = computed(() => String(enrollForm.value?.text?.value ?? ''))

function openEnrollRequest(plan: CoursePlanItem) {
  // Платформенный курс без плана добавляется в личное расписание
  // (self-enroll), а не заявкой на экземпляр публичного плана.
  if (plan.plane_schedule_id == null) return
  if (plan.is_enrolled || plan.has_pending_request || isRequested(plan)) return
  enrollPlan.value = plan
  enrollForm.value = null
  enrollFormError.value = null
  enrollOpen.value = true
  void loadEnrollForm(plan)
}

async function loadEnrollForm(plan: CoursePlanItem): Promise<void> {
  const planeScheduleId = plan.plane_schedule_id
  if (planeScheduleId == null) return

  const seq = ++enrollSeq
  enrollFormLoading.value = true
  enrollForm.value = null
  enrollFormError.value = null

  try {
    const data = await api.get<RequestActionForm & RequestActionErrorResponse>('/request-action/form', {
      params: {
        action: 'StudentToPlaneSchedule',
        plane_schedule_id: planeScheduleId
      },
      silent: true,
      refresh: true
    })

    if (seq !== enrollSeq) return

    const errorText = data?.error || data?.message
    if (typeof errorText === 'string' && errorText) {
      if (data.code === 'REQUESTED_ACTION_ALREADY_EXISTS') {
        markRequested(planeScheduleId)
      }
      enrollFormError.value = { text: errorText, user: data.user }
      return
    }

    enrollForm.value = data
  } catch (error: unknown) {
    if (seq !== enrollSeq) return

    const status = errorStatus(error)
    const err = (error && typeof error === 'object' ? error : {}) as {
      data?: RequestActionErrorResponse
    }
    const data = err.data ?? {}

    if (status === 409) markRequested(planeScheduleId)

    enrollFormError.value = {
      text: status === 409
        ? (data.message || 'Заявка уже отправлена и ожидает подтверждения преподавателя')
        : getApiErrorMessage(error, 'Не удалось получить форму записи'),
      user: data.user
    }
  } finally {
    if (seq === enrollSeq) enrollFormLoading.value = false
  }
}

watch(enrollOpen, (open) => {
  if (open) return
  enrollSeq += 1
  enrollForm.value = null
  enrollFormError.value = null
  enrollFormLoading.value = false
  enrollPlan.value = null
})

async function submitEnroll(close: () => void) {
  const plan = enrollPlan.value
  const planeScheduleId = plan?.plane_schedule_id
  if (!plan || planeScheduleId == null || enrolling.value || !enrollForm.value) return

  enrolling.value = true
  try {
    await api.post('/request-action/request', {
      action: 'StudentToPlaneSchedule',
      plane_schedule_id: planeScheduleId,
      approve: true
    })

    markRequested(planeScheduleId)

    toast.add({
      title: 'Заявка отправлена',
      description: plan.title || 'Запись на курс',
      color: 'success',
      icon: 'i-lucide-send'
    })
    close()
  } catch (error: unknown) {
    if (errorStatus(error) === 409) markRequested(planeScheduleId)
    // Остальные ошибки уже показаны тостом внутри useApi.
  } finally {
    enrolling.value = false
  }
}

// ==================== Добавление платформенного курса в личное расписание ====================

const selfEnrollOpen = ref(false)
const selfEnrollPlan = ref<CoursePlanItem | null>(null)
// Курсы, добавленные в личное расписание в текущей сессии: статус
// показываем сразу, не дожидаясь обновления списка.
const scheduledCourseIds = ref<Set<number>>(new Set())

function openSelfEnroll(plan: CoursePlanItem) {
  if (!plan.platform || plan.plane_schedule_id != null) return
  selfEnrollPlan.value = plan
  selfEnrollOpen.value = true
}

function onSelfEnrolled(plan: CoursePlanItem) {
  const next = new Set(scheduledCourseIds.value)
  next.add(plan.course_id)
  scheduledCourseIds.value = next
  void refresh()
}

watch(selfEnrollOpen, (open) => {
  if (!open) selfEnrollPlan.value = null
})
</script>

<template>
  <div class="flex flex-col gap-5 p-6 max-w-3xl mx-auto w-full">
    <!-- === Хлебные крошки над поиском === -->
    <div
      v-if="breadcrumbsText"
      class="mb-1 max-w-full"
    >
      <div class="inline-flex items-start gap-1.5 px-3 py-1.5 rounded-md bg-slate-100 dark:bg-slate-800 text-sm font-medium text-slate-600 dark:text-slate-300 max-w-full">
        <UIcon
          name="i-lucide-folder-tree"
          class="w-4 h-4 shrink-0 text-slate-400 mt-[2px]"
        />

        <span class="break-all min-w-0 leading-snug">{{ breadcrumbsText }}</span>

        <button
          type="button"
          class="ml-1 mt-[2px] p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
          title="Сбросить фильтр по разделу"
          @click="router.push({ query: { ...route.query, tax: undefined, page: undefined } })"
        >
          <UIcon
            name="i-lucide-x"
            class="w-3.5 h-3.5"
          />
        </button>
      </div>
    </div>

    <!-- === Поиск === -->
    <div class="relative mb-2">
      <UIcon
        name="i-lucide-search"
        class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
      />
      <input
        v-model="searchInput"
        type="text"
        placeholder="Поиск по курсам (от 3-х букв)..."
        class="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:ring-indigo-900"
      >

      <button
        v-if="searchInput.length > 0"
        type="button"
        class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors focus:outline-none"
        title="Очистить поиск"
        @click="clearSearch"
      >
        <UIcon
          name="i-lucide-x"
          class="h-4 w-4"
        />
      </button>
    </div>

    <!-- === Контент с оверлеем === -->
    <LoadingOverlay :loading="pending">
      <div
        v-if="error"
        class="py-8 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]"
      >
        Не удалось загрузить курсы
      </div>
      <div
        v-else-if="!pending && courses.length === 0"
        class="py-8 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]"
      >
        Курсов пока нет
      </div>

      <div
        v-else
        class="flex flex-col gap-5"
      >
        <ul class="flex flex-col gap-2">
          <li
            v-for="c in courses"
            :key="c.plane_schedule_id ?? `course-${c.course_id}`"
          >
            <EducationCoursePlanElement
              :plan="c"
              :request-pending="isRequested(c)"
              :scheduled="scheduledCourseIds.has(c.course_id)"
              @open="onCoursePress"
              @enroll="openEnrollRequest"
              @self-enroll="openSelfEnroll"
              @open-taxonomy="onOpenTaxonomy"
            />
          </li>
        </ul>

        <!-- === Простая пагинация === -->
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

    <!-- === Подтверждение записи на экземпляр плана (StudentToPlaneSchedule) === -->
    <UModal
      v-model:open="enrollOpen"
      :title="enrollFormTitle"
      :description="enrollPlan
        ? `${enrollPlan.title || 'Курс'} · ${enrollPlan.teacher?.full_name || 'Преподаватель'}`
        : undefined"
    >
      <template #body>
        <div
          v-if="enrollFormLoading"
          class="flex items-center gap-2 py-4 text-sm text-[var(--ui-text-muted,#6b7280)]"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-4 animate-spin"
          />
          Загрузка формы…
        </div>

        <div
          v-else-if="enrollFormError"
          class="flex items-start gap-2 rounded-xl border border-[var(--ui-color-error,#dc2626)]/30 bg-[var(--ui-color-error,#dc2626)]/5 p-4 text-sm leading-relaxed text-[var(--ui-color-error,#dc2626)]"
        >
          <UIcon
            name="i-lucide-triangle-alert"
            class="mt-0.5 size-4 shrink-0"
          />
          <span>
            <CabinetUserInfoLink
              :text="enrollFormError.text"
              :user="enrollFormError.user"
            />
          </span>
        </div>

        <div
          v-else-if="enrollForm"
          class="rounded-xl border border-default p-4"
        >
          <p
            v-if="enrollFormText"
            class="text-sm leading-relaxed text-default"
          >
            <CabinetUserInfoLink
              :text="enrollFormText"
              :user="enrollForm.user"
            />
          </p>
          <p
            v-if="enrollPlan"
            class="mt-2 text-xs text-[var(--ui-text-muted,#6b7280)]"
          >
            {{ enrollPlan.title || 'Курс' }}
            <template v-if="enrollPlan.date_from">
              · начало {{ new Date(enrollPlan.date_from).toLocaleDateString('ru-RU') }}
            </template>
          </p>
        </div>
      </template>

      <template #footer="{ close }">
        <div class="flex w-full items-center justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Отмена"
            @click="close"
          />
          <UButton
            label="Записаться"
            :disabled="!enrollForm || !!enrollFormError"
            :loading="enrolling"
            @click="submitEnroll(close)"
          />
        </div>
      </template>
    </UModal>

    <!-- === Добавление платформенного курса в личное расписание === -->
    <EducationCourseSelfEnrollModal
      v-model:open="selfEnrollOpen"
      :plan="selfEnrollPlan"
      @created="onSelfEnrolled"
    />
  </div>
</template>
