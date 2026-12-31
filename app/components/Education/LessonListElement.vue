<!-- app/components/Education/LessonListElement.vue -->
<script setup lang="ts">
import { ACTUAL_LESSON_SCOPES, gradeMarkColor } from '~/types/lesson'
import type { LessonListItem, LessonTypeOption } from '~/types/lesson'
import { complexityLevel } from '~/utils/complexity'
import { formatLessonMark, lessonPreGrade, lessonTeacherGrade, toRuMark } from '~/utils/lessonGrade'
import { lessonTypeColor } from '~/utils/lessonType'

interface TaxonomyNode {
  id: number
  parent_id: number | null
  title: string | null
  description: string | null
  children: TaxonomyNode[]
}

interface LessonWithTaxonomies extends LessonListItem {
  taxonomy_ids?: number[]
}

const props = withDefaults(
  defineProps<{
    lesson: LessonWithTaxonomies
    taxonomyTree?: TaxonomyNode[]
    lessonTypes?: LessonTypeOption[]
    emitOpenOn?: 'click' | 'dblclick'
    // Урок открывается только для чтения (пройден и оценён)
    disabled?: boolean
    // Нажатие на карточку не эмитит open — переход выполняет контент слота actions
    cardReadonly?: boolean
  }>(),
  {
    taxonomyTree: () => [],
    lessonTypes: () => [],
    emitOpenOn: 'click',
    disabled: false,
    cardReadonly: false,
  }
)

const emit = defineEmits<{
  (e: 'open', id: number): void
  (e: 'open-dblclick', id: number): void
  (e: 'open-taxonomy', id: number): void
}>()

const TITLE_FALLBACK = 'Без названия'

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

const chains = computed(() => {
  const taxIds = props.lesson.taxonomy_ids ?? []
  const tree = props.taxonomyTree

  if (!tree.length || !taxIds.length) return []

  return taxIds.map((id) => {
    const path = findPath(tree, id) || []
    return path.map((node) => ({
      id: node.id,
      title: node.title || '—',
    }))
  }).filter((chain) => chain.length > 0)
})

const lessonType = computed<LessonTypeOption | null>(() => {
  const code = props.lesson.type
  if (!code) return null
  return props.lessonTypes.find((t) => t.code === code) ?? null
})

// Цвет типа урока: им окрашиваются и название, и левая граница карточки.
const typeColor = computed<string | null>(() => lessonTypeColor(lessonType.value))
const typeColorStyle = computed<Record<string, string> | undefined>(() =>
  typeColor.value ? { color: typeColor.value } : undefined
)
const cardStyle = computed<Record<string, string>>(() => ({
  borderLeftColor: typeColor.value ?? 'var(--ui-text,#111827)'
}))

const detailsOpen = ref(false)

const scopeLabel = computed<string | null>(() => {
  const scope = props.lesson.actual_lesson_scope
  if (!scope) return null
  return ACTUAL_LESSON_SCOPES[scope]?.label ?? scope
})

const taxonomyIdsText = computed<string>(() => (props.lesson.taxonomy_ids ?? []).join(', '))

const complexityText = computed<string | null>(() => {
  const value = props.lesson.complexity
  if (value == null || !Number.isFinite(Number(value))) return null
  return `${Math.round(Number(value) * 100)}% · ${complexityLevel(value).label}`
})

const preGrade = computed<number | null>(() => lessonPreGrade(props.lesson))
const teacherGrade = computed<number | null>(() => lessonTeacherGrade(props.lesson))
const effectiveGrade = computed<number | null>(() => toRuMark(props.lesson.grade?.grade))

const openEvent = computed(() => props.emitOpenOn)

function displayTitle(l: LessonWithTaxonomies): string {
  const t = (l.title ?? '').trim()
  return t || TITLE_FALLBACK
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'

  return d.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

function onCardClick(): void {
  if (dragActive || props.cardReadonly) return
  emit('open', props.lesson.id)
}

function onCardDblClick(): void {
  if (props.cardReadonly) return
  if (props.emitOpenOn !== 'dblclick') {
    emit('open-dblclick', props.lesson.id)
  }
}

function onCrumbClick(id: number, ev: MouseEvent): void {
  ev.stopPropagation()
  emit('open-taxonomy', id)
}

function onCardKeydown(ev: KeyboardEvent): void {
  if (ev.key === 'Enter' || ev.key === ' ') {
    ev.preventDefault()
    onCardClick()
  }
}

// ==================== Drag урока ====================

let dragActive = false

function onCardDragStart(ev: DragEvent): void {
  if (props.disabled || !ev.dataTransfer) {
    ev.preventDefault()
    return
  }
  dragActive = true

  const source = {
    id: props.lesson.id,
    title: props.lesson.title ?? null,
    description: props.lesson.description ?? null,
    type: props.lesson.type ?? null,
    blocks_count: props.lesson.blocks_count ?? 0,
    saved: props.lesson.saved ?? false,
    published: props.lesson.published ?? false,
    created_at: props.lesson.created_at ?? null,
    updated_at: props.lesson.updated_at ?? null,
    taxonomy_ids: props.lesson.taxonomy_ids ?? [],
  }

  ;(window as any).__draggedLessonSource = source
  ev.dataTransfer.effectAllowed = 'copy'
  ev.dataTransfer.setData('text/plain', String(props.lesson.id))
}

function onCardDragEnd(): void {
  ;(window as any).__draggedLessonSource = null
  setTimeout(() => {
    dragActive = false
  }, 50)
}
</script>

<template>
  <div
    role="button"
    tabindex="0"
    :draggable="!disabled"
    class="lesson-card group flex flex-col sm:flex-row sm:items-center w-full text-left transition-colors select-none border-y-0 border-r-0 border-l-4 border-solid"
    :class="[
      disabled
        ? 'cursor-default opacity-80'
        : 'cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-primary,#3b82f6)]',
    ]"
    :style="cardStyle"
    :aria-label="`Открыть урок: ${displayTitle(lesson)}`"
    :aria-disabled="disabled"
    @[openEvent]="onCardClick"
    @dblclick="onCardDblClick"
    @keydown="onCardKeydown"
    @dragstart="onCardDragStart"
    @dragend="onCardDragEnd"
  >
    <!-- Правая часть: дата по расписанию и действия в одну строку. -->
    <div
      v-if="$slots.actions || lesson.schedule_date"
      class="order-2 flex shrink-0 items-center justify-end gap-2 px-3 pb-3 sm:px-0 sm:pb-0 sm:pr-2"
    >
      <span
        v-if="lesson.schedule_date"
        class="shrink-0 whitespace-nowrap font-mono text-[11px] leading-none text-[var(--ui-text-muted,#9ca3af)]"
        :title="`Дата по расписанию: ${formatDate(lesson.schedule_date)}`"
      >
        {{ formatDate(lesson.schedule_date) }}
      </span>

      <div
        v-if="$slots.actions"
        class="flex flex-nowrap items-center justify-end gap-1.5"
        @click.stop
        @dblclick.stop
      >
        <slot
          name="actions"
          :lesson="lesson"
          :disabled="disabled"
        />
      </div>
    </div>

    <!-- Слева только название. По нажатию — всплывашка со всеми данными урока. -->
    <div
      class="order-1 flex-1 min-w-0 px-3 py-2.5 sm:py-3 transition-opacity duration-200"
      :class="lesson.published ? 'opacity-100' : 'opacity-60 group-hover:opacity-100'"
    >
      <UPopover
        v-model:open="detailsOpen"
        :ui="{ content: 'z-[70] w-[22rem] max-w-[calc(100vw-2rem)] overflow-y-auto p-3' }"
      >
        <button
          type="button"
          class="block w-full rounded-sm text-left text-lg sm:text-xl font-semibold leading-snug break-words focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-primary,#3b82f6)]"
          :class="lesson.title?.trim()
            ? 'text-[var(--ui-text,#111827)]'
            : 'text-[var(--ui-text-muted,#9ca3af)] italic'"
          :style="lesson.title?.trim() ? typeColorStyle : undefined"
          :aria-label="`Показать все данные урока: ${displayTitle(lesson)}`"
          :title="displayTitle(lesson)"
          @click.stop
          @dblclick.stop
          @keydown.stop
        >
          {{ displayTitle(lesson) }}
        </button>

        <template #content>
          <div class="space-y-3 text-xs">
            <!-- Шапка: название и статус публикации -->
            <div class="flex items-start gap-2 border-b border-[var(--ui-border,#e5e7eb)] pb-2">
              <div class="min-w-0 flex-1">
                <div
                  class="font-semibold leading-snug break-words"
                  :style="typeColorStyle"
                >
                  {{ displayTitle(lesson) }}
                </div>
                <div
                  v-if="lessonType"
                  class="mt-0.5 text-[11px]"
                  :style="typeColorStyle"
                >
                  {{ lessonType.title }}
                </div>
              </div>
              <span
                class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
                :class="lesson.published
                  ? 'bg-success/10 text-success'
                  : 'bg-elevated text-muted'"
              >
                {{ lesson.published ? 'Опубликован' : 'Черновик' }}
              </span>
            </div>

            <dl class="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1.5">
              <dt class="text-[var(--ui-text-muted,#6b7280)]">
                ID
              </dt>
              <dd class="font-mono">
                #{{ lesson.id }}
              </dd>

              <template v-if="lessonType">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Тип
                </dt>
                <dd
                  class="min-w-0 break-words"
                  :style="typeColorStyle"
                >
                  {{ lessonType.title }}
                  <div
                    v-if="lessonType.description"
                    class="mt-0.5 text-[11px] font-normal text-[var(--ui-text-muted,#6b7280)]"
                  >
                    {{ lessonType.description }}
                  </div>
                </dd>
              </template>
              <template v-else-if="lesson.type">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Тип
                </dt>
                <dd class="font-mono">
                  {{ lesson.type }}
                </dd>
              </template>

              <template v-if="lesson.blocks_count != null">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Блоков
                </dt>
                <dd class="tabular-nums">
                  {{ lesson.blocks_count }}
                </dd>
              </template>

              <template v-if="complexityText">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Сложность
                </dt>
                <dd>
                  {{ complexityText }}
                </dd>
              </template>

              <template v-if="lesson.weight != null">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Вес раздела
                </dt>
                <dd class="tabular-nums">
                  {{ lesson.weight }}
                </dd>
              </template>

              <template v-if="lesson.actual_lesson_scope">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Статус ученика
                </dt>
                <dd>
                  {{ scopeLabel }}
                </dd>
              </template>

              <template v-if="typeof lesson.saved === 'boolean'">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Сохранён
                </dt>
                <dd>
                  {{ lesson.saved ? 'Да' : 'Нет' }}
                </dd>
              </template>

              <template v-if="lesson.schedule_date">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Дата по расписанию
                </dt>
                <dd>
                  {{ formatDate(lesson.schedule_date) }}
                </dd>
              </template>

              <template v-if="lesson.created_at">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Создан
                </dt>
                <dd>
                  {{ formatDate(lesson.created_at) }}
                </dd>
              </template>

              <template v-if="lesson.updated_at">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  Обновлён
                </dt>
                <dd>
                  {{ formatDate(lesson.updated_at) }}
                </dd>
              </template>

              <template v-if="taxonomyIdsText">
                <dt class="text-[var(--ui-text-muted,#6b7280)]">
                  ID разделов
                </dt>
                <dd class="break-words font-mono">
                  {{ taxonomyIdsText }}
                </dd>
              </template>
            </dl>

            <div
              v-if="chains.length"
              class="border-t border-[var(--ui-border,#e5e7eb)] pt-2"
            >
              <div class="mb-1 text-[var(--ui-text-muted,#6b7280)]">
                Разделы
              </div>
              <div
                v-for="(chain, ci) in chains"
                :key="`details-chain-${ci}`"
                class="flex flex-wrap items-center gap-0.5 text-[11px] leading-tight"
              >
                <template
                  v-for="(crumb, i) in chain"
                  :key="crumb.id"
                >
                  <button
                    type="button"
                    class="max-w-full truncate hover:text-[var(--ui-primary,#3b82f6)] hover:underline focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ui-primary,#3b82f6)]"
                    :class="i === chain.length - 1
                      ? 'font-medium text-[var(--ui-text,#111827)]'
                      : ''"
                    :title="crumb.title"
                    @click="onCrumbClick(crumb.id, $event)"
                  >
                    {{ crumb.title }}
                  </button>
                  <UIcon
                    v-if="i < chain.length - 1"
                    name="i-lucide-chevron-right"
                    class="size-3 shrink-0 opacity-50"
                    aria-hidden="true"
                  />
                </template>
              </div>
            </div>

            <div
              v-if="lesson.description?.trim()"
              class="border-t border-[var(--ui-border,#e5e7eb)] pt-2"
            >
              <div class="mb-1 text-[var(--ui-text-muted,#6b7280)]">
                Описание
              </div>
              <div class="whitespace-pre-line break-words leading-relaxed text-[var(--ui-text,#111827)]">
                {{ lesson.description }}
              </div>
            </div>

            <div
              v-if="lesson.grade"
              class="border-t border-[var(--ui-border,#e5e7eb)] pt-2"
            >
              <div class="mb-1 text-[var(--ui-text-muted,#6b7280)]">
                Оценка
              </div>
              <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                <template v-if="lesson.grade.status">
                  <dt class="text-[var(--ui-text-muted,#6b7280)]">
                    Статус
                  </dt>
                  <dd>
                    {{ lesson.grade.status }}
                  </dd>
                </template>
                <template v-if="preGrade !== null">
                  <dt class="text-[var(--ui-text-muted,#6b7280)]">
                    Предварительная
                  </dt>
                  <dd
                    class="font-mono font-semibold tabular-nums"
                    :style="{ color: gradeMarkColor(preGrade) }"
                  >
                    {{ formatLessonMark(preGrade) }}
                  </dd>
                </template>
                <template v-if="teacherGrade !== null">
                  <dt class="text-[var(--ui-text-muted,#6b7280)]">
                    Преподавателя
                  </dt>
                  <dd
                    class="font-mono font-semibold tabular-nums"
                    :style="{ color: gradeMarkColor(teacherGrade) }"
                  >
                    {{ formatLessonMark(teacherGrade) }}
                  </dd>
                </template>
                <template v-if="effectiveGrade !== null">
                  <dt class="text-[var(--ui-text-muted,#6b7280)]">
                    Итоговая
                  </dt>
                  <dd class="font-mono tabular-nums">
                    {{ formatLessonMark(effectiveGrade) }}
                  </dd>
                </template>
                <template v-if="lesson.grade.learn_id != null">
                  <dt class="text-[var(--ui-text-muted,#6b7280)]">
                    ID прохождения
                  </dt>
                  <dd class="font-mono">
                    {{ lesson.grade.learn_id }}
                  </dd>
                </template>
              </dl>
            </div>
          </div>
        </template>
      </UPopover>
    </div>
  </div>
</template>
