<!-- app/components/Education/GradeRender.vue -->
<script setup lang="ts">
import { computed } from 'vue'
import type { LessonTypeOption } from '~/types/lesson'
import type { SettingNode } from '~/utils/constructors'
import type {
  LearnSnapshotBlock,
  LearnSnapshotData,
  LearnUser,
} from '~/composables/useLearnApi'
import TaxonomyBreadcrumbs from '~/components/Education/TaxonomyBreadcrumbs.vue'
import ConstructorBlockRenderer from '~/components/Constructor/BlockRenderer.vue'

// Ответ GET /learns/{id} — всё, что нужно шапке и блокам.
interface LearnDetail {
  id: number
  user_id: number
  user: LearnUser | null
  status: string
  lesson_snapshot: LearnSnapshotData | string
  lesson_types: LessonTypeOption[]
}

const props = defineProps<{ data: unknown }>()

// ==================== Шапка ====================

const learn = computed<LearnDetail>(() => props.data as LearnDetail)

// Снапшот может прийти строкой (json_decode на бэке не удался) — разбираем.
const snapshot = computed<LearnSnapshotData | null>(() => {
  const raw = learn.value?.lesson_snapshot
  if (!raw) return null
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as LearnSnapshotData
    } catch {
      return null
    }
  }
  return raw
})

// Тип урока: lesson_snapshot.type — это code, ищем его в lesson_types.
const lessonType = computed(() => {
  const code = snapshot.value?.type
  if (!code) return null
  return learn.value.lesson_types?.find(t => t.code === code) ?? null
})

const lessonTypeTitle = computed<string | null>(() => {
  const code = snapshot.value?.type
  if (!code) return null
  return lessonType.value?.title ?? code
})

// Цвет типа урока — из справочника (LessonTypeOption.color) через lessonTypePalette.
const lessonTypeStyle = computed(() => {
  const palette = lessonTypePalette(lessonType.value)
  if (!palette) return undefined
  return {
    color: palette.raw,
    borderColor: palette.border,
    backgroundColor: palette.background,
  }
})

// Первый элемент taxonomy_ids — узел для хлебных крошек.
const taxId = computed<number | null>(() => snapshot.value?.taxonomy_ids?.[0] ?? null)

// Описание урока: контроллер подмешивает его в снапшот, но в типе его нет.
const description = computed<string | null>(() => {
  const raw = (snapshot.value as (LearnSnapshotData & { description?: string | null }) | null)
  return raw?.description ?? null
})

// Имя ученика для UserInfoLink: user.name → full_name → ФИО → логин.
function userFullName(user?: LearnUser | null): string {
  if (!user) return ''
  return user.name
    || user.full_name
    || [user.last_name, user.first_name, user.middle_name].filter(Boolean).join(' ')
    || ''
}

// UserInfoLink ждёт user.name и `$user` в тексте.
const userForLink = computed(() => {
  const user = learn.value.user
  if (!user) return null
  return { ...user, name: userFullName(user) }
})

// ==================== Блоки урока ====================

// Режим «learn» на всех вложенных блоках: без редактирования и панелей действий.
provide('lesson-mode', computed(() => 'learn' as const))

const runtimeConfig = useRuntimeConfig()

// Origin бэкенда: относительные '/storage/...' из снапшота приводим к нему,
// чтобы изображения грузились с того же хоста, что и API.
const storageOrigin = computed(() => {
  const base = runtimeConfig.public.apiBase as string
  const baseUrl = import.meta.client
    ? new URL(base, window.location.href)
    : new URL(base, 'http://localhost')
  return baseUrl.origin
})

// Рекурсивно переписывает '/storage/...' на absolute origin бэкенда.
function withStorageOrigin<T>(value: T, origin: string): T {
  if (!origin) return value
  if (typeof value === 'string') {
    return (value.startsWith('/storage/') ? origin + value : value) as T
  }
  if (Array.isArray(value)) {
    return value.map(item => withStorageOrigin(item, origin)) as T
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .map(([k, v]) => [k, withStorageOrigin(v, origin)])
    ) as T
  }
  return value
}

interface RenderBlock extends LearnSnapshotBlock {
  // BlockRenderer работает с моделью SettingNode[].
  settings: SettingNode[]
  isTest: boolean
}

// Блоки снапшота по порядку, с путями к файлам на origin бэкенда.
// isTest повторяет логику LearnProcessor: is_proc или наличие test-узла в настройках.
const blocks = computed<RenderBlock[]>(() => {
  const data = snapshot.value
  if (!data) return []
  const origin = storageOrigin.value

  return (data.blocks ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(b => {
      const settings = withStorageOrigin(b.settings as SettingNode | null, origin)
      const node = settings && !Array.isArray(settings) ? settings : null
      const hasTestNode = node?.children?.some(
        c => c.key === 'testLabel' || c.key === 'test'
      ) ?? false

      return {
        ...b,
        // Одиночный корневой узел оборачиваем в массив — модель BlockRenderer.
        settings: Array.isArray(settings) ? settings : (settings ? [settings] : []),
        isTest: b.is_proc || hasTestNode,
      }
    })
})
</script>

<template>
  <header class="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
    <!-- Тип · пользователь · сложность -->
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span
        v-if="lessonTypeTitle"
        class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
        :style="lessonTypeStyle"
      >
        {{ lessonTypeTitle }}
      </span>

      <ConstructorComplexitySelector
        :model-value="snapshot?.complexity ?? null"
        readonly
        compact
        class="text-xs"
      />

      <span v-if="userForLink" class="ml-auto flex items-center text-xs text-slate-500 dark:text-slate-400">
        <CabinetUserInfoLink text="$user" :user="userForLink" />
      </span>
    </div>

    <!-- Название -->
    <h1 class="text-lg font-semibold text-slate-800 dark:text-slate-100">
      {{ snapshot?.title || '—' }}
    </h1>

    <!-- Хлебные крошки по первому taxonomy_ids -->
    <TaxonomyBreadcrumbs :tax-id="taxId" />

    <!-- Описание -->
    <p
      v-if="description"
      class="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
    >
      {{ description }}
    </p>
  </header>

  <!-- Блоки урока из снапшота, по порядку. Режим только просмотра обеспечивает
       provide('lesson-mode', 'learn') на странице. -->
  <div class="mt-4 flex flex-col gap-4">
    <ConstructorBlockRenderer
      v-for="block in blocks"
      :key="block.id"
      :code="block.code"
      :id="block.id"
      :is-test="block.isTest"
      mode="body"
      model-name="lesson_blocks"
      :allow-drag-and-drop="false"
      v-model:settings="block.settings"
    />
  </div>
</template>
