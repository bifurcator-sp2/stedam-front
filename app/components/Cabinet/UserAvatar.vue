<script setup lang="ts">
import type { UserAvatar as UserAvatarData } from '~/composables/useUserDataApi'

/**
 * Аватар пользователя в кружке.
 *
 * Если сервер вернул аватар (`/api/user-data` → `avatar`), показываем его
 * (для маленьких мест — `thumbnail`, иначе `url`). Если аватара нет или файл
 * не загрузился — показываем fallback: иконку или инициалы. Размер задаётся
 * классом на корне компонента, поэтому аватар занимает ровно место иконки.
 */
const props = defineProps<{
  /** Аватар с сервера; строка поддержана для старых данных. */
  avatar?: UserAvatarData | string | null
  /** Имя пользователя для `alt`. */
  name?: string | null
  /** Иконка-заглушка, если аватара нет. */
  fallbackIcon?: string
  /** Инициалы-заглушка, если не задана иконка. */
  initials?: string
  /** Для крупного аватара (профиль) брать полное изображение `url`. */
  full?: boolean
}>()

const failed = ref(false)

const src = computed(() => {
  const avatar = props.avatar
  if (!avatar) return null
  if (typeof avatar === 'string') return avatar
  return props.full ? avatar.url : (avatar.thumbnail ?? avatar.url)
})

watch(src, () => {
  failed.value = false
})
</script>

<template>
  <span class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full">
    <img
      v-if="src && !failed"
      :src="src"
      :alt="name ?? 'Аватар'"
      class="size-full object-cover"
      @error="failed = true"
    >
    <slot v-else>
      <UIcon
        v-if="fallbackIcon"
        :name="fallbackIcon"
        class="size-full"
      />
      <span v-else>{{ initials || '?' }}</span>
    </slot>
  </span>
</template>
