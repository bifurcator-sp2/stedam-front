// app/composables/useProfile.ts
import type { UserData, UserDataPayload } from './useUserDataApi'

export const useProfile = () => {
  const { user, refreshIdentity } = useAuth()
  const api = useUserDataApi()

  // Глобальное состояние для данных профиля
  const userData = useState<UserData | null>('profile.userData', () => null)
  const loading = useState<boolean>('profile.loading', () => false)
  const loaded = useState<boolean>('profile.loaded', () => false)

  /**
   * Загрузка профиля (защищена от повторных запросов)
   */
  async function fetchUserData(force = false) {
    if (!user.value) return null
    if (loaded.value && !force) return userData.value
    if (loading.value) return userData.value

    loading.value = true
    try {
      userData.value = await api.show()
      loaded.value = true
    } catch (e) {
      console.error('Failed to fetch user data', e)
    } finally {
      loading.value = false
    }
    return userData.value
  }

  /**
   * Сохранение настроек и данных профиля
   */
  async function saveUserData(payload: UserDataPayload) {
    loading.value = true
    try {
      const updated = await api.save(payload)
      userData.value = updated

      // Синхронизируем Sanctum (если обновился direction, он подтянется в useAuth)
      await refreshIdentity()

      return updated
    } finally {
      loading.value = false
    }
  }

  /** Обновляет аватар в общем состоянии после ответа сервера. */
  function applyAvatar(avatar: UserData['avatar']) {
    if (userData.value) {
      userData.value = { ...userData.value, avatar }
    }
  }

  /** Загрузить новый аватар и сразу применить его. */
  async function uploadAvatar(file: Blob) {
    const res = await api.uploadAvatar(file)
    applyAvatar(res.avatar)
    return res
  }

  /** Пересоздать случайный аватар и сразу применить его. */
  async function regenerateAvatar() {
    const res = await api.regenerateAvatar()
    applyAvatar(res.avatar)
    return res
  }

  /**
   * Хелпер для обновления только куска settings (например, Ink)
   */
  async function updateInkSettings(inkData: Record<string, any>) {
    if (!userData.value) return
    const payload = {
      settings: {
        ...userData.value.settings,
        ink: {
          ...(userData.value.settings?.ink || {}),
          ...inkData
        }
      }
    }
    return await saveUserData(payload)
  }

  return {
    user,
    userData,
    loading,
    loaded,
    fetchUserData,
    saveUserData,
    uploadAvatar,
    regenerateAvatar,
    updateInkSettings,
  }
}
