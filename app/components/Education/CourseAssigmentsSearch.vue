<!-- app/components/Education/CourseAssigmentsSearch.vue -->
<script setup lang="ts">
import type { UserListItem } from '~/components/Cabinet/UsersSearch.vue'

type AssignmentUser = Pick<UserListItem, 'id'> & Partial<UserListItem> & {
  name?: string | null
  email?: string | null
}

interface CourseAssignment {
  id: number
  course_id?: number
  student_id: number
  /** Текст с плейсхолдером `$user` (по умолчанию «$user»). */
  label?: string | null
  /** Связанный ученик (вложен бэкендом). */
  user?: AssignmentUser | null
  assigned_by?: number | null
  completion?: number | null
  grade?: number | null
  created_at?: string | null
  [key: string]: unknown
}

interface AssignmentsResponse {
  data: CourseAssignment[]
  meta?: {
    current_page: number
    per_page: number
    has_more_pages: boolean
    from: number | null
    to: number | null
  }
}

const props = defineProps<{
  courseId: number
  /** Курс, для которого ищем учеников; добавляется к запросу как assign_for_course_id. */
  assignForCourseId?: number | null
}>()

const api = useApi()
const toast = useToast()

const assignments = ref<CourseAssignment[]>([])
const pending = ref(false)
const error = ref<unknown>(null)

const searchInput = ref('')
const page = ref(1)
const hasMore = ref(false)

// Поиск скрыт по умолчанию: открывается кликом по иконке рядом с заголовком.
const searchOpen = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const searchInputEl = ref<HTMLInputElement | null>(null)

function openSearch() {
  searchOpen.value = true
  nextTick(() => searchInputEl.value?.focus())
}

function closeSearch() {
  if (searchInput.value) {
    searchInput.value = ''
  }
  searchOpen.value = false
}

function onOutsideClick(event: MouseEvent) {
  if (!searchOpen.value) return
  const el = rootEl.value
  if (el && event.target instanceof Node && el.contains(event.target)) return
  closeSearch()
}

// Бэкенд отдаёт first_name/last_name/middle_name/full_name, а UserInfoLink
// ждёт user.name — собираем имя вручную, иначе вместо ученика отрисуется «$user».
function displayUser(assignment: CourseAssignment) {
  const user = assignment.user
  if (!user) return null

  const name = user.name
    || user.full_name
    || [user.first_name, user.last_name].filter(Boolean).join(' ')
    || (user.id != null ? `Пользователь #${user.id}` : null)

  return name ? { ...user, name } : user
}

// Защита от гонок: обрабатываем только ответ последнего запроса
let requestSeq = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null

async function loadAssignments(reset = true) {
  if (!props.courseId) {
    assignments.value = []
    return
  }

  if (reset) {
    page.value = 1
    hasMore.value = false
  }

  const seq = ++requestSeq
  pending.value = true
  error.value = null

  try {
    const res = await api.get<AssignmentsResponse | CourseAssignment[]>(`/courses/${props.courseId}/assignments`, {
      params: {
        search: searchInput.value.trim() || undefined,
        page: page.value,
        per_page: 20,
        assign_for_course_id: props.assignForCourseId && props.assignForCourseId > 0
          ? props.assignForCourseId
          : undefined,
      },
      silent: true,
      // refresh — иначе useApi отдаст закэшированный GET и новый ученик не появится
      refresh: true,
    })
    // Бэкенд может вернуть как голый массив, так и пагинированный объект { data: [...], meta }
    const list = Array.isArray(res) ? res : (res?.data ?? [])
    if (seq !== requestSeq) return

    assignments.value = reset ? list : [...assignments.value, ...list]
    hasMore.value = !Array.isArray(res) ? Boolean(res?.meta?.has_more_pages) : false
  } catch (e: any) {
    if (seq !== requestSeq) return
    error.value = e
    if (reset) assignments.value = []
    if (import.meta.dev) {
      console.warn('[CourseAssigmentsSearch] failed to load assignments', props.courseId, e?.status ?? e)
    }
  } finally {
    if (seq === requestSeq) pending.value = false
  }
}

function loadMore() {
  if (pending.value || !hasMore.value) return
  page.value += 1
  loadAssignments(false)
}

function clearSearch() {
  closeSearch()
}

// Дебаунс ввода: поиск стартует от 3 символов (как в UsersSearch)
watch(searchInput, (val) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    const term = val.trim()
    if (term.length > 0 && term.length < 3) return
    loadAssignments(true)
  }, 400)
})

onMounted(() => {
  document.addEventListener('mousedown', onOutsideClick)
})

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
  document.removeEventListener('mousedown', onOutsideClick)
})

// ==================== Снятие назначения ====================

const unassignOpen = ref(false)
const unassignTarget = ref<CourseAssignment | null>(null)
const unassigning = ref(false)

function askUnassign(assignment: CourseAssignment) {
  unassignTarget.value = assignment
  unassignOpen.value = true
}

async function confirmUnassign(close: () => void) {
  const target = unassignTarget.value
  if (!target) return

  // Не инкрементим requestSeq, чтобы не отменить параллельную загрузку списка;
  // локально убираем строку после успешного удаления.
  unassigning.value = true
  try {
    // {studentId} — id ученика, а не id назначения.
    await api.delete(
      `/courses/${props.courseId}/assignments/${target.student_id}`,
      { silent: true },
    )

    assignments.value = assignments.value.filter(a => a.id !== target.id)

    toast.add({
      title: 'Назначение снято',
      description: target.user?.full_name || target.user?.name || `Ученик #${target.student_id}`,
      color: 'success',
      icon: 'i-lucide-check',
    })
  } catch (e: any) {
    const status = e?.status ?? e?.data?.status
    toast.add({
      title: 'Не удалось снять назначение',
      description: status === 403
        ? 'Недостаточно прав для снятия назначения'
        : status === 404
          ? 'Курс или назначение не найдены'
          : (e?.data?.message ?? 'Повторите попытку'),
      color: 'error',
      icon: 'i-lucide-circle-x',
    })
  } finally {
    unassigning.value = false
    close()
  }
}

watch(() => props.courseId, () => {
  searchInput.value = ''
  loadAssignments(true)
}, { immediate: true })

defineExpose({
  refresh: () => loadAssignments(true),
})
</script>

<template>
  <div ref="rootEl" class="flex flex-col gap-2">
    <!-- Заголовок / поиск -->
    <div v-if="!searchOpen" class="flex items-center justify-between gap-2">
      <button
        type="button"
        class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400"
        aria-label="Найти ученика"
        @click="openSearch"
      >
        <UIcon name="i-lucide-users" class="w-3.5 h-3.5" />
        Назначенные ученики
        <UIcon name="i-lucide-search" class="w-3.5 h-3.5" />
      </button>
      <span v-if="!pending && !error" class="text-xs text-slate-400">
        {{ assignments.length }}
      </span>
    </div>

    <div v-else class="relative">
      <UIcon
        name="i-lucide-search"
        class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
      />
      <input
        ref="searchInputEl"
        v-model="searchInput"
        type="text"
        inputmode="search"
        placeholder="Имя, фамилия, e-mail или ID"
        class="w-full border-0 border-b border-slate-200 bg-transparent py-1 pl-7 pr-7 text-xs leading-4 text-slate-800 outline-none transition focus:border-b-[var(--ui-primary,#3b82f6)] dark:border-slate-800 dark:text-slate-100"
      >
      <button
        v-if="searchInput"
        type="button"
        class="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
        aria-label="Очистить"
        @click="clearSearch"
      >
        <UIcon name="i-lucide-x" class="size-3.5" />
      </button>
    </div>

    <div class="relative">
      <p v-if="error" class="py-3 text-center text-xs text-[var(--ui-color-error,#dc2626)]">
        Не удалось загрузить назначения
      </p>

      <p v-else-if="pending && assignments.length === 0" class="py-3 text-center text-xs text-slate-400">
        Загрузка…
      </p>

      <p v-else-if="assignments.length === 0" class="py-3 text-center text-xs text-slate-400">
        {{ searchInput.trim() ? 'Ученики не найдены' : 'Назначений нет' }}
      </p>

      <ul v-else class="flex flex-col gap-1 text-xs" :class="{ 'opacity-60': pending }">
        <li
          v-for="assignment in assignments"
          :key="assignment.id"
          class="flex items-center justify-between gap-2"
        >
          <CabinetUserInfoLink
            :text="assignment.label || '$user'"
            :user="displayUser(assignment)"
          />
          <UButton
            icon="i-lucide-x"
            color="neutral"
            variant="link"
            size="xs"
            class="shrink-0 p-0"
            aria-label="Снять назначение"
            :disabled="unassigning"
            @click="askUnassign(assignment)"
          />
        </li>
        <li v-if="hasMore" class="pt-1">
          <UButton
            block
            color="neutral"
            variant="ghost"
            size="xs"
            :loading="pending"
            label="Показать ещё"
            @click="loadMore"
          />
        </li>
      </ul>
    </div>

    <UModal
      v-model:open="unassignOpen"
      title="Снять назначение?"
      :description="unassignTarget?.user?.full_name || unassignTarget?.user?.name || (unassignTarget ? `Ученик #${unassignTarget.student_id}` : undefined)"
    >
      <template #body>
        <p class="text-sm text-slate-600 dark:text-slate-300">
          Начатые и сданные прохождения останутся. Снимается только назначение курса.
        </p>
      </template>

      <template #footer="{ close }">
        <div class="flex w-full items-center justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Отмена" @click="close" />
          <UButton
            color="error"
            label="Снять"
            :loading="unassigning"
            @click="confirmUnassign(close)"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<style scoped>

</style>
