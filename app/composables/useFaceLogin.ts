import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision'
import type { FaceAccount, FaceMatch } from '~/composables/useFaceProfiles'
import type { FacePoint } from '~/types/face'
import { alignFaceToImageData, averageEmbeddings, facePointsFromLandmarks, isUsableFace } from '~/utils/faceEmbedding'
import { createFaceLandmarker, toFaceLandmarks } from '~/utils/faceLandmarker'

// Сценарий «Войти по лицу»: камера → FaceLandmarker → выравнивание → SFace →
// сравнение с профилями из IndexedDB. Кадры никуда не уходят и не сохраняются.

export type FaceLoginStatus = 'idle' | 'loading' | 'scanning' | 'matched' | 'not-found' | 'error'

const status = ref<FaceLoginStatus>('idle')
const matchedAccounts = ref<FaceAccount[]>([])
const hasProfiles = ref(false)
const pendingEmbedding = ref<number[] | null>(null)
const pendingProfileId = ref<string | null>(null)

const FACE_SAMPLE_INTERVAL_MS = 300
const FACE_SAMPLES_TO_MATCH = 3
const FACE_SAMPLES_MAX = 6
const FACE_SCAN_TIMEOUT_MS = 30000

let faceLandmarker: FaceLandmarker | null = null
let faceLandmarkerPromise: Promise<FaceLandmarker> | null = null
let stream: MediaStream | null = null
let videoElement: HTMLVideoElement | null = null
let canvas: HTMLCanvasElement | null = null
let frameTimer: number | null = null
let timeoutTimer: number | null = null
let running = false
let processingFrame = false
let processingSample = false
let lastSampleAt = 0
let lastDetectionTimestamp = 0
let samples: number[][] = []

function getCanvas(): HTMLCanvasElement {
  canvas ??= document.createElement('canvas')
  return canvas
}

export function useFaceLogin() {
  const config = useRuntimeConfig()
  const baseURL = config.app.baseURL as string
  const { embed, warmUp } = useFaceEmbeddingModel()
  const { loadProfiles, matchProfile, linkAccount } = useFaceProfiles()

  async function ensureFaceLandmarker(): Promise<FaceLandmarker> {
    if (faceLandmarker) return faceLandmarker

    let promise = faceLandmarkerPromise
    if (!promise) {
      promise = createFaceLandmarker(baseURL)
      faceLandmarkerPromise = promise
      promise.catch(() => {
        if (faceLandmarkerPromise === promise) faceLandmarkerPromise = null
      })
    }

    const instance = await promise
    faceLandmarker = instance
    return instance
  }

  function handleResults(results: FaceLandmarkerResult) {
    if (status.value !== 'scanning' || !videoElement) return

    const landmarks = toFaceLandmarks(results.faceLandmarks?.[0])
    if (!landmarks.length) return

    const width = videoElement.videoWidth
    const height = videoElement.videoHeight
    const points = facePointsFromLandmarks(landmarks, width, height)
    if (!points || !isUsableFace(points, width)) return

    const now = performance.now()
    if (now - lastSampleAt < FACE_SAMPLE_INTERVAL_MS) return

    lastSampleAt = now
    void collectSample(points)
  }

  async function collectSample(points: FacePoint[]) {
    if (processingSample || !videoElement) return
    processingSample = true

    try {
      const image = alignFaceToImageData(videoElement, points, getCanvas())
      if (!image) return

      const embedding = await embed(image)
      if (status.value !== 'scanning') return
      samples.push(embedding)

      // Сохраняем промежуточный вектор сразу. Даже если пользователь
      // не дождётся конца скана и войдёт по email вручную, лицо запомнится.
      pendingEmbedding.value = averageEmbeddings(samples) ?? embedding

      if (samples.length < FACE_SAMPLES_TO_MATCH) return

      const average = averageEmbeddings(samples)
      if (!average) return

      const match = await matchProfile(average)
      if (status.value !== 'scanning') return
      if (match) {
        finishMatched(match, average)
        return
      }

      if (samples.length >= FACE_SAMPLES_MAX) finishNotFound(average)
    } catch {
      // Если скан уже отменили/закрыли, не переводим UI в ошибку.
      if (status.value === 'scanning') finishError()
    } finally {
      processingSample = false
    }
  }

  function finishMatched(match: FaceMatch, embedding: number[]) {
    pendingEmbedding.value = embedding
    pendingProfileId.value = match.profile.id
    matchedAccounts.value = [...match.profile.accounts]
      .filter(account => account.email)
      .sort((left, right) => right.lastLoginAt - left.lastLoginAt)

    stopCamera()
    status.value = 'matched'
  }

  function finishNotFound(embedding: number[] | null) {
    pendingEmbedding.value = embedding
    pendingProfileId.value = null
    matchedAccounts.value = []

    stopCamera()
    status.value = 'not-found'
  }

  function finishError() {
    // Уже увиденный вектор не выбрасываем: если лицо успели показать,
    // после ручного входа по email оно должно запомниться.
    pendingProfileId.value = null
    matchedAccounts.value = []

    stopCamera()
    status.value = 'error'
  }

  function scheduleFrame() {
    if (!running || !faceLandmarker) return

    frameTimer = window.setTimeout(() => {
      if (!running || !videoElement || !faceLandmarker) return

      if (!processingFrame && videoElement.readyState >= 2) {
        processingFrame = true
        try {
          const timestamp = Math.max(performance.now(), lastDetectionTimestamp + 1)
          lastDetectionTimestamp = timestamp
          handleResults(faceLandmarker.detectForVideo(videoElement, timestamp))
        } catch {
          // Один неудачный кадр не повод останавливать скан.
        } finally {
          processingFrame = false
        }
      }

      scheduleFrame()
    }, 80)
  }

  function stopCamera() {
    running = false

    if (frameTimer !== null) {
      window.clearTimeout(frameTimer)
      frameTimer = null
    }
    if (timeoutTimer !== null) {
      window.clearTimeout(timeoutTimer)
      timeoutTimer = null
    }

    if (stream) {
      for (const track of stream.getTracks()) track.stop()
      stream = null
    }

    if (videoElement) {
      videoElement.pause()
      videoElement.srcObject = null
    }

    videoElement = null
    processingFrame = false
    processingSample = false
  }

  function resetScan() {
    matchedAccounts.value = []
    pendingEmbedding.value = null
    pendingProfileId.value = null
    samples = []
    lastSampleAt = 0
    processingSample = false
  }

  /** Запускаем камеру и поиск по лицу. */
  async function start(video: HTMLVideoElement) {
    if (status.value === 'loading' || status.value === 'scanning') return

    resetScan()
    status.value = 'loading'
    videoElement = video
    video.muted = true

    try {
      // FaceLandmarker, ORT и модель грузятся параллельно с запросом камеры.
      // Пока всё это происходит, квадрат открыт и закрыт лоадинг-оверлеем.
      const loadPromise = Promise.all([
        loadProfiles(),
        ensureFaceLandmarker(),
        warmUp()
      ])
      loadPromise.catch(() => {
        // Ошибку загрузки обработаем ниже, когда будем её ждать.
      })

      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 }
        },
        audio: false
      })

      if (status.value !== 'loading') {
        stopCamera()
        return
      }

      video.srcObject = stream
      // Даём Vue показать видео (под оверлеем) до play(), иначе браузер
      // может не декодировать кадры у скрытого элемента.
      await nextTick()
      await video.play()

      if (status.value !== 'loading') {
        stopCamera()
        return
      }

      const [allProfiles] = await loadPromise
      hasProfiles.value = allProfiles.length > 0

      if (status.value !== 'loading') {
        stopCamera()
        return
      }

      running = true
      status.value = 'scanning'
      scheduleFrame()

      timeoutTimer = window.setTimeout(() => {
        if (status.value !== 'scanning') return
        const average = samples.length ? averageEmbeddings(samples) : null
        finishNotFound(average)
      }, FACE_SCAN_TIMEOUT_MS)
    } catch {
      if (status.value === 'loading' || status.value === 'scanning') finishError()
      else stopCamera()
    }
  }

  /** Остановить скан (кнопка «отмена»). */
  function stop() {
    stopCamera()
    if (status.value !== 'matched') {
      status.value = 'idle'
    }
  }

  /** Полный сброс при уходе со страницы логина. */
  function reset() {
    stopCamera()
    resetScan()

    if (faceLandmarker) {
      try {
        faceLandmarker.close()
      } catch {
        // Повторный close не критичен.
      }
      faceLandmarker = null
    }
    faceLandmarkerPromise = null
    status.value = 'idle'
  }

  /**
   * После успешного входа привязываем увиденное лицо к аккаунту.
   * Вызывать только после успешного submitCode.
   */
  async function linkAfterLogin(account: { email: string, name?: string | null }) {
    const embedding = pendingEmbedding.value
    if (!embedding) return

    try {
      await linkAccount({
        email: account.email,
        name: account.name,
        embedding,
        matchedProfileId: pendingProfileId.value
      })
    } finally {
      pendingEmbedding.value = null
      pendingProfileId.value = null
    }
  }

  return {
    status,
    matchedAccounts,
    hasProfiles,
    start,
    stop,
    reset,
    linkAfterLogin
  }
}
