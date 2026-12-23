import type {
  FaceLandmarker,
  FaceLandmarkerOptions,
  NormalizedLandmark
} from '@mediapipe/tasks-vision'
import type { FaceLandmark } from '~/types/face'

// Новый MediaPipe FaceLandmarker (Tasks Vision) вместо legacy FaceMesh.
// Модель новее и точнее; индексы 478 лендмарков совместимы со старым Face Mesh.

let visionModulePromise: Promise<typeof import('@mediapipe/tasks-vision')> | null = null

function loadVisionModule() {
  visionModulePromise ??= import('@mediapipe/tasks-vision')
  return visionModulePromise
}

export async function createFaceLandmarker(baseURL: string): Promise<FaceLandmarker> {
  const { FilesetResolver, FaceLandmarker } = await loadVisionModule()

  const wasmFileset = await FilesetResolver.forVisionTasks(`${baseURL}mediapipe/tasks`)
  const modelAssetPath = `${baseURL}models/face/face_landmarker.task`

  const options: FaceLandmarkerOptions = {
    baseOptions: {
      modelAssetPath,
      delegate: 'GPU'
    },
    runningMode: 'VIDEO',
    numFaces: 1,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: false
  }

  try {
    return await FaceLandmarker.createFromOptions(wasmFileset, options)
  } catch {
    // На части устройств/браузеров WebGL-делегат недоступен.
    return await FaceLandmarker.createFromOptions(wasmFileset, {
      ...options,
      baseOptions: {
        modelAssetPath,
        delegate: 'CPU'
      }
    })
  }
}

export function toFaceLandmarks(landmarks: NormalizedLandmark[] | undefined): FaceLandmark[] {
  if (!landmarks) return []
  return landmarks.map(point => ({ x: point.x, y: point.y, z: point.z }))
}
