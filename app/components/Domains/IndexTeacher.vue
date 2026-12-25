<script setup lang="ts">
import type {
  LearnDomain,
  PlaneSchedule,
  ScheduleMatrix,
  ScheduleMatrixDay,
  ScheduleMatrixDomain,
  ScheduleMatrixEntry,
  ScheduleMatrixSlot
} from '~/types/domain'
import ConstructPanels from '~/components/Constructor/ConstructPanels.vue'
import SettingsPanel from '~/components/Domains/SettingsPanel.vue'

const api = useApi()
const { user, hasRole } = useAuth()
const route = useRoute()
const router = useRouter()

const personalDomain = ref<LearnDomain | null>(null)
const teacherDomain = ref<LearnDomain | null>(null)
const personalError = ref<string | null>(null)
const teacherError = ref<string | null>(null)
const loading = ref(true)
const queryWarning = ref<string | null>(null)

/** Домен, расписание которого открыто (синхронизируется с ?domain=). */
const selectedDomainId = ref<number | null>(null)
/** План (курс) выбранного домена, чьё расписание показано в средней панели. */
const selectedPlanId = ref<number | null>(null)
const settingsOpen = ref(false)

const domainPlans = ref<PlaneSchedule[]>([])
const plansLoading = ref(false)
const plansError = ref<string | null>(null)

const scheduleDomain = ref<ScheduleMatrixDomain | null>(null)
const scheduleLoading = ref(false)
const scheduleError = ref<string | null>(null)
const scheduleWeekStart = ref('')
const hoveredCalendarRowKey = ref<string | null>(null)

interface ScheduleCalendarCell {
  day: ScheduleMatrixDay
  slot: ScheduleMatrixSlot | null
}

interface ScheduleCalendarRow {
  start: string
  cells: ScheduleCalendarCell[]
}

const courseTitles = reactive<Record<number, string>>({})
const pendingCourseTitles = new Set<number>()

const addPlanOpen = ref(false)
const addPlanDomain = ref<LearnDomain | null>(null)

const slotConflictOpen = ref(false)
const slotConflictContext = ref<{
  date: string
  startLocal: string
  endLocal: string
  text: string
} | null>(null)
const slotConflictDescription = computed(() => {
  const context = slotConflictContext.value
  if (!context) return undefined
  return formatSandboxLocalDate(context.date) + ', ' + context.startLocal + '–' + context.endLocal
})
const slotConflictParagraphs = computed(() => {
  const text = slotConflictContext.value?.text.trim() ?? ''
  if (!text) return []
  return text
    .replace(/([.!?])\s+/g, '$1\n')
    .split('\n')
    .map(part => part.trim())
    .filter(Boolean)
})

let plansSeq = 0
let scheduleSeq = 0

const WEEK_DAYS = 7

/** Личный домен ученика всегда первый, публичный (групповой) домен учителя — второй. */
const domains = computed<LearnDomain[]>(() => {
  const list: LearnDomain[] = []
  if (personalDomain.value) list.push(personalDomain.value)
  if (teacherDomain.value) list.push(teacherDomain.value)
  return list
})

const rowErrors = computed(() => {
  return [personalError.value, teacherError.value]
    .filter((message): message is string => Boolean(message))
})

const selectedDomain = computed<LearnDomain | null>(() => {
  if (selectedDomainId.value === null) return null
  return domains.value.find(domain => domain.id === selectedDomainId.value) ?? null
})

const settingsPanelVisible = computed(() => settingsOpen.value && selectedDomain.value !== null)

const selectedPlan = computed<PlaneSchedule | null>(() => {
  if (selectedPlanId.value === null) return null
  return domainPlans.value.find(plan => plan.id === selectedPlanId.value) ?? null
})

const plansById = computed(() => {
  const map = new Map<number, PlaneSchedule>()
  for (const plan of domainPlans.value) map.set(plan.id, plan)
  return map
})

const mainTitle = computed(() => {
  if (selectedPlan.value) return courseTitle(selectedPlan.value.object_id)
  return selectedDomain.value?.title ?? 'Расписание'
})

const todayLocal = computed(() => {
  if (!selectedDomain.value) return ''
  return todayInTimeZone(selectedDomain.value.timezone)
})

const scheduleWeekLabel = computed(() => {
  if (!scheduleWeekStart.value) return ''
  const end = addDaysToSandboxLocalDate(scheduleWeekStart.value, WEEK_DAYS - 1)
  return formatSandboxLocalDate(scheduleWeekStart.value) + ' — ' + formatSandboxLocalDate(end)
})

const scheduleDays = computed<ScheduleMatrixDay[]>(() => {
  const days = scheduleDomain.value?.days ?? []
  const planId = selectedPlanId.value
  if (planId === null) return days

  return days.map(day => ({
    date: day.date,
    slots: day.slots
      .map(slot => ({
        ...slot,
        entries: slot.entries.filter(entry => entry.plane_schedule_id === planId)
      }))
      .filter(slot => slot.entries.length > 0)
  }))
})

const isPeriodicalDomain = computed(() => {
  return selectedDomain.value?.rules?.periodical?.enabled === true
})

const scheduleCalendarDays = computed<ScheduleMatrixDay[]>(() => {
  if (!scheduleWeekStart.value) return []

  const byDate = new Map(
    (scheduleDomain.value?.days ?? []).map(day => [day.date, day] as const)
  )
  const planId = selectedPlanId.value

  return Array.from({ length: WEEK_DAYS }, (_, index) => {
    const date = addDaysToSandboxLocalDate(scheduleWeekStart.value, index)
    const day = byDate.get(date)
    if (!day) return { date, slots: [] }

    if (planId === null) return day

    return {
      date: day.date,
      slots: day.slots.map(slot => ({
        ...slot,
        entries: slot.entries.filter(entry => entry.plane_schedule_id === planId)
      }))
    }
  })
})

const scheduleCalendarRows = computed<ScheduleCalendarRow[]>(() => {
  const days = scheduleCalendarDays.value
  const times = new Set<string>()

  for (const day of days) {
    for (const slot of day.slots) {
      if (slot.start_local) times.add(slot.start_local)
    }
  }

  return Array.from(times)
    .sort((a, b) => a.localeCompare(b))
    .map(start => ({
      start,
      cells: days.map(day => ({
        day,
        slot: day.slots.find(slot => slot.start_local === start) ?? null
      }))
    }))
})

const hasScheduleEntries = computed(() => {
  return scheduleDays.value.some(day => day.slots.some(slot => slot.entries.length > 0))
})

function courseTitle(courseId: number): string {
  return courseTitles[courseId] ?? ('Курс #' + courseId)
}

function entryTitle(entry: ScheduleMatrixEntry): string {
  const plan = plansById.value.get(entry.plane_schedule_id)
  return courseTitle(plan?.object_id ?? entry.object_id)
}

let slotScrollTimer: ReturnType<typeof setInterval> | null = null
let slotScrollElement: HTMLElement | null = null

function stopSlotAutoScroll(): void {
  if (slotScrollTimer) {
    clearInterval(slotScrollTimer)
    slotScrollTimer = null
  }
  slotScrollElement = null
}

function onSlotContentEnter(event: MouseEvent): void {
  const element = event.currentTarget
  if (!(element instanceof HTMLElement)) return

  const overflow = element.scrollWidth - element.clientWidth
  if (overflow <= 0) return

  stopSlotAutoScroll()
  slotScrollElement = element

  if (element.scrollLeft >= overflow - 1) element.scrollLeft = 0

  slotScrollTimer = setInterval(() => {
    const target = slotScrollElement
    if (!target) return

    const maxScroll = target.scrollWidth - target.clientWidth
    target.scrollLeft = Math.min(target.scrollLeft + 30, maxScroll)
    if (target.scrollLeft >= maxScroll) stopSlotAutoScroll()
  }, 50)
}

function onSlotContentLeave(event: MouseEvent): void {
  const element = event.currentTarget
  stopSlotAutoScroll()
  if (element instanceof HTMLElement) {
    element.scrollTo({ left: 0, behavior: 'smooth' })
  }
}

function slotRowKey(weekKey: string, start: string): string {
  return `${weekKey}:${start}`
}

function openSlotConflict(dayDate: string, slot: ScheduleMatrixSlot): void {
  if (!slot.conflict) return
  slotConflictContext.value = {
    date: dayDate,
    startLocal: slot.start_local,
    endLocal: slot.end_local,
    text: slot.conflict
  }
  slotConflictOpen.value = true
}

function readDomainQuery(): number | null {
  const raw = route.query.domain
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string') return null

  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null

  const id = Number(trimmed)
  return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Собственный group.teacher-домен ищем в списке видимых групповых доменов.
 * Если его ещё нет, а роль teacher есть — идемпотентно создаём/получаем через POST.
 */
async function fetchOwnTeacherDomain(): Promise<LearnDomain | null> {
  let listError: unknown = null
  let found: LearnDomain | null = null

  try {
    let page = 1
    while (page <= 20) {
      const response = await api.get<{
        data?: LearnDomain[]
        meta?: { has_more_pages?: boolean }
      }>('/learn-domains', {
        params: { page, per_page: 100 },
        refresh: true,
        silent: true
      })

      const items = Array.isArray(response?.data) ? response.data : []
      found = items.find(item => (
        item.type === 'group.teacher' && item.user_id === user.value?.id
      )) ?? null

      if (found || !response?.meta?.has_more_pages) break
      page += 1
    }
  } catch (error) {
    listError = error
  }

  if (found) return found

  if (!hasRole('teacher')) {
    if (listError) throw listError
    return null
  }

  return await api.post<LearnDomain>(
    '/learn-domains',
    { type: 'group.teacher' },
    { silent: true }
  )
}

async function loadDomains(): Promise<void> {
  loading.value = true
  personalError.value = null
  teacherError.value = null

  const [personalResult, teacherResult] = await Promise.allSettled([
    api.get<LearnDomain>('/learn-domains/personal', {
      refresh: true,
      silent: true
    }),
    fetchOwnTeacherDomain()
  ])

  if (personalResult.status === 'fulfilled') {
    personalDomain.value = personalResult.value
  } else {
    personalDomain.value = null
    personalError.value = getApiErrorMessage(
      personalResult.reason,
      'Не удалось загрузить личный домен'
    )
  }

  if (teacherResult.status === 'fulfilled') {
    teacherDomain.value = teacherResult.value
  } else {
    teacherDomain.value = null
    teacherError.value = getApiErrorMessage(
      teacherResult.reason,
      'Не удалось загрузить публичный домен учителя'
    )
  }

  loading.value = false
  initializeSelection()
}

function initializeSelection(): void {
  if (
    selectedDomainId.value !== null
    && domains.value.some(domain => domain.id === selectedDomainId.value)
  ) {
    return
  }

  selectedDomainId.value = null
  settingsOpen.value = false
  queryWarning.value = null

  const id = readDomainQuery()
  if (id === null) return

  if (domains.value.some(domain => domain.id === id)) {
    selectedDomainId.value = id
    settingsOpen.value = true
  } else {
    queryWarning.value = 'Домен из ссылки не найден среди доступных.'
  }
}

function syncQuery(domainId: number): void {
  if (readDomainQuery() === domainId) return
  void router.replace({ query: { ...route.query, domain: String(domainId) } })
}

function selectDomain(domain: LearnDomain): void {
  if (selectedDomainId.value !== domain.id) {
    selectedDomainId.value = domain.id
    selectedPlanId.value = null
  }
  settingsOpen.value = true
  queryWarning.value = null
  syncQuery(domain.id)
}

function selectPlan(plan: PlaneSchedule): void {
  selectedPlanId.value = plan.id
}

function closeSettings(): void {
  settingsOpen.value = false
}

async function ensureCourseTitles(courseIds: number[]): Promise<void> {
  const unique = Array.from(new Set(courseIds))
  const missing = unique.filter(id => !(id in courseTitles) && !pendingCourseTitles.has(id))

  await Promise.all(missing.map(async (id) => {
    pendingCourseTitles.add(id)
    try {
      const course = await api.get<{ title?: string }>('/courses/' + id, { silent: true })
      const title = typeof course?.title === 'string' ? course.title.trim() : ''
      if (title) courseTitles[id] = title
    } catch {
      // Название недоступно — в интерфейсе останется «Курс #id».
    } finally {
      pendingCourseTitles.delete(id)
    }
  }))
}

async function loadDomainPlans(domainId: number): Promise<void> {
  const seq = ++plansSeq
  plansLoading.value = true
  plansError.value = null

  try {
    const items: PlaneSchedule[] = []
    let page = 1

    while (page <= 20) {
      const response = await api.get<{
        data?: PlaneSchedule[]
        meta?: { has_more_pages?: boolean }
      }>('/plane-schedules', {
        params: { learn_domain_id: domainId, page, per_page: 100 },
        refresh: true,
        silent: true
      })

      const pageItems = Array.isArray(response?.data) ? response.data : []
      items.push(...pageItems)

      if (!response?.meta?.has_more_pages || pageItems.length === 0) break
      page += 1
    }

    if (seq !== plansSeq) return

    domainPlans.value = items

    if (
      selectedPlanId.value !== null
      && !items.some(plan => plan.id === selectedPlanId.value)
    ) {
      selectedPlanId.value = null
    }

    if (selectedPlanId.value === null && items.length > 0) {
      selectedPlanId.value = items[0]!.id
    }

    await ensureCourseTitles(items.map(plan => plan.object_id))
  } catch (error) {
    if (seq !== plansSeq) return
    domainPlans.value = []
    selectedPlanId.value = null
    plansError.value = getApiErrorMessage(error, 'Не удалось загрузить курсы домена')
  } finally {
    if (seq === plansSeq) plansLoading.value = false
  }
}

async function loadSchedule(): Promise<void> {
  const domain = selectedDomain.value
  if (!domain || !scheduleWeekStart.value) {
    scheduleDomain.value = null
    scheduleError.value = null
    scheduleLoading.value = false
    return
  }

  const seq = ++scheduleSeq
  scheduleLoading.value = true
  scheduleError.value = null
  scheduleDomain.value = null

  const from = scheduleWeekStart.value
  const to = addDaysToSandboxLocalDate(from, WEEK_DAYS - 1)
  const query = new URLSearchParams({
    'domain_ids[]': String(domain.id),
    'date_from': from,
    'date_to': to
  }).toString()

  try {
    const response = await api.get<ScheduleMatrix>('/schedule/matrix?' + query, {
      refresh: true,
      silent: true
    })

    if (seq !== scheduleSeq) return

    const row = response?.domains?.find(item => item.id === domain.id)
      ?? response?.domains?.[0]
      ?? null
    scheduleDomain.value = row
  } catch (error) {
    if (seq !== scheduleSeq) return
    scheduleDomain.value = null
    scheduleError.value = getApiErrorMessage(error, 'Не удалось загрузить расписание домена')
  } finally {
    if (seq === scheduleSeq) scheduleLoading.value = false
  }
}

function retryPlans(): void {
  if (selectedDomainId.value === null) return
  void loadDomainPlans(selectedDomainId.value)
}

function shiftScheduleWeek(days: number): void {
  if (!scheduleWeekStart.value) return
  scheduleWeekStart.value = addDaysToSandboxLocalDate(scheduleWeekStart.value, days)
  void loadSchedule()
}

function goToCurrentWeek(): void {
  if (!selectedDomain.value) return
  scheduleWeekStart.value = sandboxWeekStart(todayInTimeZone(selectedDomain.value.timezone))
  void loadSchedule()
}

function openAddPlan(domain: LearnDomain): void {
  addPlanDomain.value = domain
  addPlanOpen.value = true
}

function openAddPlanForSelected(): void {
  if (selectedDomain.value) openAddPlan(selectedDomain.value)
}

function onPlanCreated(): void {
  if (selectedDomainId.value === null) return
  void loadDomainPlans(selectedDomainId.value)
  void loadSchedule()
}

function replaceDomain(updated: LearnDomain): void {
  if (personalDomain.value?.id === updated.id) {
    personalDomain.value = updated
  }
  if (teacherDomain.value?.id === updated.id) {
    teacherDomain.value = updated
  }
  if (selectedDomainId.value === updated.id) {
    void loadDomainPlans(updated.id)
    void loadSchedule()
  }
}

/**
 * Всплывающие слои (поповеры, селекты, модалки), которые логически принадлежат
 * правой панели, но телепортируются в body.
 */
const PANEL_OVERLAY_SELECTOR = [
  '[data-reka-popper-content-wrapper]',
  '[data-radix-popper-content-wrapper]',
  '[role="dialog"]',
  '[role="listbox"]',
  '[role="menu"]',
  '[role="option"]',
  '[data-reka-collection-item]'
].join(', ')

/** Правая панель ConstructPanels — последний <aside> в корне компонента. */
function isInsideRightPanel(target: Element): boolean {
  return Boolean(target.closest('[data-panel="right"]'))
}

let pointerDownInPanelContext = false

function isPanelContextTarget(target: Element): boolean {
  if (target.closest('[data-domain-row]')) return true
  if (target.closest('[data-panel-resizer]')) return true
  if (target.closest('.cursor-col-resize')) return true
  if (isInsideRightPanel(target)) return true
  if (target.closest(PANEL_OVERLAY_SELECTOR)) return true
  return false
}

function onDocumentPointerDown(event: PointerEvent): void {
  const target = event.target
  pointerDownInPanelContext = target instanceof Element && isPanelContextTarget(target)
}

/** Клик вне правой панели и вне строки домена складывает панель. */
function onDocumentClickCapture(event: MouseEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return
  if (isPanelContextTarget(target)) pointerDownInPanelContext = true
}

function onDocumentClick(event: MouseEvent): void {
  if (!settingsOpen.value) return

  const target = event.target
  if (!(target instanceof Element)) return

  if (pointerDownInPanelContext) return
  if (isPanelContextTarget(target)) return

  closeSettings()
}

let mounted = false

onMounted(() => {
  mounted = true
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('click', onDocumentClickCapture, true)
  document.addEventListener('click', onDocumentClick)
  void loadDomains()
})

onBeforeUnmount(() => {
  stopSlotAutoScroll()
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('click', onDocumentClickCapture, true)
  document.removeEventListener('click', onDocumentClick)
})

watch(
  () => [user.value?.id, hasRole('teacher')] as const,
  () => {
    if (mounted) void loadDomains()
  }
)

watch(
  () => route.query.domain,
  () => {
    const id = readDomainQuery()
    if (id === selectedDomainId.value) return

    queryWarning.value = null
    if (id !== null && domains.value.some(domain => domain.id === id)) {
      selectedDomainId.value = id
      settingsOpen.value = true
      return
    }

    selectedDomainId.value = null
    settingsOpen.value = false
    if (id !== null) queryWarning.value = 'Домен из ссылки не найден среди доступных.'
  }
)

watch(selectedDomainId, (domainId) => {
  plansSeq += 1
  scheduleSeq += 1
  domainPlans.value = []
  plansError.value = null
  plansLoading.value = false
  selectedPlanId.value = null
  scheduleDomain.value = null
  scheduleError.value = null
  scheduleLoading.value = false

  if (domainId === null) {
    scheduleWeekStart.value = ''
    return
  }

  const domain = domains.value.find(item => item.id === domainId)
  if (!domain) return

  scheduleWeekStart.value = sandboxWeekStart(todayInTimeZone(domain.timezone))
  void loadDomainPlans(domainId)
  void loadSchedule()
}, { immediate: true })
</script>

<template>
  <ConstructPanels
    data-domains-panels
    :main-title="mainTitle"
    right-title="Настройки домена"
    :display-left="true"
    :display-right="settingsPanelVisible"
    :mobile-right-drawer="true"
    :display-viewport-selector="false"
    :default-left-width="320"
    :min-left-width="260"
    :max-left-width="520"
    :default-right-width="460"
    :min-right-width="360"
    :max-right-width="900"
    @right-close="closeSettings"
  >
    <template #left>
      <div class="space-y-3 p-3">
        <UButton
          to="/domains/sandbox"
          icon="i-lucide-flask-conical"
          label="Режим песочницы"
          color="warning"
          size="md"
          variant="solid"
          block
        />

        <UAlert
          v-if="queryWarning"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Домен из ссылки не найден"
          :description="queryWarning"
        />

        <UAlert
          v-if="rowErrors.length > 0 && !loading"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Не все домены удалось загрузить"
        >
          <template #description>
            <ul class="list-inside list-disc space-y-0.5">
              <li
                v-for="message in rowErrors"
                :key="message"
              >
                {{ message }}
              </li>
            </ul>
          </template>
          <template #actions>
            <UButton
              color="neutral"
              variant="soft"
              size="xs"
              label="Повторить"
              @click="loadDomains"
            />
          </template>
        </UAlert>

        <div
          v-if="loading"
          class="space-y-2"
        >
          <USkeleton
            v-for="row in 3"
            :key="row"
            class="h-9 w-full rounded-md"
          />
        </div>

        <p
          v-else-if="domains.length === 0 && rowErrors.length === 0"
          class="py-4 text-center text-xs text-muted"
        >
          Домены не найдены
        </p>

        <ul
          v-else
          class="space-y-1"
        >
          <li
            v-for="domain in domains"
            :key="domain.id"
            class="space-y-1"
          >
            <button
              type="button"
              data-domain-row
              class="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-[var(--ui-bg-elevated,#f9fafb)]"
              :class="selectedDomainId === domain.id
                ? 'bg-[var(--ui-bg-elevated,#f9fafb)]'
                : ''"
              @click="selectDomain(domain)"
            >
              <UIcon
                name="i-lucide-chevron-right"
                class="size-4 shrink-0 text-muted transition-transform"
                :class="selectedDomainId === domain.id ? 'rotate-90' : ''"
              />
              <span class="min-w-0 flex-1 truncate text-sm font-medium text-highlighted">
                {{ domain.title }}
              </span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="sm"
              >
                {{ domain.type === 'personal' ? 'Личный' : 'Учитель' }}
              </UBadge>
            </button>

            <div
              v-if="selectedDomainId === domain.id"
              class="ms-3 space-y-1 border-s border-default ps-3 pb-1"
            >
              <div
                v-if="plansLoading"
                class="space-y-1.5 py-1"
              >
                <USkeleton
                  v-for="row in 3"
                  :key="row"
                  class="h-7 w-full rounded-md"
                />
              </div>

              <div
                v-else-if="plansError"
                class="space-y-2 py-1"
              >
                <p class="text-xs text-error">
                  {{ plansError }}
                </p>
                <UButton
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Повторить"
                  @click="retryPlans"
                />
              </div>

              <p
                v-else-if="domainPlans.length === 0"
                class="py-1 text-xs text-muted"
              >
                В расписании нет курсов
              </p>

              <ul
                v-else
                class="space-y-0.5"
              >
                <li
                  v-for="plan in domainPlans"
                  :key="plan.id"
                >
                  <button
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left transition-colors"
                    :class="selectedPlanId === plan.id
                      ? 'bg-primary/10 text-primary'
                      : 'text-default hover:bg-[var(--ui-bg-elevated,#f9fafb)]'"
                    @click="selectPlan(plan)"
                  >
                    <UIcon
                      name="i-lucide-book-open"
                      class="size-3.5 shrink-0"
                    />
                    <span class="min-w-0 flex-1 truncate text-xs font-medium">
                      {{ courseTitle(plan.object_id) }}
                    </span>
                    <span class="shrink-0 text-[11px] text-muted">
                      {{ plan.duration }} ур.
                    </span>
                  </button>
                </li>
              </ul>
            </div>
          </li>
        </ul>
      </div>
    </template>

    <template #main-header-right>
      <UButton
        icon="i-lucide-plus"
        label="Добавить курс"
        color="primary"
        variant="solid"
        size="sm"
        title="Добавить курс в расписание домена"
        :disabled="!selectedDomain"
        @click="openAddPlanForSelected"
      />
    </template>

    <template #main>
      <div class="space-y-4 p-4 sm:p-6">
        <template v-if="selectedDomain">
          <div
            v-if="plansLoading || (scheduleLoading && !scheduleDomain)"
            class="space-y-3"
          >
            <div class="flex items-center gap-2">
              <USkeleton class="h-8 w-24 rounded-md" />
              <USkeleton class="h-5 w-40" />
            </div>
            <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <USkeleton
                v-for="row in 6"
                :key="row"
                class="h-32 rounded-lg"
              />
            </div>
          </div>

          <template v-else>
            <UAlert
              v-if="plansError"
              color="error"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              title="Не удалось загрузить курсы домена"
              :description="plansError"
            >
              <template #actions>
                <UButton
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Повторить"
                  @click="retryPlans"
                />
              </template>
            </UAlert>

            <div
              v-else-if="domainPlans.length === 0"
              class="flex flex-col items-center justify-center gap-3 py-16 text-center text-sm text-muted"
            >
              <UIcon
                name="i-lucide-book-open"
                class="size-10 opacity-30"
              />
              <p>В расписании домена пока нет курсов</p>
              <UButton
                icon="i-lucide-plus"
                label="Добавить курс"
                @click="openAddPlanForSelected"
              />
            </div>

            <template v-else>
              <div class="flex flex-wrap items-center gap-2">
                <div class="flex items-center gap-1">
                  <UButton
                    icon="i-lucide-chevron-left"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    square
                    aria-label="Предыдущая неделя"
                    title="Предыдущая неделя"
                    @click="shiftScheduleWeek(-7)"
                  />
                  <span class="min-w-[150px] text-center text-sm font-medium text-highlighted">
                    {{ scheduleWeekLabel }}
                  </span>
                  <UButton
                    icon="i-lucide-chevron-right"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    square
                    aria-label="Следующая неделя"
                    title="Следующая неделя"
                    @click="shiftScheduleWeek(7)"
                  />
                </div>
                <UButton
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Текущая неделя"
                  @click="goToCurrentWeek"
                />
              </div>

              <UAlert
                v-if="scheduleError"
                color="error"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                title="Не удалось загрузить расписание"
                :description="scheduleError"
              >
                <template #actions>
                  <UButton
                    color="neutral"
                    variant="soft"
                    size="xs"
                    label="Повторить"
                    @click="loadSchedule"
                  />
                </template>
              </UAlert>

              <div
                v-else-if="scheduleLoading && !scheduleDomain"
                class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
              >
                <USkeleton
                  v-for="row in 6"
                  :key="row"
                  class="h-32 rounded-lg"
                />
              </div>

              <template v-else>
                <div
                  v-if="!hasScheduleEntries"
                  class="rounded-lg border border-dashed border-default p-4 text-center text-xs text-muted"
                >
                  На этой неделе занятий нет
                </div>

                <template v-if="isPeriodicalDomain">
                  <div class="overflow-hidden">
                    <div
                      class="grid grid-cols-[64px_repeat(7,minmax(0,1fr))]"
                      @mouseleave="hoveredCalendarRowKey = null"
                    >
                      <div
                        class="border-b border-r border-default px-2 py-2"
                        @mouseover="hoveredCalendarRowKey = null"
                      />
                      <div
                        v-for="(day, dayIndex) in scheduleCalendarDays"
                        :key="day.date"
                        class="border-b border-default px-2 py-2"
                        :class="dayIndex === scheduleCalendarDays.length - 1 ? '' : 'border-r'"
                        @mouseover="hoveredCalendarRowKey = null"
                      >
                        <div class="flex min-w-0 items-baseline gap-1">
                          <span
                            class="shrink-0 text-[10px]"
                            :class="isSandboxWeekend(day.date) ? 'text-error' : 'text-muted'"
                          >
                            {{ sandboxWeekdayLabel(day.date) }}
                          </span>
                          <span
                            class="shrink-0 text-sm font-bold leading-none"
                            :class="isSandboxWeekend(day.date) ? 'text-error' : 'text-highlighted'"
                          >
                            {{ sandboxDateParts(day.date).day }}
                          </span>
                          <span class="truncate text-[10px] text-muted">
                            {{ sandboxDateParts(day.date).rest }}
                          </span>
                        </div>
                      </div>

                      <template
                        v-for="(row, rowIndex) in scheduleCalendarRows"
                        :key="row.start"
                      >
                        <div
                          class="border-r border-default px-2 py-1 text-right font-mono text-[11px] tabular-nums text-muted transition-colors"
                          :class="[
                            rowIndex === scheduleCalendarRows.length - 1 ? '' : 'border-b',
                            hoveredCalendarRowKey === slotRowKey('week', row.start) ? 'bg-elevated/50' : ''
                          ]"
                          @mouseover="hoveredCalendarRowKey = slotRowKey('week', row.start)"
                        >
                          {{ row.start }}
                        </div>
                        <div
                          v-for="(cell, cellIndex) in row.cells"
                          :key="cell.day.date"
                          class="min-w-0 border-default p-1 transition-colors"
                          :class="[
                            cellIndex === row.cells.length - 1 ? '' : 'border-r',
                            rowIndex === scheduleCalendarRows.length - 1 ? '' : 'border-b',
                            hoveredCalendarRowKey === slotRowKey('week', row.start) ? 'bg-elevated/50' : ''
                          ]"
                          @mouseover="hoveredCalendarRowKey = slotRowKey('week', row.start)"
                        >
                          <div
                            v-if="cell.slot && cell.slot.entries.length > 0"
                            class="flex min-w-0 items-start gap-1"
                          >
                            <div
                              data-slot-scroll
                              class="min-w-0 flex-1 space-y-1 overflow-x-auto"
                              @mouseenter="onSlotContentEnter"
                              @mouseleave="onSlotContentLeave"
                            >
                              <div
                                v-for="entry in cell.slot.entries"
                                :key="cell.slot.start + '-' + entry.plane_schedule_id + '-' + entry.lesson_id"
                                class="flex w-max min-w-full items-center gap-1.5 whitespace-nowrap rounded-sm border border-default/50 bg-elevated/20 px-1.5 py-1 text-xs"
                              >
                                <span
                                  class="size-2 shrink-0 rounded-full bg-primary"
                                  aria-hidden="true"
                                />
                                <span class="font-medium text-highlighted">
                                  {{ entryTitle(entry) }}
                                </span>
                                <span class="text-[11px] text-muted">
                                  · урок #{{ entry.lesson_id }}
                                </span>
                              </div>
                            </div>
                            <button
                              v-if="cell.slot.conflict"
                              type="button"
                              class="shrink-0 inline-flex cursor-pointer items-center rounded p-0.5 text-warning transition-colors hover:bg-warning/10"
                              title="Конфликт в слоте"
                              aria-label="Конфликт в слоте"
                              @click.stop="openSlotConflict(cell.day.date, cell.slot)"
                            >
                              <UIcon
                                name="i-lucide-triangle-alert"
                                class="size-3.5"
                              />
                            </button>
                          </div>
                        </div>
                      </template>
                    </div>
                  </div>

                  <div
                    v-if="scheduleCalendarRows.length === 0"
                    class="mt-2 text-center text-xs text-muted"
                  >
                    Нет уроков
                  </div>
                </template>

                <template v-else>
                  <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <div
                      v-for="day in scheduleDays"
                      :key="day.date"
                      class="rounded-xl border p-2"
                      :class="day.date === todayLocal
                        ? 'border-primary/40 bg-primary/5'
                        : 'border-default/60'"
                    >
                      <div class="flex items-baseline justify-between gap-2">
                        <span class="text-sm font-semibold text-highlighted">
                          {{ sandboxWeekdayLabel(day.date) }}
                        </span>
                        <span class="text-xs text-muted">
                          {{ formatSandboxLocalDate(day.date) }}
                        </span>
                      </div>

                      <div
                        v-if="day.slots.length === 0"
                        class="mt-2 text-xs text-muted"
                      >
                        Нет занятий
                      </div>

                      <div
                        v-else
                        class="mt-2 space-y-2"
                      >
                        <div
                          v-for="slot in day.slots"
                          :key="slot.start"
                          class="rounded-md border p-1.5"
                          :class="slot.conflict
                            ? 'border-warning/60 bg-warning/5'
                            : 'border-default/50 bg-elevated/20'"
                        >
                          <div class="flex items-center justify-between gap-2">
                            <div class="text-[11px] font-mono text-muted">
                              {{ slot.start_local }}–{{ slot.end_local }}
                            </div>
                            <button
                              v-if="slot.conflict"
                              type="button"
                              class="inline-flex cursor-pointer items-center rounded p-0.5 text-warning transition-colors hover:bg-warning/10"
                              title="Конфликт в слоте"
                              aria-label="Конфликт в слоте"
                              @click.stop="openSlotConflict(day.date, slot)"
                            >
                              <UIcon
                                name="i-lucide-triangle-alert"
                                class="size-3.5"
                              />
                            </button>
                          </div>
                          <div
                            v-if="slot.entries.length > 0"
                            data-slot-scroll
                            class="mt-1.5 space-y-1.5 overflow-x-auto"
                            @mouseenter="onSlotContentEnter"
                            @mouseleave="onSlotContentLeave"
                          >
                            <div
                              v-for="entry in slot.entries"
                              :key="slot.start + '-' + entry.plane_schedule_id + '-' + entry.lesson_id"
                              class="flex w-max min-w-full items-start gap-1.5 whitespace-nowrap"
                            >
                              <span
                                class="mt-1 size-2 shrink-0 rounded-full bg-primary"
                                aria-hidden="true"
                              />
                              <div class="min-w-0">
                                <div class="text-xs font-medium text-highlighted">
                                  {{ entryTitle(entry) }}
                                </div>
                                <div class="text-[11px] text-muted">
                                  Урок #{{ entry.lesson_id }}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </template>
              </template>
            </template>
          </template>
        </template>
      </div>
    </template>
    <template #right>
      <SettingsPanel
        v-if="selectedDomain"
        :domain="selectedDomain"
        @updated="replaceDomain"
        @close="closeSettings"
      />
    </template>
  </ConstructPanels>

  <UModal
    v-model:open="slotConflictOpen"
    title="Конфликт в слоте"
    :description="slotConflictDescription"
    :ui="{ content: 'max-w-lg' }"
  >
    <template #body>
      <div
        v-if="slotConflictContext"
        class="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3"
      >
        <UIcon
          name="i-lucide-triangle-alert"
          class="mt-0.5 size-4 shrink-0 text-warning"
        />
        <div class="min-w-0 space-y-1.5 text-sm leading-relaxed text-highlighted">
          <p
            v-for="(paragraph, index) in slotConflictParagraphs"
            :key="index"
          >
            {{ paragraph }}
          </p>
        </div>
      </div>
    </template>

    <template #footer="{ close }">
      <div class="flex w-full justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          label="Закрыть"
          @click="close"
        />
      </div>
    </template>
  </UModal>

  <DomainsAddPlanModal
    v-model:open="addPlanOpen"
    :domain="addPlanDomain"
    @created="onPlanCreated"
  />
</template>

<style scoped>
/*
 * В ConstructPanels заголовок центральной панели — grid из трёх колонок
 * (1fr auto 1fr). При displayViewportSelector=false центральная ячейка не
 * рендерится, и слот main-header-right встаёт во вторую (auto) колонку —
 * визуально по центру. Принудительно ставим правый слот в третью колонку.
 */
[data-domains-panels] :deep(main > header > div:last-child) {
  grid-column: 3;
}

[data-slot-scroll] {
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

[data-slot-scroll]::-webkit-scrollbar {
  display: none;
}
</style>
