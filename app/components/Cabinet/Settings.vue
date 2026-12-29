<!-- app/components/Cabinet/Settings.vue -->
<script setup lang="ts">
import Whiteboard from '~/components/Education/Whiteboard/Whiteboard.vue'
import VideoCalibrate from '~/components/video/Calibrate.vue'
import InkRecognizer from '~/components/Ink/InkRecognizer.vue'

// ★ Дубликат типа из Whiteboard.vue (см. комментарий там)
interface InkSettings {
  penSize?: number
  eraserSize?: number
  bg?: 'none' | 'lined' | 'grid' | 'dots'
  bgOpacity?: number
  bgScale?: number
  bgColor?: string
  pressureEnabled?: boolean
  /** @deprecated Легаси-множитель максимального давления: только для миграции в pscale. */
  maxPressureWidth?: number | null
  smoothingEnabled?: boolean
  /** Сглаживание 0..100 (эталон pen.js: smoothing). */
  smoothing?: number
  /** Легаси-имя сглаживания из старых профилей. */
  stabilizer?: number
  /** Прибавка радиуса при полном давлении, px (эталон pen.js: pscale). */
  pscale?: number | null
  /** Вытянутость пятна: расстояние между фокусами 2c, px (0 — круг, ≤ 2R). */
  focal?: number
  /** Угол наклона пятна, градусы (0–180). */
  penAngle?: number
  /** Учитывать наклон пера (tiltX/tiltY). */
  tiltEnabled?: boolean
  /** Жёсткость краёв пятна, % (100 — чёткий край). */
  hardness?: number
  /** Только перо: ладонь и мышь не пишут (эталон settings.js: penOnly). */
  penOnly?: boolean
}

const { t } = useI18n()
const { hasRole, direction: authDirection } = useAuth()

// Глобальный стор профиля
const { userData, saveUserData } = useProfile()

// Направление интерфейса берём из профиля, а до его загрузки — из auth.
const direction = ref<'ltr' | 'rtl'>(userData.value?.direction ?? authDirection.value ?? 'ltr')
// Глобальный поиск на десктопе включён по умолчанию (см. спеку settings).
const globalSearchOnDesktops = ref<boolean>(
  userData.value?.settings?.use_global_search_on_desktops ?? true,
)

watch(
  () => [userData.value?.direction, authDirection.value] as const,
  ([profileDirection, authDir]) => {
    direction.value = profileDirection ?? authDir ?? 'ltr'
  },
)

watch(
  () => userData.value?.settings?.use_global_search_on_desktops,
  (value) => {
    globalSearchOnDesktops.value = value ?? true
  },
)

const directionOptions = computed(() => [
  { label: t('profile.direction.ltr'), value: 'ltr' },
  { label: t('profile.direction.rtl'), value: 'rtl' },
])

// Подпись текущей сборки фронта: версия из version.json и дата в ISO 8601.
const buildInfo = useFrontendBuild()

const bgOptions = [
  { label: 'Без фона', value: 'none' },
  { label: 'В линию', value: 'lined' },
  { label: 'В клетку', value: 'grid' },
  { label: 'В точки', value: 'dots' },
]

const presetColors = ['#d1d5db', '#93c5fd', '#86efac', '#fde047', '#fca5a5', '#c4b5fd']

// Пресеты эталона (pen.js: PEN_PRESETS) в терминах наших настроек:
// R эталона = penSize/2, поэтому penSize = 2R; pscale — единственная
// кривая давления (база R). Старые min/max в UI больше не показываются.
interface PenPreset { name: string, patch: Partial<InkSettings> }
const PEN_PRESETS: PenPreset[] = [
  { name: 'Гелевое перо', patch: { penSize: 0.8, focal: 0, penAngle: 0, hardness: 100, smoothing: 20, smoothingEnabled: true, pressureEnabled: true, pscale: 1.2, tiltEnabled: false } },
  { name: 'Капилляр', patch: { penSize: 1.6, focal: 0, penAngle: 0, hardness: 90, smoothing: 30, smoothingEnabled: true, pressureEnabled: true, pscale: 1.6, tiltEnabled: false } },
  { name: 'Маркер', patch: { penSize: 3.6, focal: 0, penAngle: 0, hardness: 25, smoothing: 45, smoothingEnabled: true, pressureEnabled: false, pscale: 0, tiltEnabled: false } },
  { name: 'Кисть', patch: { penSize: 5.6, focal: 2, penAngle: 60, hardness: 45, smoothing: 55, smoothingEnabled: true, pressureEnabled: true, pscale: 3, tiltEnabled: true } },
]

// ★ Снимок Ink-настроек из стора с дефолтами для старых профилей.
// Тип-каст безопасен: старые профили не имеют новых полей, `??` подставит дефолты.
const ink0 = (userData.value?.settings?.ink ?? {}) as InkSettings

// Миграция старой кривой min/max в pscale. Полное нажатие сохраняем:
// старый max был R·max, новый — R + pscale; значит pscale = R·(max−1).
// Если pscale уже задан — берём его; если старых полей нет — эталонные 0.6.
function initialPscale(ink: InkSettings): number {
  const raw = ink.pscale
  if (raw !== null && raw !== undefined && Number.isFinite(Number(raw))) {
    return Math.max(0, Math.min(3, Number(raw)))
  }
  const radius = (Number(ink.penSize) || 3) / 2
  const rawLegacyMax = ink.maxPressureWidth
  const legacyMax = rawLegacyMax === null || rawLegacyMax === undefined
    ? Number.NaN
    : Number(rawLegacyMax)
  if (Number.isFinite(legacyMax)) {
    return Math.max(0, Math.min(3, radius * Math.max(0, legacyMax - 1)))
  }
  return 0.6
}

// Локальный стейт формы (инициализируется из глобального профиля)
const state = reactive({
  settings: {
    ink: {
      // существующие
      penSize: ink0.penSize ?? 3,
      eraserSize: ink0.eraserSize ?? 30,
      bg: (ink0.bg ?? 'none') as 'none' | 'lined' | 'grid' | 'dots',
      bgOpacity: ink0.bgOpacity ?? 1,
      bgScale: ink0.bgScale ?? 1,
      bgColor: ink0.bgColor ?? '#d1d5db',
      // ★ новые — поведение пера
      pressureEnabled: ink0.pressureEnabled ?? true,
      smoothingEnabled: ink0.smoothingEnabled ?? true,
      // Эталонное сглаживание 0..100: старые профили хранят его как stabilizer.
      smoothing: ink0.smoothing ?? ((ink0.stabilizer ?? 0) > 0 ? ink0.stabilizer : 30),
      stabilizer: ink0.stabilizer ?? 0,
      // Единственная кривая давления: R + pressure·pscale. Старые min/max
      // мигрированы в число при инициализации формы.
      pscale: initialPscale(ink0),
      focal: ink0.focal ?? 0,
      penAngle: ink0.penAngle ?? 0,
      tiltEnabled: ink0.tiltEnabled ?? false,
      hardness: ink0.hardness ?? 100,
      penOnly: ink0.penOnly ?? false,
    },
  },
})

const inkRef = ref<any>(null)
const wbRef = ref<any>(null)

// Очистить пример, чтобы сразу проверить пресет/параметры новыми штрихами.
function clearPreview() {
  wbRef.value?.clear?.()
}

// Обработчик события от Whiteboard. Распознавание откладываем (600 мс):
// в эталоне оно тоже не стартует во время письма и живёт в воркере.
function onStrokeEnd(strokes: any[]) {
  if (inkRef.value?.scheduleRecognize) inkRef.value.scheduleRecognize(strokes)
  else inkRef.value?.recognizeNow?.(strokes)
}

// ==================== Настройки кисти (эталон pen.js) ====================
const penSettings = computed(() => state.settings.ink)

// 2c ≤ 2R = penSize; у эталона ещё и не больше 3 px.
const focalMax = computed(() => Math.max(0, Math.min(3, Number(penSettings.value.penSize) || 0)))
const focalHelp = computed(() => `0 — круг, максимум ${focalMax.value} px — линия; не больше 2R`)

function applyPenPreset(preset: PenPreset) {
  Object.assign(penSettings.value, preset.patch)
  penSettings.value.smoothingEnabled = true
  penSettings.value.focal = Math.max(
    0,
    Math.min(Number(penSettings.value.focal) || 0, Math.min(3, Number(penSettings.value.penSize) || 3)),
  )
}

function isPresetActive(preset: PenPreset): boolean {
  const current = penSettings.value as Record<string, unknown>
  return Object.entries(preset.patch).every(([key, expected]) => {
    const actual = current[key]
    return typeof expected === 'number'
      ? Math.abs(Number(actual) - expected) < 1e-3
      : actual === expected
  })
}

// При уменьшении R верхняя граница focal подстраивается (как в эталоне).
watch(() => state.settings.ink.penSize, (value) => {
  const max = Math.max(0, Math.min(3, Number(value) || 0))
  if (Number(state.settings.ink.focal ?? 0) > max) state.settings.ink.focal = max
})

function clampValue(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

// Перед сохранением приводим значения к диапазонам PEN_LIMITS (pen.js):
// слайдеры это и так делают, но профиль мог прийти из JSON/старой версии.
function normalizePenSettings() {
  const s = state.settings.ink
  const num = (v: unknown, fallback: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? n : fallback
  }
  s.penSize = clampValue(num(s.penSize, 3), 0.2, 20)
  s.focal = clampValue(num(s.focal, 0), 0, Math.min(3, s.penSize))
  s.penAngle = clampValue(num(s.penAngle, 0), 0, 180)
  s.hardness = clampValue(num(s.hardness, 100), 0, 100)
  s.pscale = clampValue(num(s.pscale, 0.6), 0, 3)
  if (s.smoothing != null) s.smoothing = clampValue(num(s.smoothing, 30), 0, 100)
}

const loading = ref(false)
const savingDirection = ref(false)
const savingGlobalSearch = ref(false)
const toast = useToast()

// --- Настройки аналитических cookie ---
const allowCookies = ref(false)

// При загрузке страницы проверяем текущий статус
onMounted(() => {
  const consent = localStorage.getItem('cookie_consent')
  allowCookies.value = consent === 'accepted'
})

// Обработчик переключения
function handleCookieToggle(value: boolean) {
  localStorage.setItem('cookie_consent', value ? 'accepted' : 'declined')

  if (value) {
    toast.add({
      title: t('cookies.accepted', 'Аналитика включена'),
      description: t('cookies.acceptedDesc', 'Мы будем использовать файлы cookie для улучшения сайта.'),
      color: 'success'
    })
    // Здесь можно инициализировать Яндекс.Метрику или Google Analytics
    // window.ym(...)
  } else {
    toast.add({
      title: t('cookies.declined', 'Аналитика отключена'),
      description: t('cookies.declinedDesc', 'Мы не будем собирать аналитические данные.'),
      color: 'warning'
    })
    // Здесь можно удалить куки аналитики, если нужно
  }
}

async function onDirectionChange(value: unknown) {
  if (value !== 'ltr' && value !== 'rtl') return
  if (savingDirection.value || value === direction.value) return

  const previous = direction.value
  direction.value = value
  savingDirection.value = true
  try {
    await saveUserData({ direction: value })
    toast.add({ title: t('profile.interface.saved'), color: 'success' })
  } catch (e: any) {
    direction.value = previous
    toast.add({
      title: t('profile.interface.save_error'),
      description: e?.data?.message ?? t('profile.messages.unknown_error'),
      color: 'error',
    })
  } finally {
    savingDirection.value = false
  }
}

async function onGlobalSearchOnDesktopsChange(value: unknown) {
  if (typeof value !== 'boolean') return
  if (savingGlobalSearch.value || value === globalSearchOnDesktops.value) return

  const previous = globalSearchOnDesktops.value
  globalSearchOnDesktops.value = value
  savingGlobalSearch.value = true
  try {
    // settings сохраняется целиком — не теряем ink и остальные ключи.
    const currentSettings = userData.value?.settings ?? {}
    await saveUserData({
      settings: {
        ...currentSettings,
        use_global_search_on_desktops: value,
      },
    })
    toast.add({ title: t('profile.interface.saved'), color: 'success' })
  } catch (e: any) {
    globalSearchOnDesktops.value = previous
    toast.add({
      title: t('profile.interface.save_error'),
      description: e?.data?.message ?? t('profile.messages.unknown_error'),
      color: 'error',
    })
  } finally {
    savingGlobalSearch.value = false
  }
}

async function onSubmit() {
  loading.value = true
  try {
    // Диапазоны пера — как в pen.js (2c ≤ 2R, углы, проценты).
    normalizePenSettings()
    // ★ settings: содержит все поля, включая новые.
    // saveUserData обновляет глобальный стор → все Whiteboard без props
    // реактивно получают новые настройки.
    await saveUserData({
      // Нормализованный state (normalizePenSettings выше), а не сырые данные:
      // так в профиль не уедут focal > 2R/NaN из старых данных.
      // Остальные ключи settings сохраняем, чтобы не потерять новые настройки.
      settings: {
        ...(userData.value?.settings ?? {}),
        ...state.settings,
        use_global_search_on_desktops: globalSearchOnDesktops.value,
      },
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
          <UIcon name="i-lucide-palette" class="w-6 h-6 text-primary" />
          <div>
            <h3 class="font-semibold text-highlighted">Интерфейс</h3>
            <p class="text-sm text-muted">Тема оформления и язык</p>
          </div>
        </div>
      </template>

      <div class="flex flex-col divide-y divide-default">
        <div class="flex items-center justify-between gap-4 py-3">
          <div>
            <div class="text-sm font-medium text-highlighted">Тема</div>
            <div class="text-xs text-muted">Светлая или тёмная</div>
          </div>
          <UColorModeButton />
        </div>
        <div class="flex items-center justify-between gap-4 py-3">
          <div>
            <div class="text-sm font-medium text-highlighted">Язык</div>
            <div class="text-xs text-muted">Язык интерфейса</div>
          </div>
          <LocaleSwitcher />
        </div>
        <div class="flex flex-col gap-3 py-3">
          <div>
            <div class="text-sm font-medium text-highlighted">{{ t('profile.fields.direction') }}</div>
            <div class="text-xs text-muted">{{ t('profile.help.direction') }}</div>
          </div>
          <URadioGroup
            :model-value="direction"
            :items="directionOptions"
            orientation="horizontal"
            :disabled="savingDirection"
            @update:model-value="onDirectionChange"
          />
        </div>
        <div class="flex items-center justify-between gap-4 py-3">
          <div>
            <div class="text-sm font-medium text-highlighted">
              {{ t('profile.interface.global_search_on_desktops') }}
            </div>
            <div class="text-xs text-muted">
              {{ t('profile.interface.global_search_on_desktops_help') }}
            </div>
          </div>
          <USwitch
            :model-value="globalSearchOnDesktops"
            :loading="savingGlobalSearch"
            @update:model-value="onGlobalSearchOnDesktopsChange"
          />
        </div>
      </div>
    </UCard>

    <UCard variant="subtle">
      <template #header>
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-cookie" class="w-6 h-6 text-primary" />
          <div>
            <h3 class="font-semibold text-highlighted">
              {{ t('privacy.cookie_settings.title', 'Настройки аналитических cookie') }}
            </h3>
            <p class="text-sm text-muted">
              {{ t('privacy.cookie_settings.description', 'Вы можете изменить свое решение в любой момент.') }}
            </p>
          </div>
        </div>
      </template>

      <div class="flex items-center justify-between gap-4">
        <div class="text-sm text-muted">
          {{ t('privacy.cookies.analytics_text') }}
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <span class="text-sm font-medium" :class="allowCookies ? 'text-primary' : 'text-muted'">
            {{ allowCookies ? t('cookies.accepted_short', 'Включено') : t('cookies.declined_short', 'Отключено') }}
          </span>
          <USwitch
            v-model="allowCookies"
            size="lg"
            @update:model-value="handleCookieToggle"
          />
        </div>
      </div>
    </UCard>

    <UCard variant="subtle">
      <template #header>
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-settings" class="w-6 h-6 text-primary" />
          <div>
            <h3 class="font-semibold text-highlighted">Настройки</h3>
            <p class="text-sm text-muted">Отслеживание взгляда, рукописный ввод и уведомления</p>
          </div>
        </div>
      </template>

      <UForm :state="state" class="space-y-6" @submit="onSubmit">
        <!-- Блок калибровки камеры -->
        <div class="space-y-5">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-scan-face" class="w-5 h-5 text-primary" />
            <h4 class="text-base font-semibold text-highlighted">Отслеживание взгляда</h4>
          </div>
          <div class="bg-elevated/50 p-4 rounded-lg border border-default flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="text-sm text-muted max-w-xl">
              Откалибруйте камеру, чтобы система могла определять направление вашего взгляда. Это может использоваться для интерактивных элементов и сбора аналитики вовлеченности.
            </div>
            <div class="shrink-0">
              <VideoCalibrate />
            </div>
          </div>
        </div>

        <USeparator />

        <!-- Блок рукописного ввода (Whiteboard) -->
        <div class="space-y-5">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-pen-tool" class="w-5 h-5 text-primary" />
            <h4 class="text-base font-semibold text-highlighted">Настройки рукописного ввода</h4>
          </div>

          <!-- Внешний вид / размеры -->
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-end bg-elevated/50 p-4 rounded-lg border border-default">
            <UFormField label="Размер ластика (px)">
              <USlider v-model="state.settings.ink.eraserSize" :min="10" :max="100" />
            </UFormField>

            <UFormField label="Фон">
              <USelect v-model="state.settings.ink.bg" :items="bgOptions" class="w-full" />
            </UFormField>

            <div class="flex gap-2">
              <UFormField label="Прозрачность" class="flex-1">
                <USlider v-model="state.settings.ink.bgOpacity" :min="0.1" :max="1" :step="0.05" :disabled="state.settings.ink.bg === 'none'" />
              </UFormField>
              <UFormField label="Масштаб" class="flex-1">
                <USlider v-model="state.settings.ink.bgScale" :min="0.25" :max="3" :step="0.05" :disabled="state.settings.ink.bg === 'none'" />
              </UFormField>
            </div>

            <UFormField label="Цвет линий фона" class="md:col-span-2 lg:col-span-3">
              <div class="flex flex-wrap items-center gap-2 mt-1">
                <button
                  v-for="color in presetColors" :key="color" type="button"
                  class="w-6 h-6 rounded-full border-2 transition-transform hover:scale-110"
                  :class="state.settings.ink.bgColor === color ? 'border-highlighted scale-110 shadow-sm' : 'border-transparent'"
                  :style="{ backgroundColor: color }"
                  @click="state.settings.ink.bgColor = color"
                ></button>
                <div class="relative w-6 h-6 rounded-full border border-default overflow-hidden bg-gradient-to-tr from-red-500 via-green-500 to-blue-500 cursor-pointer hover:scale-110 transition-transform ml-1">
                  <input type="color" v-model="state.settings.ink.bgColor" class="absolute inset-[-10px] w-10 h-10 cursor-pointer opacity-0">
                </div>
              </div>
            </UFormField>
          </div>

          <!-- ★ Поведение пера (новое) -->
          <div class="bg-elevated/50 p-4 rounded-lg border border-default space-y-4">
            <div class="flex items-center gap-2">
              <UIcon name="i-lucide-sliders-horizontal" class="w-4 h-4 text-muted" />
              <h5 class="text-sm font-semibold text-highlighted">Поведение пера</h5>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <UFormField
                label="Чувствительность к давлению"
                help="Толщина зависит от силы нажатия пера"
              >
                <USwitch v-model="state.settings.ink.pressureEnabled" />
              </UFormField>

              <UFormField
                label="Наклон пера (tilt)"
                help="Учитывать наклон стилуса: вытягивает пятно и доворачивает его"
              >
                <USwitch v-model="state.settings.ink.tiltEnabled" />
              </UFormField>

              <UFormField
                label="Только перо"
                help="Игнорировать ладонь и мышь (palm rejection)"
              >
                <USwitch v-model="state.settings.ink.penOnly" />
              </UFormField>

              <UFormField
                label="Сглаживание линий"
                help="Фильтр дрожания руки: применяется к сохраняемой траектории"
              >
                <USwitch v-model="state.settings.ink.smoothingEnabled" />
              </UFormField>

              <UFormField
                label="Толщина пера"
                help="Диаметр пятна; радиус R = толщина / 2"
              >
                <USlider v-model="state.settings.ink.penSize" :min="0.2" :max="20" :step="0.1" />
              </UFormField>

              <UFormField
                label="Выразительность (pscale)"
                help="Сколько px добавляет полное нажатие к радиусу R (эталонная кривая давления)"
              >
                <USlider
                  v-model="state.settings.ink.pscale"
                  :min="0" :max="3" :step="0.1"
                  :disabled="!state.settings.ink.pressureEnabled"
                />
              </UFormField>

              <UFormField
                label="Вытянутость (2c)"
                :help="focalHelp"
              >
                <USlider v-model="state.settings.ink.focal" :min="0" :max="focalMax" :step="0.1" />
              </UFormField>

              <UFormField
                label="Угол пера"
                help="Поворот эллипса пятна, 0–180°"
              >
                <USlider v-model="state.settings.ink.penAngle" :min="0" :max="180" :step="1" />
              </UFormField>

              <UFormField
                label="Жёсткость краёв"
                help="100 — чёткий край, меньше — мягкое гало"
              >
                <USlider v-model="state.settings.ink.hardness" :min="0" :max="100" :step="1" />
              </UFormField>

              <UFormField
                label="Сглаживание"
                help="Сила фильтра дрожания: 0 — без сглаживания, 100 — максимум; для мыши отключается автоматически"
              >
                <USlider
                  v-model="state.settings.ink.smoothing"
                  :min="0" :max="100" :step="1"
                  :disabled="!state.settings.ink.smoothingEnabled"
                />
              </UFormField>

              <div class="md:col-span-2 space-y-2">
                <div class="text-sm font-medium text-highlighted">Пресеты</div>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    v-for="preset in PEN_PRESETS"
                    :key="preset.name"
                    size="xs"
                    :color="isPresetActive(preset) ? 'primary' : 'neutral'"
                    :variant="isPresetActive(preset) ? 'solid' : 'soft'"
                    @click="applyPenPreset(preset)"
                  >
                    {{ preset.name }}
                  </UButton>
                </div>
                <p class="text-xs text-muted">
                  Пресеты задают R, 2c, угол, давление, pscale, наклон, сглаживание и жёсткость.
                </p>
              </div>
            </div>
          </div>

          <!-- Превью -->
          <div class="flex flex-col gap-2">
            <div class="flex items-center justify-between">
              <span class="text-sm font-medium text-muted">Предпросмотр</span>
              <UButton size="xs" color="neutral" variant="ghost" @click="clearPreview">
                Очистить
              </UButton>
            </div>
            <div class="w-full h-[300px] border border-default rounded-lg overflow-hidden relative bg-default shadow-inner">
              <!-- Передаём локальный стейт настроек для живого предпросмотра.
                   Изменения в слайдерах/свитчах мгновенно видны в превью. -->
              <Whiteboard
                :settings="state.settings.ink"
                ref="wbRef"
                hide-toolbar
                @stroke-end="onStrokeEnd"
              />
            </div>

            <div class="min-h-[100px] border border-default rounded-lg p-4 bg-elevated/30">
<!--              <InkRecognizer
                ref="inkRef"
                :mode="'auto'"
                :debounce-ms="600"
              />-->
            </div>
          </div>
        </div>

        <!-- Кнопка сохранения -->
        <div class="flex justify-end pt-4">
          <UButton type="submit" :loading="loading" trailing-icon="i-lucide-save">
            {{ t('profile.actions.save') }}
          </UButton>
        </div>
      </UForm>
    </UCard>

    <FormsDeviceAccessToggle v-if="hasRole('admin')" />
    <FormsPushNotificationsToggle />

    <!-- Текущая сборка фронта: версия из version.json и дата сборки (ISO 8601). -->
    <p
      v-if="buildInfo.version"
      class="text-[10px] leading-tight text-muted text-center font-mono break-all"
    >
      сборка: {{ buildInfo.version }} · {{ buildInfo.createdAt ?? '—' }}
    </p>
  </div>
</template>
