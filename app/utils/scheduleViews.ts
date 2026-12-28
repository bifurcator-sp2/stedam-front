// app/utils/scheduleViews.ts

import type { SandboxViewPeriod } from '~/types/sandbox'
import {
  addDaysToSandboxLocalDate,
  formatSandboxLocalDate,
  sandboxLocalDateEndIso,
  sandboxLocalDateStartIso,
  sandboxWeekStart
} from '~/utils/sandbox'

/** Слот в формате, общем для матрицы расписания и предпросмотра песочницы. */
export interface ScheduleViewSlot {
  start_local: string
  end_local: string
  start: string
  end: string
  entries: unknown[]
  /** Готовое описание наложения уроков, если записей в слоте несколько. */
  conflict?: string
}

/** День в формате, общем для матрицы расписания и предпросмотра песочницы. */
export interface ScheduleViewDay {
  date: string
  holiday?: boolean
  holiday_title?: string | null
  slots: ScheduleViewSlot[]
}

export interface ScheduleViewWeek<TDay extends ScheduleViewDay = ScheduleViewDay> {
  key: string
  label: string
  days: TDay[]
}

export interface ScheduleCalendarLessonBlock<TSlot extends ScheduleViewSlot = ScheduleViewSlot> {
  slot: TSlot
  hasEntries: boolean
  startMin: number
  endMin: number
  startLabel: string
  endLabel: string
  breakMinutes: number | null
  topPct: number
  heightPct: number
}

export interface ScheduleCalendarDayColumn<TDay extends ScheduleViewDay = ScheduleViewDay> {
  day: TDay
  blocks: ScheduleCalendarLessonBlock<TDay['slots'][number]>[]
}

export interface ScheduleCalendarWeek<TDay extends ScheduleViewDay = ScheduleViewDay> {
  week: ScheduleViewWeek<TDay>
  startMin: number
  endMin: number
  startLabel: string
  endLabel: string
  heightPx: number
  dayColumns: ScheduleCalendarDayColumn<TDay>[]
  hasLessons: boolean
}

export const SCHEDULE_PLAN_PALETTE = [
  '#2563eb',
  '#16a34a',
  '#dc2626',
  '#d97706',
  '#7c3aed',
  '#db2777',
  '#0891b2',
  '#65a30d',
  '#9333ea',
  '#ea580c'
]

export function schedulePlanColor(colorIndex: number): string {
  const index = ((colorIndex % SCHEDULE_PLAN_PALETTE.length) + SCHEDULE_PLAN_PALETTE.length) % SCHEDULE_PLAN_PALETTE.length
  return SCHEDULE_PLAN_PALETTE[index] ?? '#2563eb'
}

export const SCHEDULE_PERIOD_OPTIONS: Array<{ label: string, value: SandboxViewPeriod }> = [
  { label: 'Сегодня и завтра', value: 'today-tomorrow' },
  { label: 'Текущая неделя', value: 'today-week-end' },
  { label: 'Текущий месяц', value: 'current-month' },
  { label: 'Выбор диапазона', value: 'custom' }
]

export function buildScheduleViewWeeks<TDay extends ScheduleViewDay>(options: {
  days: TDay[]
  viewFrom: string
  viewMode: SandboxViewPeriod
  createPlaceholderDay: (date: string) => TDay
}): ScheduleViewWeek<TDay>[] {
  const showFullWeeks = options.viewMode === 'today-week-end'
    || options.viewMode === 'current-month'
    || options.viewMode === 'custom'
  const days = options.viewMode === 'today-week-end'
    ? options.days.filter(day => day.slots.length > 0 || day.holiday === true)
    : options.days
  const byDate = new Map<string, TDay>()
  const weekStarts = new Set<string>()

  if (options.viewMode === 'today-week-end') {
    weekStarts.add(sandboxWeekStart(options.viewFrom))
  }

  for (const day of days) {
    byDate.set(day.date, day)
    weekStarts.add(sandboxWeekStart(day.date))
  }

  return Array.from(weekStarts)
    .sort((a, b) => a.localeCompare(b))
    .map((start) => {
      const weekDays: TDay[] = []

      for (let offset = 0; offset < 7; offset += 1) {
        const date = addDaysToSandboxLocalDate(start, offset)
        const day = byDate.get(date)
        if (day) {
          weekDays.push(day)
        } else if (showFullWeeks) {
          weekDays.push(options.createPlaceholderDay(date))
        }
      }

      const firstDate = weekDays[0]?.date ?? start
      const lastDate = weekDays[weekDays.length - 1]?.date ?? start

      return {
        key: start,
        label: `${formatSandboxLocalDate(firstDate)} — ${formatSandboxLocalDate(lastDate)}`,
        days: weekDays
      }
    })
    .filter(week => week.days.length > 0)
}

export function parseScheduleClockTime(value: string | null | undefined): number | null {
  if (!value) return null
  const match = /^(\d{1,2}):(\d{2})/.exec(value)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

export function formatScheduleClockTime(minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440
  return String(Math.floor(normalized / 60)).padStart(2, '0') + ':' + String(normalized % 60).padStart(2, '0')
}

export function buildScheduleCalendarWeeks<TDay extends ScheduleViewDay>(
  weeks: ScheduleViewWeek<TDay>[],
  isPeriodicalDomain: boolean
): ScheduleCalendarWeek<TDay>[] {
  return weeks.map((week) => {
    const parsedDays = week.days.map((day) => {
      const slots = day.slots
        .flatMap((slot) => {
          const startMin = parseScheduleClockTime(slot.start_local)
          const endMin = parseScheduleClockTime(slot.end_local)
          if (startMin === null || endMin === null || endMin <= startMin) return []
          return [{ slot, startMin, endMin }]
        })
        .sort((a, b) => a.startMin - b.startMin)
      return { day, slots }
    })

    let scheduleStart = Number.POSITIVE_INFINITY
    let scheduleLastSlotStart = Number.NEGATIVE_INFINITY
    let scheduleLastSlotEnd = Number.NEGATIVE_INFINITY
    let scheduleLastSlotHasEntries = false
    let lessonStart = Number.POSITIVE_INFINITY

    for (const { slots } of parsedDays) {
      for (const item of slots) {
        scheduleStart = Math.min(scheduleStart, item.startMin)
        if (item.startMin > scheduleLastSlotStart) {
          scheduleLastSlotStart = item.startMin
          scheduleLastSlotEnd = item.endMin
          scheduleLastSlotHasEntries = item.slot.entries.length > 0
        } else if (item.startMin === scheduleLastSlotStart) {
          scheduleLastSlotEnd = Math.max(scheduleLastSlotEnd, item.endMin)
          scheduleLastSlotHasEntries = scheduleLastSlotHasEntries || item.slot.entries.length > 0
        }
        if (item.slot.entries.length > 0) {
          lessonStart = Math.min(lessonStart, item.startMin)
        }
      }
    }

    const hasLessons = Number.isFinite(lessonStart) && Number.isFinite(scheduleStart)
    const hasSlots = Number.isFinite(scheduleStart) && Number.isFinite(scheduleLastSlotStart)
    // Если последний слот занят, его конец нужен, чтобы урок не обрезался снизу.
    const rangeStart = hasSlots ? scheduleStart : 0
    const candidateRangeEnd = hasSlots ? scheduleLastSlotStart : 0
    const rangeEnd = hasSlots
      ? (
          scheduleLastSlotHasEntries
            ? scheduleLastSlotEnd
            : (candidateRangeEnd > rangeStart ? candidateRangeEnd : scheduleLastSlotEnd)
        )
      : 0
    const hasRange = hasSlots && Number.isFinite(rangeStart) && Number.isFinite(rangeEnd) && rangeEnd > rangeStart
    const rangeMinutes = hasRange ? rangeEnd - rangeStart : 0
    const duration = hasRange ? rangeMinutes : 1
    const heightPx = hasRange
      ? Math.max(200, Math.min(560, Math.round(rangeMinutes * 1.4)))
      : 200

    const dayColumns = parsedDays.map(({ day, slots }) => {
      const blocks: ScheduleCalendarLessonBlock<TDay['slots'][number]>[] = []
      slots.forEach((item, index) => {
        // Пустые слоты остаются только для неритмичных доменов — как цели drag&drop.
        if (isPeriodicalDomain && item.slot.entries.length === 0) return
        const next = slots[index + 1]
        const breakMinutes = next ? Math.max(0, Math.round(next.startMin - item.endMin)) : null
        blocks.push({
          slot: item.slot,
          hasEntries: item.slot.entries.length > 0,
          startMin: item.startMin,
          endMin: item.endMin,
          startLabel: formatScheduleClockTime(item.startMin),
          endLabel: formatScheduleClockTime(item.endMin),
          breakMinutes,
          topPct: ((item.startMin - rangeStart) / duration) * 100,
          heightPct: ((item.endMin - item.startMin) / duration) * 100
        })
      })
      return { day, blocks }
    })

    return {
      week,
      startMin: hasRange ? rangeStart : 0,
      endMin: hasRange ? rangeEnd : 0,
      startLabel: hasRange ? formatScheduleClockTime(rangeStart) : '',
      endLabel: hasRange ? formatScheduleClockTime(rangeEnd) : '',
      heightPx,
      dayColumns,
      hasLessons
    }
  })
}

export type ScheduleGanttRowKind = 'plan' | 'background'

export interface ScheduleGanttSlotRange {
  startMs: number
  endMs: number
}

export interface ScheduleGanttRowInput {
  id: string
  kind: ScheduleGanttRowKind
  title: string
  colorIndex: number
  dateFrom: string
  dateTo: string | null
  startMs: number | null
  endMs: number | null
  status: 'ok' | 'error' | null
  errorMessage: string | null
  slotRanges: ScheduleGanttSlotRange[]
}

export interface ScheduleGanttRow extends Omit<ScheduleGanttRowInput, 'slotRanges'> {
  leftPct: number
  widthPct: number
  slotTicks: Array<{ pct: number, iso: string }>
  slotSegments: Array<{ startPct: number, widthPct: number, startIso: string, endIso: string }>
}

export interface ScheduleGanttData {
  rows: ScheduleGanttRow[]
  rangeStartIso: string
  rangeEndIso: string
}

export function buildScheduleGanttData(input: {
  rows: ScheduleGanttRowInput[]
  viewFrom: string
  viewTo: string
  timeZone: string
}): ScheduleGanttData {
  const rangeStartIso = sandboxLocalDateStartIso(input.viewFrom, input.timeZone)
  const rangeEndIso = sandboxLocalDateEndIso(input.viewTo, input.timeZone)
  const minMs = Date.parse(rangeStartIso)
  const maxMs = Date.parse(rangeEndIso)

  if (!rangeStartIso || !rangeEndIso || !Number.isFinite(minMs) || !Number.isFinite(maxMs) || maxMs <= minMs) {
    return {
      rows: input.rows.map(row => ({
        ...row,
        leftPct: 0,
        widthPct: 0,
        slotTicks: [],
        slotSegments: []
      })),
      rangeStartIso: '',
      rangeEndIso: ''
    }
  }

  const span = maxMs - minMs
  const rows = input.rows.map((row) => {
    const slotTicks = row.slotRanges
      .map(range => ({
        pct: ((range.startMs - minMs) / span) * 100,
        iso: new Date(range.startMs).toISOString()
      }))
      .filter(tick => tick.pct >= 0 && tick.pct <= 100)

    const slotSegments = row.slotRanges
      .map((range) => {
        const start = Math.max(range.startMs, minMs)
        const end = Math.min(range.endMs, maxMs)
        if (end <= minMs || start >= maxMs || end <= start) return null
        return {
          startPct: ((start - minMs) / span) * 100,
          widthPct: ((end - start) / span) * 100,
          startIso: new Date(range.startMs).toISOString(),
          endIso: new Date(range.endMs).toISOString()
        }
      })
      .filter((segment): segment is { startPct: number, widthPct: number, startIso: string, endIso: string } => Boolean(segment))

    if (
      row.startMs === null
      || row.endMs === null
      || row.endMs <= minMs
      || row.startMs >= maxMs
    ) {
      return { ...row, leftPct: 0, widthPct: 0, slotTicks, slotSegments }
    }

    const clippedStart = Math.max(row.startMs, minMs)
    const clippedEnd = Math.min(row.endMs, maxMs)
    const leftPct = ((clippedStart - minMs) / span) * 100
    const widthPct = ((clippedEnd - clippedStart) / span) * 100

    return {
      ...row,
      leftPct: Math.max(0, Math.min(100, leftPct)),
      widthPct: Math.max(0, Math.min(100 - Math.max(0, Math.min(100, leftPct)), widthPct)),
      slotTicks,
      slotSegments
    }
  })

  return {
    rows,
    rangeStartIso,
    rangeEndIso
  }
}
