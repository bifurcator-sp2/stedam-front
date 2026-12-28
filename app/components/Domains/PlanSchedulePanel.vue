<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { CourseListItem } from '~/types/course'
import type { LearnDomain, PlaneSchedule } from '~/types/domain'
import type { SandboxPlanRules } from '~/types/sandbox'
import {
  createSandboxDefaultStart,
  formatSandboxDateTime,
  sandboxCalendarDateTimeToIso,
  sandboxIsoToCalendarDateTime
} from '~/utils/sandbox'

const props = defineProps<{
  domain: LearnDomain
  plan: PlaneSchedule
}>()

const emit = defineEmits<{
  (e: 'updated', plan: PlaneSchedule): void
}>()

const api = useApi()
const toast = useToast()
const { user, hasRole } = useAuth()

const course = ref<CourseListItem | null>(null)
const courseLoading = ref(false)
const courseError = ref<string | null>(null)
let courseSeq = 0

async function loadCourse(): Promise<void> {
  const seq = ++courseSeq
  courseLoading.value = true
  courseError.value = null

  try {
    const response = await api.get<CourseListItem>('/courses/' + props.plan.object_id, { silent: true })
    if (seq !== courseSeq) return
    course.value = response
  } catch (error) {
    if (seq !== courseSeq) return
    course.value = null
    courseError.value = getApiErrorMessage(error, 'Не удалось загрузить курс')
  } finally {
    if (seq === courseSeq) courseLoading.value = false
  }
}

watch(
  () => props.plan.object_id,
  () => {
    void loadCourse()
  },
  { immediate: true }
)

const courseTitle = computed(() => (
  course.value?.title?.trim() || `Курс #${props.plan.object_id}`
))

const canShowStudents = computed(() => (
  props.domain.type === 'group.teacher'
  && hasRole('teacher')
  && user.value?.id != null
  && course.value?.user_id != null
  && course.value.user_id === user.value.id
))

const canEdit = computed(() => {
  const userId = user.value?.id
  if (userId == null) return false

  if (props.domain.type === 'personal') {
    return props.domain.user_id === userId
  }

  if (props.domain.type === 'group.teacher') {
    return hasRole('teacher') && props.domain.user_id === userId
  }

  return false
})

const studentsPath = computed(() => `/domains/${props.domain.id}/${props.plan.id}`)

// ==================== Редактирование расписания ====================

const dateFrom = shallowRef<DateValue | null | undefined>(null)
const rules = ref<SandboxPlanRules>([])
const rulesEditorKey = ref(0)
const rulesEditorRef = ref<{
  validate: () => boolean
  getRules: () => SandboxPlanRules
} | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)

function parsePlanRules(value: PlaneSchedule['rules']): SandboxPlanRules {
  if (Array.isArray(value)) return []
  if (value && typeof value === 'object') {
    return JSON.parse(JSON.stringify(value)) as SandboxPlanRules
  }
  return []
}

function resetForm(): void {
  formError.value = null
  dateFrom.value = sandboxIsoToCalendarDateTime(props.plan.date_from, props.domain.timezone)
    ?? createSandboxDefaultStart(props.domain.timezone)
  rules.value = parsePlanRules(props.plan.rules)
  rulesEditorKey.value += 1
}

watch(
  [() => props.plan.id, () => props.plan.date_from, () => props.plan.rules] as const,
  () => resetForm(),
  { immediate: true, deep: true }
)

async function save(): Promise<void> {
  if (!canEdit.value || saving.value) return

  const editor = rulesEditorRef.value
  if (editor && !editor.validate()) return

  const dateValue = dateFrom.value
  if (!dateValue) {
    formError.value = 'Укажите дату и время начала'
    return
  }

  const nextDateIso = sandboxCalendarDateTimeToIso(dateValue, props.domain.timezone)
  if (!Number.isFinite(Date.parse(nextDateIso))) {
    formError.value = 'Некорректная дата и время начала'
    return
  }

  const nextRules = editor?.getRules() ?? rules.value
  const currentDateMs = Date.parse(props.plan.date_from)
  const nextDateMs = Date.parse(nextDateIso)
  const dateChanged = Number.isFinite(currentDateMs) && Number.isFinite(nextDateMs)
    ? currentDateMs !== nextDateMs
    : nextDateIso !== props.plan.date_from
  const rulesChanged = JSON.stringify(nextRules) !== JSON.stringify(parsePlanRules(props.plan.rules))

  if (!dateChanged && !rulesChanged) return

  saving.value = true
  formError.value = null

  try {
    let updated = props.plan

    if (dateChanged) {
      updated = await api.put<PlaneSchedule>(
        `/plane-schedules/${props.plan.id}/start`,
        { date_from: nextDateIso },
        { silent: true }
      )
    }

    if (rulesChanged) {
      updated = await api.patch<PlaneSchedule>(
        `/plane-schedules/${props.plan.id}/rules`,
        { rules: nextRules },
        { silent: true }
      )
    }

    emit('updated', updated)
    toast.add({
      title: 'Расписание курса сохранено',
      color: 'success'
    })
  } catch (error) {
    formError.value = getApiErrorMessage(error, 'Не удалось сохранить расписание курса')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col overflow-hidden">
    <div class="min-h-0 flex-auto overflow-y-auto p-4">
      <div class="space-y-4">
        <div class="space-y-2">
          <div class="flex flex-wrap items-center gap-2 text-[11px] font-mono text-muted">
            <span>#{{ plan.id }}</span>
            <UBadge
              color="neutral"
              variant="subtle"
              size="sm"
            >
              {{ domain.title }}
            </UBadge>
          </div>

          <h2 class="break-words text-base font-semibold text-highlighted">
            {{ courseTitle }}
          </h2>

          <p
            v-if="courseLoading"
            class="text-xs text-muted"
          >
            Загрузка курса…
          </p>
          <p
            v-else-if="courseError"
            class="text-xs text-error"
          >
            {{ courseError }}
          </p>
        </div>

        <dl class="grid grid-cols-1 gap-2 rounded-lg border border-default bg-elevated/20 p-3 text-xs">
          <div class="flex items-center justify-between gap-3">
            <dt class="inline-flex items-center gap-1.5 text-muted">
              <UIcon
                name="i-lucide-book-open"
                class="size-3.5"
              />
              Уроков
            </dt>
            <dd class="font-medium text-highlighted">
              {{ plan.duration }}
            </dd>
          </div>

          <div class="flex items-center justify-between gap-3">
            <dt class="inline-flex items-center gap-1.5 text-muted">
              <UIcon
                name="i-lucide-calendar"
                class="size-3.5"
              />
              Начало
            </dt>
            <dd class="text-right font-medium text-highlighted">
              {{ formatSandboxDateTime(plan.date_from, domain.timezone) }}
            </dd>
          </div>

          <div class="flex items-center justify-between gap-3">
            <dt class="inline-flex items-center gap-1.5 text-muted">
              <UIcon
                name="i-lucide-calendar-check"
                class="size-3.5"
              />
              Окончание
            </dt>
            <dd class="text-right font-medium text-highlighted">
              {{ formatSandboxDateTime(plan.date_to, domain.timezone) }}
            </dd>
          </div>
        </dl>

        <UButton
          v-if="canShowStudents"
          :to="studentsPath"
          icon="i-lucide-users"
          label="Показать учащихся"
          color="primary"
          variant="solid"
          block
        />

        <div
          v-if="canEdit"
          class="space-y-4 border-t border-default pt-4"
        >
          <h3 class="text-sm font-semibold text-highlighted">
            Редактирование расписания
          </h3>

          <UFormField
            label="Начало размещения"
            required
            :help="`Время указывается в часовом поясе домена (${domain.timezone}). Сдвиг возможен, пока по плану нет начатых уроков.`"
          >
            <DomainsDateTimePickerField
              v-model="dateFrom"
              aria-label="Выбрать дату и время начала размещения"
            />
          </UFormField>

          <p
            v-if="formError"
            class="text-xs text-error"
          >
            {{ formError }}
          </p>

          <div class="border-t border-default pt-4">
            <h4 class="mb-3 text-sm font-semibold text-highlighted">
              Правила размещения
            </h4>

            <DomainsSandboxPlanRulesEditor
              :key="rulesEditorKey"
              ref="rulesEditorRef"
              v-model="rules"
            />
          </div>

          <div class="flex justify-end">
            <UButton
              icon="i-lucide-save"
              label="Сохранить"
              :loading="saving"
              @click="save"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
