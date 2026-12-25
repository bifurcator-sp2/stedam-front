<script setup lang="ts">
import type {
  DomainCycleEntry,
  DomainCycleOverride,
  DomainCycleOverridesResponse,
  DomainCycleSlotRef,
  DomainCycleTemplate,
  DomainScheduleRules,
  LearnDomain,
  PlaneSchedule,
  WeekdayCode
} from '~/types/domain'
import type {
  SandboxPlanDraft,
  SandboxVirtualCycleOverride,
  SandboxWorkspace
} from '~/types/sandbox'
import ConstructPanels from '~/components/Constructor/ConstructPanels.vue'
import SettingsPanel from '~/components/Domains/SettingsPanel.vue'

const props = defineProps<{
  sandbox?: boolean
}>()

const isSandbox = computed(() => props.sandbox === true)

const api = useApi()
const route = useRoute()
const toast = useToast()
const { user } = useAuth()

const WEEKDAY_LABELS: Record<WeekdayCode, string> = {
  MO: 'Пн',
  TU: 'Вт',
  WE: 'Ср',
  TH: 'Чт',
  FR: 'Пт',
  SA: 'Сб',
  SU: 'Вс'
}

interface PendingAdd {
  key: string
  plane_schedule_id: number
  course_id: number
  lesson_number: number
  to: DomainCycleSlotRef
}

interface PendingVirtualOverride extends SandboxVirtualCycleOverride {
  uid: string
}

interface VirtualEntryState {
  planKey: string
  lessonNumber: number
  coord: DomainCycleSlotRef
  manual: boolean
  pendingAddUid?: string
}

type DragPayload
  = | { kind: 'real-course', planId: number, courseId: number }
    | { kind: 'virtual-course', planKey: string }
    | { kind: 'virtual-entry', planKey: string, lessonNumber: number, from: DomainCycleSlotRef }

interface GridEntryView {
  key: string
  planId: number | null
  courseId: number | null
  planKey?: string | null
  lessonNumber: number
  manual: boolean
  isLocal: boolean
  localId?: string
  coord?: DomainCycleSlotRef | null
  pendingAddUid?: string
  title?: string | null
}

interface GridSlotView {
  key: string
  coord: DomainCycleSlotRef | null
  start_local: string
  end_local: string
  entries: GridEntryView[]
  conflict?: string
}

interface GridCell {
  weekday: WeekdayCode
  label: string
  slot: GridSlotView | null
}

interface GridRow {
  start: string
  cells: GridCell[]
}

interface WeekGrid {
  week: number
  days: Array<{ weekday: WeekdayCode, label: string }>
  rows: GridRow[]
}

const domain = ref<LearnDomain | null>(null)
const domainLoading = ref(false)
const domainError = ref<string | null>(null)

const plans = ref<PlaneSchedule[]>([])
const plansLoading = ref(false)
const plansError = ref<string | null>(null)
const courseTitles = reactive<Record<number, string>>({})
const pendingCourseTitles = new Set<number>()

const cycleTemplate = ref<DomainCycleTemplate | null>(null)
const cycleLoading = ref(false)
const templateError = ref<string | null>(null)
const savedOverrides = ref<DomainCycleOverride[]>([])
const pendingAdds = ref<PendingAdd[]>([])
const savedVirtualOverrides = ref<SandboxVirtualCycleOverride[]>([])
const pendingVirtualOverrides = ref<PendingVirtualOverride[]>([])
const sandboxWorkspace = ref<SandboxWorkspace | null>(null)

const saving = ref(false)
const saveError = ref<string | null>(null)
const resettingCellKey = ref<string | null>(null)

const dragState = ref<DragPayload | null>(null)
const dragHoverSlotKey = ref<string | null>(null)

const conflictOpen = ref(false)
const conflictContext = ref<{ title: string, text: string } | null>(null)

let domainSeq = 0
let plansSeq = 0
let cycleSeq = 0
let localAddCounter = 0
let localVirtualOpCounter = 0

const requestedDomainId = computed<number | null>(() => {
  const raw = route.query.domain
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string') return null

  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null

  const id = Number(trimmed)
  return Number.isInteger(id) && id > 0 ? id : null
})

const pageTitle = computed(() => (
  domain.value?.title
    ? `Сетка расписания — ${domain.value.title}`
    : 'Сетка расписания'
))

const effectiveRules = computed<DomainScheduleRules | null>(() => {
  if (isSandbox.value) {
    return sandboxWorkspace.value?.domainRulesDraft ?? domain.value?.rules ?? null
  }
  return domain.value?.rules ?? null
})

const isPeriodical = computed(() => (
  effectiveRules.value?.periodical?.enabled === true
))

const isWeekPeriod = computed(() => (
  cycleTemplate.value?.period === 'week'
  && (cycleTemplate.value?.period_length ?? 0) > 0
))

const editorEnabled = computed(() => (
  isPeriodical.value
  && isWeekPeriod.value
  && cycleTemplate.value !== null
))

const isDirty = computed(() => (
  pendingAdds.value.length > 0 || pendingVirtualOverrides.value.length > 0
))

const plansById = computed(() => {
  const map = new Map<number, PlaneSchedule>()
  for (const plan of plans.value) map.set(plan.id, plan)
  return map
})

const conflictParagraphs = computed(() => {
  const text = conflictContext.value?.text ?? ''
  return text
    .replace(/([.!?])\s+/g, '$1\n')
    .split('\n')
    .map(part => part.trim())
    .filter(Boolean)
})

const planLessonNumbers = computed(() => {
  const map = new Map<number, number[]>()
  const template = cycleTemplate.value
  if (!template) return map

  for (const week of template.weeks) {
    for (const day of week.days) {
      for (const slot of day.slots) {
        for (const entry of slot.entries) {
          if (entry.kind !== 'background' || typeof entry.plane_schedule_id !== 'number') continue
          const list = map.get(entry.plane_schedule_id) ?? []
          list.push(entry.lesson_number)
          map.set(entry.plane_schedule_id, list)
        }
      }
    }
  }

  return map
})

const virtualPlans = computed<SandboxPlanDraft[]>(() => sandboxWorkspace.value?.plans ?? [])

const virtualPlansByKey = computed(() => {
  const map = new Map<string, SandboxPlanDraft>()
  for (const plan of virtualPlans.value) map.set(plan.key, plan)
  return map
})

const baseVirtualEntries = computed<VirtualEntryState[]>(() => {
  const template = cycleTemplate.value
  const entries: VirtualEntryState[] = []
  if (!isSandbox.value || !template) return entries

  for (const week of template.weeks) {
    for (const day of week.days) {
      for (const slot of day.slots) {
        const weekNumber = slot.week ?? week.week
        const weekday = slot.weekday ?? day.weekday
        const slotNumber = typeof slot.slot === 'number' ? slot.slot : null
        if (slotNumber === null) continue
        const coord: DomainCycleSlotRef = { week: weekNumber, weekday, slot: slotNumber }

        for (const entry of slot.entries) {
          if (entry.kind !== 'sandbox' || !entry.plan_key) continue
          entries.push({
            planKey: entry.plan_key,
            lessonNumber: entry.lesson_number,
            coord,
            manual: entry.manual === true
          })
        }
      }
    }
  }

  return entries
})

function virtualEntryIndex(
  entries: VirtualEntryState[],
  planKey: string,
  from: DomainCycleSlotRef,
  lessonNumber: number
): number {
  const fromKey = cycleSlotKey(from)
  const matches: number[] = []
  entries.forEach((entry, index) => {
    if (entry.planKey === planKey && cycleSlotKey(entry.coord) === fromKey) {
      matches.push(index)
    }
  })
  if (matches.length === 0) return -1
  if (matches.length === 1) return matches[0] ?? -1

  const byDisplayedNumber = matches.find(index => (
    entries[index]?.lessonNumber === lessonNumber
  ))
  return byDisplayedNumber ?? matches[0] ?? -1
}

function renumberVirtualPlan(entries: VirtualEntryState[], planKey: string): void {
  const indices: number[] = []
  entries.forEach((entry, index) => {
    if (entry.planKey === planKey) indices.push(index)
  })
  indices.sort((a, b) => (
    (entries[a]?.lessonNumber ?? 0) - (entries[b]?.lessonNumber ?? 0)
  ))
  indices.forEach((index, order) => {
    const entry = entries[index]
    if (entry) entry.lessonNumber = order + 1
  })
}

const projectedVirtualEntries = computed<VirtualEntryState[]>(() => {
  const entries = baseVirtualEntries.value.map(entry => ({
    ...entry,
    coord: { ...entry.coord }
  })).sort((a, b) => (
    a.planKey.localeCompare(b.planKey) || a.lessonNumber - b.lessonNumber
  ))

  for (const operation of pendingVirtualOverrides.value) {
    if (operation.action === 'add') {
      if (!operation.to) continue
      let lastLesson = 0
      for (const entry of entries) {
        if (entry.planKey === operation.plan_key && entry.lessonNumber > lastLesson) {
          lastLesson = entry.lessonNumber
        }
      }
      entries.push({
        planKey: operation.plan_key,
        lessonNumber: lastLesson + 1,
        coord: { ...operation.to },
        manual: true,
        pendingAddUid: operation.uid
      })
      renumberVirtualPlan(entries, operation.plan_key)
      continue
    }

    if (!operation.from) continue
    const index = virtualEntryIndex(
      entries,
      operation.plan_key,
      operation.from,
      operation.lesson_number
    )
    if (index < 0) continue

    if (operation.action === 'remove') {
      entries.splice(index, 1)
      renumberVirtualPlan(entries, operation.plan_key)
      continue
    }

    if (operation.to) {
      const current = entries[index]
      if (current) {
        current.coord = { ...operation.to }
        current.manual = true
      }
    }
  }

  return entries
})

const virtualEntriesBySlotKey = computed(() => {
  const map = new Map<string, GridEntryView[]>()
  if (!isSandbox.value) return map

  for (const entry of projectedVirtualEntries.value) {
    const key = cycleSlotKey(entry.coord)
    const list = map.get(key) ?? []
    const title = virtualPlansByKey.value.get(entry.planKey)?.title ?? null
    list.push({
      key: `virtual:${entry.planKey}:${entry.lessonNumber}:${key}`,
      planId: null,
      courseId: null,
      planKey: entry.planKey,
      lessonNumber: entry.lessonNumber,
      manual: entry.manual,
      isLocal: false,
      coord: { ...entry.coord },
      pendingAddUid: entry.pendingAddUid,
      title
    })
    map.set(key, list)
  }

  return map
})

const saveVirtualOverridesPayload = computed<SandboxVirtualCycleOverride[]>(() => {
  const saved = savedVirtualOverrides.value.map((override): SandboxVirtualCycleOverride => ({
    plan_key: override.plan_key,
    lesson_number: override.lesson_number,
    action: override.action,
    ...(override.from ? { from: { ...override.from } } : {}),
    ...(override.to ? { to: { ...override.to } } : {})
  }))

  const pending = pendingVirtualOverrides.value.map((override): SandboxVirtualCycleOverride => ({
    plan_key: override.plan_key,
    lesson_number: override.lesson_number,
    action: override.action,
    ...(override.from ? { from: { ...override.from } } : {}),
    ...(override.to ? { to: { ...override.to } } : {})
  }))

  return [...saved, ...pending]
})

const overrideCellKeys = computed<Set<string>>(() => {
  const keys = new Set<string>()
  const add = (coord: DomainCycleSlotRef | null | undefined) => {
    if (coord) keys.add(cycleSlotKey(coord))
  }

  for (const override of savedOverrides.value) {
    add(override.from)
    add(override.to)
  }
  for (const addPending of pendingAdds.value) add(addPending.to)
  for (const override of savedVirtualOverrides.value) {
    add(override.from)
    add(override.to)
  }
  for (const override of pendingVirtualOverrides.value) {
    add(override.from)
    add(override.to)
  }

  return keys
})

function cellHasOverrides(coord: DomainCycleSlotRef | null | undefined): boolean {
  return Boolean(coord && overrideCellKeys.value.has(cycleSlotKey(coord)))
}

const saveOverridesPayload = computed<DomainCycleOverride[]>(() => {
  const saved = savedOverrides.value.map((override): DomainCycleOverride => ({
    plane_schedule_id: override.plane_schedule_id,
    course_id: override.course_id,
    lesson_number: override.lesson_number,
    action: override.action,
    ...(override.from ? { from: { ...override.from } } : {}),
    ...(override.to ? { to: { ...override.to } } : {})
  }))

  const pending = pendingAdds.value.map((add): DomainCycleOverride => ({
    plane_schedule_id: add.plane_schedule_id,
    course_id: add.course_id,
    lesson_number: add.lesson_number,
    action: 'add',
    to: { ...add.to }
  }))

  return [...saved, ...pending]
})

const weekGrids = computed<WeekGrid[]>(() => {
  const template = cycleTemplate.value
  if (!template) return []

  const extras = new Map<string, GridEntryView[]>()
  for (const add of pendingAdds.value) {
    const key = cycleSlotKey(add.to)
    const list = extras.get(key) ?? []
    list.push({
      key: 'local:' + add.key,
      planId: add.plane_schedule_id,
      courseId: add.course_id,
      lessonNumber: add.lesson_number,
      manual: true,
      isLocal: true,
      localId: add.key,
      title: courseTitles[add.course_id] ?? null
    })
    extras.set(key, list)
  }

  return template.weeks.map((week): WeekGrid => {
    const days = week.days.map(day => ({
      weekday: day.weekday,
      label: day.weekday_label || WEEKDAY_LABELS[day.weekday] || day.weekday
    }))

    const startTimes = new Set<string>()
    for (const day of week.days) {
      for (const slot of day.slots) {
        if (slot.start_local) startTimes.add(slot.start_local)
      }
    }

    const sortedTimes = Array.from(startTimes).sort((a, b) => a.localeCompare(b))

    const rows = sortedTimes.map((start): GridRow => ({
      start,
      cells: week.days.map((day): GridCell => {
        const label = day.weekday_label || WEEKDAY_LABELS[day.weekday] || day.weekday
        const slot = day.slots.find(item => item.start_local === start) ?? null
        if (!slot) return { weekday: day.weekday, label, slot: null }

        const weekNumber = slot.week ?? week.week
        const weekday = slot.weekday ?? day.weekday
        const slotNumber = typeof slot.slot === 'number' ? slot.slot : null
        const coord: DomainCycleSlotRef | null = slotNumber !== null
          ? { week: weekNumber, weekday, slot: slotNumber }
          : null
        const key = coord
          ? cycleSlotKey(coord)
          : `${weekNumber}:${weekday}:n:${slot.start_local}`

        const entries = slot.entries
          .filter(entry => !isSandbox.value || entry.kind !== 'sandbox')
          .map(entry => toGridEntry(entry))
        const extra = extras.get(key)
        if (extra?.length) entries.push(...extra)
        if (isSandbox.value) {
          const virtualEntries = virtualEntriesBySlotKey.value.get(key)
          if (virtualEntries?.length) entries.push(...virtualEntries)
        }

        const conflict = entries.length > 1
          ? (slot.conflict ?? 'В слоте более одного урока — возможен конфликт расписания.')
          : undefined

        return {
          weekday,
          label,
          slot: {
            key,
            coord,
            start_local: slot.start_local,
            end_local: slot.end_local,
            entries,
            conflict
          }
        }
      })
    }))

    return { week: week.week, days, rows }
  })
})

function cycleSlotKey(coord: DomainCycleSlotRef): string {
  return `${coord.week}:${coord.weekday}:${coord.slot}`
}

function toGridEntry(entry: DomainCycleEntry): GridEntryView {
  const planId = typeof entry.plane_schedule_id === 'number' ? entry.plane_schedule_id : null
  const plan = planId !== null ? plansById.value.get(planId) : undefined
  const courseId = typeof entry.object_id === 'number'
    ? entry.object_id
    : (plan?.object_id ?? null)
  const key = entry.kind === 'background'
    ? `bg:${entry.plane_schedule_id ?? 'p'}:${entry.lesson_id ?? entry.lesson_number}:${entry.lesson_number}`
    : `${entry.kind}:${entry.plan_key ?? 'x'}:${entry.lesson_number}`

  return {
    key,
    planId,
    courseId,
    planKey: entry.kind === 'sandbox' ? (entry.plan_key ?? null) : null,
    lessonNumber: entry.lesson_number,
    manual: entry.manual === true,
    isLocal: false,
    coord: null,
    title: entry.course_title ?? null
  }
}

function courseTitle(courseId: number | null | undefined): string {
  if (courseId === null || courseId === undefined) return 'Курс'
  return courseTitles[courseId] ?? (`Курс #${courseId}`)
}

function entryTitle(entry: GridEntryView): string {
  if (entry.planKey) {
    const plan = virtualPlansByKey.value.get(entry.planKey)
    if (plan?.title.trim()) return plan.title
    return entry.planKey
  }
  if (entry.courseId !== null && courseTitles[entry.courseId]) {
    return courseTitles[entry.courseId]!
  }
  if (entry.title) return entry.title
  if (entry.courseId !== null) return `Курс #${entry.courseId}`
  return 'Курс'
}

function rememberTemplateTitles(template: DomainCycleTemplate): void {
  for (const week of template.weeks) {
    for (const day of week.days) {
      for (const slot of day.slots) {
        for (const entry of slot.entries) {
          if (
            entry.kind !== 'background'
            || typeof entry.object_id !== 'number'
            || typeof entry.course_title !== 'string'
          ) {
            continue
          }
          const courseTitleValue = entry.course_title.trim()
          if (courseTitleValue && !courseTitles[entry.object_id]) {
            courseTitles[entry.object_id] = courseTitleValue
          }
        }
      }
    }
  }
}

async function ensureCourseTitles(courseIds: number[]): Promise<void> {
  const unique = Array.from(new Set(courseIds))
  const missing = unique.filter(id => !(id in courseTitles) && !pendingCourseTitles.has(id))

  await Promise.all(missing.map(async (id) => {
    pendingCourseTitles.add(id)
    try {
      const course = await api.get<{ title?: string }>('/courses/' + id, { silent: true })
      const courseTitleValue = typeof course?.title === 'string' ? course.title.trim() : ''
      if (courseTitleValue) courseTitles[id] = courseTitleValue
    } catch {
      // Название недоступно — в интерфейсе останется «Курс #id».
    } finally {
      pendingCourseTitles.delete(id)
    }
  }))
}

function sandboxStorageKey(domainId: number): string | null {
  const userId = user.value?.id
  if (!userId) return null
  return buildSandboxStorageKey(userId, domainId)
}

function readSandboxWorkspace(domainData: LearnDomain): SandboxWorkspace {
  const fallback = createSandboxDefaultWorkspace(domainData.timezone, 'today-week-end')
  if (!import.meta.client) return fallback

  const key = sandboxStorageKey(domainData.id)
  if (!key) return fallback

  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = parseSandboxWorkspace(raw)
    if (!parsed) return fallback
    if (parsed.domainRulesDraft === undefined) parsed.domainRulesDraft = null
    if (parsed.domainRulesBaseUpdatedAt === undefined) parsed.domainRulesBaseUpdatedAt = null
    if (!Array.isArray(parsed.virtualCycleOverrides)) parsed.virtualCycleOverrides = []
    const planKeys = new Set(parsed.plans.map(plan => plan.key))
    parsed.virtualCycleOverrides = parsed.virtualCycleOverrides.filter(override => planKeys.has(override.plan_key))
    return parsed
  } catch {
    return fallback
  }
}

function persistSandboxWorkspace(): boolean {
  if (!import.meta.client) return false
  const workspace = sandboxWorkspace.value
  const domainId = requestedDomainId.value
  if (!workspace || !domainId) return false
  const key = sandboxStorageKey(domainId)
  if (!key) return false

  try {
    localStorage.setItem(key, JSON.stringify(workspace))
    return true
  } catch {
    return false
  }
}

function virtualPlansForRequest() {
  return (sandboxWorkspace.value?.plans ?? []).map(plan => ({
    key: plan.key,
    title: plan.title,
    lessons_count: plan.lessonsCount,
    date_from: plan.dateFrom,
    rules: plan.rules
  }))
}

function cloneVirtualOverrides(
  overrides: SandboxVirtualCycleOverride[]
): SandboxVirtualCycleOverride[] {
  return JSON.parse(JSON.stringify(overrides)) as SandboxVirtualCycleOverride[]
}

function sandboxCycleTemplateBody(
  domainId: number,
  virtualOverrides: SandboxVirtualCycleOverride[]
) {
  const draft = sandboxWorkspace.value?.domainRulesDraft
  return {
    learn_domain_id: domainId,
    ...(draft ? { domain_rules: JSON.parse(JSON.stringify(draft)) } : {}),
    ...(virtualOverrides.length > 0
      ? { virtual_cycle_overrides: cloneVirtualOverrides(virtualOverrides) }
      : {}),
    virtual_plans: virtualPlansForRequest()
  }
}

async function loadPlans(domainId: number): Promise<void> {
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
    plans.value = items
    await ensureCourseTitles(items.map(plan => plan.object_id))
  } catch (error) {
    if (seq !== plansSeq) return
    plans.value = []
    plansError.value = getApiErrorMessage(error, 'Не удалось загрузить курсы домена')
  } finally {
    if (seq === plansSeq) plansLoading.value = false
  }
}

async function loadCycle(domainId: number, reloadOverrides = true): Promise<void> {
  const seq = ++cycleSeq
  cycleLoading.value = true
  templateError.value = null

  try {
    let template: DomainCycleTemplate

    if (isSandbox.value) {
      const virtualOverrides = cloneVirtualOverrides(
        sandboxWorkspace.value?.virtualCycleOverrides ?? []
      )
      template = await api.post<DomainCycleTemplate>(
        '/schedule/cycle-template',
        sandboxCycleTemplateBody(domainId, virtualOverrides),
        { refresh: true, silent: true }
      )

      if (seq !== cycleSeq) return

      const overrides = effectiveRules.value?.cycleOverrides
      savedOverrides.value = Array.isArray(overrides) ? overrides : []
      savedVirtualOverrides.value = virtualOverrides
    } else {
      const templatePromise = api.get<DomainCycleTemplate>('/schedule/cycle-template', {
        params: { learn_domain_id: domainId },
        refresh: true,
        silent: true
      })
      const overridesPromise = reloadOverrides
        ? api.get<DomainCycleOverridesResponse>('/learn-domains/' + domainId + '/cycle-overrides', {
            refresh: true,
            silent: true
          })
        : Promise.resolve<DomainCycleOverridesResponse | null>(null)

      const [resolvedTemplate, overrideResponse] = await Promise.all([templatePromise, overridesPromise])

      if (seq !== cycleSeq) return

      template = resolvedTemplate
      if (overrideResponse) {
        savedOverrides.value = Array.isArray(overrideResponse.overrides)
          ? overrideResponse.overrides
          : []
      }
    }

    cycleTemplate.value = template
    rememberTemplateTitles(template)
  } catch (error) {
    if (seq !== cycleSeq) return
    cycleTemplate.value = null
    templateError.value = getApiErrorMessage(error, 'Не удалось загрузить штамп расписания домена')
  } finally {
    if (seq === cycleSeq) cycleLoading.value = false
  }
}

async function loadDomain(): Promise<void> {
  const domainId = requestedDomainId.value
  const seq = ++domainSeq

  domainLoading.value = true
  domainError.value = null
  domain.value = null
  sandboxWorkspace.value = null
  plansSeq += 1
  cycleSeq += 1
  plans.value = []
  plansLoading.value = false
  plansError.value = null
  cycleTemplate.value = null
  cycleLoading.value = false
  templateError.value = null
  savedOverrides.value = []
  pendingAdds.value = []
  savedVirtualOverrides.value = []
  pendingVirtualOverrides.value = []
  saveError.value = null
  clearDrag()

  for (const key of Object.keys(courseTitles)) {
    Reflect.deleteProperty(courseTitles, key)
  }

  if (domainId === null) {
    domainError.value = 'В адресе не указан номер домена (?domain=…).'
    domainLoading.value = false
    return
  }

  try {
    const response = await api.get<LearnDomain>('/learn-domains/' + domainId, {
      refresh: true,
      silent: true
    })

    if (seq !== domainSeq) return

    if (isSandbox.value) {
      sandboxWorkspace.value = readSandboxWorkspace(response)
    }
    domain.value = response
    if (!isSandbox.value) void loadPlans(domainId)
    if (effectiveRules.value?.periodical?.enabled === true) {
      void loadCycle(domainId, true)
    }
  } catch (error) {
    if (seq !== domainSeq) return
    domainError.value = getApiErrorMessage(error, 'Не удалось загрузить домен')
  } finally {
    if (seq === domainSeq) domainLoading.value = false
  }
}

function retryPlans(): void {
  if (requestedDomainId.value === null) return
  void loadPlans(requestedDomainId.value)
}

function retryCycle(): void {
  if (requestedDomainId.value === null) return
  void loadCycle(requestedDomainId.value, true)
}

function nextLessonNumber(planId: number): number {
  let count = (planLessonNumbers.value.get(planId) ?? []).length
  for (const add of pendingAdds.value) {
    if (add.plane_schedule_id === planId) count += 1
  }
  return count + 1
}

function canAddPlan(plan: PlaneSchedule): boolean {
  if (!editorEnabled.value || plan.object !== 'course') return false
  if (!(plan.duration > 0)) return false
  return nextLessonNumber(plan.id) <= plan.duration
}

function nextVirtualLessonNumber(plan: SandboxPlanDraft): number | null {
  if (!Number.isInteger(plan.lessonsCount) || plan.lessonsCount < 1) return null
  const cellCount = projectedVirtualEntries.value
    .filter(entry => entry.planKey === plan.key).length
  if (cellCount >= plan.lessonsCount) return null
  return cellCount + 1
}

function canAddVirtualPlan(plan: SandboxPlanDraft): boolean {
  if (!editorEnabled.value || !isSandbox.value) return false
  return nextVirtualLessonNumber(plan) !== null
}

function canRemoveVirtualEntry(entry: GridEntryView): boolean {
  if (!isSandbox.value || !entry.planKey) return false
  return projectedVirtualEntries.value
    .filter(item => item.planKey === entry.planKey).length > 1
}

function isDraggingRealPlan(planId: number): boolean {
  const state = dragState.value
  return state?.kind === 'real-course' && state.planId === planId
}

function isDraggingVirtualPlan(planKey: string): boolean {
  const state = dragState.value
  return state?.kind === 'virtual-course' && state.planKey === planKey
}

function addPendingVirtualOverride(override: SandboxVirtualCycleOverride): void {
  pendingVirtualOverrides.value.push({
    ...override,
    from: override.from ? { ...override.from } : override.from,
    to: override.to ? { ...override.to } : override.to,
    uid: `vop-${Date.now()}-${++localVirtualOpCounter}`
  })
  saveError.value = null
}

function canDropSlot(slot: GridSlotView | null): boolean {
  if (!slot || !slot.coord || !editorEnabled.value) return false
  const payload = dragState.value
  if (!payload) return false

  if (payload.kind === 'real-course') {
    const plan = plansById.value.get(payload.planId)
    return plan ? canAddPlan(plan) : false
  }

  if (payload.kind === 'virtual-course') {
    if (!isSandbox.value) return false
    const plan = virtualPlansByKey.value.get(payload.planKey)
    return plan ? canAddVirtualPlan(plan) : false
  }

  if (!isSandbox.value || !virtualPlansByKey.value.has(payload.planKey)) return false
  return cycleSlotKey(payload.from) !== cycleSlotKey(slot.coord)
}

function dragHighlightClass(slot: GridSlotView | null): string {
  if (!slot || !canDropSlot(slot)) return ''
  return dragHoverSlotKey.value === slot.key
    ? 'ring-2 ring-inset ring-primary bg-primary/10'
    : 'ring-1 ring-inset ring-primary/30'
}

function clearDrag(): void {
  dragState.value = null
  dragHoverSlotKey.value = null
}

function onCourseDragStart(plan: PlaneSchedule, event: DragEvent): void {
  if (!canAddPlan(plan)) {
    event.preventDefault()
    return
  }

  dragState.value = { kind: 'real-course', planId: plan.id, courseId: plan.object_id }
  dragHoverSlotKey.value = null

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData('text/plain', 'grid-course:' + plan.id)
  }
}

function onVirtualCourseDragStart(plan: SandboxPlanDraft, event: DragEvent): void {
  if (!canAddVirtualPlan(plan)) {
    event.preventDefault()
    return
  }

  dragState.value = { kind: 'virtual-course', planKey: plan.key }
  dragHoverSlotKey.value = null

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData('text/plain', 'grid-virtual-course:' + plan.key)
  }
}

function onVirtualEntryDragStart(entry: GridEntryView, event: DragEvent): void {
  if (
    !isSandbox.value
    || !entry.planKey
    || !entry.coord
    || entry.pendingAddUid
    || !editorEnabled.value
  ) {
    event.preventDefault()
    return
  }

  dragState.value = {
    kind: 'virtual-entry',
    planKey: entry.planKey,
    lessonNumber: entry.lessonNumber,
    from: { ...entry.coord }
  }
  dragHoverSlotKey.value = null

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `grid-virtual-entry:${entry.planKey}:${entry.lessonNumber}`)
  }
}

function onCourseDragEnd(): void {
  clearDrag()
}

function onSlotDragOver(slot: GridSlotView | null, event: DragEvent): void {
  if (!slot || !canDropSlot(slot)) {
    if (slot && dragHoverSlotKey.value === slot.key) dragHoverSlotKey.value = null
    return
  }

  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = dragState.value?.kind === 'virtual-entry' ? 'move' : 'copy'
  }
  dragHoverSlotKey.value = slot.key
}

function onSlotDragLeave(event: DragEvent): void {
  const current = event.currentTarget as HTMLElement | null
  const related = event.relatedTarget
  if (current && related instanceof Node && current.contains(related)) return
  dragHoverSlotKey.value = null
}

function onSlotDrop(slot: GridSlotView | null, event: DragEvent): void {
  if (!slot) return

  if (!canDropSlot(slot)) {
    clearDrag()
    return
  }

  event.preventDefault()

  const payload = dragState.value
  const target = slot.coord
  if (!payload || !target) {
    clearDrag()
    return
  }

  const to = { week: target.week, weekday: target.weekday, slot: target.slot }

  if (payload.kind === 'real-course') {
    const plan = plansById.value.get(payload.planId)
    if (!plan) {
      clearDrag()
      return
    }

    const lessonNumber = nextLessonNumber(plan.id)
    if (!(plan.duration > 0) || lessonNumber > plan.duration) {
      clearDrag()
      return
    }

    pendingAdds.value.push({
      key: `local-${Date.now()}-${++localAddCounter}`,
      plane_schedule_id: plan.id,
      course_id: plan.object_id,
      lesson_number: lessonNumber,
      to
    })
    saveError.value = null
    clearDrag()
    return
  }

  if (payload.kind === 'virtual-course') {
    const plan = virtualPlansByKey.value.get(payload.planKey)
    const lessonNumber = plan ? nextVirtualLessonNumber(plan) : null
    if (!plan || lessonNumber === null) {
      clearDrag()
      return
    }

    addPendingVirtualOverride({
      plan_key: plan.key,
      lesson_number: lessonNumber,
      action: 'add',
      from: null,
      to
    })
    clearDrag()
    return
  }

  const source = { ...payload.from }
  if (cycleSlotKey(source) === cycleSlotKey(to)) {
    clearDrag()
    return
  }

  const swapTarget = slot.entries.length === 1 ? slot.entries[0] : null
  const canSwap = Boolean(
    swapTarget?.planKey
    && swapTarget.coord
    && !swapTarget.pendingAddUid
    && !(swapTarget.planKey === payload.planKey && swapTarget.lessonNumber === payload.lessonNumber)
  )

  addPendingVirtualOverride({
    plan_key: payload.planKey,
    lesson_number: payload.lessonNumber,
    action: 'move',
    from: source,
    to
  })

  if (canSwap && swapTarget) {
    addPendingVirtualOverride({
      plan_key: swapTarget.planKey!,
      lesson_number: swapTarget.lessonNumber,
      action: 'move',
      from: { ...swapTarget.coord! },
      to: { ...source }
    })
  }

  clearDrag()
}

function removePendingAdd(key: string): void {
  pendingAdds.value = pendingAdds.value.filter(add => add.key !== key)
}

function removeVirtualEntry(entry: GridEntryView): void {
  if (!isSandbox.value || !entry.planKey) return

  if (entry.pendingAddUid) {
    pendingVirtualOverrides.value = pendingVirtualOverrides.value.filter(
      operation => operation.uid !== entry.pendingAddUid
    )
    return
  }

  if (!entry.coord || !canRemoveVirtualEntry(entry)) return

  addPendingVirtualOverride({
    plan_key: entry.planKey,
    lesson_number: entry.lessonNumber,
    action: 'remove',
    from: { ...entry.coord },
    to: null
  })
}

function overrideTouchesKey(
  override: { from?: DomainCycleSlotRef | null, to?: DomainCycleSlotRef | null },
  key: string
): boolean {
  return Boolean(
    (override.from && cycleSlotKey(override.from) === key)
    || (override.to && cycleSlotKey(override.to) === key)
  )
}

function showCellReset(cell: GridCell): boolean {
  const coord = cell.slot?.coord
  if (!coord || !cellHasOverrides(coord)) return false
  return !cell.slot?.entries.some(entry => (
    entry.isLocal || (isSandbox.value && Boolean(entry.planKey))
  ))
}

function entryButtonTitle(
  entry: GridEntryView,
  coord: DomainCycleSlotRef | null | undefined
): string {
  if (cellHasOverrides(coord)) return 'Вернуть расчётное состояние ячейки'
  if (entry.isLocal) return 'Убрать добавленный урок'
  if (isSandbox.value && entry.planKey && !canRemoveVirtualEntry(entry)) {
    return 'Нельзя убрать последний урок курса'
  }
  return 'Убрать урок из штампа'
}

function entryButtonDisabled(
  entry: GridEntryView,
  coord: DomainCycleSlotRef | null | undefined
): boolean {
  if (cellHasOverrides(coord)) return false
  return isSandbox.value && Boolean(entry.planKey) && !canRemoveVirtualEntry(entry)
}

function handleEntryButton(
  entry: GridEntryView,
  coord: DomainCycleSlotRef | null | undefined
): void {
  if (cellHasOverrides(coord)) {
    void resetCell(coord)
    return
  }
  if (entry.isLocal && entry.localId) {
    removePendingAdd(entry.localId)
    return
  }
  if (isSandbox.value && entry.planKey) {
    removeVirtualEntry(entry)
  }
}

async function resetCell(coord: DomainCycleSlotRef | null | undefined): Promise<void> {
  const current = domain.value
  if (!current || !coord || !editorEnabled.value || resettingCellKey.value) return

  const key = cycleSlotKey(coord)
  resettingCellKey.value = key
  saveError.value = null

  const pendingRealBefore = pendingAdds.value.slice()
  const pendingVirtualBefore = pendingVirtualOverrides.value.slice()
  const savedRealBefore = savedOverrides.value.slice()
  const savedVirtualBefore = savedVirtualOverrides.value.slice()

  try {
    pendingAdds.value = pendingAdds.value.filter(add => cycleSlotKey(add.to) !== key)
    pendingVirtualOverrides.value = pendingVirtualOverrides.value.filter(
      override => !overrideTouchesKey(override, key)
    )

    const nextSavedReal = savedOverrides.value.filter(
      override => !overrideTouchesKey(override, key)
    )
    const nextSavedVirtual = savedVirtualOverrides.value.filter(
      override => !overrideTouchesKey(override, key)
    )
    const realChanged = nextSavedReal.length !== savedOverrides.value.length
    const virtualChanged = nextSavedVirtual.length !== savedVirtualOverrides.value.length

    if (isSandbox.value) {
      if (!realChanged && !virtualChanged) return

      const workspace = sandboxWorkspace.value
      if (!workspace) return

      if (virtualChanged) {
        workspace.virtualCycleOverrides = cloneVirtualOverrides(nextSavedVirtual)
      }

      if (realChanged) {
        const baseRules = workspace.domainRulesDraft
          ?? effectiveRules.value
          ?? ({ version: 1 } as DomainScheduleRules)
        const nextRules = JSON.parse(JSON.stringify(baseRules)) as DomainScheduleRules
        if (nextSavedReal.length > 0) {
          nextRules.cycleOverrides = JSON.parse(JSON.stringify(nextSavedReal)) as DomainCycleOverride[]
        } else {
          Reflect.deleteProperty(nextRules, 'cycleOverrides')
        }
        workspace.domainRulesDraft = nextRules
        if (!workspace.domainRulesBaseUpdatedAt) {
          workspace.domainRulesBaseUpdatedAt = current.updated_at ?? null
        }
      }

      sandboxWorkspace.value = workspace
      if (!persistSandboxWorkspace()) {
        throw new Error('Не удалось сохранить черновик в браузере. Проверьте доступность localStorage.')
      }

      savedVirtualOverrides.value = cloneVirtualOverrides(nextSavedVirtual)
      savedOverrides.value = JSON.parse(JSON.stringify(nextSavedReal)) as DomainCycleOverride[]
      await loadCycle(current.id, true)
      return
    }

    if (realChanged) {
      const response = await api.put<DomainCycleOverridesResponse>(
        '/learn-domains/' + current.id + '/cycle-overrides',
        { overrides: nextSavedReal },
        { silent: true }
      )
      savedOverrides.value = Array.isArray(response?.overrides)
        ? response.overrides
        : nextSavedReal
      await loadCycle(current.id, false)
    }
  } catch (error) {
    pendingAdds.value = pendingRealBefore
    pendingVirtualOverrides.value = pendingVirtualBefore
    savedOverrides.value = savedRealBefore
    savedVirtualOverrides.value = savedVirtualBefore
    saveError.value = getApiErrorMessage(error, 'Не удалось вернуть расчётное состояние ячейки')
    toast.add({
      title: 'Не удалось вернуть расчётное состояние',
      description: saveError.value,
      color: 'error'
    })
  } finally {
    resettingCellKey.value = null
  }
}

function openConflict(weekGrid: WeekGrid, cell: GridCell, slot: GridSlotView): void {
  if (!slot.conflict) return
  conflictContext.value = {
    title: `Неделя ${weekGrid.week}, ${cell.label}, ${slot.start_local}–${slot.end_local}`,
    text: slot.conflict
  }
  conflictOpen.value = true
}

async function saveChanges(): Promise<void> {
  const current = domain.value
  if (!current || saving.value || !isDirty.value || !editorEnabled.value) return

  saving.value = true
  saveError.value = null

  try {
    if (isSandbox.value) {
      const workspace = sandboxWorkspace.value
        ?? createSandboxDefaultWorkspace(current.timezone, 'today-week-end')
      const proposedOverrides = cloneVirtualOverrides(saveVirtualOverridesPayload.value)

      // Сначала проверяем правки расчётом и только потом пишем в localStorage:
      // невалидный virtual_cycle_override не должен остаться в черновике.
      const template = await api.post<DomainCycleTemplate>(
        '/schedule/cycle-template',
        sandboxCycleTemplateBody(current.id, proposedOverrides),
        { silent: true }
      )

      workspace.virtualCycleOverrides = proposedOverrides
      sandboxWorkspace.value = workspace

      if (!persistSandboxWorkspace()) {
        throw new Error('Не удалось сохранить черновик в браузере. Проверьте доступность localStorage.')
      }

      savedVirtualOverrides.value = cloneVirtualOverrides(proposedOverrides)
      pendingVirtualOverrides.value = []
      pendingAdds.value = []
      cycleTemplate.value = template
      rememberTemplateTitles(template)
      toast.add({
        title: 'Сохранено в черновике песочницы',
        description: 'Изменения не записаны в реальный домен',
        color: 'success'
      })
      return
    }

    const response = await api.put<DomainCycleOverridesResponse>(
      '/learn-domains/' + current.id + '/cycle-overrides',
      { overrides: saveOverridesPayload.value },
      { silent: true }
    )

    savedOverrides.value = Array.isArray(response?.overrides)
      ? response.overrides
      : saveOverridesPayload.value
    pendingAdds.value = []

    const changed = response?.changed_plan_ids?.length ?? 0
    toast.add({
      title: 'Сетка расписания сохранена',
      ...(changed > 0 ? { description: 'Пересчитано планов: ' + changed } : {}),
      color: 'success'
    })

    await loadCycle(current.id, false)
  } catch (error) {
    saveError.value = getApiErrorMessage(error, 'Не удалось сохранить сетку расписания')
    toast.add({
      title: 'Не удалось сохранить',
      description: saveError.value,
      color: 'error'
    })
  } finally {
    saving.value = false
  }
}

function goBackToDomain(): void {
  const path = isSandbox.value ? '/domains/sandbox' : '/domains'
  const id = domain.value?.id ?? requestedDomainId.value
  if (id) {
    void navigateTo({ path, query: { domain: String(id) } })
    return
  }
  void navigateTo(path)
}

watch(requestedDomainId, () => {
  void loadDomain()
}, { immediate: true })

onBeforeUnmount(() => {
  domainSeq += 1
  plansSeq += 1
  cycleSeq += 1
})
</script>

<template>
  <div>
    <ConstructPanels
      data-grid-panels
      :main-title="pageTitle"
      left-title="Курсы домена"
      right-title="Свойства домена"
      :display-left="true"
      :display-right="true"
      :display-viewport-selector="false"
      :default-left-width="300"
      :min-left-width="240"
      :max-left-width="520"
      :default-right-width="460"
      :min-right-width="360"
      :max-right-width="900"
    >
      <template #left>
        <div class="space-y-3 p-3">
          <UButton
            v-if="isSandbox"
            :to="{ path: '/domains/sandbox', query: requestedDomainId ? { domain: String(requestedDomainId) } : undefined }"
            icon="i-lucide-arrow-left"
            label="Вернуться в песочницу"
            color="neutral"
            variant="soft"
            size="md"
            block
          />

          <p
            v-if="editorEnabled"
            class="rounded-lg border border-default bg-elevated/30 px-2.5 py-2 text-xs leading-relaxed text-muted"
          >
            Перетащите название курса в нужный слот штампа — в него добавится
            следующий урок курса. Кнопка ↺ возвращает ячейку к расчётному состоянию.
          </p>

          <UAlert
            v-if="domainError"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="Не удалось открыть домен"
            :description="domainError"
          />

          <div
            v-else-if="domainLoading || (plansLoading && plans.length === 0)"
            class="space-y-2"
          >
            <USkeleton
              v-for="row in 4"
              :key="row"
              class="h-14 w-full rounded-lg"
            />
          </div>

          <template v-else-if="domain">
            <template v-if="isSandbox">
              <p
                v-if="virtualPlans.length === 0"
                class="py-4 text-center text-xs text-muted"
              >
                В песочнице пока нет виртуальных курсов. Добавьте курс в режиме песочницы.
              </p>

              <template v-else>
                <div
                  v-for="plan in virtualPlans"
                  :key="plan.key"
                  class="flex w-full items-center gap-2 rounded-lg border border-default bg-default px-2.5 py-2 text-left transition-colors"
                  :class="[
                    editorEnabled && canAddVirtualPlan(plan)
                      ? 'cursor-grab active:cursor-grabbing hover:border-primary/50 hover:bg-primary/5'
                      : 'opacity-60',
                    isDraggingVirtualPlan(plan.key) ? 'border-primary/60 bg-primary/5 opacity-70' : ''
                  ]"
                  :draggable="editorEnabled && canAddVirtualPlan(plan)"
                  :title="editorEnabled
                    ? (canAddVirtualPlan(plan)
                      ? 'Перетащите виртуальный курс в слот штампа'
                      : 'Все уроки курса уже в штампе')
                    : 'Редактирование доступно только для недельного периодического расписания'"
                  @dragstart="onVirtualCourseDragStart(plan, $event)"
                  @dragend="onCourseDragEnd"
                >
                  <UIcon
                    name="i-lucide-book-open"
                    class="size-4 shrink-0 text-primary"
                  />
                  <div class="min-w-0 flex-1">
                    <div class="truncate text-sm font-medium text-highlighted">
                      {{ plan.title || 'Без названия' }}
                    </div>
                    <div class="text-[11px] text-muted">
                      <template v-if="canAddVirtualPlan(plan)">
                        Следующий урок #{{ nextVirtualLessonNumber(plan) }} из {{ plan.lessonsCount }}
                      </template>
                      <template v-else>
                        Уроков в штампе: {{ plan.lessonsCount }}
                      </template>
                    </div>
                  </div>
                  <UIcon
                    v-if="editorEnabled && canAddVirtualPlan(plan)"
                    name="i-lucide-grip-vertical"
                    class="size-4 shrink-0 text-muted"
                  />
                </div>
              </template>
            </template>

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

              <p
                v-else-if="plans.length === 0"
                class="py-4 text-center text-xs text-muted"
              >
                В домене пока нет курсов
              </p>

              <template v-else>
                <div
                  v-for="plan in plans"
                  :key="plan.id"
                  class="flex w-full items-center gap-2 rounded-lg border border-default bg-default px-2.5 py-2 text-left transition-colors"
                  :class="[
                    editorEnabled && canAddPlan(plan)
                      ? 'cursor-grab active:cursor-grabbing hover:border-primary/50 hover:bg-primary/5'
                      : 'opacity-60',
                    isDraggingRealPlan(plan.id) ? 'border-primary/60 bg-primary/5 opacity-70' : ''
                  ]"
                  :draggable="editorEnabled && canAddPlan(plan)"
                  :title="editorEnabled
                    ? (canAddPlan(plan)
                      ? 'Перетащите курс в слот штампа'
                      : 'Все уроки курса уже в штампе')
                    : 'Редактирование доступно только для недельного периодического расписания'"
                  @dragstart="onCourseDragStart(plan, $event)"
                  @dragend="onCourseDragEnd"
                >
                  <UIcon
                    name="i-lucide-book-open"
                    class="size-4 shrink-0 text-primary"
                  />
                  <div class="min-w-0 flex-1">
                    <div class="truncate text-sm font-medium text-highlighted">
                      {{ courseTitle(plan.object_id) }}
                    </div>
                    <div class="text-[11px] text-muted">
                      <template v-if="canAddPlan(plan)">
                        Следующий урок #{{ nextLessonNumber(plan.id) }} из {{ plan.duration }}
                      </template>
                      <template v-else>
                        Уроков в штампе: {{ plan.duration }}
                      </template>
                    </div>
                  </div>
                  <UIcon
                    v-if="editorEnabled && canAddPlan(plan)"
                    name="i-lucide-grip-vertical"
                    class="size-4 shrink-0 text-muted"
                  />
                </div>
              </template>
            </template>
          </template>
        </div>
      </template>

      <template #main>
        <div class="space-y-4 p-4 sm:p-6">
          <UAlert
            v-if="domainError"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="Не удалось открыть домен"
            :description="domainError"
          />

          <div
            v-else-if="domainLoading"
            class="space-y-3"
          >
            <USkeleton class="h-8 w-64 rounded-md" />
            <USkeleton class="h-48 w-full rounded-lg" />
          </div>

          <template v-else-if="domain">
            <UAlert
              v-if="!isPeriodical"
              color="warning"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              title="Домен не использует периодическое расписание"
              description="Редактирование сетки доступно только для домена с включённой периодичностью."
            >
              <template #actions>
                <UButton
                  :to="{ path: '/domains', query: { domain: String(domain.id) } }"
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="К свойствам домена"
                />
              </template>
            </UAlert>

            <template v-else>
              <UAlert
                v-if="templateError"
                color="error"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                title="Не удалось загрузить штамп расписания"
                :description="templateError"
              >
                <template #actions>
                  <UButton
                    color="neutral"
                    variant="soft"
                    size="xs"
                    label="Повторить"
                    @click="retryCycle"
                  />
                </template>
              </UAlert>

              <div
                v-else-if="cycleLoading && !cycleTemplate"
                class="space-y-3"
              >
                <USkeleton class="h-8 w-72 rounded-md" />
                <USkeleton class="h-64 w-full rounded-lg" />
              </div>

              <template v-else-if="cycleTemplate">
                <UAlert
                  v-if="!isWeekPeriod"
                  color="warning"
                  variant="subtle"
                  icon="i-lucide-triangle-alert"
                  title="Ручное редактирование штампа недоступно"
                  description="Перестановки и добавление уроков в штампе поддерживаются только для периодического домена с периодом «неделя»."
                />

                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    color="primary"
                    variant="subtle"
                    size="sm"
                  >
                    Цикл: {{ cycleTemplate.period_length }} нед.
                  </UBadge>
                  <UBadge
                    color="neutral"
                    variant="subtle"
                    size="sm"
                  >
                    {{ cycleTemplate.timezone }}
                  </UBadge>
                  <UBadge
                    :color="isDirty ? 'warning' : 'neutral'"
                    variant="subtle"
                    size="sm"
                  >
                    {{ isDirty ? 'Есть несохранённые изменения' : 'Без изменений' }}
                  </UBadge>
                </div>

                <p
                  v-if="editorEnabled"
                  class="text-xs leading-relaxed text-muted"
                >
                  Названия курсов из левой панели перетаскиваются в слоты штампа.
                  Уроки на сетке показаны без конкретных дат.
                </p>

                <div
                  v-if="weekGrids.length === 0"
                  class="rounded-lg border border-dashed border-default p-6 text-center text-sm text-muted"
                >
                  В штампе нет слотов для отображения
                </div>

                <div
                  v-else
                  class="space-y-6"
                >
                  <section
                    v-for="weekGrid in weekGrids"
                    :key="weekGrid.week"
                  >
                    <h3 class="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                      Неделя {{ weekGrid.week }}
                    </h3>

                    <div class="overflow-hidden">
                      <div
                        class="grid"
                        :style="{ gridTemplateColumns: '64px repeat(' + weekGrid.days.length + ', minmax(0, 1fr))' }"
                      >
                        <div class="border-b border-r border-default px-2 py-2" />

                        <div
                          v-for="(day, dayIndex) in weekGrid.days"
                          :key="day.weekday"
                          class="border-b border-default px-2 py-2"
                          :class="dayIndex === weekGrid.days.length - 1 ? '' : 'border-r'"
                        >
                          <span
                            class="text-sm font-bold leading-none"
                            :class="day.weekday === 'SA' || day.weekday === 'SU'
                              ? 'text-error'
                              : 'text-highlighted'"
                          >
                            {{ day.label }}
                          </span>
                        </div>

                        <template
                          v-for="(row, rowIndex) in weekGrid.rows"
                          :key="row.start"
                        >
                          <div
                            class="border-r border-default px-2 py-1 text-right font-mono text-[11px] tabular-nums text-muted"
                            :class="rowIndex === weekGrid.rows.length - 1 ? '' : 'border-b'"
                          >
                            {{ row.start }}
                          </div>

                          <div
                            v-for="(cell, cellIndex) in row.cells"
                            :key="cell.weekday"
                            class="min-h-10 min-w-0 border-default p-1 transition-colors"
                            :class="[
                              cellIndex === row.cells.length - 1 ? '' : 'border-r',
                              rowIndex === weekGrid.rows.length - 1 ? '' : 'border-b',
                              dragHighlightClass(cell.slot)
                            ]"
                            @dragover="onSlotDragOver(cell.slot, $event)"
                            @dragleave="onSlotDragLeave"
                            @drop="onSlotDrop(cell.slot, $event)"
                          >
                            <div
                              v-if="cell.slot && cell.slot.entries.length > 0"
                              class="flex min-w-0 items-start gap-1"
                            >
                              <div
                                data-slot-scroll
                                class="min-w-0 flex-1 space-y-1 overflow-x-auto"
                              >
                                <div
                                  v-for="entry in cell.slot.entries"
                                  :key="entry.key"
                                  class="flex w-max min-w-full items-center gap-1.5 whitespace-nowrap rounded-sm border px-1.5 py-1 text-xs"
                                  :class="[
                                    entry.isLocal
                                      ? 'border-primary/50 bg-primary/5'
                                      : 'border-default/50 bg-elevated/20',
                                    isSandbox && entry.planKey
                                      ? 'cursor-grab active:cursor-grabbing'
                                      : ''
                                  ]"
                                  :draggable="isSandbox && !!entry.planKey && !entry.pendingAddUid && editorEnabled"
                                  @dragstart="onVirtualEntryDragStart(entry, $event)"
                                  @dragend="onCourseDragEnd"
                                >
                                  <span
                                    class="size-2 shrink-0 rounded-full bg-primary"
                                    aria-hidden="true"
                                  />
                                  <span class="font-medium text-highlighted">
                                    {{ entryTitle(entry) }}
                                  </span>
                                  <span class="text-[11px] text-muted">
                                    · урок {{ entry.lessonNumber }}
                                  </span>
                                  <UIcon
                                    v-if="entry.manual && !entry.isLocal"
                                    name="i-lucide-pin"
                                    class="size-3 shrink-0 text-muted"
                                    title="Урок поставлен вручную"
                                  />
                                  <button
                                    v-if="entry.isLocal && entry.localId"
                                    type="button"
                                    class="inline-flex shrink-0 cursor-pointer items-center rounded p-0.5 text-muted transition-colors hover:bg-error/10 hover:text-error"
                                    :title="entryButtonTitle(entry, cell.slot.coord)"
                                    :aria-label="entryButtonTitle(entry, cell.slot.coord)"
                                    @mousedown.stop
                                    @dragstart.prevent.stop
                                    @click.stop="handleEntryButton(entry, cell.slot.coord)"
                                  >
                                    <UIcon
                                      :name="cellHasOverrides(cell.slot.coord) ? 'i-lucide-rotate-ccw' : 'i-lucide-x'"
                                      class="size-3"
                                    />
                                  </button>
                                  <button
                                    v-if="isSandbox && entry.planKey"
                                    type="button"
                                    draggable="false"
                                    class="inline-flex shrink-0 cursor-pointer items-center rounded p-0.5 text-muted transition-colors hover:bg-error/10 hover:text-error disabled:cursor-not-allowed disabled:opacity-40"
                                    :disabled="entryButtonDisabled(entry, cell.slot.coord)"
                                    :title="entryButtonTitle(entry, cell.slot.coord)"
                                    :aria-label="entryButtonTitle(entry, cell.slot.coord)"
                                    @mousedown.stop
                                    @dragstart.prevent.stop
                                    @click.stop="handleEntryButton(entry, cell.slot.coord)"
                                  >
                                    <UIcon
                                      :name="cellHasOverrides(cell.slot.coord) ? 'i-lucide-rotate-ccw' : 'i-lucide-x'"
                                      class="size-3"
                                    />
                                  </button>
                                </div>
                              </div>

                              <button
                                v-if="cell.slot.conflict"
                                type="button"
                                class="inline-flex shrink-0 cursor-pointer items-center rounded p-0.5 text-warning transition-colors hover:bg-warning/10"
                                title="Конфликт в слоте"
                                aria-label="Конфликт в слоте"
                                @click.stop="openConflict(weekGrid, cell, cell.slot)"
                              >
                                <UIcon
                                  name="i-lucide-triangle-alert"
                                  class="size-3.5"
                                />
                              </button>
                              <button
                                v-if="showCellReset(cell)"
                                type="button"
                                class="inline-flex shrink-0 cursor-pointer items-center rounded p-0.5 text-muted transition-colors hover:bg-primary/10 hover:text-primary"
                                title="Вернуть расчётное состояние ячейки"
                                aria-label="Вернуть расчётное состояние ячейки"
                                @click.stop="resetCell(cell.slot.coord)"
                              >
                                <UIcon
                                  name="i-lucide-rotate-ccw"
                                  class="size-3.5"
                                />
                              </button>
                            </div>

                            <div
                              v-else-if="cell.slot"
                              class="flex min-h-8 items-center justify-center gap-1"
                            >
                              <UIcon
                                v-if="dragState && canDropSlot(cell.slot)"
                                name="i-lucide-plus"
                                class="size-3.5 text-primary/70"
                              />
                              <button
                                v-if="showCellReset(cell)"
                                type="button"
                                class="inline-flex cursor-pointer items-center rounded p-0.5 text-muted transition-colors hover:bg-primary/10 hover:text-primary"
                                title="Вернуть расчётное состояние ячейки"
                                aria-label="Вернуть расчётное состояние ячейки"
                                @click.stop="resetCell(cell.slot.coord)"
                              >
                                <UIcon
                                  name="i-lucide-rotate-ccw"
                                  class="size-3.5"
                                />
                              </button>
                            </div>
                          </div>
                        </template>
                      </div>
                    </div>
                  </section>
                </div>

                <div class="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-default bg-default/95 p-4 backdrop-blur sm:-mx-6 sm:px-6">
                  <UAlert
                    v-if="saveError"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    class="mb-3"
                    :description="saveError"
                  />

                  <UButton
                    block
                    size="lg"
                    icon="i-lucide-save"
                    label="Сохранить изменения в сетке расписания домена"
                    :loading="saving"
                    :disabled="!isDirty || saving || !editorEnabled"
                    @click="saveChanges"
                  />

                  <p class="mt-2 text-center text-xs text-muted">
                    <template v-if="isSandbox">
                      Изменения сохранятся только в черновике песочницы и не затронут реальный домен.
                    </template>
                    <template v-else>
                      Изменения применятся ко всем циклам расписания домена.
                    </template>
                  </p>
                </div>
              </template>
            </template>
          </template>
        </div>
      </template>

      <template #right>
        <SettingsPanel
          v-if="domain"
          :domain="domain"
          :draft="isSandbox"
          :initial-rules="isSandbox ? effectiveRules : null"
          disabled
          @close="goBackToDomain"
        />

        <div
          v-else-if="domainLoading"
          class="space-y-3 p-3"
        >
          <USkeleton class="h-5 w-40" />
          <USkeleton class="h-10 w-full" />
          <USkeleton class="h-20 w-full" />
        </div>

        <div
          v-else
          class="p-3"
        >
          <UAlert
            v-if="domainError"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="Свойства домена недоступны"
            :description="domainError"
          />
        </div>
      </template>
    </ConstructPanels>

    <UModal
      v-model:open="conflictOpen"
      title="Конфликт в слоте"
      :description="conflictContext?.title"
      :ui="{ content: 'max-w-lg' }"
    >
      <template #body>
        <div
          v-if="conflictContext"
          class="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3"
        >
          <UIcon
            name="i-lucide-triangle-alert"
            class="mt-0.5 size-4 shrink-0 text-warning"
          />
          <div class="min-w-0 space-y-1.5 text-sm leading-relaxed text-highlighted">
            <p
              v-for="(paragraph, index) in conflictParagraphs"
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
  </div>
</template>

<style scoped>
[data-slot-scroll] {
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

[data-slot-scroll]::-webkit-scrollbar {
  display: none;
}
</style>
