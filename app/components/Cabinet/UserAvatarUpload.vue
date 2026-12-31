<script setup lang="ts">
import Cropper from 'cropperjs'
import 'cropperjs/dist/cropper.css'

/**
 * Крупный аватар текущего пользователя в профиле.
 * По клику открывает меню изменения аватара: случайный, камера, загрузка с
 * устройства (кроп 1:1). Результат сразу применяется через общее состояние
 * профиля (useProfile), поэтому аватар обновляется во всех местах приложения.
 */
type Mode = 'menu' | 'camera' | 'crop'
type BusyAction = 'random' | 'camera' | 'upload' | null

const {
  userData,
  user,
  uploadAvatar: uploadUserAvatar,
  regenerateAvatar: regenerateUserAvatar
} = useProfile()
const toast = useToast()

const displayName = computed(() => {
  const data = userData.value
  const fullName = data?.full_name
    || [data?.last_name, data?.first_name, data?.middle_name].filter(Boolean).join(' ')
  return fullName || user.value?.name || ''
})

const initials = computed(() => {
  return displayName.value
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('')
})

const modalOpen = ref(false)
const mode = ref<Mode>('menu')
const busy = ref<BusyAction>(null)
const isBusy = computed(() => busy.value !== null)

const fileInputRef = ref<HTMLInputElement | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const cropImageRef = ref<HTMLImageElement | null>(null)
const cropUrl = ref<string | null>(null)
const cropFile = ref<File | null>(null)
const cropReady = ref(false)

let cropperInstance: Cropper | null = null
let cropperInitializing = false
let cameraStream: MediaStream | null = null

const MAX_IMAGE_DIMENSION = 2000
const MAX_OUTPUT_DIMENSION = 1024
const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

function openModal() {
  if (isBusy.value) return
  mode.value = 'menu'
  modalOpen.value = true
}

function showSuccessToast() {
  toast.add({
    title: 'Аватар обновлён',
    color: 'success',
    icon: 'i-lucide-check'
  })
}

function showErrorToast(title: string, description: string) {
  toast.add({
    title,
    description,
    color: 'error',
    icon: 'i-lucide-circle-x'
  })
}

// ==================== Случайный аватар ====================

async function applyRandomAvatar() {
  if (isBusy.value) return
  busy.value = 'random'
  try {
    await regenerateUserAvatar()
    modalOpen.value = false
    showSuccessToast()
  } catch {
    // Ошибку уже показал useApi.
  } finally {
    busy.value = null
  }
}

// ==================== Камера ====================

async function openCamera() {
  if (isBusy.value) return
  mode.value = 'camera'
  await nextTick()
  await startCamera()
}

async function startCamera() {
  if (!import.meta.client) return

  if (!navigator.mediaDevices?.getUserMedia) {
    mode.value = 'menu'
    showErrorToast('Камера недоступна', 'Браузер не поддерживает доступ к камере')
    return
  }

  stopCamera()

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 1080 },
        height: { ideal: 1080 }
      }
    })

    if (mode.value !== 'camera') {
      stream.getTracks().forEach(track => track.stop())
      return
    }

    cameraStream = stream
    await nextTick()

    const video = videoRef.value
    if (!video) {
      stopCamera()
      return
    }

    video.srcObject = stream
    await video.play().catch(() => {})
  } catch {
    if (mode.value === 'camera') mode.value = 'menu'
    showErrorToast('Не удалось открыть камеру', 'Разрешите доступ к камере в браузере')
  }
}

function stopCamera() {
  cameraStream?.getTracks().forEach(track => track.stop())
  cameraStream = null
  if (videoRef.value) videoRef.value.srcObject = null
}

function cancelCamera() {
  if (isBusy.value) return
  mode.value = 'menu'
}

async function captureCamera() {
  if (isBusy.value) return

  const video = videoRef.value
  if (!video || !video.videoWidth || !video.videoHeight) {
    showErrorToast('Камера ещё не готова', 'Подождите немного и попробуйте снова')
    return
  }

  const side = Math.min(video.videoWidth, video.videoHeight)
  const size = Math.min(side, MAX_OUTPUT_DIMENSION)
  const sx = (video.videoWidth - side) / 2
  const sy = (video.videoHeight - side) / 2

  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    showErrorToast('Ошибка', 'Не удалось захватить изображение с камеры')
    return
  }

  ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size)

  busy.value = 'camera'
  try {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', 0.9)
    })

    if (!blob) {
      showErrorToast('Ошибка', 'Не удалось подготовить изображение')
      return
    }

    const file = new File([blob], 'avatar.jpg', { type: 'image/jpeg' })
    await uploadUserAvatar(file)
    modalOpen.value = false
    showSuccessToast()
  } catch {
    // Ошибку уже показал useApi.
  } finally {
    busy.value = null
  }
}

// ==================== Загрузка с устройства и кроп 1:1 ====================

function openFileDialog() {
  if (isBusy.value) return
  fileInputRef.value?.click()
}

async function onFileSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  input.value = ''

  if (!file) return

  if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
    showErrorToast('Неподдерживаемый формат', 'Выберите изображение JPG, PNG или WebP')
    return
  }

  const normalized = await normalizeImage(file)
  if (!modalOpen.value) return
  setCropFile(normalized)
}

/**
 * Уменьшает слишком большие исходники перед кропом (как в загрузке картинок
 * в блоках уроков), чтобы CropperJS не работал с гигантским изображением.
 */
async function normalizeImage(file: File): Promise<File> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const img = new Image()

    img.onload = async () => {
      URL.revokeObjectURL(url)

      const w = img.naturalWidth
      const h = img.naturalHeight

      if (w <= MAX_IMAGE_DIMENSION && h <= MAX_IMAGE_DIMENSION) {
        resolve(file)
        return
      }

      let newW = w
      let newH = h
      if (w > h) {
        newW = MAX_IMAGE_DIMENSION
        newH = Math.round(h * MAX_IMAGE_DIMENSION / w)
      } else {
        newH = MAX_IMAGE_DIMENSION
        newW = Math.round(w * MAX_IMAGE_DIMENSION / h)
      }

      const canvas = document.createElement('canvas')
      canvas.width = newW
      canvas.height = newH

      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(file)
        return
      }

      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, newW, newH)

      const blob = await new Promise<Blob | null>((res) => {
        canvas.toBlob(res, 'image/jpeg', 0.9)
      })

      if (!blob) {
        resolve(file)
        return
      }

      resolve(new File(
        [blob],
        file.name.replace(/\.\w+$/, '.jpg'),
        { type: 'image/jpeg', lastModified: Date.now() }
      ))
    }

    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(file)
    }

    img.src = url
  })
}

function setCropFile(file: File) {
  resetCrop()
  cropFile.value = file
  cropUrl.value = URL.createObjectURL(file)
  mode.value = 'crop'
  void initCropperAfterRender()
}

async function initCropperAfterRender() {
  await nextTick()
  await nextTick()
  await initCropper()
}

function destroyCropper() {
  if (cropperInstance) {
    try {
      cropperInstance.destroy()
    } catch {
      // ignore
    }
    cropperInstance = null
  }
}

function resetCrop() {
  destroyCropper()
  cropReady.value = false
  if (cropUrl.value) URL.revokeObjectURL(cropUrl.value)
  cropUrl.value = null
  cropFile.value = null
}

async function waitForImageReady(img: HTMLImageElement): Promise<void> {
  if (img.complete && img.naturalWidth > 0) return

  await new Promise<void>((resolve) => {
    if (img.complete && img.naturalWidth > 0) return resolve()
    img.onload = () => resolve()
    img.onerror = () => resolve()
  })
}

async function waitForWrapSize(wrap: HTMLElement, maxMs = 2000): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < maxMs) {
    if (wrap.clientWidth > 0 && wrap.clientHeight > 0) return true
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  }
  return false
}

async function initCropper() {
  if (cropperInitializing) return
  cropperInitializing = true

  const myUrl = cropUrl.value ?? ''

  try {
    destroyCropper()

    await nextTick()
    await nextTick()

    const img = cropImageRef.value
    if (!img) return

    await waitForImageReady(img)

    if (cropUrl.value !== myUrl) return
    if (!img.naturalWidth || !img.naturalHeight) return

    const wrap = img.parentElement
    if (!wrap) return

    const hasSize = await waitForWrapSize(wrap)
    if (!hasSize) return

    if (cropUrl.value !== myUrl) return

    cropperInstance = new Cropper(img, {
      viewMode: 1,
      dragMode: 'move',
      aspectRatio: 1,
      autoCropArea: 1,
      responsive: true,
      background: false,
      modal: false,
      guides: true,
      center: false,
      highlight: false,
      cropBoxMovable: true,
      cropBoxResizable: true,
      toggleDragModeOnDblclick: false
    })
    cropReady.value = true
  } finally {
    cropperInitializing = false
  }
}

function cancelCrop() {
  if (isBusy.value) return
  mode.value = 'menu'
}

async function saveAvatarFromCrop() {
  if (isBusy.value) return

  const fileForCrop = cropFile.value
  if (!fileForCrop || !cropperInstance) return

  const canvas = cropperInstance.getCroppedCanvas({
    maxWidth: MAX_OUTPUT_DIMENSION,
    maxHeight: MAX_OUTPUT_DIMENSION,
    fillColor: '#fff'
  })

  if (!canvas) {
    showErrorToast('Ошибка', 'Не удалось обрезать изображение')
    return
  }

  busy.value = 'upload'
  try {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', 0.9)
    })

    if (!blob) {
      showErrorToast('Ошибка', 'Не удалось подготовить изображение')
      return
    }

    const croppedFile = new File(
      [blob],
      fileForCrop.name.replace(/\.\w+$/, '.jpg'),
      { type: 'image/jpeg' }
    )

    await uploadUserAvatar(croppedFile)
    modalOpen.value = false
    showSuccessToast()
  } catch {
    // Ошибку уже показал useApi.
  } finally {
    busy.value = null
  }
}

// ==================== Жизненный цикл ====================

watch(mode, (newMode, oldMode) => {
  if (oldMode === 'camera' && newMode !== 'camera') stopCamera()
  if (oldMode === 'crop' && newMode !== 'crop') resetCrop()
})

watch(modalOpen, (open) => {
  if (open) return
  stopCamera()
  resetCrop()
  mode.value = 'menu'
})

onBeforeUnmount(() => {
  stopCamera()
  resetCrop()
})
</script>

<template>
  <div class="flex justify-center">
    <button
      type="button"
      class="group relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary"
      aria-label="Изменить аватар"
      @click="openModal"
    >
      <CabinetUserAvatar
        :avatar="userData?.avatar"
        :name="displayName"
        :initials="initials"
        full
        class="size-32 bg-primary/10 text-3xl font-medium text-primary ring-2 ring-default sm:size-40"
      />
      <span
        class="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-black/40 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <UIcon
          name="i-lucide-camera"
          class="size-8"
        />
      </span>
    </button>

    <input
      ref="fileInputRef"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      class="hidden"
      @change="onFileSelected"
    >

    <UModal
      v-model:open="modalOpen"
      title="Изменить аватар"
      :dismissible="!isBusy"
      :close="!isBusy"
    >
      <template #body>
        <div class="flex flex-col items-center gap-4">
          <CabinetUserAvatar
            :avatar="userData?.avatar"
            :name="displayName"
            :initials="initials"
            full
            class="size-24 bg-primary/10 text-2xl font-medium text-primary ring-2 ring-default"
          />

          <!-- Меню действий -->
          <div
            v-if="mode === 'menu'"
            class="flex w-full flex-col gap-2"
          >
            <UButton
              block
              size="lg"
              color="neutral"
              variant="soft"
              icon="i-lucide-shuffle"
              label="Случайный аватар"
              :loading="busy === 'random'"
              :disabled="isBusy && busy !== 'random'"
              @click="applyRandomAvatar"
            />
            <UButton
              block
              size="lg"
              color="neutral"
              variant="soft"
              icon="i-lucide-camera"
              label="Использовать камеру"
              :disabled="isBusy"
              @click="openCamera"
            />
            <UButton
              block
              size="lg"
              color="neutral"
              variant="soft"
              icon="i-lucide-image-up"
              label="Загрузить с устройства"
              :disabled="isBusy"
              @click="openFileDialog"
            />
          </div>

          <!-- Камера: квадратное видео и Ок / Отмена -->
          <div
            v-else-if="mode === 'camera'"
            class="flex w-full flex-col gap-3"
          >
            <div class="relative mx-auto aspect-square w-full max-w-xs overflow-hidden rounded-xl bg-black sm:max-w-sm">
              <video
                ref="videoRef"
                class="size-full object-cover"
                autoplay
                playsinline
                muted
              />
            </div>
            <div class="flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                label="Отмена"
                :disabled="isBusy"
                @click="cancelCamera"
              />
              <UButton
                label="Ок"
                :loading="busy === 'camera'"
                :disabled="isBusy && busy !== 'camera'"
                @click="captureCamera"
              />
            </div>
          </div>

          <!-- Кроп 1:1 -->
          <div
            v-else
            class="flex w-full flex-col gap-3"
          >
            <div class="relative h-[min(55vh,380px)] w-full overflow-hidden rounded-xl bg-black">
              <img
                v-if="cropUrl"
                :key="cropUrl"
                ref="cropImageRef"
                :src="cropUrl"
                alt="Обрезка аватара"
                class="block max-h-full max-w-full"
              >
            </div>
            <p class="text-center text-xs text-muted">
              Перемещайте и масштабируйте квадрат — аватар будет обрезан 1:1
            </p>
            <div class="flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                label="Отмена"
                :disabled="isBusy"
                @click="cancelCrop"
              />
              <UButton
                label="Сохранить аватар"
                :loading="busy === 'upload'"
                :disabled="!cropReady || (isBusy && busy !== 'upload')"
                @click="saveAvatarFromCrop"
              />
            </div>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
