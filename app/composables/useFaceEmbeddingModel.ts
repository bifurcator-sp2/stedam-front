import type { InferenceSession } from 'onnxruntime-web'
import { imageDataToRgbTensor, normalizeEmbedding } from '~/utils/faceEmbedding'

// Ленивая загрузка onnxruntime-web и модели SFace (MobileFaceNet, 128-d).
// Рантайм и модель весят много, поэтому грузим их только когда пользователь
// реально нажал «Войти по лицу».

type OrtModule = typeof import('onnxruntime-web/wasm')

let ortModule: OrtModule | null = null
let session: InferenceSession | null = null
let sessionPromise: Promise<InferenceSession> | null = null
let inputName = 'data'
let outputName = 'fc1'

export function useFaceEmbeddingModel() {
  const config = useRuntimeConfig()
  const baseURL = config.app.baseURL as string

  async function loadOrt(): Promise<OrtModule> {
    if (!ortModule) {
      ortModule = await import('onnxruntime-web/wasm')

      // .mjs отдаётся статикой как application/octet-stream, и Firefox
      // отказывается импортировать такой модуль (NS_ERROR_CORRUPTED_CONTENT).
      // Поэтому загрузчик лежит как .js, а пути задаём явно.
      ortModule.env.wasm.wasmPaths = {
        mjs: `${baseURL}ort/ort-wasm-simd-threaded.js`,
        wasm: `${baseURL}ort/ort-wasm-simd-threaded.wasm`
      }
      ortModule.env.wasm.numThreads = 1
      ortModule.env.wasm.proxy = false
    }
    return ortModule
  }

  async function getSession(): Promise<InferenceSession> {
    if (session) return session

    if (!sessionPromise) {
      const promise = (async () => {
        const ort = await loadOrt()
        const response = await fetch(`${baseURL}models/face/sface.onnx`)
        if (!response.ok) {
          throw new Error(`Не удалось загрузить модель лица: ${response.status}`)
        }

        const model = await response.arrayBuffer()
        const created = await ort.InferenceSession.create(model, {
          executionProviders: ['wasm']
        })

        inputName = created.inputNames[0] ?? 'data'
        outputName = created.outputNames[0] ?? 'fc1'
        session = created
        return created
      })()

      sessionPromise = promise
      promise.catch(() => {
        if (sessionPromise === promise) sessionPromise = null
      })
    }

    return sessionPromise
  }

  /** Выровненный кадр 112×112 → L2-нормализованный эмбеддинг 128 чисел. */
  async function embed(image: ImageData): Promise<number[]> {
    const ort = await loadOrt()
    const activeSession = await getSession()

    const tensor = new ort.Tensor(
      'float32',
      imageDataToRgbTensor(image),
      [1, 3, 112, 112]
    )

    const results = await activeSession.run({ [inputName]: tensor })
    const output = results[outputName]
    if (!output) {
      throw new Error('Модель лица не вернула эмбеддинг')
    }

    return normalizeEmbedding(output.data as Float32Array)
  }

  /** Заранее загрузить ORT и модель, чтобы первый кадр считался без задержки. */
  async function warmUp(): Promise<void> {
    await getSession()
  }

  return { embed, warmUp }
}
