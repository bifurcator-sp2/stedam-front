<script setup lang="ts">
/**
 * Шаблон уведомления «Ученик получил отметку» (type === 'studentGradedLearn').
 *
 * data: { title, text, user, learn, grade, learn_id }, где `text` содержит
 * плейсхолдеры `$grade`, `$learn` и `$user`:
 *   grade    => 0.0…1.0             — оценка (рисуется GradeLabel);
 *   learn    => {id, lesson_id, title} — работа ученика;
 *   user     => {id, name}          — преподаватель;
 *   learn_id => id прохождения       — для перехода на /grade/{id}.
 */
import GradeLabel from '~/components/Education/GradeLabel.vue'

interface NotificationUser {
  id?: number | string
  name?: unknown
  [key: string]: unknown
}

interface NotificationLearn {
  id?: number | string
  lesson_id?: number | string
  title?: unknown
  [key: string]: unknown
}

interface StudentGradedLearnNotification {
  id: string
  type: string
  data: Record<string, unknown>
  date?: string
  read?: boolean
}

const props = defineProps<{
  item: StudentGradedLearnNotification
}>()

const text = computed(() => {
  const value = props.item.data?.text
  return typeof value === 'string' ? value : ''
})

/** Преподаватель для подстановки вместо `$user` (data.user). */
const notificationUser = computed(() =>
  props.item.data?.user as NotificationUser | undefined
)

/** Работа ученика для подстановки вместо `$learn` (data.learn). */
const notificationLearn = computed(() =>
  props.item.data?.learn as NotificationLearn | undefined
)

/** Оценка 0.0…1.0 для GradeLabel. */
const gradeValue = computed<number | null>(() => {
  const raw = props.item.data?.grade
  if (raw == null || raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
})

const learnTitle = computed(() => {
  const value = notificationLearn.value?.title
  return typeof value === 'string' && value.trim() ? value.trim() : 'Работа'
})

/** Id прохождения для перехода на просмотр оценки (/grade/{learn_id}). */
const learnId = computed<number | null>(() => {
  const raw = props.item.data?.learn_id ?? notificationLearn.value?.id
  const n = Number(raw)
  return raw != null && Number.isFinite(n) && n > 0 ? n : null
})

type TextPart = {
  kind: 'text' | 'grade' | 'learn' | 'user'
  value: string
}

/**
 * Текст уведомления с плейсхолдерами: режем по `$grade`/`$learn`/`$user`
 * и отдаём каждый фрагмент своему компоненту — оценка рисуется GradeLabel,
 * работа — ссылкой на просмотр, преподаватель — ссылкой с карточкой.
 */
const parts = computed<TextPart[]>(() => {
  const raw = text.value
  if (!raw) return []

  const result: TextPart[] = []
  const re = /\$(grade|learn|user)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = re.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      result.push({ kind: 'text', value: raw.slice(lastIndex, match.index) })
    }
    const token = match[1] as 'grade' | 'learn' | 'user'
    result.push({ kind: token, value: match[0] })
    lastIndex = match.index + match[0].length
  }

  if (lastIndex < raw.length) {
    result.push({ kind: 'text', value: raw.slice(lastIndex) })
  }

  return result
})
</script>

<template>
  <p
    v-if="parts.length"
    class="mt-0.5 text-sm leading-relaxed text-[var(--ui-text,#374151)]"
  >
    <template
      v-for="(part, index) in parts"
      :key="index"
    >
      <GradeLabel
        v-if="part.kind === 'grade'"
        :value="gradeValue"
        size="sm"
      />
      <CabinetUserInfoLink
        v-else-if="part.kind === 'user'"
        text="$user"
        :user="notificationUser"
      />
      <NuxtLink
        v-else-if="part.kind === 'learn' && learnId !== null"
        :to="`/grade/${learnId}`"
        class="font-medium text-[var(--ui-primary,#2563eb)] hover:underline"
      >
        {{ learnTitle }}
      </NuxtLink>
      <span
        v-else-if="part.kind === 'learn'"
        class="font-medium text-[var(--ui-text-highlighted,#111827)]"
      >
        {{ learnTitle }}
      </span>
      <span v-else>{{ part.value }}</span>
    </template>
  </p>
</template>
