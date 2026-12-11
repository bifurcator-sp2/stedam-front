<!-- app/components/Cabinet/CouseInfoLink.vue -->
<script setup lang="ts">
/**
 * Текст с подстановкой названия курса вместо `$course`.
 * Название берётся из объекта курса API (`course.title`) и оформляется как
 * ссылка с иконкой: по клику открывается всплывашка с номером, названием и
 * переходом на страницу курса (/courses/{id}). Рендерится inline.
 */
interface CourseInfo {
  id?: number | string
  title?: unknown
  [key: string]: unknown
}

const props = defineProps<{
  /** Текст с плейсхолдером `$course`. */
  text?: string | null
  /** Курс для подстановки; название берётся из `course.title`. */
  course?: CourseInfo | null
}>()

type TextPart =
  | { kind: 'text'; value: string }
  | { kind: 'course'; value: string }

const courseId = computed<number | null>(() => {
  const id = props.course?.id
  if (typeof id === 'number') {
    return Number.isFinite(id) && id > 0 ? id : null
  }
  if (typeof id === 'string' && id.trim()) {
    const n = Number(id)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  return null
})

const courseTitle = computed(() => {
  const title = props.course?.title
  if (typeof title === 'string' && title.trim()) return title.trim()
  return courseId.value !== null ? `Курс #${courseId.value}` : 'Курс'
})

const parts = computed<TextPart[]>(() => {
  const raw = props.text ?? ''
  if (!raw || !raw.includes('$course')) return [{ kind: 'text', value: raw }]

  const chunks = raw.split('$course')
  return chunks.flatMap((chunk, index) => {
    const result: TextPart[] = []
    if (chunk) result.push({ kind: 'text', value: chunk })
    if (index < chunks.length - 1) result.push({ kind: 'course', value: courseTitle.value })
    return result
  })
})
</script>

<template>
  <template v-for="(part, index) in parts" :key="index">
    <UPopover v-if="part.kind === 'course'" :ui="{ content: 'p-3' }">
      <button
        type="button"
        class="inline cursor-pointer font-medium text-[var(--ui-primary,#2563eb)] hover:underline"
      >
        <UIcon
          name="i-lucide-book-open"
          class="mr-1 inline-block size-[1em] shrink-0 align-[-0.125em]"
        /><span>{{ part.value }}</span>
      </button>

      <template #content>
        <div class="max-w-64 text-sm text-[var(--ui-text,#374151)]">
          <p class="truncate text-[var(--ui-text-highlighted,#111827)]">
            <span v-if="courseId !== null" class="text-[var(--ui-text-muted,#6b7280)]">
              #{{ courseId }} ·
            </span>
            {{ part.value }}
          </p>

          <UButton
            v-if="courseId !== null"
            :to="`/courses/${courseId}`"
            size="xs"
            variant="soft"
            icon="i-lucide-external-link"
            label="Открыть курс"
            class="mt-2"
          />
          <p v-else class="mt-1 text-[var(--ui-text-muted,#6b7280)]">
            Не удалось определить курс
          </p>
        </div>
      </template>
    </UPopover>
    <span v-else>{{ part.value }}</span>
  </template>
</template>
