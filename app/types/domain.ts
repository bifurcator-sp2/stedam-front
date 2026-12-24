// app/types/domain.ts

export type LearnDomainType = 'personal' | 'group.teacher' | 'group.organization'

export type WeekdayCode = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU'

export interface TimeWindow {
  from: string
  to: string
}

export interface AvailabilityRule {
  weekdays: WeekdayCode[]
  windows: TimeWindow[]
}

export interface DomainDateRange {
  from: string
  to: string
  windows?: TimeWindow[]
}

export interface DomainException {
  date: string
  windows?: TimeWindow[]
}

export interface DomainUnavailableRange {
  from: string
  to: string
}

export interface DomainUnavailableSlot {
  date: string
  windows: TimeWindow[]
}

export interface DomainHolidayDate {
  date: string
  title: string
}

export interface DomainHolidaySet {
  key: string
  title: string
  dates: DomainHolidayDate[]
}

export interface DomainSubjectRule {
  object: string
  object_id: number
  weekdays: WeekdayCode[]
  windows: TimeWindow[]
}

export type DomainPeriodicityPeriod = 'week' | 'month' | 'year'

export interface DomainPeriodicalRules {
  enabled: boolean
  period: DomainPeriodicityPeriod
  periodLength: number
}

export type DomainAvailabilityMode = 'windows' | 'lessons_breaks'

export interface DomainLessonPeriod {
  duration: number
  break: number
}

export interface DomainLessonWeek {
  start_time: string
  lessons: DomainLessonPeriod[]
}

export interface DomainLessonSchedule {
  weekdays?: WeekdayCode[]
  weeks: DomainLessonWeek[]
}

/** Правила расписания домена, формат v1 (docs/scheduler.md §2.4.2). */
export interface DomainScheduleRules {
  version: 1
  periodical?: DomainPeriodicalRules
  availability_mode?: DomainAvailabilityMode
  lesson_schedule?: DomainLessonSchedule
  availability?: AvailabilityRule[]
  available_date_ranges?: DomainDateRange[]
  exceptions?: DomainException[]
  unavailable_date_ranges?: DomainUnavailableRange[]
  unavailable_dates?: string[]
  unavailable_slots?: DomainUnavailableSlot[]
  limits?: {
    max_minutes_per_day: number
    max_lessons_per_day?: number
    max_lessons_per_week?: number
  }
  subjects?: DomainSubjectRule[]
  holidays?: string[]
}

export interface LearnDomain {
  id: number
  user_id: number
  type: LearnDomainType
  timezone: string
  scheduled_date: string | null
  title: string
  description: string | null
  rules?: DomainScheduleRules | null
  created_at: string
  updated_at: string
}

export interface PlaneSchedule {
  id: number
  user_id: number
  teacher_id: number | null
  date_from: string
  duration: number
  date_to: string
  object: string
  object_id: number
  learn_domain_id: number
  rules: unknown[] | Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface ScheduleMatrixEntry {
  plane_schedule_id: number
  lesson_id: number
  object: string
  object_id: number
  student_ids: number[]
}

export interface ScheduleMatrixSlot {
  start_local: string
  end_local: string
  start: string
  end: string
  entries: ScheduleMatrixEntry[]
  /** Готовое описание наложения уроков, если записей в слоте несколько. */
  conflict?: string
}

export interface ScheduleMatrixDay {
  date: string
  slots: ScheduleMatrixSlot[]
}

export interface ScheduleMatrixDomain {
  id: number
  title: string
  type: LearnDomainType
  timezone: string
  days: ScheduleMatrixDay[]
}

export interface ScheduleMatrix {
  date_from: string
  date_to: string
  domains: ScheduleMatrixDomain[]
}
