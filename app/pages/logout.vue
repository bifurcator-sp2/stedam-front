<script setup lang="ts">
definePageMeta({
  layout: 'auth',
  // Страница выхода должна работать даже с неподтверждённым email.
  skipEmailVerification: true
})

const { t } = useI18n()
const toast = useToast()
const { logout } = useSanctumAuth()
const user = useSanctumUser()

const isLoggingOut = ref(true)

onMounted(async () => {
  try {
    // Push-подписку не снимаем: она останется на устройстве и при следующем
    // входе под тем же аккаунтом продолжит работать.
    await logout()

    // Явно сбрасываем состояние пользователя.
    user.value = null

    toast.add({
      title: t('logout.successTitle'),
      description: t('logout.successDescription'),
      color: 'success'
    })
  } catch (error: unknown) {
    // Если сессия уже не активна или сервер не ответил — всё равно
    // уводим на страницу входа, чтобы не застрять на /logout.
    const apiMessage = (error as { data?: { message?: string } })?.data?.message
    toast.add({
      title: t('logout.errorTitle'),
      description: apiMessage || t('logout.errorDescription'),
      color: 'error'
    })
  } finally {
    isLoggingOut.value = false
    await navigateTo('/login', { replace: true })
  }
})
</script>

<template>
  <div class="flex flex-col items-center justify-center gap-3 p-10 text-center">
    <UIcon
      name="i-lucide-loader-circle"
      class="w-8 h-8 animate-spin text-primary"
    />
    <p class="text-sm text-muted">
      {{ isLoggingOut ? 'Выходим из аккаунта…' : 'Перенаправляем на вход…' }}
    </p>
  </div>
</template>
