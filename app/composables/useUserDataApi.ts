// app/composables/useUserDataApi.ts

export type CityStatus = 'verified' | 'unverified' | 'manual'

/** Единая схема города из docs/city-resolution-api-spec.md §2.2. */
export interface City {
  name: string
  region?: string | null
  country_code?: string | null
  source: string
  source_id?: string | null
  source_id_type?: string | null
  lat?: number | null
  lon?: number | null
  status?: CityStatus | null
  raw?: string | null
  resolved_at?: string | null
}

export interface CitySearchMeta {
  country_code: string
  provider: string
  query: string
  limit: number
  count: number
}

export interface CitySearchResponse {
  data: City[]
  meta: CitySearchMeta
}

/** Аватар пользователя из /api/user-data (docs/user-avatar-api-spec.md). */
export interface UserAvatar {
  /** Полное изображение (у загруженных до 1024×1024, у дефолтных — SVG). */
  url: string
  /** Иконка (256×256; у дефолтных SVG может совпадать с url). */
  thumbnail: string | null
}

export interface UserData {
  id: number
  user_id: number
  first_name: string | null
  last_name: string | null
  middle_name: string | null
  full_name: string | null
  birth_year: number | null
  age: number | null
  gender: 'male' | 'female' | null
  country_id: number | null
  city: City | null
  direction?: 'ltr' | 'rtl'
  avatar: UserAvatar | null
  country: {
    id: number
    iso2: string
    iso3: string | null
    name: string
  } | null
  settings: {
    use_global_search_on_desktops?: boolean
    ink?: {
      penSize: number
      eraserSize: number
      bg: 'none' | 'lined' | 'grid' | 'dots'
      bgOpacity: number
      bgScale: number
      bgColor: string
    }
    [key: string]: any // Для будущих расширений
  }
  created_at: string
  updated_at: string
}

export interface AvatarResponse {
  user_id: number
  avatar: UserAvatar | null
}

export interface UserDataPayload {
  avatar?: UserAvatar | null,
  first_name?: string | null
  last_name?: string | null
  middle_name?: string | null
  birth_year?: number | null
  gender?: 'male' | 'female' | null
  country_id?: number | null
  city?: City | null
  direction?: 'ltr' | 'rtl'
  settings?: {
    ink?: Record<string, any>
    [key: string]: any
  }
}

export interface Country {
  id: number
  iso2: string
  iso3: string | null
  city_provider?: string | null
  is_active?: boolean
  name: string
}

export const useUserDataApi = () => {
  const config = useRuntimeConfig()
  const baseURL = config.public.apiBase
  // Для мутаций используем общий клиент: он добавляет Sanctum/CSRF-заголовки.
  const api = useApi()

  async function show(): Promise<UserData | null> {
    try {
      return await $fetch<UserData>('/user-data', {
        baseURL,
        headers: { Accept: 'application/json' },
        credentials: 'include',
      })
    } catch (e: any) {
      if (e?.response?.status === 404 || e?.status === 404) return null
      throw e
    }
  }

  async function save(payload: UserDataPayload): Promise<UserData> {
    return await $fetch<UserData>('/user-data', {
      baseURL,
      method: 'PUT',
      body: payload,
      headers: { Accept: 'application/json' },
      credentials: 'include',
    })
  }

  async function destroy(): Promise<void> {
    await $fetch('/user-data', {
      baseURL,
      method: 'DELETE',
      headers: { Accept: 'application/json' },
      credentials: 'include',
    })
  }

  /**
   * Загрузка нового аватара (POST /api/user/avatar).
   * Файл уходит в поле `avatar` как multipart/form-data.
   */
  async function uploadAvatar(file: Blob, fileName = 'avatar.jpg'): Promise<AvatarResponse> {
    const form = new FormData()
    form.append('avatar', file, fileName)
    return await api.post<AvatarResponse>('/user/avatar', form)
  }

  /** Пересоздать случайный (дефолтный) аватар по ролям/полу. */
  async function regenerateAvatar(): Promise<AvatarResponse> {
    return await api.post<AvatarResponse>('/user/avatar/regenerate')
  }

  // Справочник стран для селекта
  async function countries(): Promise<Country[]> {
    return await $fetch<Country[]>('/countries', {
      baseURL,
      headers: { Accept: 'application/json' },
      credentials: 'include',
    })
  }

  /**
   * Поиск городов по стране (docs/city-resolution-api-spec.md §5.2).
   * Провайдер выбирает бэкенд — фронт передаёт только ISO2 страны и строку.
   */
  async function searchCities(country: string, query: string, limit = 10): Promise<CitySearchResponse> {
    return await $fetch<CitySearchResponse>('/cities/search', {
      baseURL,
      params: { country, q: query, limit },
      headers: { Accept: 'application/json' },
      credentials: 'include',
    })
  }

  return { show, save, destroy, uploadAvatar, regenerateAvatar, countries, searchCities }
}
