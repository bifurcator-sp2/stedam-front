<!-- app/components/forms/UserDataForm.vue -->
<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '#ui/types'
import type { City } from '~/composables/useUserDataApi'

// label — служебное поле для USelectMenu; в user_data.city не отправляется.
interface CityOption extends City {
  label: string
}

interface UserDataFormState {
  first_name: string
  last_name: string
  middle_name: string
  birth_year: number | null
  gender: 'male' | 'female' | undefined
  country_id: number | undefined
  city: CityOption | null
  direction: 'ltr' | 'rtl'
}

const { t } = useI18n()
const { countries, searchCities } = useUserDataApi()
const { user: authUser } = useSanctumAuth<{ name?: string | null }>()
const { direction: authDirection } = useAuth()

// Глобальный стор профиля
const { userData, saveUserData } = useProfile()

// Загрузка стран
const { data: countryOptions } = await useAsyncData('countries-list', () => countries())

function cityLabel(city: City): string {
  return city.region ? `${city.name}, ${city.region}` : city.name
}

function toCityOption(city: City): CityOption {
  return { ...city, label: cityLabel(city) }
}

function toCity(option: CityOption): City {
  const city: City & { label?: string } = { ...option }
  delete city.label
  return city
}

const initialCity = userData.value?.city
const initialStateCity = initialCity && typeof initialCity === 'object'
  ? toCityOption(initialCity)
  : null

// Локальный стейт формы (инициализируется из глобального профиля)
const state = reactive<UserDataFormState>({
  first_name: userData.value?.first_name ?? '',
  last_name: userData.value?.last_name ?? '',
  middle_name: userData.value?.middle_name ?? '',
  birth_year: userData.value?.birth_year ?? null,
  gender: userData.value?.gender ?? undefined,
  country_id: userData.value?.country_id ?? undefined,
  city: initialStateCity,
  direction: userData.value?.direction ?? authDirection.value ?? 'ltr',
})

const selectedCountry = computed(() =>
  countryOptions.value?.find(country => country.id === state.country_id) ?? null,
)

const genderOptions = computed(() => [
  { label: t('profile.gender.male'), value: 'male' },
  { label: t('profile.gender.female'), value: 'female' },
])

const directionOptions = computed(() => [
  { label: t('profile.direction.ltr'), value: 'ltr' },
  { label: t('profile.direction.rtl'), value: 'rtl' },
])

// ==================== Поиск города ====================
const citySearchTerm = ref('')
const cityOptions = ref<CityOption[]>([])
const citySearchLoading = ref(false)
const citySearchError = ref(false)

let citySearchTimer: ReturnType<typeof setTimeout> | null = null
let citySearchRequestId = 0

function resetCitySearch() {
  if (citySearchTimer) {
    clearTimeout(citySearchTimer)
    citySearchTimer = null
  }
  citySearchRequestId += 1
  citySearchTerm.value = ''
  cityOptions.value = []
  citySearchLoading.value = false
  citySearchError.value = false
}

async function loadCityOptions(query: string, countryCode: string) {
  const requestId = ++citySearchRequestId
  citySearchLoading.value = true
  citySearchError.value = false

  try {
    const response = await searchCities(countryCode, query, 10)
    if (requestId !== citySearchRequestId) return
    cityOptions.value = response.data.map(toCityOption)
  } catch (error) {
    if (requestId !== citySearchRequestId) return
    cityOptions.value = []
    citySearchError.value = true
    console.error('Failed to search cities', error)
  } finally {
    if (requestId === citySearchRequestId) citySearchLoading.value = false
  }
}

// География города привязана к стране: при её смене сбрасываем выбор.
watch(() => state.country_id, (newId, oldId) => {
  if (newId === oldId) return
  state.city = null
  resetCitySearch()
})

// Серверный поиск с debounce 300 мс и минимум 2 символами (§7 спеки).
watch(citySearchTerm, (term) => {
  if (citySearchTimer) {
    clearTimeout(citySearchTimer)
    citySearchTimer = null
  }
  citySearchRequestId += 1
  citySearchError.value = false

  const country = selectedCountry.value
  const query = term.trim()

  if (!country || query.length < 2) {
    cityOptions.value = []
    citySearchLoading.value = false
    return
  }

  // Старые результаты не должны выбираться под новый запрос.
  cityOptions.value = []
  citySearchLoading.value = true
  citySearchTimer = setTimeout(() => {
    citySearchTimer = null
    void loadCityOptions(query, country.iso2)
  }, 300)
})

const cityEmptyMessage = computed(() => {
  if (!selectedCountry.value) return t('profile.city.search_country')
  if (citySearchError.value) return t('profile.city.search_error')
  if (citySearchLoading.value) return t('profile.city.searching')
  if (citySearchTerm.value.trim().length < 2) return t('profile.city.min_length')
  return t('profile.city.not_found')
})

// Валидация
function validate(state: UserDataFormState): FormError[] {
  const errors: FormError[] = []
  if (state.birth_year && (state.birth_year < 1900 || state.birth_year > new Date().getFullYear())) {
    errors.push({
      path: 'birth_year',
      message: t('profile.validation.birth_year'),
    })
  }
  return errors
}

const loading = ref(false)
const toast = useToast()

async function onSubmit(event: FormSubmitEvent<typeof state>) {
  loading.value = true
  try {
    await saveUserData({
      first_name: event.data.first_name || null,
      last_name: event.data.last_name || null,
      middle_name: event.data.middle_name || null,
      birth_year: event.data.birth_year || null,
      gender: event.data.gender || null,
      country_id: event.data.country_id || null,
      city: event.data.city ? toCity(event.data.city) : null,
      direction: event.data.direction || 'ltr',
      // Настройки ввода теперь редактируются на странице /settings.
      // Отправляем их без изменений, чтобы сохранение профиля их не затерло.
      settings: userData.value?.settings,
    })

    toast.add({ title: t('profile.messages.saved'), color: 'success' })
  } catch (e: any) {
    toast.add({
      title: t('profile.messages.save_error'),
      description: e?.data?.message ?? t('profile.messages.unknown_error'),
      color: 'error',
    })
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="w-full flex flex-col gap-6">
    <UCard variant="subtle">
      <template #header>
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-user" class="w-6 h-6 text-primary" />
          <div>
            <h3 class="font-semibold text-highlighted">{{ t('profile.title') }}</h3>
            <p class="text-sm text-muted">{{ t('profile.subtitle', { name: authUser?.name ?? '' }) }}</p>
          </div>
        </div>
      </template>

      <UForm :state="state" :validate="validate" class="space-y-6" @submit="onSubmit">
        <!-- Основные данные -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <UFormField :label="t('profile.fields.last_name')" name="last_name">
            <UInput v-model="state.last_name" class="w-full" />
          </UFormField>
          <UFormField :label="t('profile.fields.first_name')" name="first_name">
            <UInput v-model="state.first_name" class="w-full" />
          </UFormField>
          <UFormField :label="t('profile.fields.middle_name')" name="middle_name">
            <UInput v-model="state.middle_name" class="w-full" />
          </UFormField>
          <UFormField :label="t('profile.fields.birth_year')" name="birth_year">
            <UInput v-model.number="state.birth_year" type="number" :min="1900" :max="new Date().getFullYear()" class="w-full" />
          </UFormField>
          <UFormField :label="t('profile.fields.gender')" name="gender">
            <USelect v-model="state.gender" :items="genderOptions" :placeholder="t('profile.placeholders.gender')" class="w-full" />
          </UFormField>
          <UFormField :label="t('profile.fields.country')" name="country_id" class="md:col-span-2">
            <USelectMenu
              v-model="state.country_id" :items="countryOptions ?? []" value-key="id" label-key="name"
              :search-input="{ placeholder: t('profile.placeholders.search') }" :placeholder="t('profile.placeholders.country')"
              searchable class="w-full"
            />
          </UFormField>
          <UFormField :label="t('profile.fields.city')" name="city" class="md:col-span-2">
            <USelectMenu
              v-model="state.city"
              v-model:search-term="citySearchTerm"
              :items="cityOptions"
              label-key="label"
              :ignore-filter="true"
              :disabled="!selectedCountry"
              :loading="citySearchLoading"
              :search-input="{ placeholder: t('profile.city.search'), maxlength: 100 }"
              :placeholder="selectedCountry ? t('profile.placeholders.city') : t('profile.placeholders.city_country')"
              clear
              class="w-full"
            >
              <template #empty>
                <div class="px-3 py-2 text-sm text-muted">
                  {{ cityEmptyMessage }}
                </div>
              </template>
            </USelectMenu>
          </UFormField>
          <UFormField :label="t('profile.fields.direction')" name="direction" :help="t('profile.help.direction')" class="md:col-span-2">
            <URadioGroup v-model="state.direction" :items="directionOptions" orientation="horizontal" />
          </UFormField>
        </div>

        <!-- Кнопка сохранения -->
        <div class="flex justify-end pt-4">
          <UButton type="submit" :loading="loading" trailing-icon="i-lucide-save">
            {{ t('profile.actions.save') }}
          </UButton>
        </div>
      </UForm>
    </UCard>
  </div>
</template>
