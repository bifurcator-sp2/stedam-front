<script setup lang="ts">
/**
 * Шаблон уведомления «Запись на курс» (type === 'CourseAssignment').
 * data: { title, text, user, course }, где `text` содержит плейсхолдеры
 * `$user` и `$course`. Оба плейсхолдера заменяются ссылками с всплывашками:
 * пользователь — CabinetUserInfoLink, курс — CabinetCouseInfoLink.
 */
interface NotificationUser {
  id?: number | string
  name?: unknown
  [key: string]: unknown
}

interface NotificationCourse {
  id?: number | string
  title?: unknown
  [key: string]: unknown
}

interface CourseAssignmentNotification {
  id: string
  type: string
  data: Record<string, unknown>
  date?: string
  read?: boolean
}

const props = defineProps<{
  item: CourseAssignmentNotification
}>()

const text = computed(() => {
  const value = props.item.data?.text
  return typeof value === 'string' ? value : ''
})

/** Пользователь для подстановки вместо `$user` (data.user). */
const notificationUser = computed(() =>
  props.item.data?.user as NotificationUser | undefined
)

/** Курс для подстановки вместо `$course` (data.course). */
const notificationCourse = computed(() =>
  props.item.data?.course as NotificationCourse | undefined
)

type TextPart = {
  kind: 'text' | 'user' | 'course'
  value: string
}

/**
 * Текст уведомления с двумя плейсхолдерами: режем по `$user`/`$course`
 * и отдаём каждый фрагмент своему компоненту-ссылке.
 */
const parts = computed<TextPart[]>(() => {
  const raw = text.value
  if (!raw) return []

  const result: TextPart[] = []
  const re = /\$(user|course)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = re.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      result.push({ kind: 'text', value: raw.slice(lastIndex, match.index) })
    }
    result.push({
      kind: match[1] === 'user' ? 'user' : 'course',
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
    <template v-for="(part, index) in parts" :key="index">
      <CabinetUserInfoLink
        v-if="part.kind === 'user'"
        text="$user"
        :user="notificationUser"
      />
      <CabinetCouseInfoLink
        v-else-if="part.kind === 'course'"
        text="$course"
        :course="notificationCourse"
      />
      <span v-else>{{ part.value }}</span>
    </template>
  </p>
</template>
