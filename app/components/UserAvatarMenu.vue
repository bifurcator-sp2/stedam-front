<script setup lang="ts">
const { user } = useSanctumAuth()
const { userData } = useProfile()
const { unreadCount, unreadOverflow, refreshUnreadCount, resetUnreadCount } = useNotifications()

// Кружок с числом непрочитанных: «99+», когда больше, чем влезает в одну
// страницу GET /notifications (см. useNotifications).
const MAX_BADGE = 99
const unreadBadge = computed(() => {
  if (!unreadCount.value) return ''
  return unreadCount.value > MAX_BADGE || unreadOverflow.value
    ? `${MAX_BADGE}+`
    : String(unreadCount.value)
})

// Вход/выход без перезагрузки: обновляем счётчик (или гасим индикатор).
watch(user, (current) => {
  if (current) refreshUnreadCount()
  else resetUnreadCount()
})

onMounted(() => {
  // Первичный (и единственный при монтировании) тихий запрос счётчика.
  if (user.value) refreshUnreadCount()
})

const displayName = computed(() =>
  userData.value?.full_name || (user.value as { name?: string } | null)?.name || '')

const initials = computed(() => {
  const name = displayName.value
  return name.split(' ').filter(Boolean).slice(0, 2).map((p: string) => p[0]?.toUpperCase() ?? '').join('')
})
</script>

<template>
  <div class="relative inline-block">
    <NuxtLink
      to="/profile"
      class="flex items-center justify-center w-10 h-10 rounded-full overflow-hidden bg-primary-100 text-primary-700 font-medium ring-2 ring-transparent hover:ring-primary-400 transition"
      aria-label="Личный кабинет"
    >
      <CabinetUserAvatar
        :avatar="userData?.avatar"
        :name="displayName"
        :initials="initials"
        class="size-full text-sm"
      />
    </NuxtLink>

    <!-- Индикатор непрочитанных: снаружи кнопки, иначе overflow-hidden его срежет.
         Кликабельный — ведёт на страницу уведомлений (/app/profile/notifications). -->
    <NuxtLink
      v-if="unreadBadge"
      to="/profile/notifications"
      class="absolute -top-1 -right-1 z-10 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--ui-color-error,#dc2626)] px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-white transition hover:scale-110"
      :title="`Непрочитанных уведомлений: ${unreadCount}`"
      :aria-label="`Непрочитанных уведомлений: ${unreadCount}. Перейти к уведомлениям`"
    >{{ unreadBadge }}</NuxtLink>
  </div>
</template>
