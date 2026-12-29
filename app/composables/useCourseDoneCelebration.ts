// app/composables/useCourseDoneCelebration.ts
//
// Праздничная анимация «Курс пройден» (уведомление и push CourseDone, spec §2.11).
//
// Правила показа:
//   • push пришёл, когда вкладка активна (document.visibilityState === 'visible')
//     — показываем сразу;
//   • push пришёл в фоне/вкладки не было — показываем, когда пользователь
//     отметит прочитанным соответствующее уведомление CourseDone;
//   • на устройстве может накопиться много таких событий — показываем один раз
//     на всю пачку: уже «засчитанные» id уведомлений запоминаем в localStorage,
//     а показ блокируем общим на вкладки lock'ом на время анимации.
//
// localStorage не привязан к аккаунту: уведомления имеют глобально уникальные
// UUID, поэтому чужие id просто никогда не встретятся в списке пользователя.
import type { Ref } from 'vue'

/** Короткое имя уведомления и тип push от бэкенда. */
export const COURSE_DONE_TYPE = 'CourseDone'

/** Длительность полноэкранной анимации, мс (совпадает с CSS-анимацией). */
export const COURSE_DONE_CELEBRATION_MS = 3000

const COVERED_STORAGE_KEY = 'stedam.courseDoneCelebration.covered'
const LOCK_STORAGE_KEY = 'stedam.courseDoneCelebration.lock'
/** Чуть больше длительности показа: не даём соседней вкладке показать дубль. */
const SHOW_LOCK_MS = COURSE_DONE_CELEBRATION_MS + 300
const MAX_COVERED_IDS = 400
/** GET /notifications отдаёт максимум 100 записей на страницу. */
const UNREAD_PER_PAGE = 100
/** Предохранитель от бесконечного обхода, если meta.has_more_pages зациклится. */
const MAX_UNREAD_PAGES = 10

interface NotificationLike {
  id: string
  type?: string | null
  read?: boolean
}

interface NotificationRow {
  id: string
  type: string
}

interface NotificationsResponse {
  data?: Array<{ id?: unknown, type?: unknown }>
  meta?: { has_more_pages?: boolean }
}

interface CourseDonePushPayload {
  type?: unknown
  data?: Record<string, unknown>
}

function storageGet(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function storageSet(key: string, value: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Приватный режим/переполнение — просто не запоминаем между сессиями.
  }
}

/** Id уведомлений, для которых анимация уже показана. */
function readCoveredIds(): Set<string> {
  const raw = storageGet(COVERED_STORAGE_KEY)
  if (!raw) return new Set()

  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(
      parsed.filter((value): value is string => typeof value === 'string' && value.length > 0)
    )
  } catch {
    return new Set()
  }
}

function persistCoveredIds(ids: Set<string>): void {
  let list = [...ids]
  if (list.length > MAX_COVERED_IDS) {
    // Set хранит порядок добавления — оставляем самые свежие.
    list = list.slice(list.length - MAX_COVERED_IDS)
  }
  storageSet(COVERED_STORAGE_KEY, JSON.stringify(list))
}

function isCovered(id: string): boolean {
  return readCoveredIds().has(id)
}

function addCoveredIds(ids: Iterable<string>): void {
  const values = [...ids].filter(id => typeof id === 'string' && id.length > 0)
  if (!values.length) return

  const covered = readCoveredIds()
  let changed = false
  for (const id of values) {
    if (!covered.has(id)) {
      covered.add(id)
      changed = true
    }
  }
  if (changed) persistCoveredIds(covered)
}

/** Другая вкладка того же устройства уже показывает (или только что показала). */
function isShowLockBusy(now: number): boolean {
  const raw = storageGet(LOCK_STORAGE_KEY)
  if (!raw) return false
  const startedAt = Number(raw)
  if (!Number.isFinite(startedAt)) return false
  const elapsed = now - startedAt
  return elapsed >= 0 && elapsed < SHOW_LOCK_MS
}

function markShowLock(now: number): void {
  storageSet(LOCK_STORAGE_KEY, String(now))
}

export interface UseCourseDoneCelebration {
  /** Открыта ли полноэкранная анимация (глобальное состояние SPA). */
  visible: Ref<boolean>
  /** Номер показа: меняется при каждом новом открытии. */
  runKey: Ref<number>
  /** Обработка push CourseDone (сообщение от Service Worker). */
  handleCourseDonePush: (payload: CourseDonePushPayload | undefined) => void
  /** Уведомление прочитано в списке (видимость или «прочитать все»). */
  handleNotificationRead: (notification: NotificationLike, siblingIds?: string[]) => void
  /** Пачка уведомлений помечена прочитанной (кнопка «Прочитать все»). */
  handleNotificationsRead: (notificationIds: string[]) => void
  /** Собрать ещё непрочитанные CourseDone до отметки «прочитать все». */
  collectUnreadCourseDoneIds: () => Promise<string[]>
  /**
   * Показать анимацию немедленно, даже если она уже открыта/есть lock.
   * consumeNotifications=false — не «засчитывать» непрочитанные уведомления
   * (нужно тестовому показу, чтобы не ломать реальный сценарий).
   */
  showNow: (consumeNotifications?: boolean) => void
  /** Скрыть анимацию (автоматически по окончании/клику). */
  finish: () => void
}

export const useCourseDoneCelebration = (): UseCourseDoneCelebration => {
  const visible = useState<boolean>('courseDoneCelebration.visible', () => false)
  const runKey = useState<number>('courseDoneCelebration.runKey', () => 0)
  const consumeOnFinish = useState<boolean>('courseDoneCelebration.consumeOnFinish', () => true)
  // useApi берём сразу: composable создаётся из setup (плагин/компонент),
  // а обработчики push и чтения вызываются позже, вне setup-контекста.
  const api = useApi()

  function showNow(consumeNotifications = true): void {
    consumeOnFinish.value = consumeNotifications
    markShowLock(Date.now())
    runKey.value += 1
    visible.value = true
  }

  function show(): void {
    if (visible.value) return

    if (isShowLockBusy(Date.now())) return
    showNow()
  }

  async function fetchUnreadNotifications(): Promise<NotificationRow[]> {
    const rows: NotificationRow[] = []

    try {
      let page = 1
      while (page <= MAX_UNREAD_PAGES) {
        const res = await api.get<NotificationsResponse>('/notifications', {
          params: { status: 'unread', page, per_page: UNREAD_PER_PAGE },
          refresh: true,
          silent: true
        })

        const pageRows = Array.isArray(res.data) ? res.data : []
        for (const row of pageRows) {
          const id = typeof row.id === 'string' ? row.id : ''
          const type = typeof row.type === 'string' ? row.type : ''
          if (id) rows.push({ id, type })
        }

        if (!res.meta?.has_more_pages || !pageRows.length) break
        page += 1
      }
    } catch {
      // Push/чтение не должны падать из-за недоступности API.
    }

    return rows
  }

  /**
   * Запоминает все текущие непрочитанные уведомления как «уже отпразднованные».
   * Нужно, чтобы после показа по push (или по одной из пачки) чтение остальных
   * уведомлений той же пачки не запускало анимацию повторно.
   */
  async function coverUnreadNotifications(): Promise<void> {
    const rows = await fetchUnreadNotifications()
    if (rows.length) addCoveredIds(rows.map(row => row.id))
  }

  function handleCourseDonePush(payload: CourseDonePushPayload | undefined): void {
    if (payload?.type !== COURSE_DONE_TYPE) return

    // Вкладка не активна — не показываем сейчас. Покажем, когда пользователь
    // откроет список и уведомление CourseDone станет прочитанным.
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return

    show()
    void coverUnreadNotifications()
  }

  function handleNotificationRead(notification: NotificationLike, siblingIds: string[] = []): void {
    if (notification.type !== COURSE_DONE_TYPE) return

    const id = notification.id
    if (!id || isCovered(id)) return

    // Одно событие уже открыло анимацию — остальные уведомления этой пачки
    // тоже считаем «засчитанными», чтобы не показывать анимацию ещё раз.
    addCoveredIds([id, ...siblingIds])

    if (!visible.value) show()
    void coverUnreadNotifications()
  }

  function handleNotificationsRead(notificationIds: string[]): void {
    const ids = notificationIds.filter(Boolean)
    const uncovered = ids.filter(id => !isCovered(id))
    if (!uncovered.length) return

    addCoveredIds(ids)

    if (!visible.value) show()
    void coverUnreadNotifications()
  }

  async function collectUnreadCourseDoneIds(): Promise<string[]> {
    const rows = await fetchUnreadNotifications()
    return rows
      .filter(row => row.type === COURSE_DONE_TYPE)
      .map(row => row.id)
  }

  function finish(): void {
    if (!visible.value) return
    visible.value = false
    if (!consumeOnFinish.value) return
    // Пока шла анимация, могло прийти ещё одно уведомление той же пачки —
    // закрываем его вместе с остальными.
    void coverUnreadNotifications()
  }

  return {
    visible,
    runKey,
    handleCourseDonePush,
    handleNotificationRead,
    handleNotificationsRead,
    collectUnreadCourseDoneIds,
    showNow,
    finish
  }
}
