<!-- app/components/Education/CourseSelfEnrollModal.vue -->
<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { CoursePlanItem } from '~/types/course'
import type { LearnDomain } from '~/types/domain'

const props = defineProps<{
  plan: CoursePlanItem | null
}>()

const emit = defineEmits<{
  (e: 'created', plan: CoursePlanItem): void
}>()

const open = defineModel<boolean>('open', { required: true })

const api = useApi()
const toast = useToast()

const timezone = ref(browserTimezone())
const dateFrom = shallowRef<DateValue | null | undefined>(null)
const submitting = ref(false)
const formError = ref<string | null>(null)
let loadSeq = 0
let dateTouched = false

function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

function setDefaultDate(): void {
  dateFrom.value = createSandboxDefaultStart(timezone.value)
}

function onDateChange(value: DateValue | null | undefined): void {
  dateFrom.value = value
  dateTouched = true
}

async function loadPersonalTimezone(seq: number): Promise<void> {
  try {
    const domain = await api.get<LearnDomain>('/learn-domains/personal', { silent: true })
    if (seq !== loadSeq || !domain?.timezone) return

    timezone.value = domain.timezone
    if (!dateTouched) setDefaultDate()
  } catch {
    // Личный домен недоступен — работаем в часовом поясе браузера.
  }
}

watch(open, (isOpen) => {
  if (!isOpen) {
    loadSeq += 1
    return
  }

  const seq = ++loadSeq
  dateTouched = false
  formError.value = null
  timezone.value = browserTimezone()
  setDefaultDate()
  void loadPersonalTimezone(seq)
}, { immediate: true })

function validate(): string | null {
  if (!props.plan) return 'Курс не выбран'

  const date = dateFrom.value
  if (!date) return 'Укажите дату и время начала'

  const localDay = date.toString().slice(0, 10)
  if (localDay < todayInTimeZone(timezone.value)) {
    return 'Начало не может быть раньше сегодняшнего дня'
  }

  const iso = sandboxCalendarDateTimeToIso(date, timezone.value)
  if (!Number.isFinite(Date.parse(iso))) return 'Некорректная дата начала'

  return null
}

async function submit(): Promise<void> {
  const plan = props.plan
  if (!plan || submitting.value) return

  const validationError = validate()
  if (validationError) {
    formError.value = validationError
    return
  }

  const date = dateFrom.value
  if (!date) return

  formError.value = null
  submitting.value = true

  try {
    await api.post(
      '/plane-schedules/self-enroll',
      {
        course_id: plan.course_id,
        date_from: sandboxCalendarDateTimeToIso(date, timezone.value),
        rules: []
      },
      { silent: true }
    )

    toast.add({
      title: 'Курс добавлен в расписание',
      description: plan.title || 'Курс',
      color: 'success',
      icon: 'i-lucide-calendar-plus'
    })
    emit('created', plan)
    open.value = false
  } catch (error: unknown) {
    formError.value = getApiErrorMessage(error, 'Не удалось добавить курс в расписание')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Добавить в расписание"
    :description="plan
      ? `${plan.title || 'Курс'}${plan.teacher?.full_name ? ` · ${plan.teacher.full_name}` : ''}`
      : undefined"
    :ui="{ content: 'max-w-lg' }"
  >
    <template #body>
      <form
        v-if="plan"
        class="space-y-4"
        @submit.prevent="submit"
      >
        <p class="text-sm leading-relaxed text-muted">
          Курс будет добавлен в личный домен и появится в вашем расписании.
        </p>

        <UFormField
          label="Дата и время начала"
          required
          :help="`Время в часовом поясе личного домена (${timezone}). Начало не может быть раньше сегодняшнего дня.`"
        >
          <DomainsDateTimePickerField
            :model-value="dateFrom"
            aria-label="Выбрать дату и время начала"
            @update:model-value="onDateChange"
          />
        </UFormField>

        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          :title="formError"
        />
      </form>

      <div
        v-else
        class="py-4 text-sm text-muted"
      >
        Курс не выбран
      </div>
    </template>

    <template #footer="{ close }">
      <div class="flex w-full items-center justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          label="Отмена"
          @click="close"
        />
        <UButton
          icon="i-lucide-calendar-plus"
          label="Добавить в расписание"
          :loading="submitting"
          :disabled="!plan || !dateFrom || submitting"
          @click="submit"
        />
      </div>
    </template>
  </UModal>
</template>
