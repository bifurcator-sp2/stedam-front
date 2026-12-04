// app/composables/useLearnApi.ts

import type { LessonTypeOption } from '~/types/lesson'
import type { InkDocument, InkStudentAnswer } from '~/types/ink'
import type { LearnRecord } from '~/composables/useLearnDBcache'

export interface LearnSnapshotNode {
  key: string
  default?: unknown
  public?: boolean
  children?: LearnSnapshotNode[]
}

/**
 * Задание с ответом ученика в ответе GET /learns/{id}.
 * task — текст задания, solution — эталонное решение, student_answer — чернила ученика.
 */
export interface LearnTestWithAnswer {
  order: number
  complexity: number | null
  task: string | null
  solution: string | null
  student_answer: InkStudentAnswer | null
}

export interface LearnSnapshotBlock {
  id: number
  code: string | null
  order: number
  is_proc: boolean
  /** Блок-задание (белая доска ответа). Бэкенд отдаёт его в снапшоте. */
  is_test?: boolean
  resolver_path: string | null
  complexity: number | null
  settings: LearnSnapshotNode | LearnSnapshotNode[] | null
  /** Для блоков-заданий — задание, эталон и ответ ученика. */
  testsWithAnswers?: LearnTestWithAnswer[]
}

export interface LearnSnapshotData {
  lesson_id: number
  title: string | null
  locale: string
  // Метаданные урока, которые контроллер подмешивает в снапшот
  // (в самом снимке их нет — см. LearnSnapshotData::snapshotDataArray).
  type: string | null
  complexity: number | null
  taxonomy_ids: number[] | null
  lesson_types: LessonTypeOption[]
  blocks: LearnSnapshotBlock[]
}

export interface LearnSnapshotResponse {
  learn_id: number
  lesson_snapshot: string
  snapshot_data: LearnSnapshotData | string
}

export interface LearnSaveResponse {
  learn_id: number
  saved: boolean
  /**
   * Штрихи-комментарии преподавателя по заданиям (как в начале прохождения).
   * order — order блока-задания, по нему комментарии кладутся на доску.
   * Могут прийти JSON-строкой (json_decode на бэке не удался).
   */
  grader_comment?: LearnGraderComment[] | string | null
}

// Ответ POST /learns/{learn}/done — LearnResource (см. LearnController::markDone).
export interface LearnDoneResponse {
  id: number | null
  lesson_id: number
  status: 'created' | 'scheduled' | 'in_progress' | 'done' | 'graded'
  complete_date: string | null
  score: number | null
}

export interface LearnBeginResponse {
  id?: number
  learn_id?: number
  learn?: number
  /**
   * Штрихи-комментарии преподавателя по заданиям — прямо в корне ответа
   * POST /learn/begin (тот же формат, что в корне GET /learns/{id}).
   * Могут прийти JSON-строкой (json_decode на бэке не удался).
   */
  grader_comment?: LearnGraderComment[] | string | null
  data?: LearnBeginResponse
}

export type LearnStatus = 'created' | 'scheduled' | 'in_progress' | 'done' | 'pre_graded' | 'graded'

export interface LearnUser {
  id: number
  /** Короткое имя (логин) — как отдаёт /teacher/learns. */
  name?: string | null
  first_name?: string | null
  last_name?: string | null
  middle_name?: string | null
  full_name?: string | null
  email?: string | null
  roles?: string[]
  [key: string]: unknown
}

export interface LearnLesson {
  id: number
  title?: string | null
  description?: string | null
}

/** Узел дерева таксономии (GET /taxonomies/tree). */
export interface LearnTaxonomyNode {
  id: number
  parent_id: number | null
  title: string | null
  description?: string | null
  children: LearnTaxonomyNode[]
}

/** Прохождение «моих» пользователей (GET /teacher/learns). */
/**
 * Результат предварительной оценки одного задания (grade.pre_grade_info).
 * order — тот же order, что у блока-задания/теста.
 */
export interface LearnPreGradeInfo {
  order: number
  complexity?: number | null
  score: number
  confidence: number
  comment?: string | null
  tokens?: number | null
  /** Ошибка предварительной оценки задания (например, недоступен сервис модели). */
  error?: string | null
}

/**
 * Оценка преподавателя по одному заданию, сохранённая на сервере после проверки
 * (grade.grade_info). order — тот же order, что у блока-задания/теста.
 */
export interface LearnGradeInfo {
  order: number
  /** Оценка преподавателя по заданию, 0…1. */
  grade?: number | null
  comment?: string | null
}

/**
 * Штрихи-комментарии преподавателя по одному заданию (grade.grader_comment).
 * order совпадает с order блока-задания — по нему комментарии кладутся на доску.
 */
export interface LearnGraderComment {
  order: number
  comment_strokes: InkStroke[]
}

/** Оценка прохождения (learn.grade). */
export interface LearnGrade {
  id?: number
  learn_id?: number
  pre_grade?: number | null
  pre_grade_confidence?: number | null
  pre_grade_coverage?: number | null
  grade?: number | null
  grader_user_id?: number | null
  /**
   * Штрихи-комментарии преподавателя по заданиям. Бэкенд отдаёт массив
   * { order, comment_strokes }, где order — order блока-задания, а
   * comment_strokes — штрихи (InkStroke). Старые прохождения могли хранить
   * строку — тип допускает и её.
   */
  grader_comment?: LearnGraderComment[] | string | null
  status?: LearnStatus | string | null
  pre_grade_info?: LearnPreGradeInfo[] | null
  /** Оценки преподавателя по заданиям, сохранённые после проверки (status graded). */
  grade_info?: LearnGradeInfo[] | null
}

export interface LearnResource {
  id: number
  user_id?: number
  lesson_id: number
  /** Название урока (как отдаёт /teacher/learns). */
  lesson_title?: string | null
  /** ID узла таксономии, к которому относится урок. */
  tax_id?: number | null
  status: LearnStatus
  /** Дата последней смены статуса. */
  status_date?: string | null
  schedule_date?: string | null
  /** Предварительная оценка. */
  pre_grade?: number | null
  /**
   * Оценка преподавателя. Бэкенд отдаёт либо число, либо объект LearnGrade
   * с результатами предварительной проверки по заданиям (pre_grade_info).
   */
  grade?: number | LearnGrade | null
  graded_by?: number | null
  complete_date?: string | null
  archived_at?: string | null
  created_at?: string | null
  user?: LearnUser | null
  lesson?: LearnLesson | null
  /** Снимок урока (GET /learns/{id}) — объект или JSON-строка. */
  lesson_snapshot?: LearnSnapshotData | string | null
  /** Справочник типов уроков (GET /learns/{id}). */
  lesson_types?: LessonTypeOption[]
  [key: string]: unknown
}

export interface LearnsPage {
  data: LearnResource[]
  meta: {
    current_page: number
    per_page: number
    total?: number
    last_page?: number
    has_more_pages: boolean
    from?: number | null
    to?: number | null
  }
}

/** Фильтры и пагинация списка прохождений (GET /teacher/learns). */
export interface LearnsQuery {
  search?: string
  status?: LearnStatus[]
  lesson_id?: number
  /** ISO-8601, начало периода. */
  date_from?: string
  /** ISO-8601, конец периода. */
  date_to?: string
  include_archived?: boolean
  page?: number
  per_page?: number
}

// "1:1 как отдал сервер": если пришла JSON-строка — храним её как есть,
// иначе склеиваем в строку через JSON.stringify.
function serializeSnapshotData(
  data: LearnSnapshotData | string,
): LearnSnapshotData | string {
  return typeof data === 'string' ? data : JSON.stringify(data)
}

// Приводит grader_comment к массиву { order, comment_strokes }: JSON-строку
// разбираем, всё, что не похоже на комментарий, отбрасываем.
function graderCommentOf(raw: unknown): LearnGraderComment[] {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { return [] }
  }
  if (!Array.isArray(raw)) return []

  return raw.filter(
    (item): item is LearnGraderComment =>
      !!item && typeof item === 'object'
      && Number.isFinite(Number((item as LearnGraderComment).order))
      && Array.isArray((item as LearnGraderComment).comment_strokes),
  )
}

export const useLearnApi = () => {
  // api понадобится снова, когда включим запрос /learn/save.
  // eslint-disable-next-line unused-imports/no-unused-vars
  const api = useApi()
  const dbCache = useLearnDBcache()

  function currentUserId(): number | null {
    const { user } = useSanctumAuth<{ id: number }>()
    return user.value?.id ?? null
  }

  // Старт прохождения: POST /learn/begin
  // Та же схема, что и у snapshot(): сначала ищем запись в IndexedDB
  // (user_id + lesson_id), и только при промахе идём на сервер,
  // сохраняем ответ 1:1 и после этого отдаём результат.
  // refresh: true — принудительно обновить с сервера (минуя кэш).
  // silent: true — API-тосты не показываем, ошибку рисуем сами
  async function begin(
    lessonId: number,
    options: { refresh?: boolean } = {},
  ): Promise<LearnBeginResponse> {
    const userId = currentUserId()

    if (userId !== null && !options.refresh) {
      const cached = await dbCache.getLearn(userId, lessonId)
      if (cached) return cached
    }

    const response = await api.post<LearnBeginResponse>(
      '/learn/begin',
      { lesson_id: lessonId },
      { silent: true }
    )

    const learnId = response?.learn_id ?? response?.learn ?? response?.id

    if (userId !== null && learnId != null) {
      await dbCache.putLearn({
        ...response,
        id: learnId,
        user_id: userId,
      } as LearnRecord)
    }

    return response
  }

  // Снимок прохождения: GET /learn/snapshot/{learn}
  // Сначала смотрим в IndexedDB (user_id + learn_id), и только при промахе
  // ходим на сервер, сохраняем запись и после этого отдаём результат.
  // refresh: true — принудительно обновить с сервера (минуя кэш).
  async function snapshot(
    learnId: number,
    options: { refresh?: boolean } = {},
  ): Promise<LearnSnapshotResponse> {
    const userId = currentUserId()

    if (userId !== null && !options.refresh) {
      const cached = await dbCache.getSnapshot(userId, learnId)
      if (cached) {
        return {
          learn_id: cached.learn_id,
          lesson_snapshot: cached.snapshot,
          snapshot_data: cached.snapshot_data,
        }
      }
    }

    // Через request, а не get: снапшот не должен браться из GET-кэша.
    const response = await api.request<LearnSnapshotResponse>(
      'GET',
      `/learn/snapshot/${learnId}`,
      { silent: true }
    )

    const snapshotData = serializeSnapshotData(response.snapshot_data)
    const lessonId = typeof response.snapshot_data === 'object' && response.snapshot_data !== null
      ? response.snapshot_data.lesson_id
      : undefined

    if (userId !== null && lessonId != null) {
      await dbCache.putSnapshot({
        user_id: userId,
        lesson_id: lessonId,
        learn_id: response.learn_id ?? learnId,
        snapshot: response.lesson_snapshot,
        snapshot_data: snapshotData,
      })
    }

    return {
      ...response,
      snapshot_data: snapshotData,
    }
  }

  // Сохранение прохождения: POST /learn/save
  // answers — документы штрихов белых досок урока в порядке блоков
  // (индекс массива = порядок доски в уроке).
  // whiteboardHeights — высоты досок ответов (px) в том же порядке, что и answers.
  // whiteboardWidths — реальные ширины досок (px) в том же порядке.
  // В сохраняемый документ высота и ширина попадают рядом со strokes:
  // answers[i].whiteboard_height и answers[i].whiteboard_width (null — неизвестны).
  // silent: true — только локальный кэш (IndexedDB), без запроса на сервер.
  async function saveLearn(
    learnId: number,
    answers: InkDocument[],
    silent = false,
    whiteboardHeights: (number | null)[] = [],
    whiteboardWidths: (number | null)[] = [],
  ): Promise<LearnSaveResponse> {
    const payload = answersPayload(answers, whiteboardHeights, whiteboardWidths)

    // Сначала локальный кэш (таблица learns).
    const userId = currentUserId()
    if (userId !== null) {
      await dbCache.updateLearnAnswers(userId, learnId, payload)
    }

    // silent — на сервер не отправляем.
    if (silent) {
      return { learn_id: learnId, saved: true }
    }

    const response = await api.patch<LearnSaveResponse>(
      '/learn/save',
      { learn_id: learnId, answers: payload },
      { silent: false },
    )

    // Сервер вернул штрихи-комментарии преподавателя — кладём их в кэш,
    // чтобы они не потерялись между перезагрузками. Вызывающий код кладёт
    // их на доски сам.
    if (userId !== null) {
      await dbCache.updateLearnGraderComment(userId, learnId, graderCommentOf(response?.grader_comment))
    }

    return {
      learn_id: response?.learn_id ?? learnId,
      saved: response?.saved ?? true,
      grader_comment: response?.grader_comment ?? null,
    }
  }

  // Полезная нагрузка ответов ровно та же, что уходит в POST /learn/save:
  // answers[i] = документ штрихов доски + whiteboard_height + whiteboard_width.
  // Явные значения из массивов приоритетнее; если их нет, оставляем те, что
  // уже лежат в документе (не затираем null-ом).
  function answersPayload(
    answers: InkDocument[],
    whiteboardHeights: (number | null)[] = [],
    whiteboardWidths: (number | null)[] = [],
  ): InkDocument[] {
    return answers.map((doc, i) => ({
      ...doc,
      whiteboard_height: whiteboardHeights[i]
        ?? (doc as { whiteboard_height?: number | null }).whiteboard_height
        ?? null,
      whiteboard_width: whiteboardWidths[i]
        ?? (doc as { whiteboard_width?: number | null }).whiteboard_width
        ?? null,
    }))
  }

  // Отправка прохождения на проверку: POST /learns/{learn}/done
  // Переводит learn в статус done (complete_date) и отдаёт LearnResource.
  // Запрос и тело — точно такие же, как в saveLearn на /learn/save.
  // Успех: прохождение отправлено — забираем его из локального кэша.
  // Ошибки не глушим: вызывающий сам решает, что показать.
  async function markDone(
    learnId: number,
    answers: InkDocument[],
    whiteboardHeights: (number | null)[] = [],
    whiteboardWidths: (number | null)[] = [],
  ): Promise<LearnDoneResponse> {
    const response = await api.post<LearnDoneResponse>(
      `/learns/${learnId}/done`,
      { learn_id: learnId, answers: answersPayload(answers, whiteboardHeights, whiteboardWidths) },
      { silent: true },
    )

    const userId = currentUserId()
    if (userId !== null) await dbCache.deleteLearn(userId, learnId)

    return response
  }

  // Ответы прохождения из локального кэша (таблица learns, ключ [user_id, id]).
  async function getAnswers(userId: number, learnId: number): Promise<unknown[]> {
    return dbCache.getAnswers(userId, learnId)
  }

  // Список прохождений «моих» пользователей: GET /teacher/learns.
  // Поиск + фильтры + пагинация. Пустые фильтры в запрос не попадают.
  async function teacherLearns(
    query: LearnsQuery = {},
    options: { refresh?: boolean } = {},
  ): Promise<LearnsPage> {
    const statuses = query.status ?? []

    return api.get<LearnsPage>('/teacher/learns', {
      params: {
        search: query.search || undefined,
        'status[]': statuses.length ? statuses : undefined,
        lesson_id: query.lesson_id,
        date_from: query.date_from || undefined,
        date_to: query.date_to || undefined,
        include_archived: query.include_archived ? 'true' : undefined,
        page: query.page,
        per_page: query.per_page,
      },
      refresh: options.refresh,
    })
  }

  // Дерево таксономии: GET /taxonomies/tree (same endpoint as in LessonsSearch).
  async function taxonomyTree(): Promise<LearnTaxonomyNode[]> {
    const res = await api.get<{ data: LearnTaxonomyNode[] }>('/taxonomies/tree', { silent: true })
    return res.data ?? []
  }

  return { begin, snapshot, saveLearn, markDone, getAnswers, teacherLearns, taxonomyTree }
}
