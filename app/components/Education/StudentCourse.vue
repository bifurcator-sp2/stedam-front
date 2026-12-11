<!-- app/components/Education/StudentCourse.vue -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import CourseTheme from '~/components/Constructor/CourseTheme.vue'
import PrintDocument from '~/components/PrintDocument.vue'
import type { LessonTypeOption } from '~/types/lesson'
import type { ThemeLesson, ThemeModel } from '~/types/course'

// ==================== Типы ====================

interface TaxonomyNode {
  id: number
  parent_id: number | null
  title: string | null
  description: string | null
  children: TaxonomyNode[]
}

interface CourseDetail {
  id: number
  title: string
  description: string
  locale: string
  threshold_multipler: number
  time_gap_multipler: number
  tax_id: number | null
  published: boolean
  updated_at: string | null
  themes?: unknown[]
  lesson_types?: LessonTypeOption[]
  can?: {
    edit: boolean
    delete: boolean
    assign: boolean
    see_progress: boolean
  }
}

const props = defineProps<{
  courseId: number
}>()

const api = useApi()
const router = useRouter()

// ==================== Курс ====================

const course = ref<CourseDetail | null>(null)
const themes = ref<ThemeModel[]>([])
const lessonTypes = ref<LessonTypeOption[]>([])
const pending = ref(false)
const error = ref<unknown>(null)

// Защита от гонки: обрабатываем только ответ последнего запроса
let requestSeq = 0

async function fetchCourse(): Promise<CourseDetail | null> {
  try {
    const res = await api.get<{ data?: CourseDetail } | CourseDetail>(
      `/courses/${props.courseId}`,
      { silent: true },
    )
    const data = ((res as { data?: CourseDetail })?.data ?? res) as CourseDetail
    if (data && typeof data === 'object' && 'id' in data) return data
    return null
  } catch (e) {
    console.warn('[StudentCourse] course unavailable', e)
    return null
  }
}

// ==================== Справочник типов уроков ====================

async function fetchLessonTypes(fromCourse?: LessonTypeOption[]): Promise<LessonTypeOption[]> {
  if (fromCourse?.length) return fromCourse

  try {
    const res = await api.get<{ data?: LessonTypeOption[] }>('/lessons/types', { silent: true })
    return res?.data ?? []
  } catch (e) {
    console.warn('[StudentCourse] lesson types unavailable', e)
    return []
  }
}

// ==================== Данные уроков для карточек тем ====================

// /courses/{id} отдаёт для уроков темы только lesson_id и type_id.
// Название, описание и число блоков берём из доступного ученику списка уроков.
async function fetchLessonRecords(): Promise<Map<number, Record<string, unknown>>> {
  const urls = ['/lessons/learn', '/lessons']

  for (const url of urls) {
    try {
      const res = await api.get<{ data?: Record<string, unknown>[] }>(url, {
        params: { page: 1, per_page: 200 },
        silent: true,
      })
      const list = res?.data ?? []
      if (list.length) {
        return new Map(
          list
            .filter((l): l is Record<string, unknown> & { id: number } => typeof l.id === 'number')
            .map((l) => [l.id, l]),
        )
      }
    } catch (e) {
      console.warn('[StudentCourse] lesson records unavailable via', url, e)
    }
  }

  return new Map()
}

// ==================== Нормализация тем ====================

const THEME_LESSON_FIELDS = [
  'id', 'title', 'description', 'type', 'blocks_count',
  'saved', 'published', 'created_at', 'updated_at', 'taxonomy_ids', 'time_gap',
] as const

function toThemeLesson(
  raw: Record<string, unknown>,
  records: Map<number, Record<string, unknown>>,
  types: LessonTypeOption[],
): ThemeLesson {
  const lessonId = Number(raw.id ?? raw.lesson_id)
  const record = Number.isFinite(lessonId) ? records.get(lessonId) : undefined
  const lesson: Record<string, unknown> = {}

  for (const key of THEME_LESSON_FIELDS) {
    const value = raw[key] ?? record?.[key]
    if (value !== undefined) lesson[key] = value
  }

  if (lesson.id === undefined && Number.isFinite(lessonId)) lesson.id = lessonId

  // type_id — id типа из справочника; мапим его на code.
  const typeId = Number(raw.type_id)
  if (lesson.type == null && Number.isFinite(typeId)) {
    lesson.type = types.find((t) => t.id === typeId)?.code ?? null
  }

  return {
    id: Number(lesson.id ?? lessonId) || 0,
    localId: crypto.randomUUID(),
    title: (lesson.title as string | null | undefined) ?? null,
    description: (lesson.description as string | null | undefined) ?? null,
    type: (lesson.type as string | null | undefined) ?? null,
    blocks_count: Number(lesson.blocks_count ?? 0),
    saved: lesson.saved === true,
    published: lesson.published === true,
    created_at: (lesson.created_at as string | null | undefined) ?? null,
    updated_at: (lesson.updated_at as string | null | undefined) ?? null,
    taxonomy_ids: Array.isArray(lesson.taxonomy_ids) ? lesson.taxonomy_ids as number[] : [],
    time_gap: typeof lesson.time_gap === 'number' ? lesson.time_gap : undefined,
  }
}

function normalizeTheme(
  raw: Record<string, unknown>,
  records: Map<number, Record<string, unknown>>,
  types: LessonTypeOption[],
): ThemeModel {
  const rawLessons = Array.isArray(raw.lessons) ? raw.lessons as Record<string, unknown>[] : []
  const lessons = rawLessons.map((l) => toThemeLesson(l, records, types))

  // time_gaps идут параллельно урокам темы.
  const timeGaps = raw.time_gaps
  if (Array.isArray(timeGaps)) {
    lessons.forEach((lesson, i) => {
      const gap = Number(timeGaps[i])
      if (timeGaps[i] != null && Number.isFinite(gap)) lesson.time_gap = gap
    })
  }

  return {
    id: typeof raw.id === 'number' ? raw.id : null,
    localId: crypto.randomUUID(),
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    lessons,
  }
}

// ==================== Загрузка ====================

async function loadCourse() {
  const seq = ++requestSeq
  pending.value = true
  error.value = null
  course.value = null
  themes.value = []
  lessonTypes.value = []

  try {
    const data = await fetchCourse()
    if (seq !== requestSeq) return

    if (!data) {
      error.value = new Error('course not found')
      return
    }

    course.value = data

    const types = await fetchLessonTypes(data.lesson_types)
    if (seq !== requestSeq) return
    lessonTypes.value = types

    const records = await fetchLessonRecords()
    if (seq !== requestSeq) return

    const rawThemes = Array.isArray(data.themes) ? data.themes as Record<string, unknown>[] : []
    themes.value = rawThemes.map((t) => normalizeTheme(t, records, types))
  } catch (e) {
    if (seq === requestSeq) error.value = e
  } finally {
    if (seq === requestSeq) pending.value = false
  }
}

watch(() => props.courseId, () => loadCourse(), { immediate: true })

// ==================== Таксономия (крошки, только чтение) ====================

const taxonomyData = ref<TaxonomyNode[] | null>(null)

async function loadTaxonomy() {
  try {
    const res = await api.get<{ data: TaxonomyNode[] }>('/taxonomies/tree', { silent: true })
    taxonomyData.value = res.data
  } catch (e) {
    console.warn('[StudentCourse] taxonomy unavailable', e)
  }
}

onMounted(() => {
  loadTaxonomy()
})

function findPath(nodes: TaxonomyNode[], targetId: number): TaxonomyNode[] | null {
  for (const node of nodes) {
    if (node.id === targetId) return [node]
    if (node.children) {
      const path = findPath(node.children, targetId)
      if (path) return [node, ...path]
    }
  }
  return null
}

const currentTaxPath = computed<TaxonomyNode[]>(() => {
  const taxId = course.value?.tax_id
  if (taxId == null || !taxonomyData.value?.length) return []
  return findPath(taxonomyData.value, taxId) ?? []
})

const published = computed(() => course.value?.published === true)

// ==================== Печать содержания курса ====================

// Корень содержимого курса — его распечатывает PrintDocument.
const contentRef = ref<HTMLElement | null>(null)

// ==================== Переход к уроку ====================

// Клик по карточке урока в теме открывает прохождение урока.
function onLessonPress(lessonId: number) {
  if (!Number.isFinite(lessonId) || lessonId <= 0) return
  router.push({ path: `/learn/${lessonId}` })
}
</script>

<template>
  <div class="flex flex-col">
    <!-- === Ошибка === -->
    <div v-if="error" class="py-12 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]">
      Не удалось загрузить курс
    </div>

    <!-- === Загрузка === -->
    <div v-else-if="pending && !course" class="py-12 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]">
      Загрузка курса…
    </div>

    <!-- === Курс (только чтение) === -->
    <div v-else-if="course" ref="contentRef">
      <!-- Статус публикации -->
      <div class="mb-5 flex items-center justify-between gap-3">
        <span
          class="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest"
          :class="published ? 'text-green-600 dark:text-green-400' : 'text-gray-500 dark:text-gray-400'"
        >
          <UIcon :name="published ? 'i-lucide-check-circle' : 'i-lucide-pencil'" class="size-3.5" />
          {{ published ? 'Опубликован' : 'Черновик' }}
        </span>

        <PrintDocument :target="contentRef" title="Печать курса" />
      </div>

      <!-- Крошки таксономии (только чтение) -->
      <div class="mb-5">
        <div
          v-if="currentTaxPath.length"
          class="inline-flex max-w-full items-start gap-1.5 rounded-md bg-elevated px-3 py-1.5 text-sm font-medium text-muted"
        >
          <UIcon name="i-lucide-folder-tree" class="mt-[2px] size-4 shrink-0 text-dimmed" />
          <nav aria-label="Раздел курса" class="min-w-0">
            <ol class="flex flex-wrap items-center gap-1 break-all leading-snug">
              <li
                v-for="(node, i) in currentTaxPath"
                :key="node.id"
                class="flex items-center gap-1"
              >
                <UIcon
                  v-if="i > 0"
                  name="i-lucide-chevron-right"
                  class="size-3.5 shrink-0 text-dimmed"
                />
                <span :class="{ 'text-highlighted': i === currentTaxPath.length - 1 }">
                  {{ node.title }}
                </span>
              </li>
            </ol>
          </nav>
        </div>
        <p v-else class="text-xs text-muted">
          Раздел не задан
        </p>
      </div>

      <!-- Название и описание -->
      <div class="flex flex-col gap-2">
        <h1 class="text-[28px] font-bold leading-tight text-[var(--ui-text,#0f172a)]">
          {{ course.title || 'Без названия' }}
        </h1>
        <p
          v-if="course.description"
          class="whitespace-pre-line text-sm leading-normal text-[var(--ui-text-muted,#64748b)]"
        >
          {{ course.description }}
        </p>
      </div>

      <!-- Темы курса: карточки уроков, включая home_work -->
      <div class="mt-4 flex flex-col gap-3 rounded-xl border border-[var(--ui-border,#e5e7eb)] bg-[var(--ui-bg-elevated,#f8fafc)] p-3">
        <div class="flex items-center gap-1.5 px-0.5 text-[10px] font-bold uppercase tracking-widest text-[var(--ui-text-muted,#94a3b8)]">
          <UIcon name="i-lucide-layers" class="size-3.5" />
          <span>Темы курса</span>
          <span class="ml-auto font-mono text-[10px] normal-case tracking-normal">{{ themes.length }}</span>
        </div>

        <div v-if="pending" class="py-4 text-center text-xs text-[var(--ui-text-muted,#9ca3af)]">
          Загрузка тем…
        </div>

        <div
          v-else-if="themes.length === 0"
          class="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--ui-border,#e5e7eb)] bg-[var(--ui-bg,#ffffff)] px-4 py-10 text-center text-[var(--ui-text-muted,#94a3b8)]"
        >
          <UIcon name="i-lucide-layers" class="size-8 opacity-50" />
          <span class="text-sm font-medium text-[var(--ui-text,#334155)]">
            В курсе пока нет тем
          </span>
        </div>

        <template v-else>
          <CourseTheme
            v-for="theme in themes"
            :key="theme.localId"
            :theme="theme"
            :lesson-types="lessonTypes"
            read-only
            @select-lesson="onLessonPress"
          />
        </template>
      </div>
    </div>
  </div>
</template>
