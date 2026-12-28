<script setup lang="ts">
import type { CourseListItem } from '~/types/course'
import type { PlaneSchedule } from '~/types/domain'

const title = 'Учащиеся курса'
const description = 'Stedam - Учащиеся расписания курса'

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
const route = useRoute()

function parseId(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value || !/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

const domainId = computed(() => parseId(route.params.id))
const planeScheduleId = computed(() => parseId(route.params.plane_schedule_id))

if (domainId.value === null || planeScheduleId.value === null) {
  throw createError({ statusCode: 404, statusMessage: 'Расписание курса не найдено' })
}

const plan = ref<PlaneSchedule | null>(null)
const courseTitle = ref('')
const loading = ref(true)
const error = ref<string | null>(null)

let requestSeq = 0

async function load(): Promise<void> {
  const id = planeScheduleId.value
  if (id === null) return

  const seq = ++requestSeq
  loading.value = true
  error.value = null

  try {
    const response = await api.get<PlaneSchedule>(`/plane-schedules/${id}`, {
      silent: true,
      refresh: true
    })
    if (seq !== requestSeq) return
    plan.value = response
    courseTitle.value = `Курс #${response.object_id}`

    try {
      const course = await api.get<CourseListItem>(`/courses/${response.object_id}`, { silent: true })
      if (seq !== requestSeq) return
      const resolvedTitle = typeof course?.title === 'string' ? course.title.trim() : ''
      if (resolvedTitle) courseTitle.value = resolvedTitle
    } catch {
      // Название курса недоступно — останется подпись с id курса.
    }
  } catch (e) {
    if (seq !== requestSeq) return
    plan.value = null
    error.value = getApiErrorMessage(e, 'Не удалось загрузить расписание курса')
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(
  planeScheduleId,
  () => {
    void load()
  },
  { immediate: true }
)

const backTo = computed(() => {
  const id = plan.value?.learn_domain_id ?? domainId.value
  return id ? `/domains?domain=${id}` : '/domains'
})
</script>

<template>
  <div class="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
    <div>
      <UButton
        icon="i-lucide-arrow-left"
        :to="backTo"
        color="neutral"
        variant="ghost"
        size="sm"
      >
        К расписанию домена
      </UButton>
    </div>

    <div
      v-if="loading"
      class="space-y-3"
    >
      <USkeleton class="h-8 w-64 rounded-md" />
      <USkeleton class="h-40 w-full rounded-lg" />
    </div>

    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      title="Не удалось открыть расписание курса"
      :description="error"
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="soft"
          size="xs"
          label="Повторить"
          @click="load"
        />
      </template>
    </UAlert>

    <template v-else-if="plan">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">
          {{ courseTitle }}
        </h1>
        <p class="text-sm text-muted">
          Учащиеся курса в расписании домена
        </p>
      </div>

      <UCard>
        <EducationCourseAssigmentsSearch
          :plane-schedule-id="planeScheduleId ?? undefined"
        />
      </UCard>
    </template>
  </div>
</template>
