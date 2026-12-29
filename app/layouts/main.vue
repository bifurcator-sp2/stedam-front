<script setup lang="ts">
const route = useRoute()
const title = computed(() => (route.meta.title as string) ?? 'Заголовок панели')

// Реестр глобального поиска: GlobalSearch и страничные поиски общаются через него.
provideGlobalSearch()

const { direction } = useAuth()
// Настройка из user_data.settings; по умолчанию включена.
const { userData } = useProfile()

// Состояние сайдбара: 'expanded' | 'icons' | 'hidden'
type SidebarState = 'expanded' | 'icons' | 'hidden'

// Брейкпоинты Tailwind: md = 768px, lg = 1024px.
// Телефон — < 768px, планшет — 768…1023.98px, десктоп — ≥ 1024px.
const isPhone = useMediaQuery('(max-width: 767.98px)')
const isTablet = useMediaQuery('(min-width: 768px) and (max-width: 1023.98px)')

// Глобальный поиск в шапке: на планшетах и телефонах он работает всегда,
// на десктопе — только если пользователь не отключил его в настройках.
const isDesktop = computed(() => !isPhone.value && !isTablet.value)
const showGlobalSearch = computed(() =>
  !isDesktop.value || (userData.value?.settings?.use_global_search_on_desktops ?? true)
)

/**
 * Состояние панели по умолчанию для текущего устройства:
 * - телефон — панель полностью скрыта (открывается как мобильное меню);
 * - планшет — свёрнута до иконок;
 * - десктоп — развёрнута (как раньше).
 */
function defaultSidebarState(): SidebarState {
  if (isPhone.value) return 'hidden'
  if (isTablet.value) return 'icons'
  return 'expanded'
}

const sidebarState = ref<SidebarState>(defaultSidebarState())

// Порядок переключений по кругу: развёрнута → иконки → скрыта → развёрнута
const nextSidebarState: Record<SidebarState, SidebarState> = {
  expanded: 'icons',
  icons: 'hidden',
  hidden: 'expanded'
}

function toggleSidebar() {
  sidebarState.value = nextSidebarState[sidebarState.value]
}

// Производные флаги
const isExpanded = computed(() => sidebarState.value === 'expanded')
const isIcons = computed(() => sidebarState.value === 'icons')
const isHidden = computed(() => sidebarState.value === 'hidden')

// Мобильное меню (телефон): панель выезжает поверх контента
const mobileMenuOpen = ref(false)

function openMobileMenu() {
  mobileMenuOpen.value = true
}

function closeMobileMenu() {
  mobileMenuOpen.value = false
}

// На телефоне меню всегда открыто на полную ширину — с подписями пунктов
const navIconsOnly = computed(() => !isPhone.value && isIcons.value)
const navExpanded = computed(() => isPhone.value || isExpanded.value)

// Сторона сайдбара
const sidebarSide = computed<'left' | 'right'>(() =>
  direction.value === 'rtl' ? 'right' : 'left'
)

// Свайпы на телефоне: открытие — от края экрана, закрытие — свайпом к краю
const rootEl = ref<HTMLElement | null>(null)
// Зона у края экрана (px), с которой начинается свайп для открытия меню
const SWIPE_EDGE_ZONE = 40
let swipeStartX = 0

useSwipe(rootEl, {
  threshold: 60,
  onSwipeStart(e) {
    if (!isPhone.value) return
    swipeStartX = e.touches[0]?.clientX ?? 0
  },
  onSwipeEnd(_event, swipeDirection) {
    if (!isPhone.value) return

    const isLeft = sidebarSide.value === 'left'
    // Панель уезжает к тому краю, с которого находится
    const closeDirection = isLeft ? 'left' : 'right'

    // Открытое меню закрываем свайпом в сторону края
    if (mobileMenuOpen.value) {
      if (swipeDirection === closeDirection) closeMobileMenu()
      return
    }

    // Закрытое меню открываем свайпом от края экрана в сторону панели
    if (swipeDirection !== (isLeft ? 'right' : 'left')) return

    const fromEdge = isLeft
      ? swipeStartX <= SWIPE_EDGE_ZONE
      : swipeStartX >= window.innerWidth - SWIPE_EDGE_ZONE

    if (fromEdge) openMobileMenu()
  }
})

// Ширина (десктоп/планшет)
const sidebarWidth = computed(() => {
  if (isExpanded.value) return 'w-64'
  if (isIcons.value) return 'w-16'
  return 'w-0'
})

// Классы панели: на телефоне — фиксированный drawer, иначе — колонка в потоке
const sidebarClass = computed(() => {
  if (isPhone.value) {
    return [
      'fixed inset-y-0 z-50 h-dvh w-72 max-w-[85vw] border-default shadow-xl',
      sidebarSide.value === 'left' ? 'left-0 border-r' : 'right-0 border-l',
      'transition-transform duration-200 ease-in-out',
      mobileMenuOpen.value
        ? 'translate-x-0'
        : sidebarSide.value === 'left'
          ? '-translate-x-full'
          : 'translate-x-full'
    ]
  }

  return [
    'sticky top-0 h-screen border-default transition-[width] duration-200 ease-in-out',
    sidebarWidth.value,
    isHidden.value
      ? 'border-none'
      : sidebarSide.value === 'left'
        ? 'border-r'
        : 'border-l'
  ]
})

// При смене брейкпоинта возвращаемся к состоянию по умолчанию для устройства
watch([isPhone, isTablet], () => {
  mobileMenuOpen.value = false
  sidebarState.value = defaultSidebarState()
})

// Переход по ссылке закрывает мобильное меню
watch(() => route.fullPath, () => {
  mobileMenuOpen.value = false
})

function onNavClick() {
  if (isPhone.value) closeMobileMenu()
}

// Esc закрывает мобильное меню
onKeyStroke('Escape', () => {
  if (mobileMenuOpen.value) closeMobileMenu()
})

// Пока открыто мобильное меню, фон не прокручивается
watch(mobileMenuOpen, (open) => {
  if (!import.meta.client) return
  document.body.style.overflow = open ? 'hidden' : ''
})

onBeforeUnmount(() => {
  if (!import.meta.client) return
  document.body.style.overflow = ''
})
</script>

<template>
  <div
    ref="rootEl"
    class="flex min-h-screen bg-elevated/30"
  >
    <!-- Затемнение под мобильным меню -->
    <Transition
      enter-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-active-class="transition-opacity duration-200"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isPhone && mobileMenuOpen"
        class="fixed inset-0 z-40 bg-black/50"
        aria-hidden="true"
        @click="closeMobileMenu"
      />
    </Transition>

    <!-- Сайдбар -->
    <aside
      id="app-sidebar"
      class="flex flex-col bg-default overflow-hidden"
      :class="sidebarClass"
      :role="isPhone ? 'dialog' : undefined"
      :aria-modal="isPhone ? 'true' : undefined"
      :aria-label="isPhone ? 'Навигация' : undefined"
      :inert="isPhone && !mobileMenuOpen ? true : undefined"
    >
      <!-- Логотип -->
      <div class="flex items-center shrink-0 h-16 px-3 border-b border-default gap-1">
        <!-- Телефон: логотип в мобильном меню ведёт на главную -->
        <NuxtLink
          v-if="isPhone"
          to="/"
          class="flex items-center gap-2 overflow-hidden flex-1 min-w-0"
          @click="closeMobileMenu"
        >
          <AppLogoImage class="w-auto h-18 shrink-0" />
        </NuxtLink>

        <!-- Десктоп/планшет: логотип заменяет иконку у заголовка и переключает панель -->
        <button
          v-else
          type="button"
          class="flex items-center overflow-hidden flex-1 min-w-0 cursor-pointer"
          :class="isIcons ? 'justify-center' : ''"
          :aria-label="`Сайдбар: ${sidebarState}`"
          @click="toggleSidebar"
        >
          <AppLogoImage
            class="w-auto shrink-0"
            :class="isExpanded ? 'h-18' : 'h-9'"
          />
        </button>

        <!-- Закрытие мобильного меню -->
        <UButton
          v-if="isPhone"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          size="sm"
          class="shrink-0"
          aria-label="Закрыть меню"
          @click="closeMobileMenu"
        />
      </div>

      <!-- Навигация: всегда занимает всю оставшуюся высоту панели,
           поэтому общие пункты прижаты к низу и на мобильном, и на десктопе -->
      <nav
        class="min-h-0 flex-1 overflow-y-auto py-2"
        @click="onNavClick"
      >
        <RoleNavMenue
          :is-icons="navIconsOnly"
          :is-expanded="navExpanded"
        />
      </nav>
    </aside>

    <!-- Контент -->
    <main class="flex-1 min-w-0">
      <header
        class="sticky top-0 z-10 h-16 px-4 sm:px-6 flex items-center justify-between gap-2
               bg-default/80 backdrop-blur border-b border-default"
      >
        <!-- Телефон: логотип в самом начале панели (открывает меню), затем заголовок и поиск -->
        <template v-if="isPhone">
          <div class="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              class="flex items-center justify-center shrink-0 p-1 -ms-1 rounded-md
                     hover:bg-elevated transition-colors cursor-pointer"
              :aria-expanded="mobileMenuOpen"
              aria-controls="app-sidebar"
              aria-label="Открыть меню"
              @click="openMobileMenu"
            >
              <AppLogoImage class="w-auto h-10" />
            </button>

            <span class="text-lg font-semibold text-highlighted truncate">{{ title }}</span>

            <GlobalSearch v-if="showGlobalSearch" />
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <UserAvatarMenu />
          </div>
        </template>

        <template v-else>
          <div class="flex items-center gap-2 min-w-0 flex-1">
            <!-- При скрытой панели логотип перед заголовком разворачивает её -->
            <button
              v-if="isHidden"
              type="button"
              class="flex items-center justify-center shrink-0 cursor-pointer"
              :aria-label="`Сайдбар: ${sidebarState}`"
              @click="toggleSidebar"
            >
              <AppLogoImage class="w-auto h-10 shrink-0" />
            </button>

            <!-- Заголовок — просто текст, не ссылка и не кнопка -->
            <span class="text-lg font-semibold text-highlighted truncate">{{ title }}</span>

            <GlobalSearch v-if="showGlobalSearch" />
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <UserAvatarMenu />
          </div>
        </template>
      </header>

      <div>
        <slot />
      </div>
    </main>
  </div>
</template>
