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
const { getActiveRole } = useActiveRole()

// ✅ Реактивный activeRole — иначе при смене роли / загрузке данных
// navItems не пересчитается, и watcher ниже не сработает корректно
const activeRole = computed(() => getActiveRole())

const navItemsShared: NavItem[] = [
  { separator: true },
  { label: 'Профиль', icon: 'i-lucide-circle-user', to: '/profile' },
  { label: 'Заявки', icon: 'i-lucide-send', to: '/my-queries' },
  { label: 'Уведомления', icon: 'i-lucide-bell-ring', to: '/notifications' },
  { label: 'Сообщество', icon: 'i-lucide-users-round', to: '/community' },
  { label: t('privacy.title'), icon: 'i-lucide-cookie', to: '/privacy' },
]

const navItemsByRoles: Record<string, NavEntry[]> = {
  admin: [
    { label: 'Конструктор блоков', icon: 'i-lucide-blocks', to: '/construct' },
  ],

  student: [
    { label: 'Работы', icon: 'i-lucide-notebook-pen', to: '/learn/select-lesson' },
    { label: 'Курсы', icon: 'i-lucide-graduation-cap', to: '/courses' },
    { label: '?Дневник', icon: 'i-lucide-calendar-days', to: '/student-sheduler' },
    { label: '?Успехи', icon: 'i-lucide-trophy', to: '/student-grades' },
    { separator: true },
    { label: '?AI ученика', icon: 'i-lucide-sparkles', to: '/student-ai' },
  ],
  teacher: [
    { label: 'Работы', icon: 'i-lucide-file-check-2', to: '/grade' },
    { label: '?Курсы', icon: 'i-lucide-graduation-cap', to: '/teacher-courses' },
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

const navItems = computed<NavEntry[]>(() => {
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

  // 3. Общие пункты
  pushEntries(items, navItemsShared)

  // Сепаратор не должен «висеть» в конце меню
  const last = items[items.length - 1]
  if (last && isSeparator(last)) items.pop()

  return items
})

// 🚀 Редирект с корня приложения (baseURL) на первую страницу из navItems
watch(
  navItems,
  (items) => {
    // Нас интересует только корень приложения: с baseURL='/app/'
    // useRoute().path для главной страницы возвращает '/'
    if (route.path !== '/' || items.length === 0) return

    // Пропускаем общие пункты (Профиль/Приватность) — редиректим
    // на первый «ролевой» пункт. Иначе при ещё не загруженных roles
    // пользователя выкинет на /profile.
    const sharedPaths = new Set(navItemsShared.map(i => i.to))
    const firstRoleItem = items.find((i): i is NavItem => !isSeparator(i) && !sharedPaths.has(i.to))

    // Сепараторы не являются пунктами для редиректа
    if (!firstRoleItem) return

    navigateTo(firstRoleItem.to, { replace: true })
  },
  { immediate: true },
)
</script>


<template>
  <ul class="space-y-1 px-2">
    <template
      v-for="(entry, index) in navItems"
      :key="isSeparator(entry) ? `separator-${index}` : entry.to"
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
          class="flex items-center gap-3 px-3 py-2 rounded-md text-sm
                 text-default hover:bg-elevated transition-colors"
          :class="isIcons ? 'justify-center' : ''"
          :title="isIcons ? entry.label : undefined"
        >
          <!-- Основная иконка -->
          <UIcon :name="entry.icon" class="w-5 h-5 shrink-0" />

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
</template>
