// app/types/sandbox.ts

import type { DomainCycleSlotRef, DomainScheduleRules, TimeWindow, WeekdayCode } from '~/types/domain'

export type SandboxPlanRules = [] | SandboxPlanRulesV1

export interface SandboxPlanRulesV1 {
  version: 1
  exceptions?: Array<{ date: string, windows?: TimeWindow[] }>
  limits?: {
    max_lessons_per_day?: number
    max_lessons_per_week?: number
  }
  aggregation?: {
    size?: number
    min_days_between?: number
    min_lessons_between?: number
  }
  preferences?: {
    day_position?: { value: number, weight?: number }
    week_position?: { value: number, weight?: number }
  }
  /** День недели => допустимые 1-based номера уроков дня для старта агрегата. */
  weeklyRhythm?: Partial<Record<WeekdayCode, number[]>>
  /** Ключи "<planKey>:<lessonNumber>", значения — ISO 8601 с таймзоной. */
  manualSchedules?: Record<string, string>
}

/** Локальный элемент сценария. В API уходит как отдельный virtual_plans[]. */
export interface SandboxPlanDraft {
  key: string
  title: string
  lessonsCount: number
  /** ISO-момент; выбранное локальное время переводится из timezone домена в UTC. */
  dateFrom: string
  rules: SandboxPlanRules
  colorIndex: number
}

export interface SandboxVirtualCycleOverride {
  plan_key: string
  lesson_number: number
  action: 'move' | 'remove' | 'add'
  from?: DomainCycleSlotRef | null
  to?: DomainCycleSlotRef | null
}

export type SandboxViewPeriod = 'today-tomorrow' | 'today-week-end' | 'current-month' | 'custom'

export interface SandboxWorkspace {
  version: 1
  /** YYYY-MM-DD, локальная дата домена. */
  viewFrom: string
  /** YYYY-MM-DD, локальная дата домена. */
  viewTo: string
  /** Выбранный способ задания периода отображения. */
  viewMode: SandboxViewPeriod
  plans: SandboxPlanDraft[]
  colorCursor: number
  /** Полный черновик правил домена; null/undefined — используются реальные правила. */
  domainRulesDraft?: DomainScheduleRules | null
  /** updated_at домена, с которого начат черновик правил. */
  domainRulesBaseUpdatedAt?: string | null
  /** Ручные правки штампа виртуальных планов; уходят как virtual_cycle_overrides. */
  virtualCycleOverrides?: SandboxVirtualCycleOverride[]
}

export interface SandboxPreviewRequest {
  learn_domain_id: number
  date_from: string
  date_to: string
  domain_rules?: DomainScheduleRules
  virtual_cycle_overrides?: SandboxVirtualCycleOverride[]
  virtual_plans: Array<{
    key: string
    title: string
    lessons_count: number
    date_from: string
    rules: SandboxPlanRules
  }>
}

export interface SandboxPreviewPlan {
  key: string
  title: string
  lessons_count: number
  date_from: string
  date_to: string | null
  scheduled_lessons: number
  status: 'ok' | 'error'
  error: { code: string, message: string } | null
}

export interface SandboxPreviewResponse {
  learn_domain_id: number
  timezone: string
  date_from: string
  date_to: string
  background_plan_count: number
  comments?: string[]
  plans: SandboxPreviewPlan[]
  days: SandboxDay[]
}

export interface SandboxDay {
  date: string
  holiday?: boolean
  holiday_title?: string | null
  slots: SandboxSlot[]
}

export interface SandboxSlot {
  start_local: string
  end_local: string
  start: string
  end: string
  entries: SandboxSlotEntry[]
  /** Готовое описание наложения уроков, если записей в слоте несколько. */
  conflict?: string
}

export type SandboxSlotEntry
  = | {
    kind: 'background'
    plane_schedule_id: number
    object: string
    object_id: number
    course_title: string | null
    lesson_id: number
    lesson_number: number
    manual?: boolean
  }
  | {
    kind: 'sandbox'
    plan_key: string
    lesson_number: number
    manual?: boolean
  }

export interface SlotExplanationResponse {
  learn_domain_id: number
  timezone: string
  slot: {
    date: string
    start_local: string
    end_local: string
    start: string
    end: string
  }
  entries: SlotExplanationEntry[]
}

export type SlotExplanationEntry = SandboxSlotEntry & {
  explanation: {
    summary: string
    steps: string[]
    algorithm: Record<string, unknown>
  }
}
