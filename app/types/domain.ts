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
  weekdays?: WeekdayCode[]
}

export interface DomainException {
  date: string
  windows?: TimeWindow[]
}

export interface DomainUnavailableRange {
  from: string
  to: string
  windows?: TimeWindow[]
  weekdays?: WeekdayCode[]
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

export interface DomainLessonDay {
  start_time: string
  lessons: DomainLessonPeriod[]
}

export interface DomainLessonWeek {
  start_time: string
  lessons: DomainLessonPeriod[]
  days?: Partial<Record<WeekdayCode, DomainLessonDay>>
}

export interface DomainLessonSchedule {
  weekdays?: WeekdayCode[]
  weeks: DomainLessonWeek[]
}

export interface DomainWeekdayLimits {
  max_lessons?: number
  min_lessons?: number
  max_weight?: number
}

export interface DomainLimits {
  max_minutes_per_day?: number
  max_lessons_per_day?: number
  max_lessons_per_week?: number
  min_lessons_per_day?: number
  max_weight_per_day?: number
  max_weight_per_week?: number
  by_weekday?: Partial<Record<WeekdayCode, DomainWeekdayLimits>>
}

export interface DomainSlotDifficultyProfile {
  max?: Partial<Record<WeekdayCode, Record<string, number>>>
  preferred?: Partial<Record<WeekdayCode, Record<string, number>>>
}

export interface DomainSequenceLimit {
  enabled?: boolean
  size: number
  max_weight: number
}

export interface DomainConstraints {
  max_consecutive_lessons?: number
  max_windows_per_day?: number
  max_windows_per_week?: number
  sequence?: DomainSequenceLimit
}

export type DomainFillMode = 'free' | 'compact' | 'start' | 'end' | 'full'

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
  limits?: DomainLimits
  subjects?: DomainSubjectRule[]
  holidays?: string[]
  slot_difficulty?: DomainSlotDifficultyProfile
  constraints?: DomainConstraints
  fill_mode?: DomainFillMode
  cycleOverrides?: DomainCycleOverride[]
}

export interface DomainTemplate {
  key: string
  title: string
  description: string
  rules: DomainScheduleRules
}

export interface DomainRuleInfoField {
  type?: string
  required?: boolean
  default?: unknown
  allowed_values?: unknown[]
  fields?: Record<string, DomainRuleInfoField>
  items?: DomainRuleInfoField
  key?: string
  additional_properties?: DomainRuleInfoField
  description?: string
  affects?: string
  depends_on?: string[]
  format?: string
}

export type DomainRuleInfo = Record<string, DomainRuleInfoField>

export interface DomainCycleEntry {
  kind: string
  plane_schedule_id?: number | null
  object?: string | null
  object_id?: number | null
  course_title?: string | null
  lesson_id?: number | null
  lesson_number: number
  plan_key?: string | null
  manual?: boolean
}

export interface DomainCycleSlot {
  week?: number
  weekday?: WeekdayCode
  slot?: number
  start_local: string
  end_local: string
  entries: DomainCycleEntry[]
  conflict?: string
}

export interface DomainCycleDay {
  weekday: WeekdayCode
  weekday_label: string
  slots: DomainCycleSlot[]
}

export interface DomainCycleWeek {
  week: number
  days: DomainCycleDay[]
}

export interface DomainCycleTemplate {
  learn_domain_id: number
  timezone: string
  period: DomainPeriodicityPeriod
  period_length: number
  weeks: DomainCycleWeek[]
}

export interface DomainCycleSlotRef {
  week: number
  weekday: WeekdayCode
  slot: number
}

export interface DomainCycleOverride {
  plane_schedule_id: number
  course_id: number
  lesson_number: number
  action: 'move' | 'remove' | 'add'
  from?: DomainCycleSlotRef | null
  to?: DomainCycleSlotRef | null
}

export interface DomainCycleOverridesResponse {
  learn_domain_id: number
  period: DomainPeriodicityPeriod
  period_length: number
  overrides: DomainCycleOverride[]
  changed_plan_ids: number[]
}

export interface ScheduleConflictEntity {
  id: number | null
  title: string | null
}

export interface ScheduleConflictOccurrence {
  domain: ScheduleConflictEntity
  course: ScheduleConflictEntity
  lesson: ScheduleConflictEntity
  start: string
  end: string
}

export interface ScheduleConflictDetail {
  first: ScheduleConflictOccurrence
  second: ScheduleConflictOccurrence
  overlap: { start: string, end: string }
}

export interface ScheduleConflictAnalysisResponse {
  has_conflicts: boolean
  message: string
  report: string
  conflicts: ScheduleConflictDetail[]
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
  /** personal: последний отчёт о пересечениях (null — анализ ещё не запускали). */
  conflicts?: ScheduleConflictDetail[] | null
  created_at: string
  updated_at: string
}

/** Ответ GET /learn-domains/my — все домены текущего пользователя. */
export interface MyDomainsResponse {
  personal: LearnDomain
  teacher: LearnDomain | null
  enrolled: LearnDomain[]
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
