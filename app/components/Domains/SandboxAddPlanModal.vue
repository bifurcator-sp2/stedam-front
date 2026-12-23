<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { LearnDomain } from '~/types/domain'
import type { SandboxPlanDraft } from '~/types/sandbox'

const props = defineProps<{
  domain: LearnDomain | null
  remainingLessons: number
  nextColorIndex: number
}>()

const emit = defineEmits<{
  (e: 'saved', draft: SandboxPlanDraft): void
}>()

const open = defineModel<boolean>('open', { required: true })

const title = ref('')
const lessonsText = ref('1')
const dateFrom = shallowRef<DateValue | null | undefined>(null)
const errors = reactive<{ title?: string, lessons?: string, date?: string, form?: string }>({})

const timezone = computed(() => props.domain?.timezone || 'UTC')

function setLessonsText(value: unknown): void {
  lessonsText.value = value === null || value === undefined ? '' : String(value)
}

function clearErrors(): void {
  errors.title = undefined
  errors.lessons = undefined
  errors.date = undefined
  errors.form = undefined
}

function resetForm(): void {
  clearErrors()
  title.value = ''
  lessonsText.value = '1'
  dateFrom.value = createSandboxDefaultStart(timezone.value)
}

watch(
  [open, () => props.domain?.id],
  ([isOpen]) => {
    if (isOpen) resetForm()
  },
  { immediate: true }
)

function validateForm(): boolean {
  clearErrors()

  const trimmedTitle = title.value.trim()
  if (!trimmedTitle) {
    errors.title = 'Укажите название виртуального курса'
  } else if (trimmedTitle.length > 120) {
    errors.title = 'Название не должно превышать 120 символов'
  }

  const lessonsTrimmed = String(lessonsText.value ?? '').trim()
  const lessons = /^\d+$/.test(lessonsTrimmed) ? Number(lessonsTrimmed) : Number.NaN
  if (!Number.isInteger(lessons) || lessons < 1 || lessons > 200) {
    errors.lessons = 'Укажите целое число уроков от 1 до 200'
  } else if (lessons > props.remainingLessons) {
    errors.lessons = `Превышен лимит: доступно ещё ${props.remainingLessons} уроков`
  }

  if (!dateFrom.value) {
    errors.date = 'Укажите дату постановки'
  } else if (props.domain) {
    const iso = sandboxCalendarDateTimeToIso(dateFrom.value, props.domain.timezone)
    if (!Number.isFinite(Date.parse(iso))) {
      errors.date = 'Некорректная дата постановки'
    }
  }

  return !Object.values(errors).some(Boolean)
}

function save(): void {
  if (!props.domain) return
  if (!validateForm()) {
    errors.form = 'Проверьте правильность заполнения полей'
    return
  }

  const dateValue = dateFrom.value
  if (!dateValue) return

  const iso = sandboxCalendarDateTimeToIso(dateValue, props.domain.timezone)
  if (!iso) {
    errors.date = 'Некорректная дата постановки'
    return
  }

  emit('saved', {
    key: createSandboxPlanKey(),
    title: title.value.trim(),
    lessonsCount: Number(String(lessonsText.value ?? '').trim()),
    dateFrom: iso,
    rules: [],
    colorIndex: props.nextColorIndex
  })

  open.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Добавить виртуальный курс"
    :description="domain?.title ?? undefined"
    :ui="{ content: 'max-w-lg' }"
  >
    <template #body>
      <form
        v-if="domain"
        class="space-y-4"
        @submit.prevent="save"
      >
        <UFormField
          label="Название"
          required
          help="Подпись для интерфейса, не название реального курса"
        >
          <UInput
            v-model="title"
            maxlength="120"
            placeholder="Например, Курс A"
            class="w-full"
          />
          <p
            v-if="errors.title"
            class="mt-1 text-xs text-error"
          >
            {{ errors.title }}
          </p>
        </UFormField>

        <UFormField
          label="Количество уроков"
          required
          :help="`Целое число от 1 до 200. Доступно ещё ${remainingLessons} уроков из 500.`"
        >
          <UInput
            :model-value="lessonsText"
            type="number"
            min="1"
            max="200"
            step="1"
            class="w-full"
            @update:model-value="setLessonsText"
          />
          <p
            v-if="errors.lessons"
            class="mt-1 text-xs text-error"
          >
            {{ errors.lessons }}
          </p>
        </UFormField>

        <UFormField
          label="Дата постановки"
          required
          :help="`Дата и время в часовом поясе домена (${timezone}).`"
        >
          <DomainsDateTimePickerField
            v-model="dateFrom"
            aria-label="Выбрать дату постановки"
          />
          <p
            v-if="errors.date"
            class="mt-1 text-xs text-error"
          >
            {{ errors.date }}
          </p>
        </UFormField>

        <UAlert
          v-if="errors.form"
          color="error"
          variant="subtle"
          :title="errors.form"
        />
      </form>

      <div
        v-else
        class="py-4 text-sm text-muted"
      >
        Домен не выбран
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
          icon="i-lucide-plus"
          label="Добавить"
          :disabled="!domain"
          @click="save"
        />
      </div>
    </template>
  </UModal>
</template>
