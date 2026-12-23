<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { SandboxPlanDraft, SandboxPlanRules } from '~/types/sandbox'
import type { LearnDomain } from '~/types/domain'

const props = defineProps<{
  domain: LearnDomain | null
  plan: SandboxPlanDraft | null
  remainingLessons: number
  nextColorIndex: number
  disabled?: boolean
}>()

const emit = defineEmits<{
  (e: 'saved', draft: SandboxPlanDraft): void
  (e: 'close'): void
}>()

const title = ref('')
const lessonsText = ref('1')

function setLessonsText(value: unknown): void {
  lessonsText.value = value === null || value === undefined ? '' : String(value)
}
const dateFrom = shallowRef<DateValue | null | undefined>(null)
const rules = ref<SandboxPlanRules>([])
const rulesEditorKey = ref(0)
const rulesEditorRef = ref<{ validate: () => boolean, getRules: () => SandboxPlanRules } | null>(null)
interface PlanFormErrors {
  title?: string
  lessons?: string
  date?: string
}

const errors = reactive<PlanFormErrors>({})

const timezone = computed(() => props.domain?.timezone || 'UTC')

const startHelp = computed(() => {
  if (!props.domain) return ''
  return `Дата и время в часовом поясе домена (${props.domain.timezone}).`
})

function cloneRules(input: SandboxPlanRules): SandboxPlanRules {
  return JSON.parse(JSON.stringify(input)) as SandboxPlanRules
}

function clearErrors(): void {
  errors.title = undefined
  errors.lessons = undefined
  errors.date = undefined
}

function initialize(): void {
  clearErrors()

  if (props.plan) {
    title.value = props.plan.title
    lessonsText.value = String(props.plan.lessonsCount)
    dateFrom.value = sandboxIsoToCalendarDateTime(props.plan.dateFrom, timezone.value)
      ?? createSandboxDefaultStart(timezone.value)
    rules.value = cloneRules(props.plan.rules)
  } else {
    title.value = ''
    lessonsText.value = '1'
    dateFrom.value = createSandboxDefaultStart(timezone.value)
    rules.value = []
  }

  rulesEditorKey.value += 1
}

watch(
  [() => props.plan?.key, () => props.domain?.id],
  () => {
    initialize()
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
    errors.date = 'Укажите дату и время начала размещения'
  } else if (props.domain) {
    const selectedIso = sandboxCalendarDateTimeToIso(dateFrom.value, props.domain.timezone)
    if (!Number.isFinite(Date.parse(selectedIso))) {
      errors.date = 'Некорректная дата и время начала'
    }
  }

  const editor = rulesEditorRef.value
  const rulesValid = editor ? editor.validate() : true

  return rulesValid && !Object.values(errors).some(Boolean)
}

function save(): void {
  if (!props.domain || props.disabled) return
  if (!validateForm()) return

  const dateValue = dateFrom.value
  if (!dateValue) return

  const iso = sandboxCalendarDateTimeToIso(dateValue, props.domain.timezone)
  if (!iso) {
    errors.date = 'Некорректная дата и время начала'
    return
  }

  const lessons = Number(String(lessonsText.value ?? '').trim())
  const rulesValue = rulesEditorRef.value?.getRules() ?? rules.value

  emit('saved', {
    key: props.plan?.key ?? createSandboxPlanKey(),
    title: title.value.trim(),
    lessonsCount: lessons,
    dateFrom: iso,
    rules: rulesValue,
    colorIndex: props.plan?.colorIndex ?? props.nextColorIndex
  })
}
</script>

<template>
  <form
    class="flex h-full min-h-0 flex-col overflow-hidden"
    @submit.prevent="save"
  >
    <div class="flex-auto min-h-0 overflow-y-auto p-4">
      <div
        :inert="props.disabled ? true : undefined"
        :class="props.disabled ? 'opacity-60' : ''"
      >
        <div
          v-if="domain"
          class="space-y-5"
        >
          <UFormField
            label="Название"
            required
            :help="'Подпись для интерфейса, не название реального курса'"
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
            :help="`Длительность плана в часах. Доступно ещё ${remainingLessons} уроков из 500.`"
          >
            <UInput
              :model-value="lessonsText"
              type="number"
              min="1"
              max="200"
              step="1"
              class="w-40"
              @update:model-value="setLessonsText($event)"
            />
            <p
              v-if="errors.lessons"
              class="mt-1 text-xs text-error"
            >
              {{ errors.lessons }}
            </p>
          </UFormField>

          <UFormField
            label="Начало размещения"
            required
            :help="startHelp"
          >
            <DomainsDateTimePickerField
              v-model="dateFrom"
              aria-label="Выбрать дату и время начала размещения"
            />
            <p
              v-if="errors.date"
              class="mt-1 text-xs text-error"
            >
              {{ errors.date }}
            </p>
          </UFormField>

          <div class="border-t border-default pt-4">
            <h3 class="mb-3 text-sm font-semibold text-highlighted">
              Правила размещения
            </h3>

            <DomainsSandboxPlanRulesEditor
              :key="rulesEditorKey"
              ref="rulesEditorRef"
              v-model="rules"
            />
          </div>
        </div>

        <div
          v-else
          class="py-4 text-sm text-muted"
        >
          Домен не выбран
        </div>
      </div>
    </div>

    <div
      v-if="domain"
      class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-default p-4"
    >
      <div class="ms-auto flex items-center gap-2">
        <UButton
          type="button"
          color="neutral"
          variant="ghost"
          label="Отмена"
          @click="emit('close')"
        />
        <UButton
          type="button"
          :icon="plan ? 'i-lucide-save' : 'i-lucide-plus'"
          :label="plan ? 'Сохранить' : 'Добавить'"
          :disabled="!domain || props.disabled"
          @click="save"
        />
      </div>
    </div>
  </form>
</template>
