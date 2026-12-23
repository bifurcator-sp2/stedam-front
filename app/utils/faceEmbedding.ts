import type { FaceLandmark, FacePoint } from '~/types/face'

// Всё, что связано с геометрией лица и подготовкой кадра для ONNX-модели.
// Чистые функции — их удобно проверять без камеры и браузера.

export const FACE_INPUT_SIZE = 112
export const FACE_EMBEDDING_SIZE = 128

// Косинусный порог для SFace. OpenCV на LFW использует 0.363; берём выше,
// чтобы реже ошибаться — это только подсказка, а не вход.
export const FACE_MATCH_THRESHOLD = 0.45
// Если два разных человека почти одинаково похожи, подсказку не показываем.
export const FACE_MATCH_MARGIN = 0.02

// Каноническая раскладка 5 точек для SFace (112×112).
// Пары «левый/правый» — в координатах изображения.
const TARGET_POINTS: FacePoint[] = [
  { x: 38.2946, y: 51.6963 },
  { x: 73.5318, y: 51.5014 },
  { x: 56.0252, y: 71.7366 },
  { x: 41.5493, y: 92.3655 },
  { x: 70.7299, y: 92.2041 }
]

const LEFT_IRIS = [468, 469, 470, 471, 472]
const RIGHT_IRIS = [473, 474, 475, 476, 477]
const LEFT_EYE_CORNERS = [33, 133]
const RIGHT_EYE_CORNERS = [362, 263]
const NOSE_TIP = 1
const MOUTH_CORNERS = [61, 291]

export interface SimilarityTransform {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

function averagePoint(points: FacePoint[]): FacePoint {
  let x = 0
  let y = 0
  for (const point of points) {
    x += point.x
    y += point.y
  }
  return { x: x / points.length, y: y / points.length }
}

function pickPoints(landmarks: FaceLandmark[], indices: number[]): FacePoint[] {
  return indices
    .map(index => landmarks[index])
    .filter((point): point is FaceLandmark => Boolean(point))
    .map(point => ({ x: point.x, y: point.y }))
}

function eyeCenter(landmarks: FaceLandmark[], iris: number[], corners: number[]): FacePoint | null {
  const irisPoints = pickPoints(landmarks, iris)
  if (irisPoints.length) return averagePoint(irisPoints)
  const cornerPoints = pickPoints(landmarks, corners)
  if (cornerPoints.length === 2) {
    return { x: (cornerPoints[0]!.x + cornerPoints[1]!.x) / 2, y: (cornerPoints[0]!.y + cornerPoints[1]!.y) / 2 }
  }
  return null
}

/**
 * Пять опорных точек в пикселях: глаза (слева/справа по картинке), нос,
 * углы рта (слева/справа). Возвращает null, если лицо не найдено.
 */
export function facePointsFromLandmarks(
  landmarks: FaceLandmark[] | undefined,
  width: number,
  height: number
): FacePoint[] | null {
  if (!landmarks || landmarks.length < 468 || width <= 0 || height <= 0) return null

  const toPixels = (point: FacePoint): FacePoint => ({ x: point.x * width, y: point.y * height })

  const eyeA = eyeCenter(landmarks, LEFT_IRIS, LEFT_EYE_CORNERS)
  const eyeB = eyeCenter(landmarks, RIGHT_IRIS, RIGHT_EYE_CORNERS)
  const nose = landmarks[NOSE_TIP]
  const mouthA = landmarks[MOUTH_CORNERS[0]!]
  const mouthB = landmarks[MOUTH_CORNERS[1]!]
  if (!eyeA || !eyeB || !nose || !mouthA || !mouthB) return null

  const eyes = [toPixels(eyeA), toPixels(eyeB)].sort((left, right) => left.x - right.x)
  const mouth = [toPixels(mouthA), toPixels(mouthB)].sort((left, right) => left.x - right.x)

  return [
    eyes[0]!,
    eyes[1]!,
    toPixels({ x: nose.x, y: nose.y }),
    mouth[0]!,
    mouth[1]!
  ]
}

/**
 * Проверяем, что лицо крупное и достаточно фронтальное, чтобы считать
 * эмбеддинг. Иначе пропускаем кадр и ждём следующий.
 */
export function isUsableFace(points: FacePoint[] | null, width: number): boolean {
  if (!points || width <= 0) return false

  const [eyeLeft, eyeRight, nose] = points
  if (!eyeLeft || !eyeRight || !nose) return false

  const eyeDistance = Math.hypot(eyeRight.x - eyeLeft.x, eyeRight.y - eyeLeft.y)
  if (eyeDistance < width * 0.06) return false

  const roll = Math.abs(Math.atan2(eyeRight.y - eyeLeft.y, eyeRight.x - eyeLeft.x))
  if (roll > 0.35) return false

  const eyeMidX = (eyeLeft.x + eyeRight.x) / 2
  const yaw = Math.abs(nose.x - eyeMidX) / eyeDistance
  return yaw < 0.35
}

/**
 * Подбираем similarity-преобразование (масштаб, поворот, сдвиг), которое
 * переводит 5 точек лица в канонические точки SFace.
 */
export function estimateSimilarityTransform(
  source: FacePoint[],
  target: FacePoint[] = TARGET_POINTS
): SimilarityTransform | null {
  if (source.length !== target.length || source.length === 0) return null

  let sourceMeanX = 0
  let sourceMeanY = 0
  let targetMeanX = 0
  let targetMeanY = 0

  for (let i = 0; i < source.length; i++) {
    sourceMeanX += source[i]!.x
    sourceMeanY += source[i]!.y
    targetMeanX += target[i]!.x
    targetMeanY += target[i]!.y
  }

  sourceMeanX /= source.length
  sourceMeanY /= source.length
  targetMeanX /= target.length
  targetMeanY /= target.length

  let a = 0
  let b = 0
  let sourceVariance = 0

  for (let i = 0; i < source.length; i++) {
    const sourceX = source[i]!.x - sourceMeanX
    const sourceY = source[i]!.y - sourceMeanY
    const targetX = target[i]!.x - targetMeanX
    const targetY = target[i]!.y - targetMeanY

    a += sourceX * targetX + sourceY * targetY
    b += sourceX * targetY - sourceY * targetX
    sourceVariance += sourceX * sourceX + sourceY * sourceY
  }

  if (sourceVariance < 1e-6) return null

  const scale = Math.hypot(a, b) / sourceVariance
  const angle = Math.atan2(b, a)
  const cos = Math.cos(angle) * scale
  const sin = Math.sin(angle) * scale

  const a00 = cos
  const a01 = -sin
  const a10 = sin
  const a11 = cos
  const e = targetMeanX - (a00 * sourceMeanX + a01 * sourceMeanY)
  const f = targetMeanY - (a10 * sourceMeanX + a11 * sourceMeanY)

  return { a: a00, b: a10, c: a01, d: a11, e, f }
}

/**
 * Выравниваем лицо по лендмаркам и получаем кадр 112×112, как в
 * OpenCV FaceRecognizerSF::alignCrop.
 */
export function alignFaceToImageData(
  video: HTMLVideoElement,
  points: FacePoint[],
  canvas: HTMLCanvasElement
): ImageData | null {
  const transform = estimateSimilarityTransform(points)
  if (!transform) return null

  const width = video.videoWidth
  const height = video.videoHeight
  if (!width || !height) return null

  canvas.width = FACE_INPUT_SIZE
  canvas.height = FACE_INPUT_SIZE

  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null

  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.setTransform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f)
  context.drawImage(video, 0, 0, width, height)
  context.setTransform(1, 0, 0, 1, 0, 0)

  return context.getImageData(0, 0, FACE_INPUT_SIZE, FACE_INPUT_SIZE)
}

/**
 * ImageData → NCHW float32 RGB 0..255. Именно так SFace-модель ждёт вход
 * (OpenCV blobFromImage со scalefactor=1, swapRB=true, без mean).
 */
export function imageDataToRgbTensor(image: ImageData): Float32Array {
  const { data, width, height } = image
  const planeSize = width * height
  const tensor = new Float32Array(3 * planeSize)

  for (let i = 0; i < planeSize; i++) {
    tensor[i] = data[i * 4]!
    tensor[planeSize + i] = data[i * 4 + 1]!
    tensor[2 * planeSize + i] = data[i * 4 + 2]!
  }

  return tensor
}

export function normalizeEmbedding(vector: ArrayLike<number>): number[] {
  let norm = 0
  for (let i = 0; i < vector.length; i++) norm += vector[i]! * vector[i]!
  norm = Math.sqrt(norm)
  const result = new Array<number>(vector.length)

  for (let i = 0; i < vector.length; i++) {
    result[i] = norm > 0 ? vector[i]! / norm : 0
  }

  return result
}

export function cosineSimilarity(left: ArrayLike<number>, right: ArrayLike<number>): number {
  const length = Math.min(left.length, right.length)
  let dot = 0

  for (let i = 0; i < length; i++) dot += left[i]! * right[i]!

  return dot
}

export function averageEmbeddings(embeddings: number[][]): number[] | null {
  if (!embeddings.length) return null

  const size = embeddings[0]!.length
  const sum = new Array<number>(size).fill(0)

  for (const embedding of embeddings) {
    if (embedding.length !== size) continue
    for (let i = 0; i < size; i++) sum[i] = (sum[i] ?? 0) + embedding[i]!
  }

  return normalizeEmbedding(sum)
}
