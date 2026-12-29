<script setup lang="ts">
/**
 * Элемент списка уведомлений (см. NotificationListResource на бэкенде).
 * type — значение NotificationType: request | approved | rejected | done | error
 */
interface NotificationItem {
  id: string
  type: string
  data: Record<string, unknown>
  /** Локализованная дата уведомления («10 минут назад»). */
  date?: string
  /** Прочитано ли уведомление (с бэкенда). */
  read?: boolean
}

interface NotificationsMeta {
  current_page: number
  per_page: number
  has_more_pages: boolean
  from: number | null
  to: number | null
}

interface NotificationsResponse {
  data: NotificationItem[]
  meta: NotificationsMeta
  /** Справочник типов уведомлений: value => локализованное название. */
  types: Record<string, string>
  /** Справочник типов действий (data.type): value => локализованное название. */
  action_types: Record<string, string>
}

const api = useApi()
const route = useRoute()
const router = useRouter()
const toast = useToast()
// Счётчик непрочитанных для индикатора у аватара (UserAvatarMenu.vue).
const { refreshUnreadCount, unreadGrowthAt } = useNotifications()
// Праздничная анимация «Курс пройден» при прочтении уведомления CourseDone.
const courseDoneCelebration = useCourseDoneCelebration()

const PER_PAGE = 20

const currentSearch = computed(() => {
  const raw = route.query.search
  const v = Array.isArray(raw) ? raw[0] : raw
  return (v ?? '') as string
})

const currentPage = computed<number>({
  get() {
    const raw = route.query.page
    const v = Array.isArray(raw) ? raw[0] : raw
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : 1
  },
  set(page: number) {
    router.replace({ query: { ...route.query, page: String(page) } })
  }
})

// Если в layout есть GlobalSearch — локальный инпут скрывается,
// а поиск идёт через глобальный (плейсхолдер передаём ему).
const { active: globalSearchActive } = useGlobalSearchRegistration({
  placeholder: 'Поиск уведомлений'
})

const searchInput = ref(currentSearch.value)
const items = ref<NotificationItem[]>([])
const typesByName = ref<Record<string, string>>({})
const actionTypesByName = ref<Record<string, string>>({})
const loading = ref(false)
const error = ref<string | null>(null)
const meta = ref<NotificationsMeta | null>(null)
const markingAllRead = ref(false)
const deletingAll = ref(false)
const deleteAllOpen = ref(false)

// Защита от гонок: учитываем только ответ последнего запроса
let requestSeq = 0
let debounceTimer: ReturnType<typeof setTimeout> | null = null

async function loadNotifications() {
  const seq = ++requestSeq
  loading.value = true
  error.value = null

  try {
    const res = await api.get<NotificationsResponse>('/notifications', {
      params: {
        search: currentSearch.value || undefined,
        page: currentPage.value,
        per_page: PER_PAGE
      },
      refresh: true
    })

    if (seq !== requestSeq) return

    items.value = res.data
    meta.value = res.meta
    typesByName.value = res.types ?? {}
    actionTypesByName.value = res.action_types ?? {}
  } catch {
    if (seq !== requestSeq) return
    error.value = 'Не удалось загрузить уведомления'
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

function goToPage(page: number) {
  if (page < 1) return
  currentPage.value = page
}

// ==================== Тихий рефреш по push ====================
// Счётчик непрочитанных вырос (см. useNotifications.refreshAfterPush) — значит
// пришло новое уведомление. Если пользователь на первой странице, тихо
// перечитываем её; если уже листал дальше — не трогаем, иначе список
// «прыгнет» под ним. Цикла нет: перезагрузка списка счётчик не двигает,
// рост фиксируется только в refreshAfterPush (то есть только по push).
const GROWTH_REFRESH_DEBOUNCE_MS = 400
let growthRefreshTimer: ReturnType<typeof setTimeout> | null = null

watch(unreadGrowthAt, (at) => {
  if (!at) return
  if (currentPage.value !== 1) return

  // Пачка push подряд — один запрос.
  if (growthRefreshTimer) clearTimeout(growthRefreshTimer)
  growthRefreshTimer = setTimeout(() => {
    growthRefreshTimer = null
    // Пока ждали, пользователь мог уйти на другую страницу списка или
    // обновление уже идёт — пропускаем, следующий push вызовет новый рефреш.
    if (currentPage.value !== 1 || loading.value) return
    void loadNotifications()
  }, GROWTH_REFRESH_DEBOUNCE_MS)
})

watch(currentSearch, (val) => {
  if (val !== searchInput.value) {
    searchInput.value = val
  }
})

// Локальный fallback (если GlobalSearch нет в layout).
watch(searchInput, (val) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  if (globalSearchActive.value) return

  debounceTimer = setTimeout(() => {
    const term = val.trim()
    if (term.length > 0 && term.length < 3) return
    if (term === currentSearch.value) return

    router.push({
      query: { ...route.query, search: term || undefined, page: undefined }
    })
  }, 500)
})

function clearSearch() {
  searchInput.value = ''
  if (debounceTimer) clearTimeout(debounceTimer)

  if (currentSearch.value) {
    router.push({
      query: { ...route.query, search: undefined, page: undefined }
    })
  }
}

watch([currentPage, currentSearch], () => loadNotifications(), { immediate: true })

/** Уведомление с отчётом о пересечениях расписания (ScheduleNotification). */
function isScheduleConflictsReport(item: NotificationItem): boolean {
  return item.data?.type === 'ScheduleConflictsReport'
    || item.type === 'ScheduleConflictsReport'
}

/** Прочитанные на клиенте, но ещё не отправленные на сервер id. */
const pendingReadIds = new Set<string>()
let readSyncInFlight = false

/** Уведомление прочитано (показано на экране): помечаем и ставим в очередь отправки. */
function onRead(id: string) {
  const item = items.value.find(i => i.id === id)
  if (!item) return
  item.read = true
  pendingReadIds.add(id)

  // Уведомление о пройденном курсе стало прочитанным — показываем награду.
  // Остальные CourseDone из списка считаем частью той же пачки (1 раз за всех).
  if (item.type === 'CourseDone') {
    const siblingIds = items.value
      .filter(i => i.type === 'CourseDone' && i.id !== id)
      .map(i => i.id)
    courseDoneCelebration.handleNotificationRead(item, siblingIds)
  }
}

function onDeleted(id: string) {
  const item = items.value.find(i => i.id === id)
  if (!item) return

  // Ещё не отправленное на сервер прочтение тоже влияет на счётчик.
  const wasPendingRead = pendingReadIds.has(id)
  pendingReadIds.delete(id)

  if (!item.read || wasPendingRead) {
    void refreshUnreadCount()
  }

  items.value = items.value.filter(i => i.id !== id)

  // Пока в списке есть другие уведомления, страницу не перезапрашиваем.
  if (items.value.length) return

  if (currentPage.value > 1) {
    currentPage.value = currentPage.value - 1
    return
  }

  void loadNotifications()
}

/**
 * Отправка очереди прочитанности пачкой: PATCH /notifications
 * с notifications_ids[]. Успешные id убираем из очереди; при ошибке
 * оставляем до следующей попытки.
 */
async function flushReads() {
  if (readSyncInFlight || !pendingReadIds.size) return
  readSyncInFlight = true
  const ids = [...pendingReadIds]
  try {
    await api.patch('/notifications', {
      notifications_ids: ids
    }, { silent: true })
    ids.forEach(id => pendingReadIds.delete(id))
    // Прочитали — сразу гасим индикатор на аватаре (без ожидания перезагрузки).
    void refreshUnreadCount()
  } catch {
    // Оставим id в очереди — повторим на следующем тике.
  } finally {
    readSyncInFlight = false
  }
}

// ==================== Действия со всеми уведомлениями ====================

async function markAllRead() {
  if (markingAllRead.value || deletingAll.value) return
  markingAllRead.value = true

  try {
    // Собираем непрочитанные CourseDone до отметки: после read-all сервер
    // уже не отдаст их как непрочитанные. Нужно, чтобы награда показалась,
    // когда пользователь «прочитал все» и среди них были пройденные курсы.
    const courseDoneIds = await courseDoneCelebration.collectUnreadCourseDoneIds()

    const res = await api.patch<{ updated: number }>('/notifications/read-all')

    // Ответы уже начатых GET-запросов списка больше не актуальны.
    requestSeq += 1
    pendingReadIds.clear()
    items.value.forEach((item) => {
      item.read = true
    })
    courseDoneCelebration.handleNotificationsRead(courseDoneIds)
    void refreshUnreadCount()
    await loadNotifications()

    toast.add({
      title: 'Все уведомления прочитаны',
      description: res.updated
        ? `Отмечено: ${res.updated}`
        : 'Непрочитанных уведомлений не было',
      color: 'success',
      icon: 'i-lucide-check-check'
    })
  } catch {
    // Ошибка уже показана тостом в useApi.
  } finally {
    markingAllRead.value = false
  }
}

async function deleteAll(close: () => void) {
  if (deletingAll.value || markingAllRead.value) return
  deletingAll.value = true

  try {
    const res = await api.delete<{ deleted: number }>('/notifications')

    // Ответы уже начатых GET-запросов списка больше не актуальны.
    requestSeq += 1
    pendingReadIds.clear()
    items.value = []
    meta.value = null
    error.value = null
    close()
    void refreshUnreadCount()

    if (currentPage.value !== 1) {
      currentPage.value = 1
    } else {
      await loadNotifications()
    }

    toast.add({
      title: res.deleted ? 'Уведомления удалены' : 'Уведомлений не было',
      description: res.deleted ? `Удалено: ${res.deleted}` : undefined,
      color: 'success',
      icon: 'i-lucide-trash-2'
    })
  } catch {
    // Ошибка уже показана тостом в useApi.
  } finally {
    deletingAll.value = false
  }
}

let readSyncTimer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  readSyncTimer = setInterval(flushReads, 1000)
})

onBeforeUnmount(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
  if (growthRefreshTimer) {
    clearTimeout(growthRefreshTimer)
    growthRefreshTimer = null
  }
  if (readSyncTimer) {
    clearInterval(readSyncTimer)
    readSyncTimer = null
  }
  // Не теряем очередь при уходе со страницы.
  flushReads()
})
</script>

<template>
  <!-- Не короче вьюпорта, даже когда контента нет или идёт загрузка -->
  <div class="flex flex-col min-h-dvh bg-[var(--ui-bg,#ffffff)]">
    <main class="flex-1 flex flex-col px-4 py-6">
      <div class="mx-auto w-full max-w-md">
        <h1 class="text-xl font-semibold text-[var(--ui-text-highlighted,#111827)]">
          Уведомления
        </h1>

        <!-- Поиск (локальный fallback, если GlobalSearch нет в layout) -->
        <div
          v-if="!globalSearchActive"
          class="relative mt-4"
        >
          <UIcon
            name="i-lucide-search"
            class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ui-text-muted,#9ca3af)]"
          />
          <input
            v-model="searchInput"
            type="text"
            inputmode="search"
            placeholder="Поиск уведомлений"
            class="w-full rounded-xl border border-[var(--ui-border,#e5e7eb)] bg-[var(--ui-bg,#ffffff)] py-2.5 pl-9 pr-9 text-sm text-[var(--ui-text-highlighted,#111827)] outline-none transition focus:border-[var(--ui-primary,#4f46e5)]"
          >
          <button
            v-if="searchInput"
            type="button"
            class="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--ui-text-muted,#9ca3af)] hover:text-[var(--ui-text-highlighted,#111827)]"
            aria-label="Очистить"
            @click="clearSearch"
          >
            <UIcon name="i-lucide-x" class="size-4" />
          </button>
        </div>

        <!-- Действия со всеми уведомлениями -->
        <div class="mt-3 flex items-center justify-end gap-1.5">
          <UButton
            icon="i-lucide-check-check"
            color="neutral"
            variant="soft"
            size="xs"
            square
            aria-label="Прочитать все"
            title="Прочитать все"
            :loading="markingAllRead"
            :disabled="deletingAll"
            @click="markAllRead"
          />
          <UButton
            icon="i-lucide-trash-2"
            color="error"
            variant="soft"
            size="xs"
            square
            aria-label="Удалить все"
            title="Удалить все"
            :loading="deletingAll"
            :disabled="markingAllRead"
            @click="deleteAllOpen = true"
          />
        </div>

        <!-- Список -->
        <div class="mt-3 flex flex-col gap-1.5">
          <div v-if="loading && !items.length" class="flex items-center justify-center gap-2 py-6 text-sm text-[var(--ui-text-muted,#6b7280)]">
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
            Загрузка…
          </div>

          <p v-else-if="error" class="py-4 text-center text-sm text-[var(--ui-color-error,#dc2626)]">
            {{ error }}
          </p>

          <p v-else-if="!items.length" class="py-4 text-center text-sm text-[var(--ui-text-muted,#6b7280)]">
            Уведомлений нет
          </p>

          <template v-else>
            <CabinetNotificationWrapper
              v-for="item in items"
              :key="item.id"
              :item="item"
              :action-types="actionTypesByName"
              :types="typesByName"
              @read="onRead"
              @deleted="onDeleted"
            >
              <!-- Заявка на действие (RequestedAction) — отдельный шаблон -->
              <CabinetNotificationTypesRequestedAction
                v-if="item.type === 'RequestedAction'"
                :item="item"
                @decided="loadNotifications()"
              />

              <!-- Запись на курс (CourseAssignment) — отдельный шаблон -->
              <CabinetNotificationTypesCourseAssignment
                v-else-if="item.type === 'CourseAssignment'"
                :item="item"
              />

              <!-- Курс пройден (CourseDone) — отдельный шаблон -->
              <CabinetNotificationTypesCourseDone
                v-else-if="item.type === 'CourseDone'"
                :item="item"
              />

              <!-- Ученик завершил урок (studentDoneLearn) — отдельный шаблон -->
              <CabinetNotificationTypesStudentDoneLearn
                v-else-if="item.type === 'studentDoneLearn'"
                :item="item"
              />

              <!-- Ученик получил отметку (studentGradedLearn) — отдельный шаблон -->
              <CabinetNotificationTypesStudentGradedLearn
                v-else-if="item.type === 'studentGradedLearn'"
                :item="item"
              />

              <!-- Пересечения в расписании (ScheduleConflictsReport) — отдельный шаблон -->
              <CabinetNotificationTypesScheduleConflictsReport
                v-else-if="isScheduleConflictsReport(item)"
                :item="item"
              />

              <!-- Обычное уведомление -->
              <CabinetNotificationTypesFallback
                v-else
                :item="item"
              />
            </CabinetNotificationWrapper>
          </template>

          <AppPagination
            :page="currentPage"
            :per-page="PER_PAGE"
            :meta="meta"
            @update:page="goToPage"
          />
        </div>
      </div>
    </main>

    <UModal
      v-model:open="deleteAllOpen"
      title="Удалить все уведомления?"
      description="Все уведомления будут удалены без возможности восстановления."
    >
      <template #footer="{ close }">
        <div class="flex w-full items-center justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Отмена"
            :disabled="deletingAll"
            @click="close"
          />
          <UButton
            color="error"
            icon="i-lucide-trash-2"
            label="Удалить все"
            :loading="deletingAll"
            @click="deleteAll(close)"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<style scoped>

</style>
