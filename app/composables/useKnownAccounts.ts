// Простой менеджер аккаунтов: запоминаем на устройстве тех, кто уже успешно
// входил, и показываем последние KNOWN_ACCOUNTS_LIMIT штук для быстрого входа
// по одноразовому коду. Данные не уходят на сервер и лежат в localStorage.

export interface KnownAccount {
  email: string
  name: string
  lastLoginAt: number
}

const STORAGE_KEY = 'stedam:known-accounts:v1'
export const KNOWN_ACCOUNTS_LIMIT = 5

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function fallbackName(email: string): string {
  return email.split('@')[0] || email
}

// Приводим данные из localStorage к безопасному виду: отбрасываем мусор,
// дубликаты и лишние записи, свежие держим сверху.
function sanitizeAccounts(value: unknown): KnownAccount[] {
  if (!Array.isArray(value)) return []

  const result: KnownAccount[] = []
  const seen = new Set<string>()

  for (const item of value) {
    if (!item || typeof item !== 'object') continue

    const raw = item as Partial<KnownAccount>
    const email = typeof raw.email === 'string' ? normalizeEmail(raw.email) : ''
    if (!email.includes('@') || seen.has(email)) continue
    seen.add(email)

    const name = typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : fallbackName(email)
    const lastLoginAt = typeof raw.lastLoginAt === 'number' && Number.isFinite(raw.lastLoginAt)
      ? raw.lastLoginAt
      : 0

    result.push({ email, name, lastLoginAt })
  }

  return result
    .sort((a, b) => b.lastLoginAt - a.lastLoginAt)
    .slice(0, KNOWN_ACCOUNTS_LIMIT)
}

export function useKnownAccounts() {
  const accounts = useLocalStorage<KnownAccount[]>(STORAGE_KEY, [], {
    serializer: {
      read: (raw) => {
        try {
          return sanitizeAccounts(JSON.parse(raw))
        } catch {
          return []
        }
      },
      write: value => JSON.stringify(value)
    }
  })

  // Вызывать только после успешного входа: имя берём из ответа сервера.
  function remember(input: { email?: string | null, name?: string | null }) {
    const email = normalizeEmail(input.email ?? '')
    if (!email.includes('@')) return

    const name = input.name?.trim() || fallbackName(email)
    const rest = accounts.value.filter(item => item.email !== email)

    accounts.value = [
      { email, name, lastLoginAt: Date.now() },
      ...rest
    ].slice(0, KNOWN_ACCOUNTS_LIMIT)
  }

  return { accounts, remember }
}
