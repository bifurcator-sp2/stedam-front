<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type {
  LearnDomain,
  MyDomainsResponse,
  PlaneSchedule,
  ScheduleMatrix,
  ScheduleMatrixDay,
  ScheduleConflictAnalysisResponse,
  ScheduleConflictDetail,
  ScheduleMatrixDomain,
  ScheduleMatrixEntry,
  ScheduleMatrixSlot
} from '~/types/domain'
import type { SandboxViewPeriod } from '~/types/sandbox'
import ConstructPanels from '~/components/Constructor/ConstructPanels.vue'
import LessonDetailPanel from '~/components/Education/LessonDetailPanel.vue'
import PlanSchedulePanel from '~/components/Domains/PlanSchedulePanel.vue'
import ScheduleCalendar from '~/components/Domains/ScheduleCalendar.vue'
import ScheduleGantt from '~/components/Domains/ScheduleGantt.vue'
import SettingsPanel from '~/components/Domains/SettingsPanel.vue'
import type {
  ScheduleGanttData,
  ScheduleGanttRow,
  ScheduleGanttRowInput,
  ScheduleViewWeek
} from '~/utils/scheduleViews'
import {
  buildScheduleCalendarWeeks,
  buildScheduleGanttData,
  buildScheduleViewWeeks,
  schedulePlanColor,
  SCHEDULE_PERIOD_OPTIONS
} from '~/utils/scheduleViews'

const api = useApi()
const toast = useToast()
const { user, hasRole } = useAuth()
const { getActiveRole } = useActiveRole()
const route = useRoute()
const router = useRouter()

/** Домены левой панели из GET /learn-domains/my. */
const domains = ref<LearnDomain[]>([])
const domainsError = ref<string | null>(null)
const loading = ref(true)
const queryWarning = ref<string | null>(null)
const conflictsAnalyzing = ref(false)

const conflictsLoadingBinding = computed(() => ({
  value: conflictsAnalyzing.value,
  action: 'Проверка расписания',
  statusText: 'Поиск пересечений в расписании…'
}))

/** Домен, расписание которого открыто (синхронизируется с ?domain=). */
const selectedDomainId = ref<number | null>(null)
/** План (курс) выбранного домена, чьё расписание показано в средней панели. */
const selectedPlanId = ref<number | null>(null)
/** Урок, чьё превью открыто в правой панели (сторона ученика). */
const selectedLessonId = ref<number | null>(null)
const settingsOpen = ref(false)
const rightPanelKind = ref<'domain' | 'plan' | 'lesson' | null>('domain')

const domainPlans = ref<PlaneSchedule[]>([])
const plansLoading = ref(false)
const plansError = ref<string | null>(null)

const scheduleDomain = ref<ScheduleMatrixDomain | null>(null)
const scheduleLoading = ref(false)
const scheduleError = ref<string | null>(null)
const scheduleViewFrom = ref('')
const scheduleViewTo = ref('')
const scheduleViewMode = ref<SandboxViewPeriod>('today-week-end')
const scheduleView = ref<'grid' | 'gantt'>('grid')

interface ScheduleMatrixViewDay extends ScheduleMatrixDay {
  holiday?: boolean
  holiday_title?: string | null
}

const courseTitles = reactive<Record<number, string>>({})
const pendingCourseTitles = new Set<number>()

const addPlanOpen = ref(false)
const addPlanDomain = ref<LearnDomain | null>(null)

const planDeleteOpen = ref(false)
const planDeleteTarget = ref<PlaneSchedule | null>(null)
const planDeleting = ref(false)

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

/**
 * Порядок левой панели: личный домен, собственный учительский,
 * затем домены активных записей в порядке ответа. Дубликаты убираем:
 * по контракту домен может одновременно быть в personal/teacher и enrolled.
 */
function buildDomains(response: MyDomainsResponse): LearnDomain[] {
  const list: LearnDomain[] = []
  const seen = new Set<number>()

  const push = (domain: LearnDomain | null) => {
    if (!domain || seen.has(domain.id)) return
    seen.add(domain.id)
    list.push(domain)
  }

  push(response.personal)
  push(response.teacher)
  for (const domain of response.enrolled) push(domain)

  return list
}

const selectedDomain = computed<LearnDomain | null>(() => {
  if (selectedDomainId.value === null) return null
  return domains.value.find(domain => domain.id === selectedDomainId.value) ?? null
})

/** Сохранённая детализация пересечений из личного домена (personal.conflicts). */
const personalConflicts = computed<ScheduleConflictDetail[] | null>(() => {
  const personal = domains.value.find(domain => domain.type === 'personal')
  return Array.isArray(personal?.conflicts) ? personal.conflicts : null
})

const hasScheduleConflicts = computed(() => (personalConflicts.value?.length ?? 0) > 0)

/**
 * Правая панель со свойствами домена/курса доступна только владельцу домена.
 * Публичный домен не-владелец смотрит только как расписание.
 */
const canViewSelectedDomainProperties = computed(() => {
  const domain = selectedDomain.value
  const userId = user.value?.id
  if (!domain || userId == null) return false
  if (domain.type !== 'personal' && domain.type !== 'group.teacher') return false
  return domain.user_id === userId
})

/** Ученик смотрит расписание со своей стороны. */
const isStudentSide = computed(() => {
  const activeRole = getActiveRole()
  if (activeRole) return activeRole === 'student'
  return hasRole('student') && !hasRole('teacher')
})

/**
 * Клик по уроку в расписании открывает превью, а не свойства курса,
 * когда расписание смотрит ученик. Также превью открывается, если свойства
 * домена/курса недоступны (не-владелец публичного домена).
 */
const opensLessonPreview = computed(() => (
  isStudentSide.value || !canViewSelectedDomainProperties.value
))

const rightPanelVisible = computed(() => {
  if (!settingsOpen.value || selectedDomain.value === null) return false
  if (rightPanelKind.value === 'lesson') return selectedLessonId.value !== null
  if (rightPanelKind.value !== 'domain' && rightPanelKind.value !== 'plan') return false
  return canViewSelectedDomainProperties.value
})

const rightPanelTitle = computed(() => {
  if (rightPanelKind.value === 'lesson') return 'Просмотр урока'
  if (!canViewSelectedDomainProperties.value) return ''
  return rightPanelKind.value === 'plan' ? 'Свойства расписания курса' : 'Настройки домена'
})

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

const scheduleRangeLabel = computed(() => {
  if (!scheduleViewFrom.value || !scheduleViewTo.value) return ''
  return formatSandboxLocalDate(scheduleViewFrom.value) + ' — ' + formatSandboxLocalDate(scheduleViewTo.value)
})

const scheduleViewModeLabel = computed(() => (
  SCHEDULE_PERIOD_OPTIONS.find(option => option.value === scheduleViewMode.value)?.label ?? 'Период'
))

const scheduleUsesFullWeekCalendar = computed(() => (
  scheduleViewMode.value === 'today-week-end'
  || scheduleViewMode.value === 'current-month'
  || scheduleViewMode.value === 'custom'
))

const scheduleTodayDate = computed(() => (
  selectedDomain.value ? todayInTimeZone(selectedDomain.value.timezone) : ''
))

const scheduleShiftLabels = computed(() => {
  switch (scheduleViewMode.value) {
    case 'today-tomorrow':
      return { prev: 'Предыдущий день', next: 'Следующий день' }
    case 'current-month':
      return { prev: 'Предыдущий месяц', next: 'Следующий месяц' }
    case 'custom':
      return { prev: 'Предыдущий период', next: 'Следующий период' }
    default:
      return { prev: 'Предыдущая неделя', next: 'Следующая неделя' }
  }
})

const scheduleRangeModel = computed<{ from: string, to: string }>({
  get: () => ({ from: scheduleViewFrom.value, to: scheduleViewTo.value }),
  set: (range) => {
    if (!range.from || !range.to) return
    scheduleViewFrom.value = range.from
    scheduleViewTo.value = range.to
    scheduleViewMode.value = 'custom'
    void loadSchedule()
  }
})

const schedulePeriodItems = computed<DropdownMenuItem[][]>(() => [
  SCHEDULE_PERIOD_OPTIONS.map(option => ({
    label: option.label,
    icon: option.value === scheduleViewMode.value ? 'i-lucide-check' : undefined,
    onSelect: () => applySchedulePeriod(option.value)
  }))
])

const isPeriodicalDomain = computed(() => {
  return selectedDomain.value?.rules?.periodical?.enabled === true
})

function holidayForDate(date: string): { holiday: boolean, holiday_title: string | null } {
  const holidays = selectedDomain.value?.rules?.holidays ?? []
  const shortDate = date.slice(5)
  return {
    holiday: holidays.some(item => item === date || item === shortDate),
    holiday_title: null
  }
}

const scheduleViewWeeks = computed<ScheduleViewWeek<ScheduleMatrixViewDay>[]>(() => {
  if (!scheduleViewFrom.value) return []

  const planId = selectedPlanId.value
  const days: ScheduleMatrixViewDay[] = (scheduleDomain.value?.days ?? []).map(day => ({
    date: day.date,
    slots: planId === null
      ? day.slots
      : day.slots.map(slot => ({
          ...slot,
          entries: slot.entries.filter(entry => entry.plane_schedule_id === planId)
        })),
    ...holidayForDate(day.date)
  }))

  return buildScheduleViewWeeks({
    days,
    viewFrom: scheduleViewFrom.value,
    viewMode: scheduleViewMode.value,
    createPlaceholderDay: date => ({
      date,
      slots: [],
      ...holidayForDate(date)
    })
  })
})

const scheduleCalendarWeeks = computed(() => (
  buildScheduleCalendarWeeks(scheduleViewWeeks.value, isPeriodicalDomain.value)
))

const scheduleGanttData = computed<ScheduleGanttData>(() => {
  const domain = selectedDomain.value
  const start = scheduleViewFrom.value
  const end = scheduleViewTo.value
  if (!domain || !start || !end) {
    return { rows: [], rangeStartIso: '', rangeEndIso: '' }
  }

  const planId = selectedPlanId.value
  const visiblePlans = domainPlans.value.filter(plan => planId === null || plan.id === planId)
  const visiblePlanIds = new Set(visiblePlans.map(plan => plan.id))
  const slotRangesByPlan = new Map<number, Map<number, number>>()

  for (const day of scheduleDomain.value?.days ?? []) {
    for (const slot of day.slots) {
      const startMs = Date.parse(slot.start)
      if (!Number.isFinite(startMs)) continue
      const parsedEndMs = Date.parse(slot.end)
      const endMs = Number.isFinite(parsedEndMs) && parsedEndMs > startMs
        ? parsedEndMs
        : startMs + 3600000

      for (const entry of slot.entries) {
        if (!visiblePlanIds.has(entry.plane_schedule_id)) continue
        let ranges = slotRangesByPlan.get(entry.plane_schedule_id)
        if (!ranges) {
          ranges = new Map<number, number>()
          slotRangesByPlan.set(entry.plane_schedule_id, ranges)
        }
        ranges.set(startMs, endMs)
      }
    }
  }

  const rows: ScheduleGanttRowInput[] = visiblePlans.map((plan) => {
    const startMs = Date.parse(plan.date_from)
    const endMs = plan.date_to ? Date.parse(plan.date_to) : Number.NaN
    const ranges = slotRangesByPlan.get(plan.id)

    return {
      id: `plan:${plan.id}`,
      kind: 'plan',
      title: courseTitle(plan.object_id),
      colorIndex: plan.id,
      dateFrom: plan.date_from,
      dateTo: plan.date_to || null,
      startMs: Number.isFinite(startMs) ? startMs : null,
      endMs: Number.isFinite(endMs) ? endMs : null,
      status: 'ok',
      errorMessage: null,
      slotRanges: ranges
        ? Array.from(ranges.entries())
            .sort(([a], [b]) => a - b)
            .map(([rangeStart, rangeEnd]) => ({ startMs: rangeStart, endMs: rangeEnd }))
        : []
    }
  })

  return buildScheduleGanttData({
    rows,
    viewFrom: start,
    viewTo: end,
    timeZone: domain.timezone || 'UTC'
  })
})

function courseTitle(courseId: number): string {
  return courseTitles[courseId] ?? ('Курс #' + courseId)
}

function entryTitle(entry: ScheduleMatrixEntry): string {
  const plan = plansById.value.get(entry.plane_schedule_id)
  return courseTitle(plan?.object_id ?? entry.object_id)
}

function entryColor(entry: ScheduleMatrixEntry): string {
  return schedulePlanColor(entry.plane_schedule_id)
}

function openPlanFromEntry(planId: number): void {
  const plan = plansById.value.get(planId)
  if (!plan) return
  selectPlan(plan)
}

function openLessonPreview(entry: ScheduleMatrixEntry): void {
  if (!Number.isInteger(entry.lesson_id) || entry.lesson_id <= 0) return
  selectedPlanId.value = entry.plane_schedule_id
  selectedLessonId.value = entry.lesson_id
  rightPanelKind.value = 'lesson'
  settingsOpen.value = true
  queryWarning.value = null
}

/** Клик по уроку расписания: ученику — превью, владельцу — свойства курса. */
function openScheduleEntry(entry: ScheduleMatrixEntry): void {
  if (opensLessonPreview.value) {
    openLessonPreview(entry)
    return
  }
  openPlanFromEntry(entry.plane_schedule_id)
}

function openPlanFromSlot(_date: string, slot: ScheduleMatrixSlot): void {
  const entry = slot.entries[0]
  if (entry) openScheduleEntry(entry)
}

function onGanttRowSelect(row: ScheduleGanttRow): void {
  if (row.kind !== 'plan') return
  const match = /^plan:(\d+)$/.exec(row.id)
  if (!match?.[1]) return
  openPlanFromEntry(Number(match[1]))
}

function onPlanUpdated(updated: PlaneSchedule): void {
  const index = domainPlans.value.findIndex(plan => plan.id === updated.id)
  if (index >= 0) domainPlans.value.splice(index, 1, updated)
  else domainPlans.value.push(updated)
  void loadSchedule()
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

function applyPersonalConflicts(conflicts: ScheduleConflictDetail[]): void {
  const personal = domains.value.find(domain => domain.type === 'personal')
  if (!personal) return
  personal.conflicts = conflicts
}

async function analyzeScheduleConflicts(): Promise<void> {
  if (conflictsAnalyzing.value) return

  conflictsAnalyzing.value = true
  try {
    const report = await api.post<ScheduleConflictAnalysisResponse>(
      '/schedule/conflicts/analyze',
      undefined,
      { silent: true }
    )

    applyPersonalConflicts(Array.isArray(report?.conflicts) ? report.conflicts : [])

    if (report?.has_conflicts) {
      toast.add({
        title: report.message || 'В расписании есть пересечения',
        description: 'Откройте страницу конфликтов, чтобы посмотреть детали.',
        color: 'warning',
        icon: 'i-lucide-triangle-alert'
      })
    } else {
      toast.add({
        title: report?.message || 'Пересечений в расписании нет',
        color: 'success',
        icon: 'i-lucide-circle-check'
      })
    }
  } catch (error) {
    toast.add({
      title: 'Не удалось проверить расписание',
      description: getApiErrorMessage(error, 'Повторите попытку'),
      color: 'error'
    })
  } finally {
    conflictsAnalyzing.value = false
  }
}

async function loadDomains(): Promise<void> {
  loading.value = true
  domainsError.value = null

  try {
    const response = await api.get<MyDomainsResponse>('/learn-domains/my', {
      refresh: true,
      silent: true
    })
    domains.value = buildDomains(response)
  } catch (error) {
    domains.value = []
    domainsError.value = getApiErrorMessage(error, 'Не удалось загрузить домены')
  }

  loading.value = false
  initializeSelection()
}

/** Домен по умолчанию: личный, иначе первый доступный. */
function defaultDomain(): LearnDomain | null {
  return domains.value.find(domain => domain.type === 'personal')
    ?? domains.value[0]
    ?? null
}

function initializeSelection(): void {
  if (
    selectedDomainId.value !== null
    && domains.value.some(domain => domain.id === selectedDomainId.value)
  ) {
    return
  }

  selectedDomainId.value = null
  selectedLessonId.value = null
  settingsOpen.value = false
  rightPanelKind.value = null
  queryWarning.value = null

  const id = readDomainQuery()
  if (id !== null && domains.value.some(domain => domain.id === id)) {
    selectedDomainId.value = id
    settingsOpen.value = canViewSelectedDomainProperties.value
    rightPanelKind.value = 'domain'
    return
  }

  if (id !== null) {
    queryWarning.value = 'Домен из ссылки не найден среди доступных.'
  }

  const fallback = defaultDomain()
  if (fallback) selectedDomainId.value = fallback.id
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
  selectedLessonId.value = null
  settingsOpen.value = canViewSelectedDomainProperties.value
  rightPanelKind.value = 'domain'
  queryWarning.value = null
  syncQuery(domain.id)
}

function selectPlan(plan: PlaneSchedule): void {
  if (!canViewSelectedDomainProperties.value) return
  selectedLessonId.value = null
  selectedPlanId.value = plan.id
  rightPanelKind.value = 'plan'
  settingsOpen.value = true
  queryWarning.value = null
}

function closeSettings(): void {
  settingsOpen.value = false
}

function planOrderStorageKey(domainId: number): string | null {
  const userId = user.value?.id
  if (!userId) return null
  return `stedam:domain-plan-order:v1:${userId}:${domainId}`
}

function applyPlanOrder(domainId: number, items: PlaneSchedule[]): PlaneSchedule[] {
  if (!import.meta.client) return items
  const key = planOrderStorageKey(domainId)
  if (!key) return items

  try {
    const raw = localStorage.getItem(key)
    if (!raw) return items
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return items

    const order = new Map<number, number>()
    parsed.forEach((value, index) => {
      const id = Number(value)
      if (Number.isInteger(id) && id > 0) order.set(id, index)
    })
    if (order.size === 0) return items

    return [...items].sort((a, b) => {
      const aIndex = order.get(a.id) ?? Number.MAX_SAFE_INTEGER
      const bIndex = order.get(b.id) ?? Number.MAX_SAFE_INTEGER
      return aIndex - bIndex || a.id - b.id
    })
  } catch {
    return items
  }
}

function persistPlanOrder(domainId: number): void {
  if (!import.meta.client) return
  const key = planOrderStorageKey(domainId)
  if (!key) return

  try {
    localStorage.setItem(key, JSON.stringify(domainPlans.value.map(plan => plan.id)))
  } catch {
    // Порядок в списке — локальная настройка; ошибки хранилища не блокируют работу.
  }
}

function movePlan(index: number, direction: -1 | 1): void {
  const target = index + direction
  if (target < 0 || target >= domainPlans.value.length) return
  const item = domainPlans.value[index]
  if (!item) return

  domainPlans.value.splice(index, 1)
  domainPlans.value.splice(target, 0, item)
  if (selectedDomainId.value !== null) persistPlanOrder(selectedDomainId.value)
}

function askRemovePlan(plan: PlaneSchedule): void {
  planDeleteTarget.value = plan
  planDeleteOpen.value = true
}

async function confirmRemovePlan(close: () => void): Promise<void> {
  const plan = planDeleteTarget.value
  if (!plan || planDeleting.value) return

  planDeleting.value = true
  try {
    await api.delete(`/plane-schedules/${plan.id}`, { silent: true })

    if (selectedPlanId.value === plan.id) {
      selectedPlanId.value = null
      if (rightPanelKind.value === 'plan') {
        rightPanelKind.value = null
        settingsOpen.value = false
      }
    }

    if (selectedDomainId.value !== null) {
      await loadDomainPlans(selectedDomainId.value)
      await loadSchedule()
    }

    toast.add({
      title: 'Курс удалён из домена',
      color: 'success'
    })
  } catch (error) {
    toast.add({
      title: 'Не удалось удалить курс',
      description: getApiErrorMessage(error, 'Повторите попытку'),
      color: 'error'
    })
  } finally {
    planDeleting.value = false
    planDeleteTarget.value = null
    close()
  }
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

    const orderedItems = applyPlanOrder(domainId, items)
    domainPlans.value = orderedItems

    if (
      selectedPlanId.value !== null
      && !orderedItems.some(plan => plan.id === selectedPlanId.value)
    ) {
      selectedPlanId.value = null
    }

    if (selectedPlanId.value === null && orderedItems.length > 0) {
      selectedPlanId.value = orderedItems[0]!.id
    }

    await ensureCourseTitles(orderedItems.map(plan => plan.object_id))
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
  if (!domain || !scheduleViewFrom.value || !scheduleViewTo.value) {
    scheduleDomain.value = null
    scheduleError.value = null
    scheduleLoading.value = false
    return
  }

  const seq = ++scheduleSeq
  scheduleLoading.value = true
  scheduleError.value = null
  scheduleDomain.value = null

  const from = scheduleViewFrom.value
  const to = scheduleViewTo.value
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

function applySchedulePeriod(mode: SandboxViewPeriod): void {
  const domain = selectedDomain.value
  if (!domain) return

  scheduleViewMode.value = mode
  if (mode === 'custom') return

  const range = resolveSandboxViewPeriod(domain.timezone, mode)
  scheduleViewFrom.value = range.viewFrom
  scheduleViewTo.value = range.viewTo
  void loadSchedule()
}

function shiftScheduleView(direction: -1 | 1): void {
  if (!scheduleViewFrom.value || !scheduleViewTo.value) return

  const mode = scheduleViewMode.value
  if (mode === 'current-month') {
    const monthStart = sandboxMonthStart(scheduleViewFrom.value)
    const anchor = addDaysToSandboxLocalDate(monthStart, direction > 0 ? 32 : -1)
    scheduleViewFrom.value = sandboxMonthStart(anchor)
    scheduleViewTo.value = sandboxMonthEnd(anchor)
  } else if (mode === 'today-tomorrow') {
    scheduleViewFrom.value = addDaysToSandboxLocalDate(scheduleViewFrom.value, direction)
    scheduleViewTo.value = addDaysToSandboxLocalDate(scheduleViewTo.value, direction)
  } else if (mode === 'custom') {
    const span = sandboxDaysBetween(scheduleViewFrom.value, scheduleViewTo.value)
    const step = Number.isFinite(span) && span > 0 ? span : 1
    scheduleViewFrom.value = addDaysToSandboxLocalDate(scheduleViewFrom.value, direction * step)
    scheduleViewTo.value = addDaysToSandboxLocalDate(scheduleViewTo.value, direction * step)
  } else {
    scheduleViewFrom.value = addDaysToSandboxLocalDate(scheduleViewFrom.value, direction * WEEK_DAYS)
    scheduleViewTo.value = addDaysToSandboxLocalDate(scheduleViewTo.value, direction * WEEK_DAYS)
  }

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
  const index = domains.value.findIndex(domain => domain.id === updated.id)
  if (index >= 0) domains.value.splice(index, 1, updated)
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
  if (target.closest('[data-plan-row]')) return true
  if (target.closest('[data-schedule-entry]')) return true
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
    if (id !== null) {
      if (domains.value.some(domain => domain.id === id)) {
        selectedDomainId.value = id
        settingsOpen.value = canViewSelectedDomainProperties.value
        rightPanelKind.value = 'domain'
        return
      }
      queryWarning.value = 'Домен из ссылки не найден среди доступных.'
    }

    const fallback = defaultDomain()
    settingsOpen.value = false
    if (fallback) {
      selectedDomainId.value = fallback.id
    } else {
      selectedDomainId.value = null
      rightPanelKind.value = null
    }
  }
)

watch(selectedDomainId, (domainId) => {
  plansSeq += 1
  scheduleSeq += 1
  domainPlans.value = []
  plansError.value = null
  plansLoading.value = false
  selectedPlanId.value = null
  selectedLessonId.value = null
  rightPanelKind.value = domainId === null ? null : 'domain'
  scheduleDomain.value = null
  scheduleError.value = null
  scheduleLoading.value = false

  if (domainId === null) {
    scheduleViewFrom.value = ''
    scheduleViewTo.value = ''
    return
  }

  const domain = domains.value.find(item => item.id === domainId)
  if (!domain) return

  scheduleViewMode.value = 'today-week-end'
  const range = resolveSandboxViewPeriod(domain.timezone, scheduleViewMode.value)
  scheduleViewFrom.value = range.viewFrom
  scheduleViewTo.value = range.viewTo
  void loadDomainPlans(domainId)
  void loadSchedule()
}, { immediate: true })
</script>

<template>
  <ConstructPanels
    v-stedam-loading="conflictsLoadingBinding"
    data-domains-panels
    :main-title="mainTitle"
    :right-title="rightPanelTitle"
    :display-left="true"
    :display-right="rightPanelVisible"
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

        <UButton
          v-if="hasScheduleConflicts"
          to="/domains/conflicts"
          icon="i-lucide-triangle-alert"
          label="Найдены конфликты"
          color="error"
          size="md"
          variant="solid"
          block
        />

        <UButton
          v-else
          icon="i-lucide-search-check"
          label="Проверить конфликты"
          color="neutral"
          size="md"
          variant="soft"
          block
          :loading="conflictsAnalyzing"
          :disabled="conflictsAnalyzing"
          @click="analyzeScheduleConflicts"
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
          v-if="domainsError && !loading"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Не удалось загрузить домены"
          :description="domainsError"
        >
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
          v-else-if="domains.length === 0 && !domainsError"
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
                  v-for="(plan, index) in domainPlans"
                  :key="plan.id"
                >
                  <div
                    data-plan-row
                    class="flex items-center gap-0.5 rounded-md transition-colors"
                    :class="selectedPlanId === plan.id
                      ? 'bg-primary/10 text-primary'
                      : 'text-default hover:bg-[var(--ui-bg-elevated,#f9fafb)]'"
                  >
                    <button
                      type="button"
                      class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-2 py-1.5 text-left"
                      @click="selectPlan(plan)"
                    >
                      <span
                        class="size-2.5 shrink-0 rounded-full"
                        :style="{ backgroundColor: schedulePlanColor(plan.id) }"
                        aria-hidden="true"
                      />
                      <span class="min-w-0 flex-1 truncate text-xs font-medium">
                        {{ courseTitle(plan.object_id) }}
                      </span>
                      <span class="shrink-0 text-[11px] text-muted">
                        {{ plan.duration }} ур.
                      </span>
                    </button>

                    <div class="flex shrink-0 items-center">
                      <UButton
                        icon="i-lucide-arrow-up"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        square
                        title="Переместить выше"
                        aria-label="Переместить выше"
                        :disabled="index === 0"
                        @click.stop="movePlan(index, -1)"
                      />
                      <UButton
                        icon="i-lucide-arrow-down"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        square
                        title="Переместить ниже"
                        aria-label="Переместить ниже"
                        :disabled="index === domainPlans.length - 1"
                        @click.stop="movePlan(index, 1)"
                      />
                      <UButton
                        icon="i-lucide-trash-2"
                        color="error"
                        variant="ghost"
                        size="xs"
                        square
                        title="Удалить курс"
                        aria-label="Удалить курс"
                        @click.stop="askRemovePlan(plan)"
                      />
                    </div>
                  </div>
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
                    :aria-label="scheduleShiftLabels.prev"
                    :title="scheduleShiftLabels.prev"
                    @click="shiftScheduleView(-1)"
                  />
                  <span class="min-w-[170px] text-center text-sm font-medium text-highlighted">
                    {{ scheduleRangeLabel }}
                  </span>
                  <UButton
                    icon="i-lucide-chevron-right"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    square
                    :aria-label="scheduleShiftLabels.next"
                    :title="scheduleShiftLabels.next"
                    @click="shiftScheduleView(1)"
                  />
                </div>

                <UDropdownMenu
                  :items="schedulePeriodItems"
                  :content="{ align: 'start' }"
                >
                  <UButton
                    :label="scheduleViewModeLabel"
                    trailing-icon="i-lucide-chevron-down"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    aria-label="Выбрать период"
                  />
                </UDropdownMenu>

                <div
                  v-if="scheduleViewMode === 'custom'"
                  class="w-72"
                >
                  <DomainsDateRangePickerField
                    v-model="scheduleRangeModel"
                    aria-label="Выбрать диапазон дат отображения"
                  />
                </div>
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
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-medium text-muted">
                    Представление
                  </span>
                  <div
                    class="inline-flex rounded-lg border border-default bg-elevated p-1"
                    role="tablist"
                    aria-label="Представление расписания"
                  >
                    <button
                      type="button"
                      role="tab"
                      class="cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors"
                      :class="scheduleView === 'gantt'
                        ? 'bg-default text-highlighted shadow-sm'
                        : 'text-muted hover:text-highlighted'"
                      :aria-selected="scheduleView === 'gantt'"
                      @click="scheduleView = 'gantt'"
                    >
                      Линия времени
                    </button>
                    <button
                      type="button"
                      role="tab"
                      class="cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors"
                      :class="scheduleView === 'grid'
                        ? 'bg-default text-highlighted shadow-sm'
                        : 'text-muted hover:text-highlighted'"
                      :aria-selected="scheduleView === 'grid'"
                      @click="scheduleView = 'grid'"
                    >
                      Расписание
                    </button>
                  </div>
                </div>

                <template v-if="scheduleView === 'grid'">
                  <div
                    v-if="scheduleCalendarWeeks.length === 0"
                    class="py-8 text-center text-sm text-muted"
                  >
                    За выбранный период нет данных для отображения
                  </div>

                  <ScheduleCalendar
                    v-else
                    :calendar-weeks="scheduleCalendarWeeks"
                    :uses-full-week-calendar="scheduleUsesFullWeekCalendar"
                    :today-date="scheduleTodayDate"
                    @slot-click="openPlanFromSlot"
                    @conflict-click="openSlotConflict"
                  >
                    <template #entries="{ block }">
                      <div
                        v-for="entry in block.slot.entries"
                        :key="block.slot.start + '-' + entry.plane_schedule_id + '-' + entry.lesson_id"
                        data-schedule-entry
                        class="flex w-max min-w-full cursor-pointer items-center gap-1 whitespace-nowrap rounded-sm px-1 py-0.5 text-xs"
                        :style="{ color: entryColor(entry) }"
                        :title="entryTitle(entry)"
                        @click.stop="openScheduleEntry(entry)"
                      >
                        <span class="font-medium">{{ entryTitle(entry) }}</span>
                        <span class="opacity-70">· урок {{ entry.lesson_id }}</span>
                      </div>
                    </template>
                  </ScheduleCalendar>
                </template>

                <div v-else>
                  <div
                    v-if="scheduleGanttData.rows.length === 0"
                    class="py-8 text-center text-sm text-muted"
                  >
                    Нет данных для диаграммы
                  </div>

                  <ScheduleGantt
                    v-else
                    :data="scheduleGanttData"
                    :view-from="scheduleViewFrom"
                    :view-to="scheduleViewTo"
                    :time-zone="selectedDomain?.timezone || 'UTC'"
                    @select="onGanttRowSelect"
                  />
                </div>
              </template>
            </template>
          </template>
        </template>
      </div>
    </template>
    <template #right>
      <LessonDetailPanel
        v-if="rightPanelKind === 'lesson' && selectedLessonId !== null"
        :key="selectedLessonId"
        :lesson-id="selectedLessonId"
      />
      <PlanSchedulePanel
        v-else-if="canViewSelectedDomainProperties && rightPanelKind === 'plan' && selectedDomain && selectedPlan"
        :key="selectedPlan.id"
        :domain="selectedDomain"
        :plan="selectedPlan"
        @updated="onPlanUpdated"
      />
      <SettingsPanel
        v-else-if="canViewSelectedDomainProperties && selectedDomain && (rightPanelKind === 'domain' || rightPanelKind === 'plan')"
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

  <UModal
    v-model:open="planDeleteOpen"
    title="Удалить курс из домена?"
    :description="planDeleteTarget ? courseTitle(planDeleteTarget.object_id) : undefined"
  >
    <template #body>
      <p class="text-sm text-muted">
        Расписание курса будет удалено. Запланированные не начатые уроки будут
        удалены, начатые и завершённые останутся.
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
          label="Удалить"
          :loading="planDeleting"
          @click="confirmRemovePlan(close)"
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
</style>
