// app/types/course.ts

import type { LessonListItem } from '~/types/lesson'

// ==================== Тема курса ====================

export interface ThemeLesson extends LessonListItem {
  /** Локальный ключ для рендера (если урок ещё не пришёл с бэка). */
  localId: string
  /** Интервал (в минутах) после этого урока внутри темы. */
  time_gap?: number
}

export interface ThemeModel {
  id: number | null
  localId: string
  title: string
  description: string
  lessons: ThemeLesson[]
}

/** Источник внутреннего перетаскивания урока (между темами / внутри темы). */
export interface ThemeLessonDrag {
  themeLocalId: string
  lessonLocalId: string
  /** Тип перетаскиваемого урока: соседняя тема не видит уроков темы-источника. */
  type?: string | null
}

// ==================== Элемент листинга ====================

export interface CourseListItem {
  id: number
  user_id: number | null
  is_system: boolean
  title: string
  description: string
  locale: string
  tax_id: number | null
  lessons_count: number | null
  published: boolean
  updated_at: string | null
}

// ==================== API: страница ====================

export interface CoursesMeta {
  current_page: number
  per_page: number
  has_more_pages: boolean
  from: number | null
  to: number | null
}

export interface CoursesPage {
  data: CourseListItem[]
  meta: CoursesMeta
}

// ==================== Каталог курсов из расписаний (student-courses) ====================

export interface CoursePlanTeacher {
  id: number
  full_name: string | null
  city: string | null
}

export interface CoursePlanBreadcrumb {
  id: number
  title: string
}

/**
 * Экземпляр опубликованного курса в плане расписания публичного
 * group.teacher-домена. Каждый план даёт отдельную строку каталога,
 * поэтому уникальный ключ — plane_schedule_id (он же id).
 */
export interface CoursePlanItem {
  id: number
  plane_schedule_id: number
  course_id: number
  title: string
  description: string
  date_from: string
  teacher_id: number | null
  teacher: CoursePlanTeacher | null
  lessons_count: number | null
  weight: number | null
  tax_id: number | null
  breadcrumbs: CoursePlanBreadcrumb[]
  is_enrolled: boolean
  was_enrolled: boolean
  /** Есть активная заявка StudentToPlaneSchedule на этот plane_schedule_id. */
  has_pending_request: boolean
}

export interface CoursePlansPage {
  data: CoursePlanItem[]
  meta: CoursesMeta
}
