<!-- app/components/Cabinet/NotificationTypes/StudentDoneLearn.vue -->
<script setup lang="ts">
/**
 * Шаблон уведомления «Ученик завершил урок» (type === 'studentDoneLearn').
 *
 * data: { title, text, user, lesson, learn_id }, где `text` содержит
 * плейсхолдеры `$user` и `$lesson` (см. StudentDoneLearnNotification на бэке):
 *   user     => {id, name}     — ученик;
 *   lesson   => {id, title}    — урок;
 *   learn_id => id прохождения — для перехода на страницу проверки /grade/{id}.
 */
interface NotificationUser {
  id?: number | string
  name?: unknown
  [key: string]: unknown
}

interface NotificationLesson {
  id?: number | string
  title?: unknown
  [key: string]: unknown
}

interface StudentDoneLearnNotification {
  id: string
  type: string
  data: Record<string, unknown>
  /** Локализованная дата уведомления («29 секунд назад»). */
  date?: string
  read?: boolean
}

const props = defineProps<{
  item: StudentDoneLearnNotification
}>()

const emit = defineEmits<{ read: [id: string] }>()

// Уведомление пробыло видимым достаточно долго — сообщаем родителю.
const { target: rootEl } = useWasRead({
  onRead: () => emit('read', props.item.id)
})

const title = computed(() => {
  const value = props.item.data?.title
  return typeof value === 'string' && value ? value : 'Уведомление'
})

const text = computed(() => {
  const value = props.item.data?.text
  return typeof value === 'string' ? value : ''
})

/** Ученик для подстановки вместо `$user` (data.user). */
const notificationUser = computed(() =>
  props.item.data?.user as NotificationUser | undefined
)

/** Урок для подстановки вместо `$lesson` (data.lesson). */
const notificationLesson = computed(() =>
  props.item.data?.lesson as NotificationLesson | undefined
)

const lessonTitle = computed(() => {
  const value = notificationLesson.value?.title
  return typeof value === 'string' && value.trim() ? value.trim() : '$lesson'
})

const notificationDate = computed(() =>
  typeof props.item.date === 'string' ? props.item.date : ''
)

/** Id прохождения для перехода на проверку (/grade/{learn_id}). */
const learnId = computed<number | null>(() => {
  const raw = props.item.data?.learn_id
  const n = Number(raw)
  return raw != null && Number.isFinite(n) && n > 0 ? n : null
})

type TextPart = {
  kind: 'text' | 'user' | 'lesson'
  value: string
}

/**
 * Текст уведомления с плейсхолдерами: режем по `$user`/`$lesson` и отдаём
 * каждый фрагмент своему компоненту — ученик становится ссылкой с карточкой,
 * урок — выделенным названием.
 */
const parts = computed<TextPart[]>(() => {
  const raw = text.value
  if (!raw) return []

  const result: TextPart[] = []
  const re = /\$(user|lesson)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = re.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      result.push({ kind: 'text', value: raw.slice(lastIndex, match.index) })
    }
    result.push({
      kind: match[1] === 'user' ? 'user' : 'lesson',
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
  <div ref="rootEl">
    <div class="flex items-center gap-2">
      <span class="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--ui-text-muted,#6b7280)]">
        <UIcon
          name="i-lucide-book-open-check"
          class="size-4"
        />
        Урок
      </span>
      <p class="min-w-0 flex-1 truncate text-[15px] font-medium leading-snug text-[var(--ui-text-highlighted,#111827)]">
        {{ title }}
      </p>
      <span
        v-if="notificationDate"
        class="shrink-0 text-xs text-[var(--ui-text-muted,#6b7280)]"
      >
        {{ notificationDate }}
      </span>
    </div>

    <p
      v-if="parts.length || learnId !== null"
      class="mt-1 text-sm leading-relaxed text-[var(--ui-text,#374151)]"
    >
      <template
        v-for="(part, index) in parts"
        :key="index"
      >
        <CabinetUserInfoLink
          v-if="part.kind === 'user'"
          text="$user"
          :user="notificationUser"
        />
        <span
          v-else-if="part.kind === 'lesson'"
          class="font-bold text-[var(--ui-text-highlighted,#111827)]"
        >{{ lessonTitle }}</span>
        <span v-else>{{ part.value }}</span>
      </template>

      <!-- Ссылка на оценивание идёт в одной строке с текстом: сразу открывает /grade/{learn_id} -->
      <template v-if="learnId !== null">
        <span
          v-if="parts.length"
          class="text-[var(--ui-text-muted,#9ca3af)]"
        >&nbsp;—&nbsp;</span>
        <NuxtLink
          :to="`/grade/${learnId}`"
          class="inline-flex items-center gap-1.5 whitespace-nowrap align-middle font-medium text-[var(--ui-primary,#2563eb)] hover:underline"
        >
          <UIcon
            name="i-lucide-clipboard-check"
            class="size-4"
          />
          Оценить
        </NuxtLink>
      </template>
    </p>
  </div>
</template>
