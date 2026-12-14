<script setup lang="ts">
import * as z from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import type { AuthUser } from '~/composables/useAuth'
import type { KnownAccount } from '~/composables/useKnownAccounts'

const { t } = useI18n();
const toast = useToast()
const route = useRoute()
const config = useRuntimeConfig()
const client = useSanctumClient()

// Используем ваш композабл (он уже знает про apiBase: '/api')
const api = useApi()
const { getDeviceId } = useDeviceFingerprint()
const { login, isAuthenticated, user, refreshIdentity } = useSanctumAuth<AuthUser>()
const { accounts: knownAccounts, remember: rememberAccount } = useKnownAccounts()

definePageMeta({
  layout: 'auth',
  sanctum: { excluded: true }, // Страница не проверяется globalMiddleware
})

useSeoMeta({
  title: 'Login',
  description: 'Login to your account to continue'
})

// --- 1. Проверка устройства ---
const deviceAllowed = ref(true)
const checkingDevice = ref(true)

onMounted(async () => {
  const id = await getDeviceId()
  if (!id) {
    checkingDevice.value = false
    return
  }
  try {
    const res = await api.get<{ allowed: boolean }>(`/devices/${id}/check`)
    deviceAllowed.value = res.allowed
  } catch (e) {
    deviceAllowed.value = false // При ошибке блокируем пароль
  } finally {
    checkingDevice.value = false
  }
})

// --- 2. Логика для входа по ПАРОЛЮ ---
const providers = useRegProviders()

const fields = [{
  name: 'email',
  type: 'text' as const,
  label: $t('login.email'),
  placeholder: $t('login.emailPlaceholder'),
  required: true
}, {
  name: 'password',
  label: $t('login.password'),
  type: 'password' as const,
  placeholder: $t('login.passwordPlaceholder'),
}, {
  name: 'remember',
  label: $t('login.remember'),
  type: 'checkbox' as const
}]

const schema = z.object({
  email: z.email(t('login.validation.email')),
  password: z.string().min(8, t('login.validation.passwordMin', { min: 8 })),
  remember: z.boolean().optional().default(false),
})

async function onSubmitPassword(payload: FormSubmitEvent<z.output<typeof schema>>) {
  try {
    await login({
      email: payload.data.email,
      password: payload.data.password,
      remember: payload.data.remember ?? false,
    })
    rememberAccount({ email: payload.data.email, name: user.value?.name })
    toast.add({ title: t('login.success.title'), color: 'success' })

    const target = (route.query.redirect as string) || '/'
    if (!user.value?.email_verified_at) {
      await navigateTo({ path: '/verify-email', query: { redirect: target } })
    } else {
      await navigateTo(target)
    }
  } catch (error: any) {
    toast.add({
      title: t('login.fail.title'),
      description: error?.data?.message || t('login.fail.invalid_credentials'),
      color: 'error'
    })
  }
}

// --- 3. Логика для входа по КОДУ ---
const CODE_LENGTH = 6
const codeEmail = ref('')
const codeValue = ref('')
const isCodeSent = ref(false)
const isSendingCode = ref(false)
const isLoggingIn = ref(false)
const codeInput = ref<{ inputRef?: HTMLInputElement } | null>(null)
const sendingAccountEmail = ref('')

// Имя для шага с кодом: если аккаунт знаком по прошлым входам — показываем его.
const activeAccountName = computed(() => {
  const email = codeEmail.value.trim().toLowerCase()
  return knownAccounts.value.find(item => item.email === email)?.name ?? ''
})

// Оставляем в поле только цифры и не больше 6 символов.
function normalizeCode(value: string) {
  return value.replace(/\D/g, '').slice(0, CODE_LENGTH)
}

// Автосабмит: как только в поле оказался полный 6-значный код.
watch(codeValue, (value) => {
  const normalized = normalizeCode(value)
  if (normalized !== value) {
    codeValue.value = normalized
    return
  }
  if (normalized.length === CODE_LENGTH && !isLoggingIn.value) {
    void submitCode()
  }
})

async function requestCode() {
  if (!codeEmail.value || isSendingCode.value) return
  isSendingCode.value = true
  try {
    await api.post('/auth/request-code', { email: codeEmail.value })
    isCodeSent.value = true
    toast.add({
      title: t('login.code.sent.title'),
      description: t('login.code.sent.description'),
      color: 'success'
    })
    // Переключаемся на шаг с кодом и сразу ставим туда фокус.
    await nextTick()
    codeInput.value?.inputRef?.focus()
  } catch (e: any) {
    // Ошибка обрабатывается в useApi
  } finally {
    isSendingCode.value = false
  }
}

// Клик по сохранённому аккаунту: сразу отправляем код и открываем шаг с вводом.
async function requestCodeFor(account: KnownAccount) {
  if (isSendingCode.value || isLoggingIn.value) return

  codeEmail.value = account.email
  codeValue.value = ''
  isCodeSent.value = false
  sendingAccountEmail.value = account.email

  try {
    await requestCode()
  } finally {
    sendingAccountEmail.value = ''
  }
}

async function submitCode() {
  if (codeValue.value.length !== CODE_LENGTH || isLoggingIn.value) return
  isLoggingIn.value = true
  try {
    await client(`${config.public.apiBase}/auth/login-with-code`, {
      method: 'POST',
      body: { email: codeEmail.value, code: codeValue.value }
    })

    await refreshIdentity()
    rememberAccount({ email: codeEmail.value, name: user.value?.name })
    toast.add({ title: t('login.success.title'), color: 'success' })

    const target = (route.query.redirect as string) || '/'
    if (!user.value?.email_verified_at) {
      await navigateTo({ path: '/verify-email', query: { redirect: target } })
    } else {
      await navigateTo(target)
    }
  } catch (e: any) {
    toast.add({
      title: t('login.fail.title'),
      description: e?.data?.message || t('login.code.invalid'),
      color: 'error'
    })
    // Код не подошёл — очищаем поле, чтобы можно было ввести его заново.
    codeValue.value = ''
  } finally {
    isLoggingIn.value = false
  }

  // При успехе navigateTo уводит со страницы, а при ошибке возвращаем фокус в поле.
  await nextTick()
  codeInput.value?.inputRef?.focus()
}
</script>

<template>
  <!-- Пока проверяем устройство, показываем лоадер -->
  <div v-if="checkingDevice" class="flex justify-center p-10">
    <UIcon name="i-lucide-loader-2" class="w-8 h-8 animate-spin text-primary" />
  </div>

  <!-- ЕСЛИ УСТРОЙСТВО РАЗРЕШЕНО (Обычный вход по паролю) -->
  <UAuthForm
    v-else-if="deviceAllowed && !isAuthenticated"
    :fields="fields"
    :schema="schema"
    :providers="providers"
    :title="t('login.title')"
    :separator="t('login.or')"
    :submit="{ label: t('login.submit') }"
    @submit="onSubmitPassword"
  >
    <template #title>
      <AppLogo alt="Logo" class="w-32 h-32 mx-auto" />
      {{ t('login.title') }}
    </template>
    <template #description>
      {{ t('login.noAccount') }}
      <ULink to="/signup" class="text-primary font-medium">{{ t('login.signUp') }}</ULink>.
    </template>
    <template #password-hint>
      <ULink to="/forgot-password" class="text-primary font-medium" tabindex="-1">{{ t('login.forgotPassword') }}</ULink>
    </template>
    <template #footer>
      {{ t('terms.agree') }} <ULink to="/" class="text-primary font-medium">{{ t('terms.terms') }}</ULink>.
      <br>
      <LocaleSwitcher />
    </template>
  </UAuthForm>

  <!-- ЕСЛИ УСТРОЙСТВО ЗАПРЕЩЕНО (Вход по коду) -->
  <UCard v-else-if="!deviceAllowed && !isAuthenticated" class="max-w-md w-full mx-auto">
    <template #header>
      <div class="text-center">
        <AppLogo alt="Logo" class="w-24 h-24 mx-auto mb-4" />
        <h2 class="text-lg font-semibold">{{ t('login.code.title') }}</h2>
        <p class="text-sm text-muted mt-1">
          {{ t('login.code.description') }}
        </p>
      </div>
    </template>

    <div class="space-y-4">
      <!-- Шаг 1: выбор запомненного аккаунта или ввод другого email -->
      <template v-if="!isCodeSent">
        <div
          v-if="knownAccounts.length"
          class="space-y-3"
        >
          <p class="text-xs font-medium uppercase tracking-wide text-muted">
            {{ t('login.code.recent') }}
          </p>
          <div class="space-y-2">
            <button
              v-for="account in knownAccounts"
              :key="account.email"
              type="button"
              class="flex w-full items-center gap-3 rounded-lg border border-default px-3 py-2 text-left transition-colors hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="isSendingCode"
              @click="requestCodeFor(account)"
            >
              <UAvatar
                :alt="account.name"
                size="sm"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium">{{ account.name }}</span>
                <span class="block truncate text-xs text-muted">{{ maskEmail(account.email) }}</span>
              </span>
              <UIcon
                :name="sendingAccountEmail === account.email ? 'i-lucide-loader-2' : 'i-lucide-chevron-right'"
                class="h-4 w-4 shrink-0 text-muted"
                :class="{ 'animate-spin': sendingAccountEmail === account.email }"
              />
            </button>
          </div>
          <USeparator :label="t('login.or')" />
        </div>

        <UFormField
          :label="t('login.email')"
          name="email"
        >
          <div class="flex gap-2">
            <UInput
              v-model="codeEmail"
              type="email"
              :placeholder="t('login.emailPlaceholder')"
              class="w-full"
              @keyup.enter="requestCode"
            />
            <UButton
              :loading="isSendingCode"
              :disabled="!codeEmail"
              @click="requestCode"
            >
              {{ t('login.code.request') }}
            </UButton>
          </div>
        </UFormField>
      </template>

      <!-- Шаг 2: Ввод кода. Email — надпись, кнопки отправки нет: код уходит сам. -->
      <template v-else>
        <UFormField
          :label="t('login.code.login_as')"
          name="email"
        >
          <div class="space-y-0.5">
            <p
              v-if="activeAccountName"
              class="text-sm font-medium break-all"
            >
              {{ activeAccountName }}
            </p>
            <p
              class="text-sm break-all"
              :class="activeAccountName ? 'text-muted' : 'font-medium'"
            >
              {{ maskEmail(codeEmail) }}
            </p>
          </div>
        </UFormField>

        <UFormField
          :label="t('login.code.label')"
          name="code"
        >
          <UInput
            ref="codeInput"
            v-model="codeValue"
            :placeholder="t('login.code.placeholder')"
            class="w-full text-center tracking-widest text-lg"
            inputmode="numeric"
            autocomplete="one-time-code"
            :maxlength="CODE_LENGTH"
            :loading="isLoggingIn"
            :disabled="isLoggingIn"
          />
        </UFormField>

        <UButton
          variant="ghost"
          color="neutral"
          block
          :disabled="isLoggingIn"
          @click="isCodeSent = false; codeValue = ''"
        >
          {{ t('login.code.change_email') }}
        </UButton>
      </template>
    </div>

    <template #footer>
      <div class="text-center text-xs text-muted">
        <LocaleSwitcher />
      </div>
    </template>
  </UCard>
</template>
