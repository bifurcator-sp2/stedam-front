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

export interface UserDataPayload {
  avatar?: string | null,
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

  return { show, save, destroy, countries, searchCities }
}
