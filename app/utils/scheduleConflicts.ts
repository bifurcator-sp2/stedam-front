import type {
  ScheduleConflictDetail,
  ScheduleConflictEntity,
  ScheduleConflictOccurrence
} from '~/types/domain'
import { formatSandboxDateTime } from './sandbox'

type ConflictEntityKind = 'domain' | 'course' | 'lesson'

const ENTITY_FALLBACK: Record<ConflictEntityKind, string> = {
  domain: 'Домен',
  course: 'Курс',
  lesson: 'Урок'
}

/** Название сущности конфликта с фолбэком по id («Курс #10»). */
export function conflictEntityLabel(
  entity: ScheduleConflictEntity | null | undefined,
  kind: ConflictEntityKind
): string {
  const title = typeof entity?.title === 'string' ? entity.title.trim() : ''
  if (title) return title

  const id = entity?.id
  if (id !== null && id !== undefined) {
    return `${ENTITY_FALLBACK[kind]} #${id}`
  }
  return ENTITY_FALLBACK[kind]
}

/** «Курс «Математика» (урок «Урок 1») в домене «Школа A»». */
export function conflictOccurrenceTitle(occurrence: ScheduleConflictOccurrence): string {
  const course = conflictEntityLabel(occurrence.course, 'course')
  const lesson = conflictEntityLabel(occurrence.lesson, 'lesson')
  const domain = conflictEntityLabel(occurrence.domain, 'domain')
  return `${course} (урок «${lesson}») в домене «${domain}»`
}

export function conflictIntervalLabel(
  start: string,
  end: string,
  timeZone: string
): string {
  return `${formatSandboxDateTime(start, timeZone)} — ${formatSandboxDateTime(end, timeZone)}`
}

export function conflictSummaryLine(
  conflict: ScheduleConflictDetail,
  timeZone: string
): string {
  const first = `${conflictOccurrenceTitle(conflict.first)}: ${conflictIntervalLabel(conflict.first.start, conflict.first.end, timeZone)}`
  const second = `${conflictOccurrenceTitle(conflict.second)}: ${conflictIntervalLabel(conflict.second.start, conflict.second.end, timeZone)}`
  const overlap = conflictIntervalLabel(conflict.overlap.start, conflict.overlap.end, timeZone)
  return `${first} пересекается с ${second}. Общее время: ${overlap}.`
}
