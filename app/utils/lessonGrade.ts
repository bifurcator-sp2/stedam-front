// app/utils/lessonGrade.ts
// Единые правила чтения оценки урока из списка.
// API может отдавать предварительную и итоговую оценки как одним полем grade
// (тогда разделяет статус), так и отдельными pre_grade / teacher_grade.

import type { LessonListItem } from '~/types/lesson'
import { normalizeGradeToRuScale } from '~/types/lesson'

// Оценка (0.0…1.0) → шкала 0.0…5.0 с округлением до 1 знака.
export function toRuMark(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? normalizeGradeToRuScale(n) : null
}

export function statusIsPreGrade(status: string | null | undefined): boolean {
  return /предв/i.test(status ?? '')
}

export function statusIsGraded(status: string | null | undefined): boolean {
  return !statusIsPreGrade(status) && /оценено/i.test(status ?? '')
}

export function lessonPreGrade(l: LessonListItem): number | null {
  const g = l.grade
  if (!g) return null
  if (g.pre_grade != null) return toRuMark(g.pre_grade)
  if (statusIsPreGrade(g.status) && g.teacher_grade == null) return toRuMark(g.grade)
  return null
}

export function lessonTeacherGrade(l: LessonListItem): number | null {
  const g = l.grade
  if (!g) return null
  if (g.teacher_grade != null) return toRuMark(g.teacher_grade)
  if (statusIsGraded(g.status)) return toRuMark(g.grade)
  return null
}

export function lessonHasGrade(l: LessonListItem): boolean {
  return lessonPreGrade(l) !== null || lessonTeacherGrade(l) !== null
}

export function formatLessonMark(mark: number | null): string {
  return mark === null ? '—' : mark.toFixed(1)
}
