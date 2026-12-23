import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision'
import { createFaceLandmarker } from '~/utils/faceLandmarker'

// Кастомный трекер для WebGazer: та же модель FaceLandmarker (Tasks Vision),
// что и в остальном проекте, вместо legacy Face Mesh. WebGazer ожидает от
// трекера только глазные патчи и массив позиций — остальную логику (регрессию
// взгляда) он делает сам.

// Индексы контуров глаз из WebGazer (те же, что у legacy Face Mesh).
const EYE_INDICES = {
  leftEyeUpper0: [466, 388, 387, 386, 385, 384, 398],
  leftEyeLower0: [263, 249, 390, 373, 374, 380, 381, 382, 362],
  rightEyeUpper0: [246, 161, 160, 159, 158, 157, 173],
  rightEyeLower0: [33, 7, 163, 144, 145, 153, 154, 155, 133]
}

interface EyePatch {
  patch: ImageData
  imagex: number
  imagey: number
  width: number
  height: number
}

interface EyeBBox {
  x: number
  y: number
  width: number
  height: number
}

function getPointsByIndices(keypoints: number[][], indices: number[]): number[][] {
  return indices.map(index => keypoints[index] ?? [0, 0, 0])
}

export function createFaceLandmarkerTrackerClass(baseURL: string) {
  return class FaceLandmarkerTracker {
    readonly name = 'FaceLandmarker'

    private landmarker: FaceLandmarker | null = null
    private landmarkerPromise: Promise<FaceLandmarker> | null = null
    private positionsArray: number[][] | null = null
    private lastTimestamp = 0

    async init(): Promise<FaceLandmarker> {
      if (this.landmarker) return this.landmarker

      let promise = this.landmarkerPromise
      if (!promise) {
        promise = createFaceLandmarker(baseURL)
        this.landmarkerPromise = promise
        promise.catch(() => {
          if (this.landmarkerPromise === promise) this.landmarkerPromise = null
        })
      }

      const instance = await promise
      this.landmarker = instance
      return instance
    }

    async getEyePatches(
      video: HTMLVideoElement,
      imageCanvas: HTMLCanvasElement,
      width: number,
      height: number
    ) {
      if (!imageCanvas || imageCanvas.width === 0) return null

      const landmarker = await this.init()

      let result: FaceLandmarkerResult
      try {
        const timestamp = Math.max(performance.now(), this.lastTimestamp + 1)
        this.lastTimestamp = timestamp
        result = landmarker.detectForVideo(video, timestamp)
      } catch {
        return false
      }

      const landmarks = result.faceLandmarks?.[0]
      if (!landmarks?.length) {
        this.positionsArray = null
        return false
      }

      const keypoints = landmarks.map(point => [
        point.x * width,
        point.y * height,
        point.z * width
      ])
      this.positionsArray = keypoints

      const getEyeBBox = (upperIndices: number[], lowerIndices: number[]): EyeBBox => {
        const eyeTopArc = getPointsByIndices(keypoints, upperIndices)
        const eyeBottomArc = getPointsByIndices(keypoints, lowerIndices)
        const topLeftX = Math.round(Math.min(...eyeTopArc.map(point => point[0]!)))
        const topLeftY = Math.round(Math.min(...eyeTopArc.map(point => point[1]!)))
        const bottomRightX = Math.round(Math.max(...eyeBottomArc.map(point => point[0]!)))
        const bottomRightY = Math.round(Math.max(...eyeBottomArc.map(point => point[1]!)))

        const x = Math.max(0, Math.min(imageCanvas.width - 1, topLeftX))
        const y = Math.max(0, Math.min(imageCanvas.height - 1, topLeftY))

        return {
          x,
          y,
          width: Math.max(0, Math.min(imageCanvas.width - x, bottomRightX - x)),
          height: Math.max(0, Math.min(imageCanvas.height - y, bottomRightY - y))
        }
      }

      const left = getEyeBBox(EYE_INDICES.leftEyeUpper0, EYE_INDICES.leftEyeLower0)
      const right = getEyeBBox(EYE_INDICES.rightEyeUpper0, EYE_INDICES.rightEyeLower0)

      if (!left.width || !right.width || !left.height || !right.height) {
        return null
      }

      const context = imageCanvas.getContext('2d', { willReadFrequently: true })
      if (!context) return null

      try {
        const leftImageData = context.getImageData(left.x, left.y, left.width, left.height)
        const rightImageData = context.getImageData(right.x, right.y, right.width, right.height)

        const toPatch = (bbox: EyeBBox, patch: ImageData): EyePatch => ({
          patch,
          imagex: bbox.x,
          imagey: bbox.y,
          width: bbox.width,
          height: bbox.height
        })

        return {
          left: toPatch(left, leftImageData),
          right: toPatch(right, rightImageData)
        }
      } catch {
        return null
      }
    }

    getPositions() {
      return this.positionsArray
    }

    reset() {
      this.positionsArray = null
    }

    drawFaceOverlay(context: CanvasRenderingContext2D, keypoints: number[][] | null) {
      if (!keypoints) return

      context.fillStyle = '#32EEDB'
      context.strokeStyle = '#32EEDB'
      context.lineWidth = 0.5

      for (const keypoint of keypoints) {
        const x = keypoint[0]!
        const y = keypoint[1]!

        context.beginPath()
        context.arc(x, y, 1, 0, 2 * Math.PI)
        context.closePath()
        context.fill()
      }
    }

    close() {
      try {
        this.landmarker?.close()
      } catch {
        // Повторный close не критичен.
      }
      this.landmarker = null
      this.landmarkerPromise = null
      this.positionsArray = null
    }
  }
}
