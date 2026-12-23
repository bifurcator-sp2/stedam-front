// app/utils/apiErrorMessage.ts

interface ErrorLike {
  data?: {
    message?: unknown
    errors?: unknown
  }
  message?: unknown
}

/**
 * Достаёт читаемое сообщение из ошибки Laravel/useApi:
 * сначала первая ошибка валидации, затем message, затем fallback.
 */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  const err = (error && typeof error === 'object' ? error : {}) as ErrorLike
  const validationErrors = err.data?.errors

  if (validationErrors && typeof validationErrors === 'object') {
    const first = Object.values(validationErrors as Record<string, unknown>)
      .flat()
      .find(Boolean)
    if (first) return String(first)
  }

  const message = err.data?.message ?? err.message
  return typeof message === 'string' && message.trim() ? message : fallback
}
