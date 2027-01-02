<script setup lang="ts">
import { computed, watch } from 'vue'

const { t } = useI18n()
const route = useRoute()

const props = defineProps<{
  isIcons: boolean
  isExpanded: boolean
}>()

/** Обычный пункт меню — ссылка. */
interface NavItem {
  label: string
  icon: string
  to: string
  isSystem?: boolean
  /** Вместо иконки показать аватар текущего пользователя (если он есть). */
  useAvatar?: boolean
  /** Дискриминатор: у обычного пункта сепаратора быть не может. */
  separator?: false
}

/**
 * Виды сепараторов. Сейчас реально поддерживается только линия (USeparator),
 * но новый вид добавляется здесь + веткой в `separatorProps`.
 */
type NavSeparatorVariant = 'line'

/**
 * Сепаратор в меню — способ визуально разделить группы пунктов.
 * Использование: `{ separator: true }` (по умолчанию — линия из Nuxt UI).
 */
interface NavSeparator {
  separator: true
  /** Вид сепаратора, по умолчанию `line`. */
  variant?: NavSeparatorVariant
  /** Необязательная подпись внутри сепаратора (например, заголовок группы). */
  label?: string
}

/** Всё, что может лежать в массиве пунктов меню. */
type NavEntry = NavItem | NavSeparator

function isSeparator(entry: NavEntry): entry is NavSeparator {
  return entry.separator === true
}

/**
 * Пропсы `USeparator` для конкретного вида сепаратора.
 * Новый `NavSeparatorVariant` → новая ветка `switch`.
 */
function separatorProps(entry: NavSeparator) {
  switch (entry.variant ?? 'line') {
    case 'line':
    default:
      return {
        label: entry.label,
        class: 'my-1',
      }
  }
}

const { roles, allRoles } = useAuth()
const { userData } = useProfile()
const { getActiveRole } = useActiveRole()

// ✅ Реактивный activeRole — иначе при смене роли / загрузке данных
// navItems не пересчитается, и watcher ниже не сработает корректно
const activeRole = computed(() => getActiveRole())

const navItemsShared: NavEntry[] = [
  { separator: true },
  { label: 'Профиль', icon: 'i-lucide-circle-user', to: '/profile', useAvatar: true },
  { label: 'Поддержка', icon: 'i-lucide-life-buoy', to: '/support' },
  { label: 'Настройки', icon: 'i-lucide-settings', to: '/settings' },
  { label: 'Выйти', icon: 'i-lucide-log-out', to: '/logout' },
]

const navItemsByRoles: Record<string, NavEntry[]> = {
  admin: [
    { label: 'Конструктор блоков', icon: 'i-lucide-blocks', to: '/construct' },
    { label: 'Импорт курсов', icon: 'i-lucide-blocks', to: '/courses/import' },
  ],

  student: [
    { label: 'Stedam', icon: 'i-lucide-compass', to: '/' },
    { label: 'Работы', icon: 'i-lucide-notebook-pen', to: '/learn/select-lesson' },
    { label: 'Учебная нагрузка', icon: 'i-lucide-graduation-cap', to: '/domains' },
    { label: 'Курсы', icon: 'i-lucide-graduation-cap', to: '/courses' },
    { label: '?Дневник', icon: 'i-lucide-calendar-days', to: '/student-sheduler' },
    { label: '?Успехи', icon: 'i-lucide-trophy', to: '/student-grades' },
    { separator: true },
    { label: '?AI ученика', icon: 'i-lucide-sparkles', to: '/student-ai' },
  ],
  teacher: [
    { label: 'Stedam', icon: 'i-lucide-compass', to: '/' },
    { label: 'Работы', icon: 'i-lucide-file-check-2', to: '/grade' },
    { label: 'Учебная нагрузка', icon: 'i-lucide-graduation-cap', to: '/domains' },
    { label: '?Журнал', icon: 'i-lucide-calendar-check', to: '/teacher-sheduler' },
    { label: '?Прогресс', icon: 'i-lucide-chart-line', to: '/teacher-grades' },
    { separator: true },
    { label: '?AI преподавателя', icon: 'i-lucide-bot', to: '/teacher-ai' },
    // 👇 сепаратор: просто запись в массиве, рендерится как USeparator
    { separator: true },
    { label: 'Курсы', icon: 'i-lucide-library', to: '/teacher-courses' },
    { label: 'Уроки', icon: 'i-lucide-presentation', to: '/teacher-lessons' },
    { label: 'Задания', icon: 'i-lucide-clipboard-check', to: '/teacher-tests' },
  ],

  parent: [
    { label: 'Я - родитель', icon: 'i-lucide-users', to: '/parent' },
  ],
  methodologist: [
    { label: 'Я - методист', icon: 'i-lucide-book-open', to: '/methodist' },
  ],
}

/**
 * Добавляет записи в итоговый список, следя за тем, чтобы сепаратор
 * не оказался первым и не дублировался (два подряд).
 */
function pushEntries(target: NavEntry[], source: NavEntry[]) {
  for (const entry of source) {
    if (isSeparator(entry)) {
      const last = target[target.length - 1]
      if (!last || isSeparator(last)) continue
      target.push(entry)
      continue
    }
    target.push(entry)
  }
}

/** Ролевые пункты (активная роль + системные роли). */
const roleItems = computed<NavEntry[]>(() => {
  const items: NavEntry[] = []
  const addedRoles = new Set<string>()

  // 1. Активная роль
  const current = activeRole.value
  if (current && navItemsByRoles[current]) {
    pushEntries(items, navItemsByRoles[current])
    addedRoles.add(current)
  }

  // 2. Системные роли (все роли минус публичные)
  const publicRoleNames = (allRoles.value ?? []).map(r => r.name)
  const systemRoles = (roles.value ?? []).filter(r => !publicRoleNames.includes(r))

  systemRoles.forEach((roleName) => {
    if (addedRoles.has(roleName) || !navItemsByRoles[roleName]) return

    pushEntries(items, navItemsByRoles[roleName].map(entry =>
      isSeparator(entry) ? entry : { ...entry, isSystem: true },
    ))
    addedRoles.add(roleName)
  })

  // Сепаратор не должен «висеть» в конце меню
  const last = items[items.length - 1]
  if (last && isSeparator(last)) items.pop()

  return items
})

/**
 * Общие пункты — прижаты к низу компонента.
 * Сепаратор перед ними показываем только если выше есть ролевые пункты.
 */
const sharedItems = computed<NavEntry[]>(() => {
  const items: NavEntry[] = []
  pushEntries(items, navItemsShared)

  if (items.length && roleItems.value.length) {
    items.unshift({ separator: true })
  }

  return items
})

/** Группы для шаблона: ролевые сверху, общие — внизу (mt-auto). */
const menuGroups = computed(() => [
  { key: 'role', items: roleItems.value, class: '' },
  { key: 'shared', items: sharedItems.value, class: 'mt-auto pt-2' },
])

/** Текущий путь без завершающего слэша (кроме корня). */
const activePath = computed(() => {
  const path = route.path
  return path.length > 1 ? path.replace(/\/+$/, '') : path
})

/** Активен ли пункт для текущего раута (совпадение или вложенный путь). */
function isActive(to: string) {
  if (to === '/') return activePath.value === '/'
  const target = to.replace(/\/+$/, '')
  return activePath.value === target || activePath.value.startsWith(`${target}/`)
}

// 🚀 Редирект с корня приложения (baseURL) на первую страницу из navItems
watch(
  roleItems,
  (items) => {
    // Нас интересует только корень приложения: с baseURL='/app/'
    // useRoute().path для главной страницы возвращает '/'
    if (route.path !== '/' || items.length === 0) return

    // Редиректим на первый ролевой пункт. Если роли ещё не загружены,
    // roleItems пуст, и пользователя не выкинет на /profile/personal.
    const firstRoleItem = items.find((i): i is NavItem => !isSeparator(i))

    // Сепараторы не являются пунктами для редиректа
    if (!firstRoleItem) return

    navigateTo(firstRoleItem.to, { replace: true })
  },
  { immediate: true },
)
</script>


<template>
  <!--
    Компонент всегда занимает 100% доступной высоты родителя.
    Если пунктов больше, чем помещается на экране, появляется скроллбар.
  -->
  <div class="flex h-full flex-col overflow-y-auto">
    <ul
      v-for="group in menuGroups"
      v-show="group.items.length"
      :key="group.key"
      class="space-y-1 px-2"
      :class="group.class"
    >
      <template
        v-for="(entry, index) in group.items"
        :key="isSeparator(entry) ? `${group.key}-separator-${index}` : entry.to"
      >
        <!-- Сепаратор: { separator: true } -->
        <li
          v-if="isSeparator(entry)"
          class="py-1.5"
          role="presentation"
        >
          <USeparator v-bind="separatorProps(entry)" />
        </li>

        <!-- Пункт меню -->
        <li v-else>
          <NuxtLink
            :to="entry.to"
            class="flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors"
            :class="[
              isIcons ? 'justify-center' : '',
              isActive(entry.to)
                ? 'bg-primary/10 text-primary font-medium hover:bg-primary/15'
                : 'text-default hover:bg-elevated'
            ]"
            :aria-current="isActive(entry.to) ? 'page' : undefined"
            :title="isIcons ? entry.label : undefined"
          >
            <!-- Основная иконка (у профиля — аватар текущего пользователя) -->
            <CabinetUserAvatar
              v-if="entry.useAvatar"
              :avatar="userData?.avatar"
              :name="userData?.full_name"
              :fallback-icon="entry.icon"
              class="w-5 h-5 shrink-0"
            />
            <UIcon v-else :name="entry.icon" class="w-5 h-5 shrink-0" />

            <!-- Текст и замочек (показываем только если меню развернуто) -->
            <template v-if="isExpanded">
              <span class="truncate flex-1">{{ entry.label }}</span>

              <!-- Иконка замочка для системных ролей -->
              <UIcon
                v-if="entry.isSystem"
                name="i-lucide-lock"
                class="w-3.5 h-3.5 text-muted shrink-0"
                title="Системная роль"
              />
            </template>
          </NuxtLink>
        </li>
      </template>
    </ul>
  </div>
</template>
