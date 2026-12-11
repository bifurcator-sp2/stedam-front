<!-- app/components/Cabinet/NotificationTypes/CourseAssignment.vue -->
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
  /** Локализованная дата уведомления («51 минуту назад»). */
  date?: string
  read?: boolean
}

const props = defineProps<{
  item: CourseAssignmentNotification
}>()

const emit = defineEmits<{ read: [id: string] }>()

// Уведомление пробыло видимым достаточно долго — сообщаем родителю.
const { target: rootEl } = useWasRead({
  onRead: () => emit('read', props.item.id),
})

const title = computed(() => {
  const value = props.item.data?.title
  return typeof value === 'string' && value ? value : 'Уведомление'
})

const text = computed(() => {
  const value = props.item.data?.text
  return typeof value === 'string' ? value : ''
})

/** Пользователь для подстановки вместо `$user` (data.user). */
const notificationUser = computed(() =>
  props.item.data?.user as NotificationUser | undefined,
)

/** Курс для подстановки вместо `$course` (data.course). */
const notificationCourse = computed(() =>
  props.item.data?.course as NotificationCourse | undefined,
)

const notificationDate = computed(() =>
  typeof props.item.date === 'string' ? props.item.date : '',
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
      value: match[0],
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
  <div ref="rootEl">
    <div class="flex items-center gap-2">
      <span class="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--ui-text-muted,#6b7280)]">
        <UIcon name="i-lucide-graduation-cap" class="size-4" />
        Курс
      </span>
      <p class="min-w-0 flex-1 truncate text-[15px] font-medium leading-snug text-[var(--ui-text-highlighted,#111827)]">
        {{ title }}
      </p>
      <span v-if="notificationDate" class="shrink-0 text-xs text-[var(--ui-text-muted,#6b7280)]">
        {{ notificationDate }}
      </span>
    </div>

    <p v-if="parts.length" class="mt-1 text-sm leading-relaxed text-[var(--ui-text,#374151)]">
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
  </div>
</template>
