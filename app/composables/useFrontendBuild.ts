// app/composables/useFrontendBuild.ts
//
// Подпись текущей сборки фронта для страницы профиля: версия из version.json
// (его пишет @xiaobailong/web-update-notice-plugin) и дата сборки в ISO 8601.

interface FrontendBuildInfo {
  /** Версия сборки из version.json — у плагина это Date.now() момента сборки. */
  version: string
  /** Дата сборки в ISO 8601 или null. */
  createdAt: string | null
}

/** Приводит дату (ms или строку) к ISO 8601; на мусоре возвращает null. */
function toIsoDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  const date = new Date(value as string | number)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export const useFrontendBuild = () => {
  // Сборка одна на всё приложение: считаем один раз и переиспользуем.
  const build = useState<FrontendBuildInfo>('frontend.build', () => ({ version: '', createdAt: null }))

  if (import.meta.server || build.value.version) return build

  const baseURL = useRuntimeConfig().app.baseURL
  // ?t= — как в самом плагине: чтобы браузер/прокси не отдали закешированный ответ.
  fetch(`${baseURL}version.json?t=${Date.now()}`, { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) return null
      const { version } = await response.json() as { version?: string }
      if (!version) return null
      // Дата — из свойств самого version.json (Last-Modified). Если сервер его
      // не отдал, берём из версии: плагин кладёт туда Date.now() сборки.
      const createdAt = toIsoDate(response.headers.get('last-modified')) ?? toIsoDate(Number(version))
      return { version, createdAt }
    })
    .then((info) => {
      if (info) build.value = info
    })
    .catch(() => {
      // Подпись сборки не критична — молча остаёмся без неё.
    })

  return build
}
