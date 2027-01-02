<script setup lang="ts">
const { t } = useI18n()

const title = 'Профиль'
const description = 'Stedam - Профиль'

definePageMeta({
  layout: 'main',
  title,
})

useSeoMeta({
  titleTemplate: '',
  title,
  ogTitle: title,
  description,
  ogDescription: description,
  ogImage: 'https://ui.nuxt.com/assets/templates/nuxt/saas-light.png',
})

const { unreadCount, unreadOverflow, refreshUnreadCount } = useNotifications()

const MAX_BADGE = 99
const unreadBadge = computed(() => {
  if (!unreadCount.value) return ''
  return unreadCount.value > MAX_BADGE || unreadOverflow.value
    ? `${MAX_BADGE}+`
    : String(unreadCount.value)
})

onMounted(() => {
  refreshUnreadCount()
})

const links = computed(() => [
  { label: 'Личные данные', icon: 'i-lucide-id-card', to: '/profile/personal' },
  { label: 'Заявки', icon: 'i-lucide-send', to: '/profile/my-queries' },
  { label: 'Уведомления', icon: 'i-lucide-bell-ring', to: '/profile/notifications' },
  { label: 'Сообщество', icon: 'i-lucide-users-round', to: '/profile/community' },
  { label: t('privacy.title'), icon: 'i-lucide-cookie', to: '/profile/privacy' },
])
</script>

<template>
  <UContainer>
    <div class="py-8 flex justify-center">
      <div class="w-full max-w-3xl flex flex-col gap-4">
        <PublicRolesCard />

        <CabinetUserAvatarUpload />

        <UCard
          variant="subtle"
          :ui="{ root: 'bg-transparent ring-0' }"
        >
          <nav aria-label="Разделы профиля">
            <div class="flex flex-col divide-y divide-default">
              <NuxtLink
                v-for="link in links"
                :key="link.to"
                :to="link.to"
                class="flex items-center gap-3 px-4 py-3 text-default transition-colors first:pt-0 last:pb-0 hover:text-primary"
              >
                <UIcon :name="link.icon" class="w-5 h-5 shrink-0 text-primary" />
                <span class="font-medium">{{ link.label }}</span>
                <span class="ml-auto flex items-center gap-2">
                  <span
                    v-if="link.to === '/profile/notifications' && unreadBadge"
                    class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--ui-color-error,#dc2626)] px-1.5 text-[11px] font-semibold leading-none text-white"
                    :title="`Непрочитанных уведомлений: ${unreadCount}`"
                    :aria-label="`Непрочитанных уведомлений: ${unreadCount}`"
                  >
                    {{ unreadBadge }}
                  </span>
                  <UIcon name="i-lucide-chevron-right" class="w-4 h-4 shrink-0 text-muted" />
                </span>
              </NuxtLink>
            </div>
          </nav>
        </UCard>

        <!-- Выход: выглядит как пункт левого меню основного layout -->
        <NuxtLink
          to="/logout"
          class="flex items-center justify-center gap-3 px-3 py-2 rounded-md text-sm transition-colors text-default hover:bg-elevated"
        >
          <UIcon
            name="i-lucide-log-out"
            class="w-5 h-5 shrink-0"
          />
          <span class="truncate">Выйти</span>
        </NuxtLink>
      </div>
    </div>
  </UContainer>
</template>
