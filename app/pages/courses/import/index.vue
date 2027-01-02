<script setup lang="ts">
/* eslint-disable vue/no-v-html -- HTML из course.json проходит whitelist-санитайзер DOMPurify перед v-html */
import DOMPurify from 'isomorphic-dompurify'
import katex from 'katex'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

/**
 * Импорт учебных курсов (docs/courses-extarctor.md, раздел 2.11).
 *
 * Страница ведёт сценарий целиком: загрузка документа, оценка объёма,
 * согласование, отслеживание прогресса и просмотр готового course.json
 * (отрендеренный курс + исходный JSON). Все запросы идут через useApi,
 * поэтому cookie-аутентификация Sanctum и toast-ошибки работают как везде.
 */

type ImportStatus = 'uploaded' | 'estimating' | 'estimate_ready' | 'processing' | 'ready' | 'failed' | 'canceled'

interface ImportSourceStats {
  pages: number
  characters: number
  images: number
  page_images: number
  chunks: number
}

interface ImportCost {
  currency: string
  input: number
  output: number
  total: number
  input_per_million: number
  output_per_million: number
  provider: string
  model: string
}

interface ImportEstimate {
  difficulty: string
  difficulty_score: number
  tokens: {
    input: number
    output: number
    total: number
  }
  cost: ImportCost | null
  time_seconds: number
  lessons: number
  blocks: number
  source: ImportSourceStats
  notes: string
  created_at: string
}

interface ImportProgress {
  stage: string
  current: number
  total: number
  percent: number
}

interface ImportError {
  code: string
  message: string
}

interface ImportLessonMeta {
  title: string | null
  kind: string
  blocks: number
}

interface ImportResult {
  lessons: number
  blocks: number
  images: number
  lessons_meta: ImportLessonMeta[]
  warnings: string[]
  comments: string[]
}

interface CourseImport {
  id: string
  status: ImportStatus
  original_name: string
  format: string
  mime: string
  instructions: string | null
  size_bytes: number
  created_at: string
  updated_at: string
  expires_at: string
  expired: boolean
  estimate: ImportEstimate | null
  progress: ImportProgress | null
  error: ImportError | null
  result: ImportResult | null
  course_url: string | null
  images_base_url: string | null
  archive_url: string | null
}

interface ImportListMeta {
  current_page: number
  per_page: number
  has_more_pages: boolean
  from: number | null
  to: number | null
  total: number
}

interface ImportListResponse {
  data: CourseImport[]
  meta: ImportListMeta
}

interface ImportResponse {
  data: CourseImport
}

interface CourseTask {
  question: string
  reference_answer: string | null
  solution: string | null
}

interface CourseBlock {
  html: string
  task: CourseTask | null
  images: string[]
}

type CourseLesson = CourseBlock[]

interface RenderedTask {
  question: string
  referenceAnswer: string | null
  solution: string | null
}

interface RenderedImage {
  name: string
  src: string
}

interface RenderedBlock {
  html: string
  task: RenderedTask | null
  images: RenderedImage[]
}

interface RenderedLesson {
  index: number
  title: string
  kind: string | null
  blockCount: number
  blocks: RenderedBlock[]
}

interface UploadErrorInfo {
  message: string
  code: string | null
  importId: string | null
}

interface ActionErrorInfo {
  message: string
  code: string | null
}

type BadgeColor = 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'
type ActionName = 'approve' | 'cancel' | 'archive'

const title = 'Импорт курсов'
const description = 'Загрузка учебных материалов и извлечение структуры курса'

definePageMeta({
  layout: 'main',
  title,
  // По умолчанию бэкенд разрешает эти роли (COURSE_IMPORT_ALLOWED_ROLES).
  roles: ['teacher', 'admin', 'methodologist']
})

useSeoMeta({
  titleTemplate: '',
  title,
  ogTitle: title,
  description,
  ogDescription: description,
  ogImage: 'https://ui.nuxt.com/assets/templates/nuxt/saas-light.png'
})

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'])
const ALLOWED_EXTENSIONS = new Set(['doc', 'docx', 'pdf', 'html', 'htm', ...IMAGE_EXTENSIONS])
const ACCEPT_ATTR = '.doc,.docx,.pdf,.html,.htm,.jpg,.jpeg,.png,.webp,.gif,.bmp'
const MAX_FILE_BYTES = 50 * 1024 * 1024
// Лимит одного изображения страницы (COURSE_IMPORT_IMAGE_MAX_BYTES).
const MAX_IMAGE_FILE_BYTES = 10 * 1024 * 1024
// Лимит дополнительных указаний к генерации.
const INSTRUCTIONS_MAX_CHARS = 2000
const PER_PAGE = 20
const POLL_INTERVAL_MS = 2500
const ACTIVE_STATUSES = new Set<ImportStatus>(['uploaded', 'estimating', 'processing'])

// Whitelist совпадает с бэкенд-санитайзером (раздел 1.4): img/script/style
// и прочие опасные теги отбрасываются, стили/классы не сохраняются.
const ALLOWED_HTML_TAGS = [
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'em', 'b', 'i', 'u', 's', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'sub', 'sup', 'a', 'div', 'span'
]
const ALLOWED_HTML_ATTRS = ['href', 'colspan', 'rowspan', 'start']
const ALLOWED_URI_RE = /^(?:https?:|mailto:)/i

const STATUS_LABELS: Record<string, string> = {
  uploaded: 'Загружен',
  estimating: 'Оценка…',
  estimate_ready: 'Оценка готова',
  processing: 'Генерация…',
  ready: 'Готов',
  failed: 'Ошибка',
  canceled: 'Отменён'
}

const STATUS_COLORS: Record<string, BadgeColor> = {
  uploaded: 'neutral',
  estimating: 'info',
  estimate_ready: 'primary',
  processing: 'info',
  ready: 'success',
  failed: 'error',
  canceled: 'neutral'
}

const DIFFICULTY_LABELS: Record<string, string> = {
  easy: 'Простая',
  medium: 'Средняя',
  hard: 'Сложная'
}

const DIFFICULTY_COLORS: Record<string, BadgeColor> = {
  easy: 'success',
  medium: 'warning',
  hard: 'error'
}

const STAGE_LABELS: Record<string, string> = {
  preparing: 'Подготовка документа',
  estimating: 'Оценка объёма',
  generating: 'Генерация курса',
  finalizing: 'Сборка результата'
}

const COURSE_TABS = [
  { label: 'Просмотр', value: 'view', icon: 'i-lucide-eye' },
  { label: 'JSON', value: 'json', icon: 'i-lucide-code' }
]

const api = useApi()
const toast = useToast()
const runtimeConfig = useRuntimeConfig()

// ==================== Курс USD → RUB ====================

/**
 * Курс пересчёта сохраняется в localStorage, чтобы не вводить его каждый раз.
 * Пустое/некорректное значение означает «показывать только валюту тарифа».
 */
const usdRubRateInput = useLocalStorage<string>('course-import-usd-rub-rate', '')

const usdRubRate = computed<number | null>(() => {
  const raw = usdRubRateInput.value.replace(/\s+/g, '').replace(',', '.')
  if (!raw) return null

  const rate = Number(raw)
  return Number.isFinite(rate) && rate > 0 ? rate : null
})

const usdRubRateInvalid = computed(() => usdRubRateInput.value.trim() !== '' && usdRubRate.value === null)

const usdRubRateHelp = computed(() => (usdRubRateInvalid.value
  ? 'Введите положительное число, например 80.'
  : '₽ за 1 $. Если указан, стоимость дополнительно показывается в рублях.'))

// ==================== Загрузка файла ====================

const fileInputRef = ref<HTMLInputElement | null>(null)
const selectedFile = ref<File | null>(null)
const fileError = ref<string | null>(null)
const uploadError = ref<UploadErrorInfo | null>(null)
const uploading = ref(false)
const useAsyncUpload = ref(false)
const dragActive = ref(false)

const canUpload = computed(() => !!selectedFile.value && !uploading.value && !fileError.value)

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function isImageExtension(extension: string): boolean {
  return IMAGE_EXTENSIONS.has(extension.toLowerCase())
}

function fileTypeIcon(extension: string): string {
  return isImageExtension(extension) ? 'i-lucide-image' : 'i-lucide-file-text'
}

function validateFile(file: File): string | null {
  const extension = fileExtension(file.name)

  if (!ALLOWED_EXTENSIONS.has(extension)) {
    return 'Поддерживаются DOC, DOCX, PDF, HTML, а также изображения страниц: JPG, JPEG, PNG, WebP, GIF, BMP.'
  }

  if (file.size === 0) {
    return 'Файл пустой.'
  }

  if (isImageExtension(extension) && file.size > MAX_IMAGE_FILE_BYTES) {
    return 'Изображение страницы больше 10 МБ. Уменьшите его и загрузите снова.'
  }

  if (file.size > MAX_FILE_BYTES) {
    return 'Файл больше 50 МБ. Уменьшите его или разделите на несколько документов.'
  }

  return null
}

function acceptFile(file: File) {
  const error = validateFile(file)

  if (error) {
    selectedFile.value = null
    fileError.value = error
    return
  }

  fileError.value = null
  uploadError.value = null
  selectedFile.value = file
}

function clearSelectedFile() {
  selectedFile.value = null
  fileError.value = null
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function pickFile() {
  if (uploading.value) return
  fileInputRef.value?.click()
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]

  if (file) acceptFile(file)

  // Сбрасываем value, чтобы повторный выбор того же файла снова вызвал change.
  input.value = ''
}

function onDragEnter(event: DragEvent) {
  if (uploading.value) return
  if (event.dataTransfer?.types.includes('Files')) dragActive.value = true
}

function onDragOver(event: DragEvent) {
  if (uploading.value) return
  if (event.dataTransfer?.types.includes('Files')) {
    event.preventDefault()
    dragActive.value = true
  }
}

function onDragLeave() {
  dragActive.value = false
}

function onDrop(event: DragEvent) {
  dragActive.value = false
  if (uploading.value) return

  const file = event.dataTransfer?.files?.[0]
  if (file) acceptFile(file)
}

function extractImportFromError(error: unknown): CourseImport | null {
  const candidate = (error as { data?: { data?: unknown } } | null)?.data?.data

  if (!candidate || typeof candidate !== 'object') return null

  const value = candidate as Partial<CourseImport>
  if (typeof value.id !== 'string' || typeof value.status !== 'string') return null

  return value as CourseImport
}

function extractErrorCode(error: unknown): string | null {
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code
  return typeof code === 'string' && code !== '' ? code : null
}

function uploadErrorDescription(info: UploadErrorInfo): string {
  if (!info.importId) return info.message
  return `${info.message} Импорт сохранён в списке — его можно удалить.`
}

async function uploadFile() {
  const file = selectedFile.value
  if (!file || uploading.value) return

  const validationError = validateFile(file)
  if (validationError) {
    fileError.value = validationError
    return
  }

  uploading.value = true
  uploadError.value = null
  const asyncMode = useAsyncUpload.value

  try {
    const form = new FormData()
    form.append('file', file)

    const endpoint = asyncMode ? '/course-imports/async' : '/course-imports'
    const response = await api.post<ImportResponse>(endpoint, form, { silent: true })
    const imported = response.data

    page.value = 1
    selected.value = imported
    selectedFile.value = null
    fileError.value = null
    if (fileInputRef.value) fileInputRef.value.value = ''

    await loadImports({ silent: true })

    if (asyncMode && isActiveStatus(imported.status)) {
      toast.add({
        title: 'Файл загружен',
        description: 'Оценка выполняется в фоне — статус обновится автоматически.',
        color: 'success',
        icon: 'i-lucide-upload'
      })
    } else {
      toast.add({
        title: 'Оценка готова',
        description: imported.original_name,
        color: 'success',
        icon: 'i-lucide-check'
      })
    }
  } catch (error) {
    const failedImport = extractImportFromError(error)

    if (failedImport) {
      page.value = 1
      selected.value = failedImport
      await loadImports({ silent: true })
    }

    uploadError.value = {
      message: getApiErrorMessage(error, 'Не удалось загрузить файл'),
      code: extractErrorCode(error),
      importId: failedImport?.id ?? null
    }

    toast.add({
      title: 'Не удалось загрузить файл',
      description: uploadError.value.message,
      color: 'error',
      icon: 'i-lucide-circle-x'
    })
  } finally {
    uploading.value = false
  }
}

// ==================== Список импортов ====================

const imports = ref<CourseImport[]>([])
const listMeta = ref<ImportListMeta | null>(null)
const page = ref(1)
const listLoading = ref(false)
const listLoaded = ref(false)
const listError = ref<string | null>(null)
let listRequestId = 0

const selected = ref<CourseImport | null>(null)

const pageCount = computed(() => {
  const total = listMeta.value?.total ?? 0
  return Math.max(1, Math.ceil(total / PER_PAGE))
})

const listRangeLabel = computed(() => {
  const meta = listMeta.value
  if (!meta || meta.total === 0) return 'Импортов пока нет'

  const from = meta.from ?? ((meta.current_page - 1) * meta.per_page + 1)
  const to = meta.to ?? Math.min(meta.current_page * meta.per_page, meta.total)
  return `Показано ${from}–${to} из ${meta.total}`
})

interface LoadImportsOptions {
  silent?: boolean
  autoSelect?: boolean
}

async function loadImports(options: LoadImportsOptions = {}) {
  const requestId = ++listRequestId
  listLoading.value = true
  if (!options.silent) listError.value = null

  try {
    const response = await api.get<ImportListResponse>('/course-imports', {
      params: { page: page.value, per_page: PER_PAGE },
      refresh: true,
      silent: options.silent ?? false
    })

    if (requestId !== listRequestId) return

    imports.value = response.data
    listMeta.value = response.meta

    // Синхронизируем открытый импорт со свежими данными списка.
    if (selected.value) {
      const fresh = response.data.find(item => item.id === selected.value?.id)
      if (fresh) selected.value = fresh
    }

    if (options.autoSelect && !selected.value && response.data.length > 0) {
      selected.value = response.data[0] ?? null
    }
  } catch (error) {
    if (requestId !== listRequestId) return
    if (!options.silent) {
      listError.value = getApiErrorMessage(error, 'Не удалось загрузить список импортов')
    }
  } finally {
    if (requestId === listRequestId) {
      listLoading.value = false
      listLoaded.value = true
    }
  }
}

function selectImport(item: CourseImport) {
  actionError.value = null
  selected.value = item
}

function goToPage(nextPage: number) {
  if (nextPage < 1 || nextPage > pageCount.value || nextPage === page.value) return
  page.value = nextPage
  void loadImports()
}

// ==================== Прогресс и polling ====================

function isActiveStatus(status: string): boolean {
  return ACTIVE_STATUSES.has(status as ImportStatus)
}

const activeCount = computed(() => {
  let count = 0
  for (const item of imports.value) {
    if (isActiveStatus(item.status)) count++
  }
  if (selected.value && isActiveStatus(selected.value.status)) count++
  return count
})

let pollTimer: ReturnType<typeof setInterval> | null = null
let pollInFlight = false

function startPolling() {
  if (pollTimer) return
  pollTimer = setInterval(() => {
    void pollActive()
  }, POLL_INTERVAL_MS)
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

async function pollActive() {
  if (pollInFlight) return
  if (import.meta.client && document.visibilityState === 'hidden') return

  const selectedId = selected.value && isActiveStatus(selected.value.status) ? selected.value.id : null
  const hasActiveOnPage = imports.value.some(item => isActiveStatus(item.status))

  if (!selectedId && !hasActiveOnPage) {
    stopPolling()
    return
  }

  pollInFlight = true

  try {
    if (hasActiveOnPage) {
      await loadImports({ silent: true })
    }

    if (selectedId && selected.value?.id === selectedId) {
      const response = await api.request<ImportResponse>('GET', `/course-imports/${selectedId}`, { silent: true })
      if (selected.value?.id === selectedId) applyImport(response.data)
    }
  } catch {
    // Ошибки polling не показываем: следующий тик попробует снова.
  } finally {
    pollInFlight = false
  }
}

watch(activeCount, (count) => {
  if (count > 0) startPolling()
  else stopPolling()
}, { immediate: true })

// ==================== Действия над импортом ====================

const actionError = ref<ActionErrorInfo | null>(null)
const actionLoading = ref<ActionName | null>(null)
const approveInstructions = ref('')

function applyImport(updated: CourseImport) {
  const index = imports.value.findIndex(item => item.id === updated.id)
  if (index !== -1) imports.value[index] = updated
  if (selected.value?.id === updated.id) selected.value = updated
}

async function refreshSelectedSilently() {
  const current = selected.value
  if (!current) return

  try {
    const response = await api.request<ImportResponse>('GET', `/course-imports/${current.id}`, { silent: true })
    if (selected.value?.id === current.id) applyImport(response.data)
  } catch {
    // Состояние обновится при следующем опросе/действии.
  }
}

async function approveImport() {
  const current = selected.value
  if (!current || actionLoading.value) return

  actionError.value = null
  actionLoading.value = 'approve'

  try {
    const instructionText = approveInstructions.value.trim()
    const body = instructionText
      ? { instructions: instructionText.slice(0, INSTRUCTIONS_MAX_CHARS) }
      : undefined

    const response = await api.post<ImportResponse>(
      `/course-imports/${current.id}/approve`,
      body,
      { silent: true }
    )
    applyImport(response.data)
    approveInstructions.value = ''
    toast.add({
      title: 'Генерация запущена',
      description: instructionText
        ? 'Указания переданы модели, статус и прогресс обновляются автоматически.'
        : 'Статус и прогресс обновляются автоматически.',
      color: 'success',
      icon: 'i-lucide-check'
    })
  } catch (error) {
    await handleActionError(error, 'Не удалось согласовать импорт')
  } finally {
    actionLoading.value = null
  }
}

async function cancelImport() {
  const current = selected.value
  if (!current || actionLoading.value) return

  actionError.value = null
  actionLoading.value = 'cancel'

  try {
    const response = await api.post<ImportResponse>(
      `/course-imports/${current.id}/cancel`,
      undefined,
      { silent: true }
    )
    applyImport(response.data)
    toast.add({
      title: 'Импорт отменён',
      description: current.original_name,
      color: 'success',
      icon: 'i-lucide-check'
    })
  } catch (error) {
    await handleActionError(error, 'Не удалось отменить импорт')
  } finally {
    actionLoading.value = null
  }
}

async function downloadArchive() {
  const current = selected.value
  if (!current || current.status !== 'ready' || actionLoading.value) return

  actionError.value = null
  actionLoading.value = 'archive'

  try {
    const url = current.archive_url ?? `/course-imports/${current.id}/archive`
    const blob = await api.request<Blob>('GET', url, {
      responseType: 'blob',
      headers: { Accept: 'application/zip' },
      silent: true
    })

    if (!(blob instanceof Blob)) {
      throw new Error('Сервер вернул не архив.')
    }

    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = `course-import-${current.id}.zip`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)

    toast.add({
      title: 'Архив скачан',
      description: `course-import-${current.id}.zip`,
      color: 'success',
      icon: 'i-lucide-archive'
    })
  } catch (error) {
    const info = await readBlobErrorInfo(error, 'Не удалось скачать архив')
    actionError.value = info
    toast.add({
      title: 'Не удалось скачать архив',
      description: info.message,
      color: 'error',
      icon: 'i-lucide-circle-x'
    })
    await refreshSelectedSilently()
  } finally {
    actionLoading.value = null
  }
}

/**
 * При responseType: 'blob' тело ошибки тоже приходит Blob'ом, поэтому
 * разбираем JSON вручную, чтобы показать message/code от бэкенда.
 */
async function readBlobErrorInfo(error: unknown, fallback: string): Promise<ActionErrorInfo> {
  const data = (error as { data?: unknown } | null)?.data

  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text()) as { message?: unknown, code?: unknown }
      const message = typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message
        : getApiErrorMessage(error, fallback)
      const code = typeof parsed.code === 'string' && parsed.code !== '' ? parsed.code : null
      return { message, code }
    } catch {
      // Тело — не JSON; используем обычное сообщение ошибки запроса.
    }
  }

  return {
    message: getApiErrorMessage(error, fallback),
    code: extractErrorCode(error)
  }
}

async function handleActionError(error: unknown, fallback: string) {
  const updated = extractImportFromError(error)
  if (updated) applyImport(updated)

  actionError.value = {
    message: getApiErrorMessage(error, fallback),
    code: extractErrorCode(error)
  }

  toast.add({
    title: 'Не удалось выполнить действие',
    description: actionError.value.message,
    color: 'error',
    icon: 'i-lucide-circle-x'
  })

  if (!updated) await refreshSelectedSilently()
}

// ==================== Удаление ====================

const deleteOpen = ref(false)
const deleteTarget = ref<CourseImport | null>(null)
const deleting = ref(false)
const deleteError = ref<string | null>(null)

function askDelete(item: CourseImport) {
  deleteError.value = null
  deleteTarget.value = item
  deleteOpen.value = true
}

watch(deleteOpen, (open) => {
  if (!open) {
    deleteTarget.value = null
    deleteError.value = null
  }
})

async function confirmDelete(close: () => void) {
  const target = deleteTarget.value
  if (!target || deleting.value) return

  deleting.value = true
  deleteError.value = null

  try {
    await api.request('DELETE', `/course-imports/${target.id}`, { silent: true })

    const wasSelected = selected.value?.id === target.id
    if (wasSelected) selected.value = null
    if (imports.value.length === 1 && page.value > 1) page.value -= 1

    close()
    deleteTarget.value = null

    await loadImports({ autoSelect: wasSelected || selected.value === null })

    toast.add({
      title: 'Импорт удалён',
      description: target.original_name,
      color: 'success',
      icon: 'i-lucide-trash-2'
    })
  } catch (error) {
    deleteError.value = getApiErrorMessage(error, 'Не удалось удалить импорт')
  } finally {
    deleting.value = false
  }
}

// ==================== course.json ====================

const course = ref<CourseLesson[] | null>(null)
const courseLoading = ref(false)
const courseError = ref<string | null>(null)
const courseTab = ref<'view' | 'json'>('view')
let courseRequestId = 0

async function loadCourse() {
  const current = selected.value
  if (!current || current.status !== 'ready') return

  const requestId = ++courseRequestId
  const url = current.course_url ?? `/course-imports/${current.id}/course`

  courseLoading.value = true
  courseError.value = null

  try {
    const response = await api.request<CourseLesson[]>('GET', url, { silent: true })
    if (requestId !== courseRequestId) return

    if (!Array.isArray(response)) {
      throw new Error('course.json должен содержать массив уроков')
    }

    course.value = response
  } catch (error) {
    if (requestId !== courseRequestId) return
    courseError.value = getApiErrorMessage(error, 'Не удалось загрузить course.json')
    course.value = null
  } finally {
    if (requestId === courseRequestId) courseLoading.value = false
  }
}

// Ключ меняется при смене импорта или его статуса. При переходе в ready
// подгружаем course.json, при смене импорта — сбрасываем прошлый результат.
const selectedKey = computed(() => (selected.value ? `${selected.value.id}#${selected.value.status}` : ''))

watch(selectedKey, (key, previousKey) => {
  const [newId, newStatus] = key.split('#')
  const [oldId, oldStatus] = (previousKey ?? '').split('#')

  if (newId !== oldId) {
    course.value = null
    courseError.value = null
    courseLoading.value = false
    courseRequestId++
    courseTab.value = 'view'
    actionError.value = null
    approveInstructions.value = ''
  }

  if (newId && newStatus === 'ready' && (newId !== oldId || oldStatus !== 'ready')) {
    void loadCourse()
  }
})

const rawCourseJson = computed(() => {
  if (course.value === null) return ''
  return JSON.stringify(course.value, null, 2)
})

async function copyCourseJson() {
  if (!rawCourseJson.value) return

  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
    await navigator.clipboard.writeText(rawCourseJson.value)
    toast.add({ title: 'JSON скопирован', color: 'success', icon: 'i-lucide-check' })
  } catch {
    toast.add({
      title: 'Не удалось скопировать JSON',
      description: 'Буфер обмена недоступен в браузере.',
      color: 'error',
      icon: 'i-lucide-circle-x'
    })
  }
}

function downloadCourseJson() {
  if (!selected.value || course.value === null) return

  const blob = new Blob([rawCourseJson.value], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const baseName = selected.value.original_name
    .replace(/\.[^.]+$/, '')
    .replace(/[^\w.-]+/g, '_') || 'course'

  link.href = url
  link.download = `${baseName}-${selected.value.id.slice(0, 8)}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ==================== Отрисовка HTML и формул ====================

function sanitizeBlockHtml(html: string): string {
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ALLOWED_HTML_TAGS,
    ALLOWED_ATTR: ALLOWED_HTML_ATTRS,
    ALLOWED_URI_REGEXP: ALLOWED_URI_RE
  })

  if (!import.meta.client) return clean

  const container = document.createElement('div')
  container.innerHTML = clean

  container.querySelectorAll('a').forEach((anchor) => {
    anchor.setAttribute('rel', 'nofollow noopener noreferrer')
    anchor.removeAttribute('target')
  })

  return container.innerHTML
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

const MATH_PATTERN = /\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g

function renderMathInText(text: string): string {
  MATH_PATTERN.lastIndex = 0

  let output = ''
  let lastIndex = 0
  let match = MATH_PATTERN.exec(text)

  while (match) {
    output += escapeHtmlText(text.slice(lastIndex, match.index))

    const inlineLatex = match[1]
    const latex = (inlineLatex ?? match[2] ?? '').trim()

    if (!latex) {
      output += escapeHtmlText(match[0])
    } else {
      try {
        output += katex.renderToString(latex, {
          displayMode: inlineLatex === undefined,
          throwOnError: false,
          strict: 'ignore'
        })
      } catch {
        output += escapeHtmlText(match[0])
      }
    }

    lastIndex = match.index + match[0].length
    match = MATH_PATTERN.exec(text)
  }

  output += escapeHtmlText(text.slice(lastIndex))
  return output
}

function renderRichHtml(html: string | null | undefined): string {
  if (!html) return ''

  const sanitized = sanitizeBlockHtml(html)
  if (!import.meta.client) return sanitized

  const container = document.createElement('div')
  container.innerHTML = sanitized

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []

  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const value = node.nodeValue ?? ''

    if (!value.includes('\\(') && !value.includes('\\[')) continue

    const parent = node.parentElement
    if (parent?.closest('code, pre')) continue

    textNodes.push(node)
  }

  for (const node of textNodes) {
    const value = node.nodeValue ?? ''
    const rendered = renderMathInText(value)

    if (rendered === value) continue

    const wrapper = document.createElement('span')
    wrapper.innerHTML = rendered
    node.replaceWith(wrapper)
  }

  return container.innerHTML
}

function imageUrl(path: string): string {
  const base = selected.value?.images_base_url
  if (!base) return ''

  const file = path.split('/').filter(Boolean).pop() ?? ''
  if (!file) return ''

  const relativeUrl = `${base.replace(/\/+$/, '')}/${encodeURIComponent(file)}`

  if (/^https?:\/\//i.test(relativeUrl)) return relativeUrl

  const apiBase = String(runtimeConfig.public.apiBase ?? '/api').replace(/\/+$/, '')
  return `${apiBase}/${relativeUrl.replace(/^\/+/, '')}`
}

function renderTask(task: CourseTask | null): RenderedTask | null {
  if (!task || typeof task !== 'object') return null

  return {
    question: renderRichHtml(task.question),
    referenceAnswer: task.reference_answer ? renderRichHtml(task.reference_answer) : null,
    solution: task.solution ? renderRichHtml(task.solution) : null
  }
}

const renderedCourse = computed<RenderedLesson[]>(() => {
  if (!course.value) return []

  const meta = selected.value?.result?.lessons_meta ?? []

  return course.value.map((lessonBlocks, index) => {
    const blocks = Array.isArray(lessonBlocks) ? lessonBlocks : []
    const lessonMeta = meta[index]

    const lessonTitle = typeof lessonMeta?.title === 'string' && lessonMeta.title.trim()
      ? lessonMeta.title.trim()
      : `Урок ${index + 1}`

    return {
      index,
      title: lessonTitle,
      kind: lessonMeta?.kind ?? null,
      blockCount: blocks.length,
      blocks: blocks.map((block) => {
        const blockImages = Array.isArray(block?.images) ? block.images : []

        return {
          html: renderRichHtml(block?.html ?? ''),
          task: renderTask(block?.task ?? null),
          images: blockImages.map(path => ({
            name: path.split('/').filter(Boolean).pop() ?? path,
            src: imageUrl(path)
          }))
        }
      })
    }
  })
})

// ==================== Форматирование и подписи ====================

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})

const numberFormatter = new Intl.NumberFormat('ru-RU')

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date)
}

function formatNumber(value: number): string {
  return Number.isFinite(value) ? numberFormatter.format(value) : '—'
}

function formatMoney(value: number, currency: string): string {
  if (!Number.isFinite(value)) return '—'

  const safeCurrency = /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : 'USD'
  const absolute = Math.abs(value)
  const maxFractionDigits = absolute > 0 && absolute < 0.01 ? 6 : absolute > 0 && absolute < 1 ? 4 : 2

  try {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: safeCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: maxFractionDigits
    }).format(value)
  } catch {
    return `${value.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${currency}`
  }
}

function rubAmount(amount: number, currency: string): number | null {
  if (currency.toUpperCase() !== 'USD' || usdRubRate.value === null) return null
  return amount * usdRubRate.value
}

function formatRubFrom(amount: number, currency: string): string | null {
  const rub = rubAmount(amount, currency)
  return rub === null ? null : formatMoney(rub, 'RUB')
}

function formatCostWithRub(amount: number, currency: string): string {
  const base = formatMoney(amount, currency)
  const rub = formatRubFrom(amount, currency)
  return rub === null ? base : `${base} ≈ ${rub}`
}

const selectedCostView = computed(() => {
  const cost = selected.value?.estimate?.cost
  if (!cost) return null

  return {
    currency: cost.currency,
    total: formatMoney(cost.total, cost.currency),
    totalRub: formatRubFrom(cost.total, cost.currency),
    input: formatMoney(cost.input, cost.currency),
    inputRub: formatRubFrom(cost.input, cost.currency),
    output: formatMoney(cost.output, cost.currency),
    outputRub: formatRubFrom(cost.output, cost.currency),
    inputRate: formatMoney(cost.input_per_million, cost.currency),
    inputRateRub: formatRubFrom(cost.input_per_million, cost.currency),
    outputRate: formatMoney(cost.output_per_million, cost.currency),
    outputRateRub: formatRubFrom(cost.output_per_million, cost.currency),
    tariff: [cost.provider, cost.model].filter(Boolean).join(' / '),
    canConvert: cost.currency.toUpperCase() === 'USD'
  }
})

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} Б`

  const units = ['КБ', 'МБ', 'ГБ']
  let value = bytes
  let unitIndex = -1

  do {
    value /= 1024
    unitIndex++
  } while (value >= 1024 && unitIndex < units.length - 1)

  const formatted = value.toLocaleString('ru-RU', { maximumFractionDigits: 1 })
  return `${formatted} ${units[unitIndex]}`
}

function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '—'

  const seconds = Math.round(totalSeconds)
  if (seconds < 60) return `${seconds} сек`

  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) {
    const rest = seconds % 60
    return rest ? `${minutes} мин ${rest} сек` : `${minutes} мин`
  }

  const hours = Math.floor(minutes / 60)
  const restMinutes = minutes % 60
  return restMinutes ? `${hours} ч ${restMinutes} мин` : `${hours} ч`
}

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status
}

function statusColor(status: string): BadgeColor {
  return STATUS_COLORS[status] ?? 'neutral'
}

function difficultyLabel(difficulty: string): string {
  return DIFFICULTY_LABELS[difficulty] ?? difficulty
}

function difficultyColor(difficulty: string): BadgeColor {
  return DIFFICULTY_COLORS[difficulty] ?? 'neutral'
}

function stageLabel(stage: string): string {
  return STAGE_LABELS[stage] ?? stage
}

function kindLabel(kind: string): string {
  if (kind === 'assignment') return 'Задание'
  if (kind === 'session') return 'Занятие'
  return kind
}

function isExpired(item: CourseImport): boolean {
  if (item.expired) return true
  const expiresAt = Date.parse(item.expires_at)
  return Number.isFinite(expiresAt) && expiresAt <= Date.now()
}

function focusUpload() {
  if (!import.meta.client) return
  document.getElementById('course-import-upload')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// ==================== Жизненный цикл ====================

onMounted(() => {
  void loadImports({ autoSelect: true })
})

onBeforeUnmount(() => {
  stopPolling()
})
</script>

<template>
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 sm:p-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div class="flex flex-col gap-1">
        <h1 class="text-2xl font-semibold text-highlighted sm:text-3xl">
          {{ title }}
        </h1>
        <p class="max-w-3xl text-sm leading-relaxed text-muted">
          Загрузите учебный материал (DOC, DOCX, PDF, HTML) или изображение
          отдельной страницы (JPG/JPEG, PNG, WebP, GIF, BMP). Система извлечёт текст,
          картинки и формулы, оценит объём работы, а после согласования соберёт
          структуру курса. Файл и результат хранятся 7 дней.
        </p>
      </div>

      <UFormField
        label="Курс USD → RUB"
        :help="usdRubRateHelp"
        class="w-full shrink-0 sm:w-64"
      >
        <UInput
          v-model="usdRubRateInput"
          type="text"
          inputmode="decimal"
          placeholder="80"
          aria-label="Курс доллара к рублю: рублей за 1 доллар"
          :color="usdRubRateInvalid ? 'warning' : undefined"
          class="w-full"
        >
          <template #trailing>
            <span class="text-xs text-muted">₽/$</span>
          </template>
        </UInput>
      </UFormField>
    </header>

    <!-- ==================== Загрузка ==================== -->
    <section
      id="course-import-upload"
      aria-labelledby="course-import-upload-title"
    >
      <UCard>
        <template #header>
          <div class="flex items-center gap-2">
            <UIcon
              name="i-lucide-cloud-upload"
              class="size-5 text-primary"
            />
            <h2
              id="course-import-upload-title"
              class="text-base font-semibold text-highlighted"
            >
              Загрузка файла
            </h2>
          </div>
        </template>

        <form
          class="flex flex-col gap-4"
          @submit.prevent="uploadFile"
        >
          <div
            role="button"
            tabindex="0"
            class="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            :class="dragActive
              ? 'border-primary bg-primary/5'
              : 'border-default bg-elevated/30 hover:border-primary/50'"
            :aria-label="'Выбрать файл для импорта'"
            @click="pickFile"
            @keydown.enter.prevent="pickFile"
            @keydown.space.prevent="pickFile"
            @dragenter="onDragEnter"
            @dragover="onDragOver"
            @dragleave="onDragLeave"
            @drop.prevent="onDrop"
          >
            <input
              ref="fileInputRef"
              type="file"
              class="hidden"
              :accept="ACCEPT_ATTR"
              :disabled="uploading"
              @change="onFileInputChange"
            >
            <UIcon
              name="i-lucide-upload"
              class="size-10 text-muted"
            />
            <p class="text-sm text-highlighted">
              Перетащите файл сюда или
              <span class="font-medium text-primary underline">выберите на устройстве</span>
            </p>
            <p class="text-xs text-muted">
              DOC, DOCX, PDF, HTML, HTM · до 50 МБ
            </p>
            <p class="text-xs text-muted">
              JPG/JPEG, PNG, WebP, GIF, BMP — по одной странице на файл, до 10 МБ
            </p>
          </div>

          <UAlert
            v-if="fileError"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="Проверьте файл"
            :description="fileError"
          />

          <div
            v-if="selectedFile"
            class="flex items-center gap-3 rounded-lg border border-default bg-elevated/40 p-3"
          >
            <UIcon
              :name="fileTypeIcon(fileExtension(selectedFile.name))"
              class="size-6 shrink-0 text-muted"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-highlighted">
                {{ selectedFile.name }}
              </p>
              <p class="text-xs text-muted">
                {{ formatBytes(selectedFile.size) }} · {{ fileExtension(selectedFile.name).toUpperCase() }}
              </p>
            </div>
            <UButton
              type="button"
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              size="xs"
              aria-label="Убрать файл"
              :disabled="uploading"
              @click="clearSelectedFile"
            />
          </div>

          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex max-w-md flex-col gap-1">
              <USwitch
                v-model="useAsyncUpload"
                label="Оценивать в фоне"
                :disabled="uploading"
              />
              <p class="text-xs text-muted">
                Для больших файлов: сервер сразу ответит, а оценка пойдёт в очереди.
                Страница сама будет опрашивать статус.
              </p>
            </div>

            <UButton
              type="submit"
              icon="i-lucide-upload"
              label="Загрузить и оценить"
              :loading="uploading"
              :disabled="!canUpload"
            />
          </div>

          <p
            v-if="uploading"
            class="text-sm text-muted"
          >
            Загружаем файл и запрашиваем оценку. Это может занять несколько минут —
            не закрывайте страницу.
          </p>

          <UAlert
            v-if="uploadError"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :title="uploadError.code ? `Не удалось загрузить файл (${uploadError.code})` : 'Не удалось загрузить файл'"
            :description="uploadErrorDescription(uploadError)"
          >
            <template #actions>
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                label="Скрыть"
                @click="uploadError = null"
              />
            </template>
          </UAlert>
        </form>
      </UCard>
    </section>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <!-- ==================== Список ==================== -->
      <section
        aria-labelledby="course-import-list-title"
        class="min-w-0"
      >
        <UCard class="h-full">
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <h2
                  id="course-import-list-title"
                  class="text-base font-semibold text-highlighted"
                >
                  Мои импорты
                </h2>
                <p class="mt-0.5 text-xs text-muted">
                  {{ listRangeLabel }}
                </p>
              </div>
              <UButton
                icon="i-lucide-refresh"
                color="neutral"
                variant="ghost"
                size="sm"
                aria-label="Обновить список импортов"
                :loading="listLoading"
                @click="loadImports()"
              />
            </div>
          </template>

          <div
            v-if="listLoading && !listLoaded"
            class="flex flex-col gap-2"
          >
            <USkeleton
              v-for="index in 4"
              :key="index"
              class="h-20 w-full rounded-xl"
            />
          </div>

          <UAlert
            v-else-if="listError"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="Не удалось загрузить импорты"
            :description="listError"
          >
            <template #actions>
              <UButton
                color="neutral"
                variant="soft"
                size="xs"
                label="Повторить"
                @click="loadImports()"
              />
            </template>
          </UAlert>

          <div
            v-else-if="imports.length === 0"
            class="flex flex-col items-center gap-2 py-8 text-center"
          >
            <UIcon
              name="i-lucide-inbox"
              class="size-10 text-muted"
            />
            <p class="text-sm font-medium text-highlighted">
              Импортов пока нет
            </p>
            <p class="max-w-xs text-xs text-muted">
              Загрузите первый документ — после оценки он появится здесь.
            </p>
          </div>

          <div
            v-else
            class="flex flex-col gap-2"
          >
            <button
              v-for="item in imports"
              :key="item.id"
              type="button"
              class="w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              :class="selected?.id === item.id
                ? 'border-primary bg-primary/5'
                : 'border-default hover:bg-elevated/60'"
              :aria-pressed="selected?.id === item.id"
              @click="selectImport(item)"
            >
              <span class="flex items-start justify-between gap-2">
                <span class="flex min-w-0 items-center gap-2">
                  <UIcon
                    :name="fileTypeIcon(item.format)"
                    class="size-4 shrink-0 text-muted"
                  />
                  <span class="truncate text-sm font-medium text-highlighted">
                    {{ item.original_name }}
                  </span>
                </span>
                <UBadge
                  :color="statusColor(item.status)"
                  :label="statusLabel(item.status)"
                  variant="subtle"
                  size="sm"
                />
              </span>

              <span class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                <span>{{ item.format.toUpperCase() }}</span>
                <span>{{ formatBytes(item.size_bytes) }}</span>
                <span>{{ formatDate(item.created_at) }}</span>
              </span>

              <span
                v-if="item.result"
                class="mt-2 block text-xs text-muted"
              >
                Уроков: {{ item.result.lessons }} · Блоков: {{ item.result.blocks }} · Картинок: {{ item.result.images }}
              </span>

              <span
                v-if="item.estimate?.cost"
                class="mt-1 block text-xs text-muted"
              >
                Стоимость: {{ formatCostWithRub(item.estimate.cost.total, item.estimate.cost.currency) }}
              </span>

              <span
                v-if="isExpired(item) && item.status !== 'failed' && item.status !== 'canceled'"
                class="mt-1 block text-xs text-warning"
              >
                Срок хранения истёк
              </span>
            </button>
          </div>

          <template
            v-if="listMeta && listMeta.total > PER_PAGE"
            #footer
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs text-muted">
                Страница {{ page }} из {{ pageCount }}
              </span>
              <div class="flex items-center gap-2">
                <UButton
                  icon="i-lucide-chevron-left"
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Назад"
                  :disabled="page <= 1"
                  @click="goToPage(page - 1)"
                />
                <UButton
                  trailing-icon="i-lucide-chevron-right"
                  color="neutral"
                  variant="soft"
                  size="xs"
                  label="Далее"
                  :disabled="page >= pageCount"
                  @click="goToPage(page + 1)"
                />
              </div>
            </div>
          </template>
        </UCard>
      </section>

      <!-- ==================== Детали импорта ==================== -->
      <section
        aria-labelledby="course-import-detail-title"
        class="min-w-0"
      >
        <UCard class="h-full">
          <template #header>
            <div class="flex items-center gap-2">
              <UIcon
                name="i-lucide-file-check-2"
                class="size-5 text-primary"
              />
              <h2
                id="course-import-detail-title"
                class="text-base font-semibold text-highlighted"
              >
                {{ selected ? 'Состояние импорта' : 'Выберите импорт' }}
              </h2>
            </div>
          </template>

          <div
            v-if="!selected"
            class="flex flex-col items-center gap-2 py-12 text-center"
          >
            <UIcon
              name="i-lucide-file-text"
              class="size-10 text-muted"
            />
            <p class="text-sm font-medium text-highlighted">
              Импорт не выбран
            </p>
            <p class="max-w-sm text-xs text-muted">
              Загрузите файл или выберите существующий импорт в списке, чтобы
              увидеть оценку, прогресс и готовый курс.
            </p>
          </div>

          <div
            v-else
            class="flex flex-col gap-5"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <h3 class="break-words text-lg font-semibold text-highlighted">
                  {{ selected.original_name }}
                </h3>
                <div class="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <UBadge
                    :color="statusColor(selected.status)"
                    :label="statusLabel(selected.status)"
                    variant="subtle"
                    size="sm"
                  />
                  <span>{{ selected.format.toUpperCase() }}</span>
                  <span>{{ formatBytes(selected.size_bytes) }}</span>
                  <UBadge
                    v-if="isExpired(selected)"
                    color="warning"
                    variant="subtle"
                    label="Срок хранения истёк"
                    size="sm"
                  />
                </div>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <UButton
                v-if="isActiveStatus(selected.status)"
                icon="i-lucide-ban"
                color="warning"
                variant="soft"
                label="Отменить"
                :loading="actionLoading === 'cancel'"
                :disabled="actionLoading !== null"
                @click="cancelImport"
              />
              <UButton
                v-if="selected.status === 'failed' || selected.status === 'canceled' || isExpired(selected)"
                icon="i-lucide-upload"
                color="primary"
                variant="soft"
                label="Загрузить заново"
                :disabled="actionLoading !== null"
                @click="focusUpload"
              />
              <UButton
                v-if="selected.status === 'ready'"
                icon="i-lucide-archive"
                variant="soft"
                label="Скачать архив"
                :loading="actionLoading === 'archive'"
                :disabled="actionLoading !== null"
                @click="downloadArchive"
              />
              <UButton
                icon="i-lucide-trash-2"
                color="error"
                variant="ghost"
                label="Удалить"
                :disabled="actionLoading !== null"
                @click="askDelete(selected)"
              />
            </div>

            <dl class="grid gap-3 rounded-xl border border-default bg-elevated/30 p-4 sm:grid-cols-2 xl:grid-cols-3">
              <div>
                <dt class="text-xs text-muted">
                  Загружен
                </dt>
                <dd class="mt-0.5 text-sm text-highlighted">
                  {{ formatDate(selected.created_at) }}
                </dd>
              </div>
              <div>
                <dt class="text-xs text-muted">
                  Хранится до
                </dt>
                <dd class="mt-0.5 text-sm text-highlighted">
                  {{ formatDate(selected.expires_at) }}
                </dd>
              </div>
              <div class="min-w-0">
                <dt class="text-xs text-muted">
                  ID импорта
                </dt>
                <dd class="mt-0.5 break-all font-mono text-xs text-muted">
                  {{ selected.id }}
                </dd>
              </div>
            </dl>

            <UAlert
              v-if="isExpired(selected)"
              color="warning"
              variant="subtle"
              icon="i-lucide-clock"
              title="Срок хранения импорта истёк"
              :description="selected.status === 'ready'
                ? 'Результат может быть удалён ежедневной очисткой. Скачайте course.json заранее или загрузите файл заново.'
                : 'Согласовать импорт уже нельзя. Загрузите файл заново.'"
            />

            <UAlert
              v-if="actionError"
              color="error"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              :title="actionError.code ? `Ошибка (${actionError.code})` : 'Не удалось выполнить действие'"
              :description="actionError.message"
            >
              <template #actions>
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  label="Скрыть"
                  @click="actionError = null"
                />
              </template>
            </UAlert>

            <!-- Прогресс -->
            <div
              v-if="selected.status === 'uploaded' || selected.status === 'estimating' || selected.status === 'processing'"
              class="flex flex-col gap-2 rounded-xl border border-default p-4"
            >
              <template v-if="selected.progress">
                <div class="flex items-center justify-between gap-2 text-sm">
                  <span class="font-medium text-highlighted">
                    {{ stageLabel(selected.progress.stage) }}
                  </span>
                  <span class="text-muted">
                    {{ selected.progress.percent }}%
                  </span>
                </div>
                <UProgress
                  :model-value="selected.progress.percent"
                  :max="100"
                  color="primary"
                />
                <p
                  v-if="selected.progress.total > 0"
                  class="text-xs text-muted"
                >
                  Шаг {{ selected.progress.current }} из {{ selected.progress.total }}
                </p>
              </template>
              <div
                v-else
                class="flex items-center gap-2 text-sm text-muted"
              >
                <UIcon
                  name="i-lucide-loader-circle"
                  class="size-4 animate-spin"
                />
                Обработка идёт, статус обновится автоматически.
              </div>
            </div>

            <!-- Ошибка обработки -->
            <UAlert
              v-if="selected.status === 'failed'"
              color="error"
              variant="subtle"
              icon="i-lucide-circle-x"
              title="Не удалось обработать файл"
              :description="selected.error
                ? `${selected.error.message}${selected.error.code ? ` (${selected.error.code})` : ''}`
                : 'Обработка завершилась ошибкой.'"
            />

            <UAlert
              v-if="selected.status === 'canceled'"
              color="neutral"
              variant="subtle"
              icon="i-lucide-ban"
              title="Импорт отменён"
              description="Файл больше не обрабатывается. Загрузите документ заново или удалите импорт."
            />

            <!-- Оценка -->
            <div
              v-if="selected.estimate"
              class="rounded-xl border border-default p-4"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-sm font-semibold text-highlighted">
                  Оценка объёма
                </h3>
                <UBadge
                  :color="difficultyColor(selected.estimate.difficulty)"
                  :label="`${difficultyLabel(selected.estimate.difficulty)} · ${selected.estimate.difficulty_score}/5`"
                  variant="subtle"
                  size="sm"
                />
              </div>

              <dl class="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <dt class="text-xs text-muted">
                    Уроков
                  </dt>
                  <dd class="mt-0.5 text-lg font-semibold text-highlighted">
                    {{ formatNumber(selected.estimate.lessons) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Блоков
                  </dt>
                  <dd class="mt-0.5 text-lg font-semibold text-highlighted">
                    {{ formatNumber(selected.estimate.blocks) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Время работы
                  </dt>
                  <dd class="mt-0.5 text-lg font-semibold text-highlighted">
                    {{ formatDuration(selected.estimate.time_seconds) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Токены (всего)
                  </dt>
                  <dd class="mt-0.5 text-lg font-semibold text-highlighted">
                    {{ formatNumber(selected.estimate.tokens.total) }}
                  </dd>
                  <dd class="text-xs text-muted">
                    вход {{ formatNumber(selected.estimate.tokens.input) }} · выход {{ formatNumber(selected.estimate.tokens.output) }}
                  </dd>
                </div>
              </dl>

              <dl class="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                <div class="flex gap-1">
                  <dt>Страниц:</dt>
                  <dd>{{ formatNumber(selected.estimate.source.pages) }}</dd>
                </div>
                <div class="flex gap-1">
                  <dt>Символов:</dt>
                  <dd>{{ formatNumber(selected.estimate.source.characters) }}</dd>
                </div>
                <div class="flex gap-1">
                  <dt>Картинок:</dt>
                  <dd>{{ formatNumber(selected.estimate.source.images) }}</dd>
                </div>
                <div class="flex gap-1">
                  <dt>Рендеров страниц:</dt>
                  <dd>{{ formatNumber(selected.estimate.source.page_images) }}</dd>
                </div>
                <div class="flex gap-1">
                  <dt>Чанков:</dt>
                  <dd>{{ formatNumber(selected.estimate.source.chunks) }}</dd>
                </div>
              </dl>

              <div
                v-if="selectedCostView"
                class="mt-4 rounded-lg border border-default bg-elevated/30 p-3"
              >
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0">
                    <p class="text-xs font-medium uppercase tracking-wide text-muted">
                      Стоимость генерации (прогноз)
                    </p>
                    <p class="mt-0.5 text-xs text-muted">
                      Основной проход генерации
                      <template v-if="selectedCostView.tariff">
                        · {{ selectedCostView.tariff }}
                      </template>
                    </p>
                  </div>
                  <div class="text-right">
                    <p class="text-lg font-semibold text-highlighted">
                      {{ selectedCostView.total }}
                    </p>
                    <p
                      v-if="selectedCostView.totalRub"
                      class="text-xs text-muted"
                    >
                      ≈ {{ selectedCostView.totalRub }}
                    </p>
                  </div>
                </div>

                <dl class="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <dt class="text-muted">
                      Входные токены
                    </dt>
                    <dd class="mt-0.5 text-highlighted">
                      {{ selectedCostView.input }}
                    </dd>
                    <dd
                      v-if="selectedCostView.inputRub"
                      class="text-muted"
                    >
                      ≈ {{ selectedCostView.inputRub }}
                    </dd>
                    <dd class="text-muted">
                      {{ selectedCostView.inputRate }} / 1 млн
                      <template v-if="selectedCostView.inputRateRub">
                        · ≈ {{ selectedCostView.inputRateRub }}
                      </template>
                    </dd>
                  </div>
                  <div>
                    <dt class="text-muted">
                      Выходные токены
                    </dt>
                    <dd class="mt-0.5 text-highlighted">
                      {{ selectedCostView.output }}
                    </dd>
                    <dd
                      v-if="selectedCostView.outputRub"
                      class="text-muted"
                    >
                      ≈ {{ selectedCostView.outputRub }}
                    </dd>
                    <dd class="text-muted">
                      {{ selectedCostView.outputRate }} / 1 млн
                      <template v-if="selectedCostView.outputRateRub">
                        · ≈ {{ selectedCostView.outputRateRub }}
                      </template>
                    </dd>
                  </div>
                </dl>

                <p
                  v-if="!selectedCostView.canConvert"
                  class="mt-2 text-xs text-muted"
                >
                  Пересчёт в рубли доступен только для стоимости в USD.
                </p>
              </div>

              <p
                v-else
                class="mt-4 text-xs text-muted"
              >
                Стоимость генерации не рассчитана: импорт оценён до появления расчёта.
              </p>

              <p
                v-if="selected.estimate.notes"
                class="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted"
              >
                {{ selected.estimate.notes }}
              </p>

              <p class="mt-3 text-xs text-muted">
                Оценка получена {{ formatDate(selected.estimate.created_at) }}. Это прогноз:
                фактический объём может отличаться.
              </p>
            </div>

            <!-- Дополнительные указания к генерации -->
            <div
              v-if="selected.status === 'estimate_ready' && !isExpired(selected)"
              class="rounded-xl border border-primary/30 bg-primary/5 p-4"
            >
              <UFormField
                label="Дополнительные указания (необязательно)"
                :help="`Модель учтёт их при отборе материала и оформлении курса. До ${INSTRUCTIONS_MAX_CHARS} символов. Указания не входят в оценку стоимости.`"
              >
                <UTextarea
                  v-model="approveInstructions"
                  :rows="4"
                  :maxlength="INSTRUCTIONS_MAX_CHARS"
                  :disabled="actionLoading !== null"
                  placeholder="Например: оставить только теорию и задачи, убрать издательские и служебные данные, формулы оформить подробнее…"
                  class="w-full"
                />
              </UFormField>

              <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs text-muted">
                  {{ approveInstructions.length }} / {{ INSTRUCTIONS_MAX_CHARS }}
                </span>
                <UButton
                  icon="i-lucide-check"
                  label="Согласовать"
                  :loading="actionLoading === 'approve'"
                  :disabled="actionLoading !== null"
                  @click="approveImport"
                />
              </div>
            </div>

            <div
              v-else-if="selected.instructions"
              class="rounded-xl border border-default p-4"
            >
              <h3 class="text-sm font-semibold text-highlighted">
                Дополнительные указания
              </h3>
              <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted">
                {{ selected.instructions }}
              </p>
            </div>

            <!-- Результат -->
            <div
              v-if="selected.status === 'ready' && selected.result"
              class="rounded-xl border border-success/30 bg-success/5 p-4"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-sm font-semibold text-highlighted">
                  Курс готов
                </h3>
                <UBadge
                  color="success"
                  variant="subtle"
                  icon="i-lucide-file-check-2"
                  label="course.json"
                  size="sm"
                />
              </div>

              <dl class="mt-3 grid gap-3 sm:grid-cols-3">
                <div>
                  <dt class="text-xs text-muted">
                    Уроков
                  </dt>
                  <dd class="mt-0.5 text-lg font-semibold text-highlighted">
                    {{ formatNumber(selected.result.lessons) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Блоков
                  </dt>
                  <dd class="mt-0.5 text-lg font-semibold text-highlighted">
                    {{ formatNumber(selected.result.blocks) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-xs text-muted">
                    Картинок
                  </dt>
                  <dd class="mt-0.5 text-lg font-semibold text-highlighted">
                    {{ formatNumber(selected.result.images) }}
                  </dd>
                </div>
              </dl>

              <p class="mt-2 text-xs text-muted">
                course.json и images/ доступны до {{ formatDate(selected.expires_at) }}.
              </p>
            </div>

            <!-- Предупреждения -->
            <div
              v-if="selected.status === 'ready' && selected.result?.warnings.length"
              class="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 p-4"
            >
              <UIcon
                name="i-lucide-triangle-alert"
                class="mt-0.5 size-4 shrink-0 text-warning"
              />
              <div class="min-w-0">
                <p class="text-sm font-medium text-highlighted">
                  Предупреждения при генерации
                </p>
                <ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
                  <li
                    v-for="(warning, index) in selected.result.warnings"
                    :key="index"
                  >
                    {{ warning }}
                  </li>
                </ul>
              </div>
            </div>

            <!-- Комментарии модели -->
            <div
              v-if="selected.status === 'ready' && selected.result?.comments.length"
              class="flex items-start gap-2 rounded-xl border border-info/30 bg-info/5 p-4"
            >
              <UIcon
                name="i-lucide-message-square"
                class="mt-0.5 size-4 shrink-0 text-info"
              />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-highlighted">
                  Комментарии модели
                </p>
                <ul class="mt-2 max-h-60 list-disc space-y-1 overflow-auto pl-5 text-sm leading-relaxed text-muted">
                  <li
                    v-for="(comment, index) in selected.result.comments"
                    :key="index"
                  >
                    {{ comment }}
                  </li>
                </ul>
              </div>
            </div>

            <!-- course.json -->
            <div
              v-if="selected.status === 'ready'"
              class="flex flex-col gap-3"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-sm font-semibold text-highlighted">
                  Результат
                </h3>
                <div class="flex flex-wrap items-center gap-2">
                  <UButton
                    icon="i-lucide-copy"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    label="Копировать JSON"
                    :disabled="course === null"
                    @click="copyCourseJson"
                  />
                  <UButton
                    icon="i-lucide-download"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    label="Скачать JSON"
                    :disabled="course === null"
                    @click="downloadCourseJson"
                  />
                </div>
              </div>

              <div
                v-if="courseLoading"
                class="flex flex-col gap-2"
              >
                <USkeleton class="h-24 w-full rounded-xl" />
                <USkeleton class="h-24 w-full rounded-xl" />
                <USkeleton class="h-24 w-full rounded-xl" />
              </div>

              <UAlert
                v-else-if="courseError"
                color="error"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                title="Не удалось загрузить course.json"
                :description="courseError"
              >
                <template #actions>
                  <UButton
                    color="neutral"
                    variant="soft"
                    size="xs"
                    label="Повторить"
                    @click="loadCourse"
                  />
                </template>
              </UAlert>

              <template v-else-if="course">
                <UTabs
                  v-model="courseTab"
                  :items="COURSE_TABS"
                  :content="false"
                  color="neutral"
                  size="sm"
                  class="w-full"
                  :ui="{ list: 'w-full sm:w-fit' }"
                />

                <div
                  v-if="courseTab === 'view'"
                  class="flex flex-col gap-4"
                >
                  <UAlert
                    v-if="renderedCourse.length === 0"
                    color="neutral"
                    variant="subtle"
                    icon="i-lucide-inbox"
                    title="Курс пустой"
                    description="В course.json нет ни одного урока."
                  />

                  <article
                    v-for="lesson in renderedCourse"
                    :key="lesson.index"
                    class="rounded-xl border border-default p-4"
                  >
                    <header class="flex flex-wrap items-start justify-between gap-2 border-b border-default pb-3">
                      <div class="min-w-0">
                        <p class="text-xs text-muted">
                          Урок {{ lesson.index + 1 }}
                        </p>
                        <h4 class="mt-0.5 break-words text-base font-semibold text-highlighted">
                          {{ lesson.title }}
                        </h4>
                      </div>
                      <div class="flex flex-wrap items-center gap-2">
                        <UBadge
                          v-if="lesson.kind"
                          :color="lesson.kind === 'assignment' ? 'warning' : 'primary'"
                          :label="kindLabel(lesson.kind)"
                          variant="subtle"
                          size="sm"
                        />
                        <UBadge
                          color="neutral"
                          variant="subtle"
                          :label="`Блоков: ${lesson.blockCount}`"
                          size="sm"
                        />
                      </div>
                    </header>

                    <div class="mt-4 flex flex-col gap-4">
                      <section
                        v-for="(block, blockIndex) in lesson.blocks"
                        :key="blockIndex"
                        class="flex flex-col gap-3"
                      >
                        <div
                          v-if="block.html"
                          class="prose prose-sm max-w-none dark:prose-invert"
                          v-html="block.html"
                        />

                        <div
                          v-if="block.task"
                          class="rounded-xl border border-primary/30 bg-primary/5 p-4"
                        >
                          <div class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
                            <UIcon
                              name="i-lucide-clipboard-check"
                              class="size-4"
                            />
                            Задание
                          </div>
                          <div
                            class="prose prose-sm mt-2 max-w-none dark:prose-invert"
                            v-html="block.task.question"
                          />
                          <details
                            v-if="block.task.referenceAnswer"
                            class="mt-3"
                          >
                            <summary class="cursor-pointer text-sm font-medium text-highlighted">
                              Эталонный ответ
                            </summary>
                            <div
                              class="prose prose-sm mt-2 max-w-none dark:prose-invert"
                              v-html="block.task.referenceAnswer"
                            />
                          </details>
                          <details
                            v-if="block.task.solution"
                            class="mt-2"
                          >
                            <summary class="cursor-pointer text-sm font-medium text-highlighted">
                              Решение
                            </summary>
                            <div
                              class="prose prose-sm mt-2 max-w-none dark:prose-invert"
                              v-html="block.task.solution"
                            />
                          </details>
                        </div>

                        <div
                          v-if="block.images.length"
                          class="flex flex-wrap gap-3"
                        >
                          <figure
                            v-for="(image, imageIndex) in block.images"
                            :key="imageIndex"
                            class="max-w-full"
                          >
                            <img
                              :src="image.src"
                              :alt="`Иллюстрация к блоку ${blockIndex + 1}`"
                              class="max-h-96 max-w-full rounded-lg border border-default object-contain"
                              loading="lazy"
                            >
                            <figcaption class="mt-1 break-all text-xs text-muted">
                              {{ image.name }}
                            </figcaption>
                          </figure>
                        </div>
                      </section>
                    </div>
                  </article>
                </div>

                <div
                  v-else
                  class="rounded-xl border border-default bg-elevated/40"
                >
                  <pre class="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed text-highlighted">{{ rawCourseJson }}</pre>
                </div>
              </template>
            </div>
          </div>
        </UCard>
      </section>
    </div>

    <!-- ==================== Подтверждение удаления ==================== -->
    <UModal
      v-model:open="deleteOpen"
      title="Удалить импорт?"
      :description="deleteTarget?.original_name"
    >
      <template #body>
        <p class="text-sm leading-relaxed text-muted">
          Исходный файл, course.json и папка images будут удалены без возможности
          восстановления. Если импорт ещё обрабатывается, он сначала будет отменён.
        </p>
        <UAlert
          v-if="deleteError"
          class="mt-3"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Не удалось удалить импорт"
          :description="deleteError"
        />
      </template>

      <template #footer="{ close }">
        <div class="flex w-full items-center justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Отмена"
            :disabled="deleting"
            @click="close"
          />
          <UButton
            color="error"
            icon="i-lucide-trash-2"
            label="Удалить"
            :loading="deleting"
            @click="confirmDelete(close)"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.prose :deep(.katex-display) {
  margin: 0.75em 0;
  overflow-x: auto;
  overflow-y: hidden;
}

.prose :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
}

.prose :deep(img) {
  max-width: 100%;
  height: auto;
}

.prose :deep(summary) {
  cursor: pointer;
}
</style>
