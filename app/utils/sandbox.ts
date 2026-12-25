// app/utils/sandbox.ts

import type { CalendarDateTime, DateValue } from '@internationalized/date'
import { CalendarDateTime as CalendarDateTimeClass, ZonedDateTime, now as getNow, parseAbsolute, parseDate, toCalendarDateTime, today } from '@internationalized/date'
import type { SandboxPlanDraft, SandboxPlanRules, SandboxViewPeriod, SandboxWorkspace } from '~/types/sandbox'
import type { WeekdayCode } from '~/types/domain'

const WEEKDAY_CODES: WeekdayCode[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
const WEEKDAY_LABELS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']

export const SANDBOX_MAX_PLANS = 20
export const SANDBOX_MAX_LESSONS = 500
export const SANDBOX_MAX_PLAN_LESSONS = 200
export const SANDBOX_MAX_WINDOW_DAYS = 366

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function buildSandboxStorageKey(userId: number, domainId: number): string {
  return `stedam:sandbox:v1:${userId}:${domainId}`
}

export function isValidSandboxLocalDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  try {
    parseDate(value)
    return true
  } catch {
    return false
  }
}

export function todayInTimeZone(timeZone: string): string {
  try {
    return today(timeZone).toString()
  } catch {
    return today('UTC').toString()
  }
}

export function addDaysToSandboxLocalDate(date: string, days: number): string {
  try {
    return parseDate(date).add({ days }).toString()
  } catch {
    return date
  }
}

export function sandboxLocalDateStartIso(date: string, timeZone: string): string {
  try {
    return parseDate(date).toDate(timeZone).toISOString()
  } catch {
    return ''
  }
}

export function sandboxLocalDateEndIso(date: string, timeZone: string): string {
  try {
    return parseDate(date).add({ days: 1 }).toDate(timeZone).toISOString()
  } catch {
    return ''
  }
}

export function sandboxDaysBetween(from: string, to: string): number {
  try {
    const fromMs = parseDate(from).toDate('UTC').getTime()
    const toMs = parseDate(to).toDate('UTC').getTime()
    return Math.round((toMs - fromMs) / 86400000) + 1
  } catch {
    return Number.NaN
  }
}

export function sandboxWeekStart(date: string): string {
  try {
    const offset = (parseDate(date).toDate('UTC').getUTCDay() + 6) % 7
    return parseDate(date).add({ days: -offset }).toString()
  } catch {
    return date
  }
}

export function sandboxWeekdayLabel(date: string): string {
  try {
    return WEEKDAY_LABELS[parseDate(date).toDate('UTC').getUTCDay()] ?? ''
  } catch {
    return ''
  }
}

export function sandboxWeekEnd(date: string): string {
  return addDaysToSandboxLocalDate(sandboxWeekStart(date), 6)
}

export function sandboxMonthStart(date: string): string {
  try {
    return parseDate(date).set({ day: 1 }).toString()
  } catch {
    return date
  }
}

export function sandboxMonthEnd(date: string): string {
  try {
    return parseDate(date).set({ day: 1 }).add({ months: 1 }).subtract({ days: 1 }).toString()
  } catch {
    return date
  }
}

export function resolveSandboxViewPeriod(
  timeZone: string,
  mode: SandboxViewPeriod
): { viewFrom: string, viewTo: string } {
  const root = todayInTimeZone(timeZone)

  switch (mode) {
    case 'today-tomorrow':
      return {
        viewFrom: root,
        viewTo: addDaysToSandboxLocalDate(root, 1)
      }
    case 'current-month':
      return {
        viewFrom: sandboxMonthStart(root),
        viewTo: sandboxMonthEnd(root)
      }
    case 'today-week-end':
      return {
        viewFrom: sandboxWeekStart(root),
        viewTo: sandboxWeekEnd(root)
      }
    case 'custom':
    default:
      return {
        viewFrom: root,
        viewTo: sandboxWeekEnd(root)
      }
  }
}

export function formatSandboxLocalDate(date: string): string {
  try {
    const value = parseDate(date)
    return `${String(value.day).padStart(2, '0')}.${String(value.month).padStart(2, '0')}.${value.year}`
  } catch {
    return date
  }
}

export function sandboxDateParts(date: string): { day: string, rest: string } {
  const [day = '', ...rest] = formatSandboxLocalDate(date).split('.')
  return {
    day,
    rest: rest.length > 0 ? `.${rest.join('.')}` : ''
  }
}

export function isSandboxWeekend(date: string): boolean {
  const label = sandboxWeekdayLabel(date)
  return label === 'Сб' || label === 'Вс'
}

export function createSandboxDefaultWorkspace(
  timeZone: string,
  viewMode: SandboxViewPeriod = 'today-week-end'
): SandboxWorkspace {
  const mode = viewMode === 'custom' ? 'today-week-end' : viewMode
  const range = resolveSandboxViewPeriod(timeZone, mode)

  return {
    version: 1,
    viewFrom: range.viewFrom,
    viewTo: range.viewTo,
    viewMode: mode,
    plans: [],
    colorCursor: 0,
    domainRulesDraft: null,
    domainRulesBaseUpdatedAt: null,
    virtualCycleOverrides: []
  }
}

export function sandboxIsoToLocalDate(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date)

    const year = parts.find(part => part.type === 'year')?.value
    const month = parts.find(part => part.type === 'month')?.value
    const day = parts.find(part => part.type === 'day')?.value
    return year && month && day ? `${year}-${month}-${day}` : ''
  } catch {
    return ''
  }
}

export function formatSandboxDateTime(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'

  try {
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(date)
  } catch {
    return date.toLocaleString('ru-RU')
  }
}

export function formatSandboxDateTimeWithWeekday(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'

  try {
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone,
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(date)
  } catch {
    return formatSandboxDateTime(iso, timeZone)
  }
}

export function sandboxIsoToCalendarDateTime(iso: string, timeZone: string): CalendarDateTime | null {
  try {
    return toCalendarDateTime(parseAbsolute(iso, timeZone))
  } catch {
    return null
  }
}

export function sandboxCalendarDateTimeToIso(value: DateValue, timeZone: string): string {
  if (value instanceof ZonedDateTime) return value.toDate().toISOString()
  if (value instanceof CalendarDateTimeClass) return value.toDate(timeZone).toISOString()
  return value.toDate(timeZone).toISOString()
}

/** Текущее локальное время домена, округлённое вверх до следующего часа. */
export function createSandboxDefaultStart(timeZone: string): CalendarDateTime {
  const localNow = toCalendarDateTime(getNow(timeZone))
  const rounded = localNow.set({ minute: 0, second: 0, millisecond: 0 })
  const hasRemainder = localNow.minute > 0 || localNow.second > 0 || localNow.millisecond > 0
  return hasRemainder ? rounded.add({ hours: 1 }) : rounded
}

export function createSandboxPlanKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `vp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function isWindowList(value: unknown): value is Array<{ from: string, to: string }> {
  if (!Array.isArray(value)) return false
  return value.every((item) => {
    if (!isRecord(item)) return false
    return typeof item.from === 'string' && typeof item.to === 'string'
  })
}

export function isSandboxPlanRules(value: unknown): value is SandboxPlanRules {
  if (Array.isArray(value)) return value.length === 0
  if (!isRecord(value) || value.version !== 1) return false

  const allowed = new Set([
    'version',
    'exceptions',
    'limits',
    'aggregation',
    'preferences',
    'weeklyRhythm',
    'manualSchedules'
  ])
  if (Object.keys(value).some(key => !allowed.has(key))) return false

  if (value.exceptions !== undefined) {
    if (!Array.isArray(value.exceptions)) return false
    for (const row of value.exceptions) {
      if (!isRecord(row) || !isValidSandboxLocalDate(row.date)) return false
      if (row.windows !== undefined && !isWindowList(row.windows)) return false
    }
  }

  if (value.limits !== undefined) {
    if (!isRecord(value.limits)) return false
    const limitsAllowed = new Set(['max_lessons_per_day', 'max_lessons_per_week'])
    if (Object.keys(value.limits).some(key => !limitsAllowed.has(key))) return false
    for (const key of ['max_lessons_per_day', 'max_lessons_per_week']) {
      const item = value.limits[key]
      if (item !== undefined && (!Number.isInteger(item) || (item as number) < 1)) return false
    }
  }

  if (value.aggregation !== undefined) {
    if (!isRecord(value.aggregation)) return false
    const aggregationAllowed = new Set(['size', 'min_days_between', 'min_lessons_between'])
    if (Object.keys(value.aggregation).some(key => !aggregationAllowed.has(key))) return false
    if (value.aggregation.size !== undefined
      && (!Number.isInteger(value.aggregation.size) || (value.aggregation.size as number) < 1)) {
      return false
    }
    for (const key of ['min_days_between', 'min_lessons_between']) {
      const item = value.aggregation[key]
      if (item !== undefined && (!Number.isInteger(item) || (item as number) < 0)) return false
    }
  }

  if (value.preferences !== undefined) {
    if (!isRecord(value.preferences)) return false
    const prefAllowed = new Set(['day_position', 'week_position'])
    if (Object.keys(value.preferences).some(key => !prefAllowed.has(key))) return false
    for (const key of ['day_position', 'week_position']) {
      const pref = value.preferences[key]
      if (pref === undefined) continue
      if (!isRecord(pref)) return false
      const prefKeys = Object.keys(pref)
      if (prefKeys.some(k => k !== 'value' && k !== 'weight')) return false
      if (typeof pref.value !== 'number' || pref.value < 0 || pref.value > 1) return false
      if (pref.weight !== undefined && (typeof pref.weight !== 'number' || pref.weight < 0)) return false
    }
  }

  if (value.weeklyRhythm !== undefined) {
    if (!isRecord(value.weeklyRhythm)) return false
    for (const [day, rawNumbers] of Object.entries(value.weeklyRhythm)) {
      if (!WEEKDAY_CODES.includes(day as WeekdayCode)) return false
      if (!Array.isArray(rawNumbers)) return false
      const seen = new Set<number>()
      for (const number of rawNumbers) {
        if (!Number.isInteger(number) || (number as number) < 1 || seen.has(number)) return false
        seen.add(number)
      }
    }
  }

  if (value.manualSchedules !== undefined) {
    if (!isRecord(value.manualSchedules)) return false
    for (const [key, item] of Object.entries(value.manualSchedules)) {
      if (!/^.+:\d+$/.test(key)) return false
      if (typeof item !== 'string' || Number.isNaN(Date.parse(item))) return false
    }
  }

  return true
}

export function isSandboxPlanDraft(value: unknown): value is SandboxPlanDraft {
  if (!isRecord(value)) return false
  if (typeof value.key !== 'string' || value.key.length === 0 || value.key.length > 64) return false
  if (typeof value.title !== 'string' || value.title.length === 0 || value.title.length > 120) return false
  if (!Number.isInteger(value.lessonsCount)) return false
  const lessons = value.lessonsCount as number
  if (lessons < 1 || lessons > SANDBOX_MAX_PLAN_LESSONS) return false
  if (typeof value.dateFrom !== 'string' || Number.isNaN(Date.parse(value.dateFrom))) return false
  if (!isSandboxPlanRules(value.rules)) return false
  if (!Number.isInteger(value.colorIndex) || (value.colorIndex as number) < 0) return false
  return true
}

function isSandboxSlotRef(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!Number.isInteger(value.week) || (value.week as number) < 1) return false
  if (typeof value.weekday !== 'string' || !WEEKDAY_CODES.includes(value.weekday as WeekdayCode)) return false
  if (!Number.isInteger(value.slot) || (value.slot as number) < 1) return false
  return true
}

export function isSandboxVirtualCycleOverride(value: unknown): value is SandboxVirtualCycleOverride {
  if (!isRecord(value)) return false
  if (typeof value.plan_key !== 'string' || value.plan_key.trim().length === 0) return false
  if (!Number.isInteger(value.lesson_number) || (value.lesson_number as number) < 1) return false
  if (value.action !== 'move' && value.action !== 'remove' && value.action !== 'add') return false

  const from = value.from === null || value.from === undefined ? null : value.from
  const to = value.to === null || value.to === undefined ? null : value.to
  if (from !== null && !isSandboxSlotRef(from)) return false
  if (to !== null && !isSandboxSlotRef(to)) return false

  if (value.action === 'move') return from !== null && to !== null
  if (value.action === 'remove') return from !== null && to === null
  return from === null && to !== null
}

export function isSandboxWorkspace(value: unknown): value is SandboxWorkspace {
  if (!isRecord(value) || value.version !== 1) return false
  if (!isValidSandboxLocalDate(value.viewFrom) || !isValidSandboxLocalDate(value.viewTo)) return false
  if (value.viewFrom > value.viewTo) return false
  if (
    value.viewMode !== 'today-tomorrow'
    && value.viewMode !== 'today-week-end'
    && value.viewMode !== 'current-month'
    && value.viewMode !== 'custom'
  ) return false

  const windowDays = sandboxDaysBetween(value.viewFrom, value.viewTo)
  if (!Number.isFinite(windowDays) || windowDays > SANDBOX_MAX_WINDOW_DAYS) return false

  if (!Array.isArray(value.plans) || value.plans.length > SANDBOX_MAX_PLANS) return false
  if (!Number.isInteger(value.colorCursor) || (value.colorCursor as number) < 0) return false

  if (value.domainRulesDraft !== undefined && value.domainRulesDraft !== null) {
    if (!isRecord(value.domainRulesDraft) || value.domainRulesDraft.version !== 1) return false
  }
  if (
    value.domainRulesBaseUpdatedAt !== undefined
    && value.domainRulesBaseUpdatedAt !== null
    && typeof value.domainRulesBaseUpdatedAt !== 'string'
  ) return false
  if (value.virtualCycleOverrides !== undefined) {
    if (!Array.isArray(value.virtualCycleOverrides) || value.virtualCycleOverrides.length > 500) return false
    for (const override of value.virtualCycleOverrides) {
      if (!isSandboxVirtualCycleOverride(override)) return false
    }
  }

  const keys = new Set<string>()
  let totalLessons = 0
  for (const plan of value.plans) {
    if (!isSandboxPlanDraft(plan)) return false
    if (keys.has(plan.key)) return false
    keys.add(plan.key)
    totalLessons += plan.lessonsCount
    if (totalLessons > SANDBOX_MAX_LESSONS) return false
  }

  return true
}

/** Убирает устаревшую недельную доступность из старых черновиков планов. */
function stripLegacyPlanAvailability(value: unknown): void {
  if (!isRecord(value) || !Array.isArray(value.plans)) return

  for (const plan of value.plans) {
    if (!isRecord(plan) || !isRecord(plan.rules)) continue

    delete plan.rules.availability
    const keys = Object.keys(plan.rules)
    if (keys.length === 0 || (keys.length === 1 && keys[0] === 'version')) {
      plan.rules = []
    }
  }
}

export function parseSandboxWorkspace(raw: string): SandboxWorkspace | null {
  try {
    const value: unknown = JSON.parse(raw)
    stripLegacyPlanAvailability(value)
    if (isRecord(value) && value.viewMode === undefined) {
      value.viewMode = 'custom'
    }
    if (isRecord(value) && value.domainRulesDraft !== undefined && value.domainRulesDraft !== null) {
      const draft = value.domainRulesDraft
      if (!isRecord(draft) || draft.version !== 1) {
        delete value.domainRulesDraft
        delete value.domainRulesBaseUpdatedAt
      }
    }
    if (isRecord(value) && value.virtualCycleOverrides !== undefined && !Array.isArray(value.virtualCycleOverrides)) {
      delete value.virtualCycleOverrides
    }
    if (isRecord(value) && Array.isArray(value.virtualCycleOverrides)) {
      const planKeys = new Set<string>()
      if (Array.isArray(value.plans)) {
        for (const plan of value.plans) {
          if (isSandboxPlanDraft(plan)) planKeys.add(plan.key)
        }
      }
      value.virtualCycleOverrides = value.virtualCycleOverrides.filter(entry => (
        isSandboxVirtualCycleOverride(entry) && planKeys.has(entry.plan_key)
      ))
    }
    return isSandboxWorkspace(value) ? value : null
  } catch {
    return null
  }
}
