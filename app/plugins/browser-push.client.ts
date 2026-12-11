// app/plugins/browser-push.client.ts
//
// Триггер подписки «по входу» (см. docs/browser-push-spec.md §4.3):
// если пользователь авторизован и браузер уже разрешил уведомления —
// тихо (без запроса разрешения) обновляем/создаём push-подписку.
import { watch } from 'vue'

export default defineNuxtPlugin(() => {
  const { user } = useSanctumAuth()
  const { syncOnLogin, refreshState } = useBrowserPush()
  const { refreshUnreadCount } = useNotifications()

  // Плагин выполняется один раз при старте SPA, а вход может произойти
  // позже без перезагрузки — поэтому реагируем на появление пользователя.
  watch(
    () => Boolean(user.value),
    (loggedIn) => {
      if (!loggedIn) return
      refreshState()
        .then(() => syncOnLogin())
        .catch(() => {})
    },
    { immediate: true }
  )

  // «Немой» push из Service Worker (public/sw.js): системное уведомление не
  // показываем — достаточно тихо перезапросить счётчик непрочитанных,
  // который рисует индикатор у аватара (UserAvatarMenu.vue).
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type !== 'push') return
      void refreshUnreadCount()
    })
  }
})
