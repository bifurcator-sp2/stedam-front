<script setup lang="ts">
import type { ButtonProps } from '@nuxt/ui'

/**
 * Стартовый гайд для нового пользователя.
 *
 * После регистрации и выбора роли пользователь попадает на главную страницу,
 * где раньше было пусто. Здесь коротко объясняем два возможных маршрута:
 * самостоятельное обучение и работу преподавателя.
 */

type GuideMode = 'student' | 'teacher'

interface GuideLink {
  label: string
  to: string
  icon?: string
  color?: ButtonProps['color']
  variant?: ButtonProps['variant']
}

interface GuideStep {
  title: string
  text: string
  links?: GuideLink[]
}

const { getActiveRole } = useActiveRole()

const title = 'С чего начать'
const description = 'Короткий гайд по началу работы в Stedam'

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

const tabs = [
  {
    label: 'Учусь самостоятельно',
    value: 'student',
    icon: 'i-lucide-graduation-cap'
  },
  {
    label: 'Я преподаватель',
    value: 'teacher',
    icon: 'i-lucide-presentation'
  }
]

// По умолчанию показываем ученический маршрут. На клиенте уточняем его
// по активной роли, чтобы преподаватель сразу увидел свой раздел.
const mode = ref<GuideMode>('student')

onMounted(() => {
  if (getActiveRole() === 'teacher') {
    mode.value = 'teacher'
  }
})

const studentSteps: GuideStep[] = [
  {
    title: 'Выберите курс или отдельный урок',
    text: 'В «Курсах» собраны доступные программы. Курс можно добавить в своё расписание или отправить заявку преподавателю. Если хотите начать сразу с практики, откройте «Работы» — там видны уроки, доступные именно вам.',
    links: [
      { label: 'Открыть курсы', to: '/courses', icon: 'i-lucide-library', color: 'primary', variant: 'solid' },
      { label: 'Открыть работы', to: '/learn/select-lesson', icon: 'i-lucide-notebook-pen' }
    ]
  },
  {
    title: 'Найдите преподавателя, если нужна проверка',
    text: 'Учиться можно полностью самостоятельно. Если хотите получать задания и обратную связь, откройте «Профиль → Заявки → Создать запрос → Записаться к преподавателю». После подтверждения преподаватель сможет назначать вам курсы.',
    links: [
      { label: 'Перейти к заявкам', to: '/profile/my-queries', icon: 'i-lucide-send' }
    ]
  },
  {
    title: 'Пройдите урок',
    text: 'Внутри урока есть текст, изображения и задания. Ответы пишутся прямо на доске: можно писать, рисовать и стирать. Во время работы ответы сохраняются, а когда урок будет готов, нажмите «Отправить на проверку».',
    links: [
      { label: 'Выбрать урок', to: '/learn/select-lesson?filter=unassigned', icon: 'i-lucide-play' }
    ]
  },
  {
    title: 'Смотрите результат и расписание',
    text: 'Проверенные работы и оценки находятся в «Работах» в фильтре «Мои оценки». Какие курсы и занятия у вас запланированы, показывает «Учебная нагрузка».',
    links: [
      { label: 'Мои оценки', to: '/learn/select-lesson?filter=grades', icon: 'i-lucide-star' },
      { label: 'Учебная нагрузка', to: '/domains', icon: 'i-lucide-calendar-days' }
    ]
  }
]

const teacherSteps: GuideStep[] = [
  {
    title: 'Создайте первый урок',
    text: 'Откройте «Уроки» и нажмите «Создать урок». Наполните его блоками: текстом, изображениями, видео и заданиями. Когда урок готов, переключите его в статус «Опубликован» — только такой урок можно добавить в курс.',
    links: [
      { label: 'Открыть уроки', to: '/teacher-lessons', icon: 'i-lucide-presentation', color: 'primary', variant: 'solid' }
    ]
  },
  {
    title: 'Подготовьте задания',
    text: 'В разделе «Задания» создаются упражнения и проверочные работы. Готовое задание добавляется в урок как блок. Проверить его потом можно в работах учеников.',
    links: [
      { label: 'Открыть задания', to: '/teacher-tests', icon: 'i-lucide-clipboard-check' }
    ]
  },
  {
    title: 'Соберите и опубликуйте курс',
    text: 'В «Курсах» нажмите «Создать курс». В конструкторе добавьте темы, расставьте опубликованные уроки в нужном порядке и переключите курс в статус «Опубликован».',
    links: [
      { label: 'Открыть курсы', to: '/teacher-courses', icon: 'i-lucide-library', color: 'primary', variant: 'solid' }
    ]
  },
  {
    title: 'Пригласите учеников',
    text: 'Ученика можно пригласить через «Профиль → Заявки → Пригласить ученика». Чтобы ученики находили курс сами, добавьте его в расписание в «Учебной нагрузке» в домене «Учитель». Когда ученик появился в списке, в карточке курса нажмите «Назначить курс ученикам».',
    links: [
      { label: 'Пригласить ученика', to: '/profile/my-queries', icon: 'i-lucide-user-plus' },
      { label: 'Учебная нагрузка', to: '/domains', icon: 'i-lucide-calendar-days' }
    ]
  },
  {
    title: 'Проверяйте работы',
    text: 'Присланные учениками работы находятся в разделе «Работы». Там можно посмотреть ответы, выставить оценку и оставить комментарий. Результат сразу появится у ученика.',
    links: [
      { label: 'Проверить работы', to: '/grade', icon: 'i-lucide-file-check-2', color: 'primary', variant: 'solid' }
    ]
  }
]

const activeSteps = computed<GuideStep[]>(() =>
  mode.value === 'teacher' ? teacherSteps : studentSteps
)

const activeLead = computed(() => mode.value === 'teacher'
  ? 'Короткий маршрут: уроки → курс → ученики → проверка работ. Начните с первого шага — остальное можно добавлять по мере необходимости.'
  : 'Короткий маршрут: выбрать курс или урок → пройти его → посмотреть результат. Начните с первого шага — остальное можно подключить позже.'
)
</script>

<template>
  <div class="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6">
    <!-- Лента занятий: дата, приветствие и занятия «Сейчас / Предстоящие / Пропущенные» -->
    <EducationToday />

    <!-- Заголовок -->
    <header class="rounded-2xl border border-default bg-elevated/30 p-6 sm:p-8">
      <div class="flex items-start gap-4">
        <div class="hidden size-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
          <UIcon
            name="i-lucide-compass"
            class="size-6"
          />
        </div>
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wide text-primary">
            Добро пожаловать в Stedam
          </p>
          <h1 class="mt-1 text-2xl font-bold text-highlighted sm:text-3xl">
            С чего начать
          </h1>
          <p class="mt-2 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">
            Здесь всё, что нужно сделать в первые минуты. Выберите свой вариант —
            и следуйте шагам. Этот гайд всегда доступен на главной странице.
          </p>
        </div>
      </div>
    </header>

    <!-- Выбор маршрута -->
    <UTabs
      v-model="mode"
      :items="tabs"
      :content="false"
      color="neutral"
      size="sm"
      class="w-full"
      :ui="{ list: 'w-full sm:w-fit', trigger: 'flex-1 sm:flex-none', label: 'whitespace-normal text-center' }"
    />

    <p class="text-sm leading-relaxed text-muted sm:text-base">
      {{ activeLead }}
    </p>

    <!-- Шаги -->
    <ol class="flex flex-col gap-3">
      <li
        v-for="(step, index) in activeSteps"
        :key="step.title"
        class="rounded-xl border border-default bg-default p-4 transition-colors sm:p-5"
      >
        <div class="flex gap-3 sm:gap-4">
          <span
            class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
            aria-hidden="true"
          >
            {{ index + 1 }}
          </span>

          <div class="min-w-0 flex-1">
            <h2 class="text-base font-semibold text-highlighted sm:text-lg">
              {{ step.title }}
            </h2>
            <p class="mt-1.5 text-sm leading-relaxed text-muted sm:text-[15px]">
              {{ step.text }}
            </p>

            <div
              v-if="step.links?.length"
              class="mt-3 flex flex-wrap gap-2"
            >
              <UButton
                v-for="link in step.links"
                :key="link.to"
                :to="link.to"
                :icon="link.icon"
                :color="link.color ?? 'neutral'"
                :variant="link.variant ?? 'soft'"
                size="sm"
              >
                {{ link.label }}
              </UButton>
            </div>
          </div>
        </div>
      </li>
    </ol>

    <!-- Подсказка в конце -->
    <div class="rounded-xl border border-default bg-elevated/30 p-4 text-sm leading-relaxed text-muted">
      <p>
        <span class="font-semibold text-highlighted">Полезно знать.</span>
        Если у вас несколько ролей, переключить активную роль можно в
        <NuxtLink
          to="/profile"
          class="font-medium text-primary hover:underline"
        >
          Профиле
        </NuxtLink>.
        Там же находятся заявки и уведомления.
      </p>
    </div>
  </div>
</template>
