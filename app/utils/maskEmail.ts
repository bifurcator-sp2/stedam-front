// Маскировка email для экранов, которые может увидеть посторонний.
// Владелец узнаёт адрес по имени и первым символам, но целиком прочитать его нельзя.

const LOCAL_VISIBLE = 2
const HIDDEN = '••••'

/**
 * ivan.petrov@gmail.com -> iv••••@g••••.com
 * a@mail.ru            -> a••••@m••••.ru
 */
export function maskEmail(email: string): string {
  const value = email.trim()
  if (!value) return HIDDEN

  const at = value.lastIndexOf('@')
  if (at <= 0 || at === value.length - 1) return maskLocal(value)

  return `${maskLocal(value.slice(0, at))}@${maskDomain(value.slice(at + 1))}`
}

function maskLocal(local: string): string {
  if (!local) return HIDDEN
  return local.slice(0, LOCAL_VISIBLE) + HIDDEN
}

// Оставляем первую букву домена и TLD — так адрес узнаваем, но не читается.
function maskDomain(domain: string): string {
  const dot = domain.lastIndexOf('.')
  const name = dot > 0 ? domain.slice(0, dot) : domain
  const tld = dot > 0 ? domain.slice(dot) : ''
  if (!name) return HIDDEN + tld
  return name.slice(0, 1) + HIDDEN + tld
}
