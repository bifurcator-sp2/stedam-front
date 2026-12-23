<script setup lang="ts">
import type { FaceAccount } from '~/composables/useFaceProfiles'

const props = withDefaults(defineProps<{
  disabled?: boolean
}>(), {
  disabled: false
})

const emit = defineEmits<{ matched: [accounts: FaceAccount[]] }>()

const { t } = useI18n()
const { status, matchedAccounts, hasProfiles, start, stop } = useFaceLogin()
const videoRef = ref<HTMLVideoElement | null>(null)
const recognizedName = computed(() => matchedAccounts.value[0]?.name ?? '')

// Ссылка «Войти по лицу» по умолчанию; квадрат с камерой открывается только
// на время загрузки, сканирования и после узнавания.
const isOpen = computed(() =>
  status.value === 'loading' || status.value === 'scanning' || status.value === 'matched'
)

watch(matchedAccounts, (accounts) => {
  emit('matched', accounts)
})

async function handleClick() {
  if (props.disabled || status.value === 'loading') return

  if (status.value === 'scanning') {
    stop()
    return
  }

  await nextTick()
  if (videoRef.value) await start(videoRef.value)
}

onBeforeUnmount(() => {
  if (status.value === 'scanning' || status.value === 'loading') stop()
})
</script>

<template>
  <div class="flex flex-col items-center gap-2">
    <button
      v-if="!isOpen"
      type="button"
      class="inline-flex items-center gap-1.5 text-sm font-medium text-primary transition-colors hover:underline disabled:cursor-not-allowed disabled:opacity-60"
      :disabled="props.disabled"
      :title="t('login.face.privacy')"
      @click="handleClick"
    >
      <UIcon
        name="i-lucide-scan-face"
        class="h-4 w-4"
      />
      {{ t('login.face.cta') }}
    </button>

    <button
      v-show="isOpen"
      type="button"
      class="relative flex aspect-square w-56 items-center justify-center overflow-hidden rounded-2xl border border-default bg-elevated/40 transition-colors hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-60"
      :disabled="props.disabled || status === 'loading'"
      :aria-label="t('login.face.cta')"
      @click="handleClick"
    >
      <video
        v-show="status === 'scanning' || status === 'loading'"
        ref="videoRef"
        class="absolute inset-0 h-full w-full -scale-x-100 object-cover"
        muted
        playsinline
        autoplay
      />

      <span
        v-if="status === 'scanning'"
        class="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 text-center text-[11px] leading-tight text-white"
      >
        {{ t('login.face.scanning') }}
      </span>

      <div
        v-if="status === 'loading'"
        class="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black/60 text-white"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="h-8 w-8 animate-spin"
        />
        <span class="text-xs">{{ t('login.face.loading') }}</span>
        <span class="px-4 text-center text-[11px] leading-tight text-white/70">
          {{ t('login.face.privacy') }}
        </span>
      </div>

      <span
        v-else-if="status === 'matched'"
        class="flex flex-col items-center gap-1.5 px-3 text-center"
      >
        <UIcon
          name="i-lucide-circle-check"
          class="h-10 w-10 text-success"
        />
        <span class="text-sm font-semibold text-success">{{ t('login.face.recognized') }}</span>
        <span
          v-if="recognizedName"
          class="text-xs break-all text-muted"
        >
          {{ recognizedName }}
        </span>
      </span>
    </button>

    <p
      v-if="status === 'scanning'"
      class="text-center text-xs text-muted"
    >
      {{ t('login.face.cancel_hint') }}
    </p>
    <p
      v-else-if="status === 'not-found'"
      class="text-center text-xs text-muted"
    >
      <span>{{ t('login.face.not_found') }}</span>
      <span
        v-if="!hasProfiles"
        class="mt-0.5 block"
      >
        {{ t('login.face.will_remember') }}
      </span>
    </p>
    <p
      v-else-if="status === 'error'"
      class="text-center text-xs text-error"
    >
      {{ t('login.face.error') }}
    </p>
    <p
      v-else-if="status === 'matched'"
      class="text-center text-xs text-muted"
    >
      {{ t('login.face.recognized_hint') }}
    </p>
  </div>
</template>
