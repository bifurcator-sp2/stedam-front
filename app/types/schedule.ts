// app/types/schedule.ts
// Типы ответа GET /api/schedule/today (docs/scheduler-api-spec.md §4.1.1).

/** Наборы занятий, которые приходят в ответе ручки. */
export type ScheduleTodayBucketKey = 'now' | 'incoming' | 'outdated' | 'grades'

/** Одно занятие (прохождение) в ленте. */
export interface ScheduleTodayLearn {
  /** id прохождения (learn) */
  id: number
  lesson_id: number
  lesson_title: string | null
  learn_domain_id: number | null
  domain_title: string | null
  domain_type: string | null
  timezone: string
  plane_schedule_id: number | null
  object: string | null
  object_id: number | null
  status: string
  /** Предварительная оценка 0..1 из последней строки learn_grades */
  pre_grade: number | null
  /** Итоговая оценка 0..1 из последней строки learn_grades */
  grade: number | null
  /** Абсолютное время начала, ISO-8601 (UTC) */
  schedule_date: string
  /** Дата занятия Y-m-d в timezone домена */
  local_date: string
  /** Время начала H:i в timezone домена */
  start_local: string
  /** Человекочитаемая метка времени относительно серверного «сейчас» */
  relative_time: string
}

export interface ScheduleTodayLearnSets {
  now: ScheduleTodayLearn[]
  incoming: ScheduleTodayLearn[]
  outdated: ScheduleTodayLearn[]
  grades: ScheduleTodayLearn[]
}

export interface ScheduleTodayResponse {
  /** Дата в timezone личного домена, например «четверг, 31 декабря 2026 г.» */
  current_time: string
  learns: ScheduleTodayLearnSets
}
