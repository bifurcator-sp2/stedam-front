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
  updated_at?: string | null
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

interface PlaneScheduleStudent {
  id: number
  plane_schedule_id: number
  user_id: number
  scheduler_id?: number
  completion?: number | null
  grade?: number | null
  created_at?: string | null
  updated_at?: string | null
  deleted_at?: string | null
  [key: string]: unknown
}

interface PlaneStudentsResponse {
  data: PlaneScheduleStudent[]
}

interface UsersResponse {
  data?: UserListItem[]
}

const props = defineProps<{
  /** Старый режим: ученики курса (CourseAssignment). */
  courseId?: number
  /** Новый режим: ученики учебного плана (plane_schedules_users). */
  planeScheduleId?: number
  /** Курс, для которого ищем учеников; добавляется к запросу как assign_for_course_id. */
  assignForCourseId?: number | null
}>()

const api = useApi()
const toast = useToast()
const { hasRole } = useAuth()

const isPlaneMode = computed(() => (
  typeof props.planeScheduleId === 'number' && props.planeScheduleId > 0
))

const canInvite = computed(() => isPlaneMode.value && hasRole('teacher'))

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
    || [user.last_name, user.first_name, user.middle_name].filter(Boolean).join(' ')
    || (user.id != null ? `Пользователь #${user.id}` : null)

  return name ? { ...user, name } : user
}

function displayName(user: UserListItem): string {
  return user.full_name
    || [user.last_name, user.first_name, user.middle_name].filter(Boolean).join(' ')
    || `Пользователь #${user.id}`
}

function apiErrorStatus(error: unknown): number | undefined {
  const value = (error && typeof error === 'object' ? error : {}) as {
    status?: number
    data?: { status?: number }
  }
  return value.status ?? value.data?.status
}

function apiErrorMessage(error: unknown, fallback: string): string {
  const value = (error && typeof error === 'object' ? error : {}) as {
    message?: unknown
    data?: { message?: unknown }
  }
  if (typeof value.data?.message === 'string' && value.data.message) return value.data.message
  if (typeof value.message === 'string' && value.message) return value.message
  return fallback
}

// Защита от гонок: обрабатываем только ответ последнего запроса
let requestSeq = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null

// Кэш пользователей для режима расписания: состав плана приходит только с user_id.
const userCache = new Map<number, AssignmentUser>()

async function resolveUser(userId: number): Promise<AssignmentUser | null> {
  const cached = userCache.get(userId)
  if (cached) return cached

  try {
    const res = await api.get<UsersResponse>('/users', {
      params: {
        search: String(userId),
        page: 1,
        per_page: 1
      },
      silent: true
    })
    const user = Array.isArray(res?.data) ? res.data[0] : undefined
    if (user) {
      userCache.set(userId, user)
      return user
    }
  } catch {
    // Имя недоступно — оставим техническую подпись с id ученика.
  }

  return null
}

async function loadPlaneStudents(): Promise<void> {
  const planId = props.planeScheduleId
  if (!planId) {
    assignments.value = []
    return
  }

  const seq = ++requestSeq
  pending.value = true
  error.value = null
  page.value = 1
  hasMore.value = false

  try {
    const res = await api.get<PlaneStudentsResponse>(`/plane-schedules/${planId}/students`, {
      silent: true,
      refresh: true
    })
    const rows = Array.isArray(res?.data) ? res.data : []
    const userIds = Array.from(new Set(
      rows
        .map(row => row.user_id)
        .filter((id): id is number => typeof id === 'number')
    ))
    const resolved = await Promise.all(userIds.map(async id => [id, await resolveUser(id)] as const))
    if (seq !== requestSeq) return

    const usersById = new Map(resolved)
    assignments.value = rows.map(row => ({
      id: row.id,
      student_id: row.user_id,
      user: usersById.get(row.user_id)
        ?? { id: row.user_id, name: `Пользователь #${row.user_id}` },
      completion: typeof row.completion === 'number' ? row.completion : null,
      grade: typeof row.grade === 'number' ? row.grade : null,
      created_at: row.created_at ?? null,
      updated_at: row.updated_at ?? null
    }))
  } catch (e) {
    if (seq !== requestSeq) return
    error.value = e
    assignments.value = []
    if (import.meta.dev) {
      console.warn('[CourseAssigmentsSearch] failed to load plan students', planId, apiErrorStatus(e) ?? e)
    }
  } finally {
    if (seq === requestSeq) pending.value = false
  }
}

async function loadAssignments(reset = true) {
  if (isPlaneMode.value) {
    await loadPlaneStudents()
    return
  }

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
          : undefined
      },
      silent: true,
      // refresh — иначе useApi отдаст закэшированный GET и новый ученик не появится
      refresh: true
    })
    // Бэкенд может вернуть как голый массив, так и пагинированный объект { data: [...], meta }
    const list = Array.isArray(res) ? res : (res?.data ?? [])
    if (seq !== requestSeq) return

    assignments.value = reset ? list : [...assignments.value, ...list]
    hasMore.value = !Array.isArray(res) ? Boolean(res?.meta?.has_more_pages) : false
  } catch (e) {
    if (seq !== requestSeq) return
    error.value = e
    if (reset) assignments.value = []
    if (import.meta.dev) {
      console.warn('[CourseAssigmentsSearch] failed to load assignments', props.courseId, apiErrorStatus(e) ?? e)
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

// В режиме плана фильтруем состав на клиенте: /plane-schedules/{id}/students
// отдаёт весь список без поиска и пагинации.
const visibleAssignments = computed(() => {
  if (!isPlaneMode.value) return assignments.value
  const term = searchInput.value.trim().toLowerCase()
  if (!term) return assignments.value

  const numericId = /^\d+$/.test(term) ? Number(term) : null
  return assignments.value.filter((assignment) => {
    if (numericId !== null && assignment.student_id === numericId) return true

    const user = assignment.user
    if (!user) return false

    const haystack = [
      user.name,
      user.full_name,
      user.email,
      user.first_name,
      user.last_name,
      user.middle_name
    ].filter(Boolean).join(' ').toLowerCase()

    return haystack.includes(term)
  })
})

// Дебаунс ввода: поиск курса стартует от 3 символов (как в UsersSearch)
watch(searchInput, (val) => {
  if (isPlaneMode.value) return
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

// ==================== Добавление учеников в план ====================

const assignOpen = ref(false)
const selectedStudents = ref<UserListItem[]>([])
const assigning = ref(false)

function openAssignModal() {
  selectedStudents.value = []
  assignOpen.value = true
}

function isAlreadyAssigned(user: UserListItem): boolean {
  return assignments.value.some(assignment => assignment.student_id === user.id)
}

const pendingStudents = computed(() => (
  selectedStudents.value.filter(user => !isAlreadyAssigned(user))
))

function addErrorMessage(e: unknown): string {
  const status = apiErrorStatus(e)
  switch (status) {
    case 403:
      return 'Недостаточно прав для добавления ученика'
    case 404:
      return 'Расписание курса или ученик не найдены'
    case 422:
      return apiErrorMessage(e, 'Проверьте выбранного ученика')
    default:
      return apiErrorMessage(e, 'Не удалось добавить ученика')
  }
}

async function submitAssign(close: () => void) {
  const planId = props.planeScheduleId
  if (!planId || assigning.value) return

  const targets = pendingStudents.value
  if (!targets.length) return

  assigning.value = true
  let added = 0
  const failures: string[] = []

  try {
    for (const user of targets) {
      try {
        await api.post<PlaneScheduleStudent>(
          `/plane-schedules/${planId}/students`,
          { user_id: user.id },
          { silent: true }
        )
        userCache.set(user.id, user)
        added += 1
      } catch (e) {
        failures.push(`${displayName(user)}: ${addErrorMessage(e)}`)
      }
    }

    if (added > 0) {
      toast.add({
        title: added === 1 ? 'Ученик добавлен' : `Добавлено учеников: ${added}`,
        color: failures.length ? 'warning' : 'success',
        icon: failures.length ? 'i-lucide-triangle-alert' : 'i-lucide-check'
      })
      await loadAssignments(true)
    }

    if (failures.length > 0) {
      toast.add({
        title: 'Не все ученики добавлены',
        description: failures[0],
        color: 'error',
        icon: 'i-lucide-circle-x'
      })
    }
  } finally {
    assigning.value = false
    close()
  }
}

// ==================== Приглашение ученика (TeacherInviteStudent) ====================

interface InviteUserRef {
  id: number
  name?: string | null
  [key: string]: unknown
}

interface InviteFormField {
  type?: string
  value?: unknown
}

interface InviteConsentForm {
  title?: InviteFormField
  text?: InviteFormField
  approve?: InviteFormField
  user?: InviteUserRef
}

interface InviteFormErrorResponse {
  error?: string
  message?: string
  user?: InviteUserRef
}

const inviteOpen = ref(false)
const inviteUser = ref<UserListItem | null>(null)
const inviteForm = ref<InviteConsentForm | null>(null)
const inviteFormError = ref<{ text: string, user?: InviteUserRef } | null>(null)
const inviteFormLoading = ref(false)
const inviting = ref(false)
let inviteSeq = 0

const inviteFormTitle = computed(() => String(inviteForm.value?.title?.value ?? 'Приглашение ученика'))
const inviteFormText = computed(() => String(inviteForm.value?.text?.value ?? ''))

function openInviteModal() {
  inviteUser.value = null
  inviteForm.value = null
  inviteFormError.value = null
  inviteOpen.value = true
}

async function loadInviteForm(user: UserListItem): Promise<void> {
  const seq = ++inviteSeq
  inviteFormLoading.value = true
  inviteForm.value = null
  inviteFormError.value = null

  try {
    const data = await api.get<InviteConsentForm & InviteFormErrorResponse>('/request-action/form', {
      params: {
        action: 'TeacherInviteStudent',
        student_id: user.id
      },
      silent: true,
      refresh: true
    })

    if (seq !== inviteSeq) return

    const errorText = data?.error || data?.message
    if (typeof errorText === 'string' && errorText) {
      inviteFormError.value = { text: errorText, user: data.user }
      return
    }

    inviteForm.value = data
  } catch (error: unknown) {
    if (seq !== inviteSeq) return
    const err = (error && typeof error === 'object' ? error : {}) as {
      data?: InviteFormErrorResponse
    }
    inviteFormError.value = {
      text: err.data?.error || err.data?.message || 'Не удалось получить форму приглашения',
      user: err.data?.user
    }
  } finally {
    if (seq === inviteSeq) inviteFormLoading.value = false
  }
}

watch(inviteUser, (user) => {
  if (!inviteOpen.value || !user) {
    inviteSeq += 1
    inviteForm.value = null
    inviteFormError.value = null
    inviteFormLoading.value = false
    return
  }
  void loadInviteForm(user)
})

watch(inviteOpen, (open) => {
  if (open) return
  inviteSeq += 1
  inviteForm.value = null
  inviteFormError.value = null
  inviteFormLoading.value = false
})

async function submitInvite(close: () => void) {
  const user = inviteUser.value
  if (!user || inviting.value || !inviteForm.value) return

  inviting.value = true
  try {
    await api.post('/request-action/request', {
      action: 'TeacherInviteStudent',
      student_id: user.id,
      approve: true
    })

    toast.add({
      title: 'Приглашение отправлено',
      description: displayName(user),
      color: 'success',
      icon: 'i-lucide-send'
    })
    close()
    inviteUser.value = null
  } catch {
    // Ошибка уже показана тостом внутри useApi.
  } finally {
    inviting.value = false
  }
}

// ==================== Снятие записи ====================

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
    if (isPlaneMode.value) {
      if (!props.planeScheduleId) return
      // {studentId} — id ученика, а не id назначения.
      await api.delete(
        `/plane-schedules/${props.planeScheduleId}/students/${target.student_id}`,
        { silent: true }
      )
    } else {
      // {studentId} — id ученика, а не id назначения.
      await api.delete(
        `/courses/${props.courseId}/assignments/${target.student_id}`,
        { silent: true }
      )
    }

    assignments.value = assignments.value.filter(a => a.id !== target.id)

    toast.add({
      title: isPlaneMode.value ? 'Ученик снят с курса' : 'Назначение снято',
      description: target.user?.full_name || target.user?.name || `Ученик #${target.student_id}`,
      color: 'success',
      icon: 'i-lucide-check'
    })
  } catch (e) {
    const status = apiErrorStatus(e)
    toast.add({
      title: isPlaneMode.value ? 'Не удалось снять ученика' : 'Не удалось снять назначение',
      description: status === 403
        ? 'Недостаточно прав для снятия назначения'
        : status === 404
          ? 'Курс или назначение не найдены'
          : apiErrorMessage(e, 'Повторите попытку'),
      color: 'error',
      icon: 'i-lucide-circle-x'
    })
  } finally {
    unassigning.value = false
    close()
  }
}

watch(
  () => [props.courseId, props.planeScheduleId] as const,
  () => {
    searchInput.value = ''
    error.value = null
    assignments.value = []
    void loadAssignments(true)
  },
  { immediate: true }
)

defineExpose({
  refresh: () => loadAssignments(true)
})
</script>

<template>
  <div
    ref="rootEl"
    class="flex flex-col gap-2"
  >
    <!-- Заголовок / поиск -->
    <div
      v-if="!searchOpen"
      class="flex items-center justify-between gap-2"
    >
      <button
        type="button"
        class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400"
        aria-label="Найти ученика"
        @click="openSearch"
      >
        <UIcon
          name="i-lucide-users"
          class="w-3.5 h-3.5"
        />
        {{ isPlaneMode ? 'Учащиеся курса' : 'Назначенные ученики' }}
        <UIcon
          name="i-lucide-search"
          class="w-3.5 h-3.5"
        />
      </button>
      <div class="flex items-center gap-1.5">
        <span
          v-if="!pending && !error"
          class="text-xs text-slate-400"
        >
          {{ assignments.length }}
        </span>
        <UButton
          v-if="isPlaneMode"
          icon="i-lucide-user-plus"
          size="xs"
          color="primary"
          variant="soft"
          label="Добавить"
          aria-label="Добавить учеников"
          @click="openAssignModal"
        />
        <UButton
          v-if="canInvite"
          icon="i-lucide-send"
          size="xs"
          color="neutral"
          variant="soft"
          label="Пригласить"
          aria-label="Пригласить ученика"
          @click="openInviteModal"
        />
      </div>
    </div>

    <div
      v-else
      class="relative"
    >
      <UIcon
        name="i-lucide-search"
        class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
      />
      <input
        ref="searchInputEl"
        v-model="searchInput"
        type="text"
        inputmode="search"
        :placeholder="isPlaneMode ? 'Имя, фамилия или ID' : 'Имя, фамилия, e-mail или ID'"
        class="w-full border-0 border-b border-slate-200 bg-transparent py-1 pl-7 pr-7 text-xs leading-4 text-slate-800 outline-none transition focus:border-b-[var(--ui-primary,#3b82f6)] dark:border-slate-800 dark:text-slate-100"
      >
      <button
        v-if="searchInput"
        type="button"
        class="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
        aria-label="Очистить"
        @click="clearSearch"
      >
        <UIcon
          name="i-lucide-x"
          class="size-3.5"
        />
      </button>
    </div>

    <div class="relative">
      <p
        v-if="error"
        class="py-3 text-center text-xs text-[var(--ui-color-error,#dc2626)]"
      >
        {{ isPlaneMode ? 'Не удалось загрузить учеников' : 'Не удалось загрузить назначения' }}
      </p>

      <p
        v-else-if="pending && assignments.length === 0"
        class="py-3 text-center text-xs text-slate-400"
      >
        Загрузка…
      </p>

      <p
        v-else-if="visibleAssignments.length === 0"
        class="py-3 text-center text-xs text-slate-400"
      >
        {{ searchInput.trim()
          ? 'Ученики не найдены'
          : (isPlaneMode ? 'Учеников нет' : 'Назначений нет') }}
      </p>

      <ul
        v-else
        class="flex flex-col gap-1 text-xs"
        :class="{ 'opacity-60': pending }"
      >
        <li
          v-for="assignment in visibleAssignments"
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
        <li
          v-if="hasMore"
          class="pt-1"
        >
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
      :title="isPlaneMode ? 'Снять ученика с курса?' : 'Снять назначение?'"
      :description="unassignTarget?.user?.full_name || unassignTarget?.user?.name || (unassignTarget ? `Ученик #${unassignTarget.student_id}` : undefined)"
    >
      <template #body>
        <p class="text-sm text-slate-600 dark:text-slate-300">
          {{ isPlaneMode
            ? 'Ученик будет снят с расписания курса. Начатые и сданные прохождения останутся.'
            : 'Начатые и сданные прохождения останутся. Снимается только назначение курса.' }}
        </p>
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
            color="error"
            label="Снять"
            :loading="unassigning"
            @click="confirmUnassign(close)"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-if="isPlaneMode"
      v-model:open="inviteOpen"
      title="Пригласить ученика"
      description="Найдите ученика и отправьте ему приглашение стать вашим учеником"
    >
      <template #body>
        <CabinetUsersSearch
          v-model="inviteUser"
          :roles="['student']"
          placeholder="Имя, фамилия, e-mail или ID ученика"
        />

        <div
          v-if="inviteUser"
          class="mt-4"
        >
          <div
            v-if="inviteFormLoading"
            class="flex items-center gap-2 py-4 text-sm text-[var(--ui-text-muted,#6b7280)]"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="size-4 animate-spin"
            />
            Загрузка формы…
          </div>

          <div
            v-else-if="inviteFormError"
            class="flex items-start gap-2 rounded-xl border border-[var(--ui-color-error,#dc2626)]/30 bg-[var(--ui-color-error,#dc2626)]/5 p-4 text-sm leading-relaxed text-[var(--ui-color-error,#dc2626)]"
          >
            <UIcon
              name="i-lucide-triangle-alert"
              class="mt-0.5 size-4 shrink-0"
            />
            <span>
              <CabinetUserInfoLink
                :text="inviteFormError.text"
                :user="inviteFormError.user"
              />
            </span>
          </div>

          <div
            v-else-if="inviteForm"
            class="rounded-xl border border-default p-4"
          >
            <h3 class="text-base font-semibold text-highlighted">
              {{ inviteFormTitle }}
            </h3>
            <p
              v-if="inviteFormText"
              class="mt-2 text-sm leading-relaxed text-default"
            >
              <CabinetUserInfoLink
                :text="inviteFormText"
                :user="inviteForm.user"
              />
            </p>
          </div>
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
            label="Пригласить"
            :disabled="!inviteUser || !inviteForm"
            :loading="inviting"
            @click="submitInvite(close)"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-if="isPlaneMode"
      v-model:open="assignOpen"
      title="Добавить учеников"
      :description="pendingStudents.length ? `К добавлению: ${pendingStudents.length}` : undefined"
    >
      <template #body>
        <CabinetUsersSearch
          mode="select-multiple"
          relation="studentsOfTeacher"
          auto-load
          @users-selected="selectedStudents = $event"
        />

        <p
          v-if="selectedStudents.length > 0 && pendingStudents.length < selectedStudents.length"
          class="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
        >
          Уже в расписании и будут пропущены: {{ selectedStudents.length - pendingStudents.length }}
        </p>
      </template>

      <template #footer="{ close }">
        <div class="flex w-full items-center justify-end gap-2">
          <span
            v-if="pendingStudents.length"
            class="mr-auto text-xs text-slate-400"
          >
            К добавлению: {{ pendingStudents.length }}
          </span>
          <UButton
            color="neutral"
            variant="ghost"
            label="Отмена"
            @click="close"
          />
          <UButton
            label="Добавить"
            :disabled="!pendingStudents.length"
            :loading="assigning"
            @click="submitAssign(close)"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<style scoped>

</style>
