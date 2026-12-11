// app/composables/useNotifications.ts
//
// Общий на всё SPA счётчик непрочитанных уведомлений — для индикатора на
// аватаре (UserAvatarMenu.vue).
//
// Отдельного «сколько непрочитанных» эндпоинта у бэкенда нет: GET /notifications
// умеет только `status=unread|read` + пагинацию (см. NotificationsController).
// Поэтому берём первую страницу максимум на 100 записей: `per_page` бэкенд
// ограничивает сотней, а `meta.has_more_pages` говорит, что записей больше —
// такие показываем как «99+».
//
// Запрос тихий (`silent: true`) и с `refresh: true`: счётчик нужен всегда
// свежий, а глобальный GET-кэш useApi иначе вернул бы старое значение.

import type { Ref } from 'vue'

/** Элемент списка уведомлений (лёгкая проекция NotificationListResource). */
export interface NotificationItem {
  id: string
  type: string
  data: Record<string, unknown>
  /** Локализованная дата уведомления («10 минут назад»). */
  date?: string
  read?: boolean
}

interface NotificationsListResponse {
  data: NotificationItem[]
  meta?: {
    current_page?: number
    per_page?: number
    has_more_pages?: boolean
  }
}

/** Бэкенд режет per_page до 100 (NotificationsController::index). */
const UNREAD_PER_PAGE = 100

/** Параллельные вызовы (push + монтирование меню + отметка о прочтении) склеиваем. */
let inflight: Promise<number> | null = null

export interface UseNotifications {
  /** Непрочитанных на первой странице (0..UNREAD_PER_PAGE). */
  unreadCount: Ref<number>
  /** Непрочитанных больше, чем влезает в одну страницу → показываем «99+». */
  unreadOverflow: Ref<boolean>
  /** Тихо перезапрашивает счётчик; параллельные вызовы не дублируют запрос. */
  refreshUnreadCount: () => Promise<number>
  /**
   * Обновление счётчика после push. Если непрочитанных стало больше,
   * выставляет `unreadGrowthAt` — сигнал открытому списку уведомлений
   * перечитать первую страницу (см. MyNotifications).
   */
  refreshAfterPush: () => Promise<number>
  /**
   * Момент последнего роста счётчика после push (0 — роста ещё не было).
   * Растёт только здесь: ни перезагрузка списка, ни отметки о прочтении
   * его не двигают, поэтому цикл «список ↔ счётчик» невозможен.
   */
  unreadGrowthAt: Ref<number>
  /** Обнуляет счётчик без запроса (выход из системы/гость). */
  resetUnreadCount: () => void
}

export const useNotifications = (): UseNotifications => {
  const unreadCount = useState<number>('notifications.unreadCount', () => 0)
  const unreadOverflow = useState<boolean>('notifications.unreadOverflow', () => false)
  // Момент последнего роста счётчика после push — на него подписан список
  // уведомлений (MyNotifications.vue), чтобы тихо перечитать первую страницу.
  const unreadGrowthAt = useState<number>('notifications.unreadGrowthAt', () => 0)

  const { user } = useSanctumAuth()

  function resetUnreadCount() {
    unreadCount.value = 0
    unreadOverflow.value = false
  }

  async function loadUnreadCount(): Promise<number> {
    // Гостю счётчик не нужен, а запрос вернул бы 401.
    if (!user.value) {
      resetUnreadCount()
      return 0
    }

    // useApi создаём здесь, а не на верхнем уровне: композабл вызывается
    // ещё и из плагина (browser-push.client.ts) до монтирования UI.
    const api = useApi()

    try {
      const res = await api.get<NotificationsListResponse>('/notifications', {
        params: { status: 'unread', page: 1, per_page: UNREAD_PER_PAGE },
        refresh: true,
        silent: true
      })

      const unread = res.data?.length ?? 0
      unreadCount.value = unread
      unreadOverflow.value = Boolean(res.meta?.has_more_pages)
      return unread
    } catch {
      // Сетевую ошибку/истёкшую сессию не превращаем в «уведомлений нет»:
      // оставляем последнее известное значение, чтобы индикатор не мигал.
      return unreadCount.value
    }
  }

  function refreshUnreadCount(): Promise<number> {
    if (!inflight) {
      inflight = loadUnreadCount().finally(() => {
        inflight = null
      })
    }
    return inflight
  }

  /**
   * Обновление счётчика после push. Рост фиксируется ТОЛЬКО здесь: отметки о
   * прочтении и перезагрузка списка ходят через refreshUnreadCount() и сигнал
   * не двигают — поэтому реакция списка на рост не зацикливается.
   */
  async function refreshAfterPush(): Promise<number> {
    const before = unreadCount.value
    const after = await refreshUnreadCount()
    if (after > before) unreadGrowthAt.value = Date.now()
    return after
  }

  return {
    unreadCount,
    unreadOverflow,
    refreshUnreadCount,
    refreshAfterPush,
    unreadGrowthAt,
    resetUnreadCount
  }
}
