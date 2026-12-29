// app/plugins/browser-push.client.ts
//
// Триггер подписки «по входу» (см. docs/browser-push-spec.md §4.3):
// если пользователь авторизован и браузер уже разрешил уведомления —
// тихо (без запроса разрешения) обновляем/создаём push-подписку.
//
// Плюс единая точка разбора push-сообщений от Service Worker (public/sw.js).
import { watch } from 'vue'

/** Служебный сигнал «учитель изменил штрихи-комментарии» (spec §2.7). */
const LESSON_COMMENTS_PREFIX = 'LessonCommentsChanged:'
/** Служебные сигналы учителю о действии ученика (spec §2.8). */
const LEARN_SAVED_PREFIX = 'learnSaved:'
const LEARN_DONE_PREFIX = 'learnDone:'

export default defineNuxtPlugin(() => {
  const { user } = useSanctumAuth()
  const { syncOnLogin, refreshState } = useBrowserPush()
  const { refreshAfterPush } = useNotifications()
  const learnApi = useLearnApi()
  const { handleCourseDonePush } = useCourseDoneCelebration()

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
  // показываем — разбираем payload и тихо обновляем данные приложения.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type !== 'push') return

      const payload = event.data.payload as
        | { type?: unknown, data?: { lesson_id?: unknown, learn_id?: unknown } }
        | undefined
      const type = typeof payload?.type === 'string' ? payload.type : ''

      // Служебный сигнал: учитель изменил штрихи-комментарии к доскам заданий.
      // Перезапрашиваем их с сервера и публикуем для открытой страницы
      // прохождения (LearnProcessor применит слой комментариев к доскам).
      if (type.startsWith(LESSON_COMMENTS_PREFIX)) {
        const lessonId = Number(type.slice(LESSON_COMMENTS_PREFIX.length))
        const learnId = Number(payload?.data?.learn_id)
        if (Number.isFinite(lessonId)) {
          void learnApi.syncLessonComments(
            lessonId,
            Number.isFinite(learnId) ? learnId : null
          )
        }
        return
      }

      // Сигналы учителю: ученик сохранил ответы (learnSaved) или отправил
      // работу на проверку (learnDone). Данные не кэшируем — открытая страница
      // /app/grade/<learn_id> сама тихо перечитает прохождение.
      if (type.startsWith(LEARN_SAVED_PREFIX) || type.startsWith(LEARN_DONE_PREFIX)) {
        const isDone = type.startsWith(LEARN_DONE_PREFIX)
        const prefix = isDone ? LEARN_DONE_PREFIX : LEARN_SAVED_PREFIX
        const learnId = Number(type.slice(prefix.length)) || Number(payload?.data?.learn_id)
        if (Number.isFinite(learnId) && learnId > 0) {
          learnApi.notifyLearnActivity(learnId, isDone)
        }
        return
      }

      // Завершение курса (spec §2.11): если вкладка активна — сразу показываем
      // полноэкранную праздничную анимацию. Если вкладка в фоне — анимация
      // откроется позже, когда уведомление CourseDone станет прочитанным
      // (см. MyNotifications.vue и useCourseDoneCelebration).
      if (type === 'CourseDone') {
        void refreshAfterPush()
        handleCourseDonePush(payload)
        return
      }

      // Обычное NewNotifications: обновляем счётчик непрочитанных у аватара;
      // если он вырос и открыт список уведомлений — тот перечитает первую страницу.
      void refreshAfterPush()
    })
  }
})
