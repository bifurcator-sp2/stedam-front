// app/plugins/course-done-test-hotkey.client.ts
//
// ВРЕМЕННЫЙ тестовый показ праздничной анимации «Курс пройден»
// по Ctrl+Alt+Shift+U (тройная модификация не занята хоткеями браузеров).
// Нужен только для быстрой проверки; чтобы убрать — удалить этот файл целиком.
export default defineNuxtPlugin(() => {
  const { showNow } = useCourseDoneCelebration()

  function onKeydown(event: KeyboardEvent): void {
    // Только Ctrl+Alt+Shift (без Windows/Command/Meta).
    if (!event.ctrlKey || !event.altKey || !event.shiftKey || event.metaKey) return
    // event.code — физическая клавиша U, не зависит от раскладки (RU/EN).
    if (event.code !== 'KeyU') return

    event.preventDefault()
    if (event.repeat) return
    // false — тестовый показ не влияет на непрочитанные уведомления.
    showNow(false)
  }

  window.addEventListener('keydown', onKeydown)
})
