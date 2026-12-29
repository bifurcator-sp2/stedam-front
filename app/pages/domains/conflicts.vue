<script setup lang="ts">
import type { MyDomainsResponse, ScheduleConflictDetail } from '~/types/domain'
import {
  conflictEntityLabel,
  conflictIntervalLabel
} from '~/utils/scheduleConflicts'

const title = 'Конфликты в расписании'
const description = 'Stedam - Пересечения в расписании'

definePageMeta({
  layout: 'main',
  title
})

useSeoMeta({
  titleTemplate: '',
  title,
  ogTitle: title,
  description,
  ogDescription: description,
  ogImage: 'https://ui.nuxt.com/assets/templates/nuxt/saas-light.png'
})

const api = useApi()

const loading = ref(true)
const error = ref<string | null>(null)
const conflicts = ref<ScheduleConflictDetail[] | null>(null)
const timeZone = ref('UTC')

async function loadConflicts(): Promise<void> {
  loading.value = true
  error.value = null

  try {
    const response = await api.get<MyDomainsResponse>('/learn-domains/my', {
      refresh: true,
      silent: true
    })
    const personal = response?.personal
    timeZone.value = personal?.timezone || 'UTC'
    conflicts.value = Array.isArray(personal?.conflicts) ? personal.conflicts : null
  } catch (err) {
    error.value = getApiErrorMessage(err, 'Не удалось загрузить конфликты расписания')
  } finally {
    loading.value = false
  }
}

onMounted(loadConflicts)
</script>

<template>
  <div class="min-h-dvh bg-[var(--ui-bg,#ffffff)]">
    <header class="sticky top-0 z-10 border-b border-default bg-[var(--ui-bg,#ffffff)]">
      <div class="mx-auto flex h-14 w-full max-w-4xl items-center px-4 sm:px-6">
        <UButton
          to="/domains"
          icon="i-lucide-arrow-left"
          label="К расписанию"
          color="neutral"
          variant="ghost"
          size="sm"
        />
      </div>
    </header>

    <main class="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
      <div class="mb-5">
        <h1 class="text-xl font-semibold text-highlighted">
          {{ title }}
        </h1>
        <p class="mt-1 text-sm text-muted">
          Сохранённый результат последней проверки пересечений занятий.
        </p>
      </div>

      <div
        v-if="loading"
        class="space-y-3"
      >
        <USkeleton class="h-16 w-full rounded-lg" />
        <USkeleton
          v-for="row in 3"
          :key="row"
          class="h-32 w-full rounded-xl"
        />
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="Не удалось загрузить конфликты"
        :description="error"
      >
        <template #actions>
          <UButton
            color="neutral"
            variant="soft"
            size="xs"
            label="Повторить"
            @click="loadConflicts"
          />
        </template>
      </UAlert>

      <UAlert
        v-else-if="conflicts === null"
        color="neutral"
        variant="subtle"
        icon="i-lucide-search"
        title="Проверка ещё не выполнялась"
        description="Запустите проверку на странице расписания — результат сохранится в личном домене."
      >
        <template #actions>
          <UButton
            to="/domains"
            color="neutral"
            variant="soft"
            size="xs"
            label="Перейти к расписанию"
          />
        </template>
      </UAlert>

      <UAlert
        v-else-if="conflicts.length === 0"
        color="success"
        variant="subtle"
        icon="i-lucide-circle-check"
        title="Пересечений в расписании нет"
      />

      <template v-else>
        <UAlert
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="В расписании есть пересечения"
          :description="`Найдено пересечений: ${conflicts.length}.`"
        />

        <ul class="mt-4 space-y-3">
          <li
            v-for="(conflict, index) in conflicts"
            :key="index"
            class="rounded-xl border border-error/30 bg-[var(--ui-bg,#ffffff)] p-4"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-error">
                <UIcon
                  name="i-lucide-triangle-alert"
                  class="size-4"
                />
                Конфликт {{ index + 1 }}
              </span>
              <span class="text-xs text-muted">
                Общее время: {{ conflictIntervalLabel(conflict.overlap.start, conflict.overlap.end, timeZone) }}
              </span>
            </div>

            <div class="mt-3 space-y-2">
              <div
                v-for="(occurrence, occurrenceIndex) in [conflict.first, conflict.second]"
                :key="occurrenceIndex"
                class="rounded-lg border border-default bg-[var(--ui-bg-elevated,#f9fafb)] p-3"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-xs font-medium text-muted">
                    Занятие {{ occurrenceIndex + 1 }}
                  </span>
                  <span class="text-xs text-muted">
                    {{ conflictIntervalLabel(occurrence.start, occurrence.end, timeZone) }}
                  </span>
                </div>
                <p class="mt-1 text-sm font-medium text-highlighted">
                  {{ conflictEntityLabel(occurrence.course, 'course') }}
                </p>
                <p class="mt-0.5 text-xs text-muted">
                  Урок: {{ conflictEntityLabel(occurrence.lesson, 'lesson') }} · Домен: {{ conflictEntityLabel(occurrence.domain, 'domain') }}
                </p>
              </div>
            </div>
          </li>
        </ul>
      </template>
    </main>
  </div>
</template>
