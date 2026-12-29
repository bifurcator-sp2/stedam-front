<!-- app/components/Education/CoursePlanElement.vue -->
<script setup lang="ts">
import type { CoursePlanItem } from '~/types/course'

const props = withDefaults(
  defineProps<{
    plan: CoursePlanItem
    /** Заявка на запись уже отправлена в текущей сессии. */
    requestPending?: boolean
    /** Курс уже добавлен в личное расписание в текущей сессии. */
    scheduled?: boolean
  }>(),
  {
    requestPending: false,
    scheduled: false
  }
)

const emit = defineEmits<{
  (e: 'open' | 'enroll' | 'self-enroll', plan: CoursePlanItem): void
  (e: 'open-taxonomy', id: number): void
}>()

const TITLE_FALLBACK = 'Без названия'
const DESCRIPTION_FALLBACK = 'Без описания'

// Платформенный курс без публичного плана добавляется в личное расписание
// самостоятельной записью (POST /plane-schedules/self-enroll). Экземпляр
// плана (plane_schedule_id задан) по-прежнему требует заявки преподавателю.
const isSelfEnroll = computed(() =>
  props.plan.platform === true && props.plan.plane_schedule_id == null
)

// Курс добавлен в личное расписание (или запись уже есть): карточку можно
// открыть. Для остальных GET /api/courses/{id} недоступен.
const isScheduled = computed(() =>
  props.plan.is_enrolled || (isSelfEnroll.value && props.scheduled)
)
const canOpen = computed(() => isScheduled.value)

// Заявка уже отправлена и ещё не закрыта: серверный признак + локальное
// состояние после успешной отправки в текущей сессии.
const requestSent = computed(() => Boolean(props.requestPending || props.plan.has_pending_request))

const cardAccentClass = computed(() => {
  if (props.plan.is_enrolled) return 'border-l-emerald-500'
  if (props.plan.was_enrolled) return 'border-l-amber-400'
  return 'border-l-sky-400'
})

const statusBadge = computed<{ label: string, icon: string, class: string } | null>(() => {
  if (props.plan.is_enrolled) {
    return {
      label: 'Вы записаны',
      icon: 'i-lucide-check-circle',
      class: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
    }
  }
  if (isSelfEnroll.value && props.scheduled) {
    return {
      label: 'В расписании',
      icon: 'i-lucide-calendar-check',
      class: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
    }
  }
  if (requestSent.value) {
    return {
      label: 'Заявка на рассмотрении',
      icon: 'i-lucide-clock',
      class: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
    }
  }
  if (props.plan.was_enrolled) {
    return {
      label: 'Ранее записались',
      icon: 'i-lucide-history',
      class: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
    }
  }
  return null
})

function displayTitle(plan: CoursePlanItem): string {
  const t = (plan.title ?? '').trim()
  return t || TITLE_FALLBACK
}

function displayDescription(plan: CoursePlanItem): string {
  const d = (plan.description ?? '').trim()
  return d || DESCRIPTION_FALLBACK
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'

  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function formatWeight(weight: number | null): string {
  if (weight == null || !Number.isFinite(weight)) return '—'
  return weight.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
}

function onCardClick(): void {
  if (!canOpen.value) return
  emit('open', props.plan)
}

function onCrumbClick(id: number, ev: MouseEvent): void {
  ev.stopPropagation()
  emit('open-taxonomy', id)
}

function onEnrollClick(ev: MouseEvent): void {
  ev.stopPropagation()
  emit('enroll', props.plan)
}

function onSelfEnrollClick(ev: MouseEvent): void {
  ev.stopPropagation()
  emit('self-enroll', props.plan)
}

function onCardKeydown(ev: KeyboardEvent): void {
  if (!canOpen.value) return
  if (ev.key === 'Enter' || ev.key === ' ') {
    ev.preventDefault()
    onCardClick()
  }
}
</script>

<template>
  <div
    :role="canOpen ? 'button' : undefined"
    :tabindex="canOpen ? 0 : undefined"
    class="group w-full text-left rounded-lg border border-[var(--ui-border,#e5e7eb)] bg-[var(--ui-bg,#ffffff)] transition-colors overflow-hidden border-l-4"
    :class="[
      cardAccentClass,
      canOpen
        ? 'cursor-pointer select-none hover:border-[var(--ui-primary,#3b82f6)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-primary,#3b82f6)]'
        : 'cursor-default'
    ]"
    :aria-label="`Курс: ${displayTitle(plan)}`"
    @click="onCardClick"
    @keydown="onCardKeydown"
  >
    <div class="p-3.5">
      <!-- Верхняя строка: id курса, уроки, вес, статус, дата начала -->
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5 text-[11px] font-mono text-[var(--ui-text-muted,#9ca3af)]">
        <span>#{{ plan.course_id }}</span>
        <span class="text-[var(--ui-border,#e5e7eb)]">·</span>
        <span class="inline-flex items-center gap-1">
          <UIcon
            name="i-lucide-book-open"
            class="w-3 h-3"
          />
          {{ plan.lessons_count ?? 0 }}
        </span>

        <span
          v-if="plan.platform"
          class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium font-sans bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
          title="Платформенный курс"
        >
          <UIcon name="i-lucide-globe" class="w-3 h-3" />
          Платформенный
        </span>

        <span
          v-if="plan.weight != null"
          class="inline-flex items-center gap-1 font-sans"
          title="Вес раздела таксономии"
        >
          <span class="text-[var(--ui-border,#e5e7eb)]">·</span>
          <UIcon
            name="i-lucide-scale"
            class="w-3 h-3"
          />
          {{ formatWeight(plan.weight) }}
        </span>

        <span
          v-if="statusBadge"
          class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium font-sans"
          :class="statusBadge.class"
        >
          <UIcon
            :name="statusBadge.icon"
            class="w-3 h-3"
          />
          {{ statusBadge.label }}
        </span>

        <span
          v-if="plan.date_from"
          class="ml-auto inline-flex items-center gap-1 font-sans"
          title="Дата начала плана"
        >
          <UIcon
            name="i-lucide-calendar"
            class="w-3 h-3"
          />
          {{ formatDateTime(plan.date_from) }}
        </span>
      </div>

      <!-- Хлебные крошки раздела курса (приходят в ответе API) -->
      <nav
        v-if="plan.breadcrumbs.length"
        class="mb-2"
        aria-label="Хлебные крошки"
      >
        <ol class="flex flex-wrap items-center gap-x-0.5 gap-y-0 text-[11px] leading-tight text-[var(--ui-text-muted,#9ca3af)]">
          <li
            v-for="(crumb, i) in plan.breadcrumbs"
            :key="crumb.id"
            class="inline-flex items-center gap-0.5 min-w-0"
          >
            <button
              type="button"
              class="truncate max-w-[14rem] rounded px-0.5 -mx-0.5 hover:text-[var(--ui-primary,#3b82f6)] hover:underline focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ui-primary,#3b82f6)]"
              :class="i === plan.breadcrumbs.length - 1
                ? 'font-medium text-[var(--ui-text,#111827)]'
                : ''"
              :title="crumb.title"
              @click="onCrumbClick(crumb.id, $event)"
              @dblclick.stop
            >
              {{ crumb.title }}
            </button>

            <UIcon
              v-if="i < plan.breadcrumbs.length - 1"
              name="i-lucide-chevron-right"
              class="w-3 h-3 shrink-0 opacity-50"
              aria-hidden="true"
            />
          </li>
        </ol>
      </nav>

      <!-- Название -->
      <div
        class="text-sm font-medium mb-1"
        :class="plan.title?.trim()
          ? 'text-[var(--ui-text,#111827)]'
          : 'text-[var(--ui-text-muted,#9ca3af)] italic'"
      >
        {{ displayTitle(plan) }}
      </div>

      <!-- Описание -->
      <div
        class="text-xs leading-normal line-clamp-2"
        :class="plan.description?.trim()
          ? 'text-[var(--ui-text-muted,#64748b)]'
          : 'text-[var(--ui-text-muted,#9ca3af)] italic'"
      >
        {{ displayDescription(plan) }}
      </div>

      <!-- Преподаватель и запись -->
      <div class="mt-3 flex items-center gap-2">
        <div
          v-if="plan.teacher"
          class="min-w-0 flex items-center gap-1.5 text-[11px] text-[var(--ui-text-muted,#64748b)]"
        >
          <UIcon
            name="i-lucide-user-round"
            class="w-3.5 h-3.5 shrink-0"
          />
          <span class="truncate font-medium text-[var(--ui-text,#334155)]">
            {{ plan.teacher.full_name || `Преподаватель #${plan.teacher.id}` }}
          </span>
          <span
            v-if="plan.teacher.city"
            class="truncate opacity-70"
          >
            · {{ plan.teacher.city }}
          </span>
        </div>

        <UButton
          v-if="isSelfEnroll && !isScheduled"
          class="ml-auto"
          size="xs"
          color="primary"
          variant="solid"
          icon="i-lucide-calendar-plus"
          label="Добавить в расписание"
          @click.stop="onSelfEnrollClick"
        />
        <UButton
          v-else-if="!isScheduled && !requestSent"
          class="ml-auto"
          size="xs"
          color="primary"
          variant="solid"
          icon="i-lucide-user-plus"
          label="Записаться"
          @click.stop="onEnrollClick"
        />
      </div>
    </div>
  </div>
</template>
