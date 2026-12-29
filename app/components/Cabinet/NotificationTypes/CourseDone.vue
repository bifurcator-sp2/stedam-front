<script setup lang="ts">
/**
 * Шаблон уведомления «Курс пройден» (type === 'CourseDone', spec §2.11).
 *
 * data: { title, text, course, domain }, где `text` содержит плейсхолдеры
 * `$course` и `$domain`:
 *   course => {id, title} — курс (ссылка с карточкой через CabinetCouseInfoLink);
 *   domain => {id, title} — учебный домен, в котором пройден курс.
 */
interface NotificationCourse {
  id?: number | string
  title?: unknown
  [key: string]: unknown
}

interface NotificationDomain {
  id?: number | string
  title?: unknown
  [key: string]: unknown
}

interface CourseDoneNotification {
  id: string
  type: string
  data: Record<string, unknown>
  date?: string
  read?: boolean
}

const props = defineProps<{
  item: CourseDoneNotification
}>()

const text = computed(() => {
  const value = props.item.data?.text
  return typeof value === 'string' && value.trim()
    ? value
    : 'Вы прошли курс $course в домене $domain'
})

/** Курс для подстановки вместо `$course` (data.course). */
const notificationCourse = computed(() =>
  props.item.data?.course as NotificationCourse | undefined
)

/** Домен для подстановки вместо `$domain` (data.domain). */
const notificationDomain = computed(() =>
  props.item.data?.domain as NotificationDomain | undefined
)

const domainTitle = computed(() => {
  const value = notificationDomain.value?.title
  return typeof value === 'string' && value.trim() ? value.trim() : 'учебном домене'
})

type TextPart = {
  kind: 'text' | 'course' | 'domain'
  value: string
}

/** Текст уведомления с плейсхолдерами `$course` / `$domain`. */
const parts = computed<TextPart[]>(() => {
  const raw = text.value
  if (!raw) return []

  const result: TextPart[] = []
  const re = /\$(course|domain)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = re.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      result.push({ kind: 'text', value: raw.slice(lastIndex, match.index) })
    }
    result.push({
      kind: match[1] === 'course' ? 'course' : 'domain',
      value: match[0]
    })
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
      <CabinetCouseInfoLink
        v-if="part.kind === 'course'"
        text="$course"
        :course="notificationCourse"
      />
      <span
        v-else-if="part.kind === 'domain'"
        class="font-semibold text-[var(--ui-text-highlighted,#111827)]"
      >{{ domainTitle }}</span>
      <span v-else>{{ part.value }}</span>
    </template>
  </p>
</template>
