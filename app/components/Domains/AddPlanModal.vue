<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import type { CourseListItem, CoursesPage } from '~/types/course'
import type { LearnDomain } from '~/types/domain'
import { CalendarDateTime, Time, ZonedDateTime, toCalendarDate, toCalendarDateTime } from '@internationalized/date'

const props = defineProps<{
  domain: LearnDomain | null
}>()

const emit = defineEmits<{
  (e: 'created'): void
}>()

const open = defineModel<boolean>('open', { required: true })

const api = useApi()
const toast = useToast()
const { locale } = useI18n()

const search = ref('')
const courses = ref<CourseListItem[]>([])
const coursesLoading = ref(false)
const coursesError = ref<string | null>(null)
const selectedCourse = ref<CourseListItem | null>(null)
const dateFrom = shallowRef<DateValue | null | undefined>(null)
const pickerOpen = ref(false)
const pickerDate = shallowRef<DateValue | undefined>(undefined)
const pickerTime = shallowRef<Time | CalendarDateTime | ZonedDateTime | null | undefined>(undefined)
const submitting = ref(false)
const formError = ref<string | null>(null)

let searchTimer: ReturnType<typeof setTimeout> | null = null
let requestSeq = 0

function domainTimezone(): string {
  return props.domain?.timezone
    || Intl.DateTimeFormat().resolvedOptions().timeZone
    || 'UTC'
}

function defaultDateFrom(): CalendarDateTime {
  return createSandboxDefaultStart(domainTimezone())
}

function syncPickerFromValue(): void {
  const current = dateFrom.value instanceof CalendarDateTime
    ? dateFrom.value
    : dateFrom.value
      ? toCalendarDateTime(dateFrom.value)
      : defaultDateFrom()

  pickerDate.value = toCalendarDate(current)
  pickerTime.value = new Time(current.hour, current.minute)
}

function updateDateFromFromPicker(): void {
  if (!pickerOpen.value) return

  const date = pickerDate.value
  const time = pickerTime.value
  if (!date || !time) return

  dateFrom.value = new CalendarDateTime(
    date.year,
    date.month,
    date.day,
    time.hour,
    time.minute
  )
}

watch(pickerOpen, (isOpen) => {
  if (isOpen) syncPickerFromValue()
})

watch([pickerDate, pickerTime], updateDateFromFromPicker)

/** Клик по полю открывает календарь; кнопка-календарь внутри работает как триггер поповера. */
function handleFieldClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  if (!target) return
  if (target.closest('button')) return
  pickerOpen.value = true
}

const startHelp = computed(() => {
  const domain = props.domain
  if (!domain) return ''
  const action = domain.type === 'personal'
    ? 'Курс будет добавлен в личный домен, вы автоматически запишетесь на него.'
    : 'Курс будет добавлен в домен учителя. Учеников можно записать отдельно.'
  return `Время указывается в часовом поясе домена (${domain.timezone}). Начало не может быть в прошлом. ${action}`
})

async function loadCourses(): Promise<void> {
  const seq = ++requestSeq
  coursesLoading.value = true
  coursesError.value = null

  try {
    const res = await api.get<CoursesPage>('courses', {
      params: {
        search: search.value.trim() || undefined,
        page: 1,
        per_page: 20
      },
      silent: true
    })

    if (seq !== requestSeq) return

    // В план можно добавить только опубликованный курс (docs/scheduler-api-spec.md §2.2).
    courses.value = (res.data ?? []).filter(course => course.published)
  } catch (error: unknown) {
    if (seq !== requestSeq) return
    courses.value = []
    coursesError.value = getApiErrorMessage(error, 'Не удалось загрузить список курсов')
  } finally {
    if (seq === requestSeq) coursesLoading.value = false
  }
}

function resetForm(): void {
  if (searchTimer) {
    clearTimeout(searchTimer)
    searchTimer = null
  }
  search.value = ''
  courses.value = []
  coursesError.value = null
  selectedCourse.value = null
  pickerOpen.value = false
  dateFrom.value = defaultDateFrom()
  formError.value = null
}

watch(search, () => {
  if (!open.value) return
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    searchTimer = null
    void loadCourses()
  }, 300)
})

watch(open, (isOpen) => {
  if (isOpen) {
    resetForm()
    void loadCourses()
  } else {
    pickerOpen.value = false
    if (searchTimer) {
      clearTimeout(searchTimer)
      searchTimer = null
    }
  }
}, { immediate: true })

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

function selectCourse(course: CourseListItem): void {
  selectedCourse.value = course
  formError.value = null
}

async function submit(): Promise<void> {
  if (!props.domain) return
  if (!selectedCourse.value) {
    formError.value = 'Выберите курс'
    return
  }
  if (!dateFrom.value) {
    formError.value = 'Укажите дату и время начала'
    return
  }

  const timezone = domainTimezone()
  const start = dateFrom.value instanceof ZonedDateTime
    ? dateFrom.value.toDate()
    : dateFrom.value.toDate(timezone)
  if (Number.isNaN(start.getTime())) {
    formError.value = 'Некорректная дата начала'
    return
  }
  if (start.getTime() < Date.now()) {
    formError.value = 'Нельзя указать начало в прошлом'
    return
  }

  formError.value = null
  submitting.value = true

  try {
    await api.post('/plane-schedules', {
      learn_domain_id: props.domain.id,
      object: 'course',
      object_id: selectedCourse.value.id,
      date_from: start.toISOString(),
      rules: [],
      teacher_id: props.domain.type === 'personal' ? null : (props.domain.user_id ?? null)
    })

    toast.add({ title: 'Курс добавлен в домен', color: 'success' })
    emit('created')
    open.value = false
  } catch (error: unknown) {
    formError.value = getApiErrorMessage(error, 'Не удалось добавить курс в домен')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Добавить курс"
    :description="domain?.title ?? undefined"
    :ui="{ content: 'max-w-2xl' }"
  >
    <template #body>
      <form
        v-if="domain"
        class="space-y-4"
        @submit.prevent="submit"
      >
        <UFormField
          label="Курс"
          required
        >
          <UInput
            v-model="search"
            leading-icon="i-lucide-search"
            placeholder="Поиск по названию или описанию"
            class="w-full"
          />

          <div class="mt-2 max-h-64 divide-y divide-default overflow-y-auto rounded-lg border border-default">
            <div
              v-if="coursesLoading"
              class="p-4 text-sm text-muted"
            >
              Загрузка курсов…
            </div>
            <div
              v-else-if="coursesError"
              class="p-4 text-sm text-error"
            >
              {{ coursesError }}
            </div>
            <div
              v-else-if="courses.length === 0"
              class="p-4 text-sm text-muted"
            >
              Курсы не найдены
            </div>
            <template v-else>
              <button
                v-for="course in courses"
                :key="course.id"
                type="button"
                class="flex w-full cursor-pointer flex-col gap-0.5 px-3 py-2.5 text-left transition-colors hover:bg-elevated"
                :class="selectedCourse?.id === course.id ? 'bg-primary/10' : ''"
                @click="selectCourse(course)"
              >
                <span class="flex w-full items-center justify-between gap-2">
                  <span class="truncate text-sm font-medium text-highlighted">
                    {{ course.title || 'Без названия' }}
                  </span>
                  <UIcon
                    v-if="selectedCourse?.id === course.id"
                    name="i-lucide-check"
                    class="size-4 shrink-0 text-primary"
                  />
                </span>
                <span class="flex items-center gap-1.5 text-xs text-muted">
                  <span>#{{ course.id }}</span>
                  <span>·</span>
                  <span>{{ course.lessons_count ?? 0 }} уроков</span>
                </span>
              </button>
            </template>
          </div>
        </UFormField>

        <UFormField
          label="Дата и время начала"
          required
          :help="startHelp"
        >
          <div
            role="button"
            tabindex="0"
            class="w-full cursor-pointer"
            aria-label="Выбрать дату и время начала"
            :aria-expanded="pickerOpen"
            @click="handleFieldClick"
            @keydown.enter.prevent="pickerOpen = true"
            @keydown.space.prevent="pickerOpen = true"
          >
            <UInputDate
              v-model="dateFrom"
              granularity="minute"
              :locale="locale"
              :hour-cycle="24"
              leading-icon="i-lucide-calendar-clock"
              readonly
              class="w-full"
            >
              <template #trailing>
                <UPopover
                  v-model:open="pickerOpen"
                  :ui="{ content: 'z-[60]' }"
                >
                  <UButton
                    icon="i-lucide-calendar"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    square
                    class="px-0"
                    aria-label="Открыть календарь"
                  />
                  <template #content>
                    <div class="space-y-3 p-3">
                      <UCalendar
                        v-model="pickerDate"
                        :locale="locale"
                        class="p-2"
                      />
                      <UFormField label="Время">
                        <UInputTime
                          v-model="pickerTime"
                          :hour-cycle="24"
                          :locale="locale"
                          class="w-full"
                        />
                      </UFormField>
                      <div class="flex justify-end">
                        <UButton
                          size="sm"
                          label="Готово"
                          @click="pickerOpen = false"
                        />
                      </div>
                    </div>
                  </template>
                </UPopover>
              </template>
            </UInputDate>
          </div>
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
          label="Добавить курс"
          :loading="submitting"
          :disabled="!selectedCourse || !dateFrom || submitting"
          @click="submit"
        />
      </div>
    </template>
  </UModal>
</template>
