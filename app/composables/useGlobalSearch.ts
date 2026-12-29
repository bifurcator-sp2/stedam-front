import { computed, inject, onBeforeUnmount, provide, ref, toValue } from 'vue'
import type { ComputedRef, InjectionKey, MaybeRefOrGetter, Ref } from 'vue'

export interface GlobalSearchRegistrationOptions {
  /** Плейсхолдер, который показывается в глобальном поиске. */
  placeholder?: MaybeRefOrGetter<string>
  /** Приоритет при нескольких регистрациях на странице: больше — важнее. */
  priority?: MaybeRefOrGetter<number>
  /** Можно временно отключить регистрацию (например, у встроенного поиска). */
  enabled?: MaybeRefOrGetter<boolean>
}

interface GlobalSearchRegistration {
  id: number
  placeholder: MaybeRefOrGetter<string>
  priority: MaybeRefOrGetter<number>
  enabled: MaybeRefOrGetter<boolean>
}

interface GlobalSearchContext {
  /** Количество смонтированных экземпляров GlobalSearch. */
  hosts: Ref<number>
  registrations: Ref<GlobalSearchRegistration[]>
  register: (options: GlobalSearchRegistrationOptions) => () => void
}

const GLOBAL_SEARCH_KEY: InjectionKey<GlobalSearchContext> = Symbol('global-search')

/**
 * Создаёт и провайдит состояние глобального поиска.
 * Вызывается в layout main, чтобы GlobalSearch и страничные компоненты
 * работали с одним реестром (provide/inject).
 */
export function provideGlobalSearch(): GlobalSearchContext {
  const hosts = ref(0)
  const registrations = ref<GlobalSearchRegistration[]>([])
  let nextId = 0

  function register(options: GlobalSearchRegistrationOptions = {}) {
    const registration: GlobalSearchRegistration = {
      id: ++nextId,
      placeholder: options.placeholder ?? '',
      priority: options.priority ?? 0,
      enabled: options.enabled ?? true
    }

    registrations.value = [...registrations.value, registration]

    return () => {
      registrations.value = registrations.value.filter(item => item.id !== registration.id)
    }
  }

  const context: GlobalSearchContext = { hosts, registrations, register }
  provide(GLOBAL_SEARCH_KEY, context)
  return context
}

/**
 * Используется самим GlobalSearch: отмечает его присутствие в layout
 * и возвращает видимость/плейсхолдер из активных регистраций.
 * Без provideGlobalSearch (другой layout) возвращает null.
 */
export function useGlobalSearch() {
  const context = inject(GLOBAL_SEARCH_KEY, null)
  if (!context) return null

  context.hosts.value += 1
  onBeforeUnmount(() => {
    context.hosts.value = Math.max(0, context.hosts.value - 1)
  })

  const activeRegistrations = computed(() =>
    context.registrations.value
      .filter(item => toValue(item.enabled) !== false)
      .sort((a, b) =>
        toValue(b.priority) - toValue(a.priority) || b.id - a.id
      )
  )

  return {
    visible: computed(() =>
      context.hosts.value > 0 && activeRegistrations.value.length > 0
    ),
    placeholder: computed(() => {
      const first = activeRegistrations.value[0]
      return first ? toValue(first.placeholder) || '' : ''
    })
  }
}

/**
 * Регистрирует страничный поиск в глобальном.
 * Возвращает active: пока true — локальный инпут нужно скрыть.
 * Если GlobalSearch в текущем layout нет, active всегда false.
 */
export function useGlobalSearchRegistration(options: GlobalSearchRegistrationOptions = {}): {
  active: ComputedRef<boolean>
} {
  const context = inject(GLOBAL_SEARCH_KEY, null)

  if (!context) {
    return {
      active: computed(() => false)
    }
  }

  const unregister = context.register(options)
  onBeforeUnmount(unregister)

  const active = computed(() =>
    context.hosts.value > 0 && toValue(options.enabled) !== false
  )

  return { active }
}
