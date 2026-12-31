<!-- app/components/Education/today.vue -->
<script setup lang="ts">
/**
 * Лента занятий ученика на главной странице.
 *
 * Забирает GET /api/schedule/today (см. docs/scheduler-api-spec.md §4.1.1):
 * сверху дата и приветствие, ниже один блок с тремя местами в ряд —
 * «Сейчас», «Предстоящие» и «Пропущенные». В каждом месте показывается
 * по одному занятию из списка; листать его можно стрелками или свайпом.
 */
import type {
  ScheduleTodayBucketKey,
  ScheduleTodayLearn,
  ScheduleTodayResponse
} from '~/types/schedule'
import type { LessonTypeOption } from '~/types/lesson'
import { formatLessonMark, toRuMark } from '~/utils/lessonGrade'
import { lessonTypeColor } from '~/utils/lessonType'

type TodayBucketKey = Exclude<ScheduleTodayBucketKey, 'grades'>

interface TodayBucket {
  key: TodayBucketKey
  title: string
  icon: string
  iconClass: string
  empty: string
}

// Карточка занятия, подготовленная для рендера.
type LearnCard = {
  learn: ScheduleTodayLearn
  title: string
  titleHref: string
  titleColor: string | null
  dateLabel: string
  preGrade: number | null
  grade: number | null
  domainTitle: string | null
  domainHref: string | null
}

// Колонка блока: набор занятий + текущий показанный элемент.
type TodayColumn = TodayBucket & {
  items: LearnCard[]
  index: number
  current: LearnCard | null
}

const BUCKETS: TodayBucket[] = [
  {
    key: 'now',
    title: 'Сейчас',
    icon: 'i-lucide-radio',
    iconClass: 'bg-primary/10 text-primary',
    empty: 'Сейчас занятий нет'
  },
  {
    key: 'incoming',
    title: 'Предстоящие',
    icon: 'i-lucide-calendar-clock',
    iconClass: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    empty: 'Предстоящих занятий нет'
  },
  {
    key: 'outdated',
    title: 'Пропущенные',
    icon: 'i-lucide-history',
    iconClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    empty: 'Пропущенных занятий нет'
  }
]

const api = useApi()
const { user } = useAuth()

const data = ref<ScheduleTodayResponse | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const now = ref(new Date())

let requestSeq = 0
let refreshTimer: ReturnType<typeof setInterval> | null = null

// ==================== Загрузка ленты ====================

async function loadToday(): Promise<void> {
  const seq = ++requestSeq
  now.value = new Date()
  if (!data.value) loading.value = true

  try {
    const response = await api.get<ScheduleTodayResponse>('/schedule/today', {
      refresh: true,
      silent: true
    })
    if (seq !== requestSeq) return
    data.value = response
    error.value = null
  } catch (e) {
    if (seq !== requestSeq) return
    if (!data.value) error.value = getApiErrorMessage(e, 'Не удалось загрузить расписание')
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

// ==================== Тип урока для цвета названия ====================

// В ответе /schedule/today нет типа урока, поэтому подтягиваем коды типов
// из списка актуальных уроков, а для того, что не нашлось, — точечно по уроку.
const lessonTypesCatalog = ref<LessonTypeOption[]>([])
const lessonTypeCodeById = reactive<Record<number, string | null>>({})
const pendingLessonTypeIds = new Set<number>()
const typeSourcesReady = ref(false)

async function loadLessonTypesCatalog(): Promise<void> {
  try {
    const res = await api.get<{ data?: LessonTypeOption[] }>('/lessons/types', { silent: true })
    lessonTypesCatalog.value = res?.data ?? []
  } catch {
    lessonTypesCatalog.value = []
  }
}

async function loadLessonTypeMap(): Promise<void> {
  try {
    const res = await api.get<{ data?: Array<{ id: number, type?: string | null }> }>('/lessons/actual', {
      params: { page: 1, per_page: 100 },
      silent: true
    })
    for (const lesson of res?.data ?? []) {
      if (typeof lesson.id === 'number') lessonTypeCodeById[lesson.id] = lesson.type ?? null
    }
  } catch {
    // Ниже текущие уроки догрузятся точечно.
  }
}

async function ensureLessonTypes(ids: number[]): Promise<void> {
  for (const id of ids) {
    if (id in lessonTypeCodeById || pendingLessonTypeIds.has(id)) continue
    pendingLessonTypeIds.add(id)
    try {
      const res = await api.get<{ type?: string | null }>(`/lessons/${id}`, { silent: true })
      lessonTypeCodeById[id] = res?.type ?? null
    } catch {
      lessonTypeCodeById[id] = null
    } finally {
      pendingLessonTypeIds.delete(id)
    }
  }
}

function lessonTitleColor(lessonId: number): string | null {
  const code = lessonTypeCodeById[lessonId]
  if (!code) return null
  const option = lessonTypesCatalog.value.find(type => type.code === code)
  return lessonTypeColor(option ?? ({ code } as LessonTypeOption))
}

// ==================== Подготовка данных ====================

function formatLocalDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value.replace('T', ' ')
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' })
}

function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value
}

// Название урока ведёт в прохождение; для завершённых — к результату.
function titleHrefFor(learn: ScheduleTodayLearn): string {
  if (learn.status === 'done' || learn.status === 'graded') return `/grade/${learn.id}`
  return `/learn/${learn.lesson_id}`
}

function toCard(learn: ScheduleTodayLearn): LearnCard {
  const hasDomain = learn.learn_domain_id != null
  return {
    learn,
    title: learn.lesson_title?.trim() || 'Урок',
    titleHref: titleHrefFor(learn),
    titleColor: lessonTitleColor(learn.lesson_id),
    dateLabel: formatLocalDate(learn.local_date),
    preGrade: toRuMark(learn.pre_grade),
    grade: toRuMark(learn.grade),
    domainTitle: hasDomain ? (learn.domain_title?.trim() || null) : null,
    domainHref: hasDomain ? `/domains?domain=${learn.learn_domain_id}` : null
  }
}

const cardsByBucket = computed<Record<TodayBucketKey, LearnCard[]>>(() => ({
  now: (data.value?.learns?.now ?? []).map(toCard),
  incoming: (data.value?.learns?.incoming ?? []).map(toCard),
  outdated: (data.value?.learns?.outdated ?? []).map(toCard)
}))

const currentDateLabel = computed(() => {
  const serverDate = data.value?.current_time?.trim()
  if (serverDate) return capitalize(serverDate)
  return capitalize(now.value.toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }))
})

const greeting = computed(() => {
  const hour = now.value.getHours()
  let part = 'Доброй ночи'
  if (hour >= 5 && hour < 12) part = 'Доброе утро'
  else if (hour >= 12 && hour < 18) part = 'Добрый день'
  else if (hour >= 18 && hour < 23) part = 'Добрый вечер'

  const name = (user.value?.name ?? '').trim().split(/\s+/)[0] ?? ''
  return name ? `${part}, ${name}!` : `${part}!`
})

// ==================== Колонки и переключение ====================

const indices = reactive<Record<TodayBucketKey, number>>({
  now: 0,
  incoming: 0,
  outdated: 0
})

// Индекс всегда зажимаем в границы текущего списка: лента обновляется
// автоматически, и занятий в наборе может стать меньше.
function currentIndex(key: TodayBucketKey): number {
  const length = cardsByBucket.value[key].length
  if (length === 0) return 0
  return Math.min(Math.max(indices[key], 0), length - 1)
}

const columns = computed<TodayColumn[]>(() =>
  BUCKETS.map((bucket) => {
    const items = cardsByBucket.value[bucket.key]
    const index = currentIndex(bucket.key)
    return {
      ...bucket,
      items,
      index,
      current: items[index] ?? null
    }
  })
)

const currentLessonIds = computed(() =>
  columns.value
    .map(column => column.current?.learn.lesson_id)
    .filter((id): id is number => typeof id === 'number')
)

watch(
  [currentLessonIds, typeSourcesReady] as const,
  ([ids, ready]) => {
    if (!ready) return
    void ensureLessonTypes(ids)
  },
  { immediate: true }
)

function canStep(key: TodayBucketKey, direction: -1 | 1): boolean {
  const next = currentIndex(key) + direction
  return next >= 0 && next < cardsByBucket.value[key].length
}

function stepBucket(key: TodayBucketKey, direction: -1 | 1): void {
  if (!canStep(key, direction)) return
  indices[key] = currentIndex(key) + direction
}

// ==================== Свайп ====================

const touchStartX = new Map<TodayBucketKey, number>()

function onTouchStart(key: TodayBucketKey, event: TouchEvent): void {
  const touch = event.touches[0]
  if (touch) touchStartX.set(key, touch.clientX)
}

function onTouchEnd(key: TodayBucketKey, event: TouchEvent): void {
  const startX = touchStartX.get(key)
  if (startX === undefined) return
  touchStartX.delete(key)
  const touch = event.changedTouches[0]
  if (!touch) return
  const delta = touch.clientX - startX
  if (Math.abs(delta) < 40) return
  stepBucket(key, delta < 0 ? 1 : -1)
}

// ==================== Жизненный цикл ====================

function onVisibilityChange(): void {
  if (document.visibilityState === 'visible' && data.value) void loadToday()
}

onMounted(() => {
  void loadToday()
  // Справочник типов и карта «урок → тип» нужны только для цвета названий.
  void Promise.all([loadLessonTypesCatalog(), loadLessonTypeMap()]).finally(() => {
    typeSourcesReady.value = true
  })
  // «now» и приветствие зависят от текущего момента — раз в минуту
  // обновляем ленту, пока вкладка видна.
  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void loadToday()
  }, 60_000)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = null
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <section
    class="flex flex-col gap-5"
    aria-labelledby="today-greeting"
  >
    <!-- Дата и приветствие -->
    <header class="flex flex-col gap-1">
      <p class="flex items-center gap-2 text-sm font-medium text-primary">
        <UIcon
          name="i-lucide-calendar-days"
          class="size-4"
          aria-hidden="true"
        />
        <span>{{ currentDateLabel }}</span>
      </p>
      <p
        id="today-greeting"
        class="text-2xl font-bold tracking-tight text-highlighted sm:text-3xl"
      >
        {{ greeting }}
      </p>
    </header>

    <!-- Ошибка первой загрузки -->
    <div
      v-if="error && !data"
      class="flex flex-col items-center gap-3 border border-default bg-elevated/30 px-4 py-10 text-center"
    >
      <UIcon
        name="i-lucide-cloud-off"
        class="size-8 text-muted"
        aria-hidden="true"
      />
      <p class="max-w-md text-sm text-muted">
        {{ error }}
      </p>
      <UButton
        label="Повторить"
        icon="i-lucide-refresh-cw"
        color="neutral"
        variant="outline"
        size="sm"
        :loading="loading"
        @click="loadToday"
      />
    </div>

    <!-- Один блок, внутри три места в ряд -->
    <div
      v-else
      class="grid grid-cols-1 gap-4 md:grid-cols-3"
    >
      <section
        v-for="column in columns"
        :key="column.key"
        class="flex min-w-0 flex-col border border-default bg-default p-4"
        :aria-label="column.title"
      >
        <!-- Заголовок места и стрелки -->
        <div class="flex items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2.5">
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-lg"
              :class="column.iconClass"
            >
              <UIcon
                :name="column.icon"
                class="size-5"
                aria-hidden="true"
              />
            </span>
            <div class="flex min-w-0 items-center gap-1.5">
              <h2 class="truncate text-sm font-semibold text-highlighted sm:text-base">
                {{ column.title }}
              </h2>
              <span
                v-if="column.items.length > 1"
                class="shrink-0 rounded-full bg-elevated px-2 py-0.5 text-xs font-medium tabular-nums text-muted"
              >
                {{ column.index + 1 }} / {{ column.items.length }}
              </span>
            </div>
          </div>

          <div
            v-if="column.items.length > 1"
            class="flex shrink-0 items-center gap-1"
          >
            <UButton
              icon="i-lucide-chevron-left"
              color="neutral"
              variant="outline"
              size="sm"
              class="rounded-full"
              aria-label="Предыдущее занятие"
              :disabled="!canStep(column.key, -1)"
              @click="stepBucket(column.key, -1)"
            />
            <UButton
              icon="i-lucide-chevron-right"
              color="neutral"
              variant="outline"
              size="sm"
              class="rounded-full"
              aria-label="Следующее занятие"
              :disabled="!canStep(column.key, 1)"
              @click="stepBucket(column.key, 1)"
            />
          </div>
        </div>

        <!-- Загрузка -->
        <div
          v-if="loading && !data"
          class="mt-4 h-44 flex-1 animate-pulse bg-elevated"
        />

        <!-- Текущее занятие места -->
        <article
          v-else-if="column.current"
          class="mt-4 flex flex-1 flex-col gap-3"
          @touchstart.passive="onTouchStart(column.key, $event)"
          @touchend.passive="onTouchEnd(column.key, $event)"
        >
          <!-- Время и дата одной строкой -->
          <p class="flex items-baseline gap-1.5 leading-tight">
            <span class="shrink-0 text-sm font-semibold tabular-nums text-highlighted">
              {{ column.current.learn.start_local || '—' }}
            </span>
            <span
              class="shrink-0 text-xs text-muted"
              aria-hidden="true"
            >·</span>
            <span class="min-w-0 truncate text-xs text-muted">
              {{ column.current.dateLabel }}
            </span>
          </p>

          <!-- Название урока ведёт в прохождение -->
          <NuxtLink
            :to="column.current.titleHref"
            class="line-clamp-2 rounded-sm text-sm font-semibold leading-snug text-highlighted transition-colors hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-primary,#3b82f6)]"
            :style="column.current.titleColor ? { color: column.current.titleColor } : undefined"
          >
            {{ column.current.title }}
          </NuxtLink>

          <!-- Оценки (если уже есть) -->
          <div
            v-if="column.current.preGrade !== null || column.current.grade !== null"
            class="flex flex-wrap items-center gap-1.5"
          >
            <UBadge
              v-if="column.current.preGrade !== null"
              color="warning"
              variant="subtle"
              size="sm"
            >
              Предв.: {{ formatLessonMark(column.current.preGrade) }}
            </UBadge>
            <UBadge
              v-if="column.current.grade !== null"
              color="success"
              variant="subtle"
              size="sm"
            >
              Оценка: {{ formatLessonMark(column.current.grade) }}
            </UBadge>
          </div>

          <!-- Под чертой — только ссылка на расписание домена -->
          <div
            v-if="column.current.domainTitle && column.current.domainHref"
            class="mt-auto border-t border-default pt-3"
          >
            <NuxtLink
              :to="column.current.domainHref"
              class="inline-flex max-w-full items-start gap-1.5 text-xs leading-snug text-muted transition-colors hover:text-primary hover:underline"
            >
              <UIcon
                name="i-lucide-graduation-cap"
                class="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span class="line-clamp-2">{{ column.current.domainTitle }}</span>
            </NuxtLink>
          </div>
        </article>

        <!-- Пусто -->
        <div
          v-else
          class="mt-4 flex flex-1 items-center justify-center border border-dashed border-default px-3 py-8 text-center text-xs text-muted sm:text-sm"
        >
          {{ column.empty }}
        </div>
      </section>
    </div>
  </section>
</template>
