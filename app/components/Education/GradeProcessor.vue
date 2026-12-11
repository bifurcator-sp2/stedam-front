<!-- app/components/Education/GradeProcessor.vue -->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LearnResource, LearnSnapshotBlock, LearnGradeInfo } from '~/composables/useLearnApi'
import { gradeMarkColor } from '~/types/lesson'
import GradeRender from '~/components/Education/GradeRender.vue'
import type { InkStroke } from '~/types/ink'

const props = defineProps<{ id: number | string }>()

const api = useApi()
const toast = useToast()

const data = ref<unknown>(null)
const pending = ref(true)
const error = ref<unknown>(null)

async function load(id: number | string) {
  pending.value = true
  error.value = null
  data.value = null

  try {
    // Через request, а не get: JSON прохождения не должен браться из GET-кэша.
    data.value = await api.request<unknown>('GET', `/learns/${id}`, { silent: true })
  } catch (e) {
    error.value = e
  } finally {
    pending.value = false
  }
}

watch(() => props.id, (id) => load(id), { immediate: true })

const learnApi = useLearnApi()

// ==================== Тихий рефреш по push учителю ====================
// learnSaved:<learn_id> — ученик сохранил ответы (push на каждое автосохранение),
// learnDone:<learn_id> — отправил работу на проверку. Перечитываем прохождение,
// только если открыта его страница проверки; все остальные вкладки игнорируют.

// Серия learnSaved склеивается в один запрос: автосохранение ученика сыпет их часто.
const QUIET_REFRESH_DEBOUNCE_MS = 700
let quietRefreshTimer: ReturnType<typeof setTimeout> | null = null
let quietRefreshInFlight = false
// Сигнал пришёл, пока запрос уже шёл: перечитаем ещё раз после него.
let quietRefreshQueued = false

/**
 * Обновляет data свежими данными, не подменяя объект (GradeRender завязан на
 * него вычислениями). `grader_comment` не перезаписываем: слой комментариев на
 * досках живёт отдельно и может содержать ещё не сохранённые штрихи.
 */
function mergeFreshLearn(fresh: LearnResource) {
  const current = data.value
  if (!current || typeof current !== 'object') {
    data.value = fresh
    return
  }
  for (const [key, value] of Object.entries(fresh)) {
    if (key === 'grader_comment') continue
    ;(current as Record<string, unknown>)[key] = value
  }
}

async function refreshQuietly() {
  if (quietRefreshInFlight) {
    quietRefreshQueued = true
    return
  }
  quietRefreshInFlight = true

  try {
    const fresh = await api.request<LearnResource>('GET', `/learns/${props.id}`, { silent: true })
    mergeFreshLearn(fresh)
    // Доски обновляем после того, как GradeRender пересчитал ответы.
    await nextTick()
    gradeRenderRef.value?.refreshStudentStrokes?.()
  } catch {
    // Сигнал лишь «перезапроси»: ошибку не показываем — следующий push или
    // обычная загрузка страницы принесут актуальные данные.
  } finally {
    quietRefreshInFlight = false
    if (quietRefreshQueued) {
      quietRefreshQueued = false
      void refreshQuietly()
    }
  }
}

function scheduleQuietRefresh() {
  if (quietRefreshTimer) clearTimeout(quietRefreshTimer)
  quietRefreshTimer = setTimeout(() => {
    quietRefreshTimer = null
    void refreshQuietly()
  }, QUIET_REFRESH_DEBOUNCE_MS)
}

watch(learnApi.activitySignal, (signal) => {
  if (!signal) return
  if (Number(signal.learnId) !== Number(props.id)) return
  scheduleQuietRefresh()
})

// Push LessonCommentsChanged:<learn_id> — преподаватель изменил штрихи-
// комментарии к доскам. На странице просмотра (ученик смотрит свою работу)
// тихо обновляем слой комментариев; в режиме оценивания это делает сам
// преподаватель, и GradeRender.refreshGraderComments там ничего не меняет.
// Штрихи ученика не трогаем: обновляются только комментарии.
watch(learnApi.commentsSignal, (signal) => {
  if (!signal) return
  if (Number(signal.learnId) !== Number(props.id)) return

  const current = data.value
  if (!current || typeof current !== 'object') return

  // Свежие комментарии — в данные: из них GradeRender раскладывает слой по доскам.
  ;(current as Record<string, unknown>).grader_comment = signal.comments
  void nextTick(() => gradeRenderRef.value?.refreshGraderComments?.())
})

onBeforeUnmount(() => {
  if (quietRefreshTimer) {
    clearTimeout(quietRefreshTimer)
    quietRefreshTimer = null
  }
})

// ==================== Попап подтверждения оценки ====================

/** Штрихи-комментарии преподавателя по одному заданию (order = order блока). */
interface GraderComment {
  order: number
  comment_strokes: InkStroke[]
}

/**
 * Полезная нагрузка события grade-pressed из GradeRender.vue:
 * блоки урока (RenderBlock), итоговая оценка урока в шкале 0.0…5.0,
 * текст предупреждения (null — предупреждать не о чем) и штрихи-комментарии
 * преподавателя на досках.
 */
interface GradePressedPayload {
  blocks: LearnSnapshotBlock[]
  /** Оценка в баллах 0.0…5.0 — для отображения. */
  grade: number
  /** Нормализованная оценка 0..1 — реальное значение для отправки. */
  grade_normalized: number
  warning: string | null
  grader_comment: GraderComment[]
  /** Оценки преподавателя по каждому заданию (order + grade 0…1). */
  grade_info: LearnGradeInfo[]
}

// Ссылка на GradeRender: при открытии попапа перечитываем у него актуальные
// штрихи комментариев (преподаватель мог дорисовать их после клика).
const gradeRenderRef = ref<InstanceType<typeof GradeRender> | null>(null)

// Итоговая оценка, для которой открыт попап (0.0…5.0); null — попап закрыт.
const gradeConfirmGrade = ref<number | null>(null)
// Нормализованная оценка 0..1 — отправляется на сервер без пересчёта.
const gradeConfirmNormalized = ref<number>(0)
// Текущие штрихи-комментарии преподавателя (живут независимо от попапа:
// автосохранение идёт и после закрытия попапа, без оценки).
const currentComments = ref<GraderComment[]>([])
// Снимок комментариев в попапе — уходит вместе с оценкой при подтверждении.
const gradeConfirmComment = ref<GraderComment[]>([])
// Оценки преподавателя по заданиям — уходят вместе с оценкой при подтверждении.
const gradeConfirmInfo = ref<LearnGradeInfo[]>([])
// Идёт отправка оценки — блокируем повторное нажатие.
const gradeSaving = ref(false)
// Текст предупреждения для открытого попапа (null — выводить нечего).
const gradeConfirmWarning = ref<string | null>(null)
const gradeConfirmEl = ref<HTMLElement | null>(null)

// Оценка в попапе с округлением до 1 знака (соответствует кнопке в GradeRender).
const confirmGradeValue = computed<number>(() =>
  Math.round((gradeConfirmGrade.value ?? 0) * 10) / 10,
)

// Статус прохождения из загруженного ответа (in_progress / done / graded).
const learnStatus = computed<string | null>(() => {
  const status = (data.value as { status?: unknown } | null)?.status
  return typeof status === 'string' ? status : null
})

// Ученик ещё не завершил работу: оценивать нельзя, но комментарии на досках
// оставлять можно — они сохраняются автоматически.
const isInProgress = computed<boolean>(() => learnStatus.value === 'in_progress')

// Оценивать можно только завершённую работу (done): in_progress ещё нельзя,
// graded уже оценён. Кнопка GradeRender доступна только в done, здесь — защита.
const canGrade = computed<boolean>(() => learnStatus.value === 'done')

// Цвет итоговой оценки — та же шкала, что в GradeRender (0.0…5.0 → gradeMarkColor).
const confirmGradeColor = computed<string>(() => gradeMarkColor(confirmGradeValue.value))

function openGradeConfirm({ grade, grade_normalized, warning, grader_comment, grade_info }: GradePressedPayload) {
  gradeConfirmGrade.value = grade
  gradeConfirmNormalized.value = grade_normalized
  gradeConfirmWarning.value = warning
  gradeConfirmInfo.value = grade_info ?? []
  // Штрихи из payload — запасной вариант; актуальные перечитываем из живых досок.
  const comments = gradeRenderRef.value?.getGraderComment() ?? grader_comment ?? []
  gradeConfirmComment.value = comments
  currentComments.value = comments
  // Фокус на модалку, чтобы Esc срабатывал без клика по ней.
  nextTick(() => gradeConfirmEl.value?.focus())
}

function closeGradeConfirm() {
  if (gradeSaving.value) return
  gradeConfirmGrade.value = null
  gradeConfirmWarning.value = null
  gradeConfirmComment.value = []
  gradeConfirmInfo.value = []
}

// ==================== Автосохранение штрихов комментариев ====================

// Идёт отправка штрихов комментариев — не запускаем вторую параллельно.
const commentSaving = ref(false)
// Пришло изменение во время отправки: после ответа отправим ещё раз.
let commentDirty = false

// Отправка штрихов комментариев: POST /learns/{learn}/save-comments.
// Ошибки 4xx сервер отдаёт с { message } (например, «You are not the teacher
// of this student») — показываем их в тосте. silent, чтобы вместо сообщения
// сервера не выводился общий заголовок ошибки. Одинаковый текст глушим, чтобы
// автосохранение не спамило тостами на каждом штрихе.
let lastCommentError = ''

function showCommentSaveError(error: any) {
  const status: number | undefined = error?.status ?? error?.response?.status
  const message = error?.data?.message ?? error?.data?.error ?? error?.message
  if (typeof message !== 'string' || !message.trim()) return
  if (message === lastCommentError) return
  lastCommentError = message

  toast.add({
    title: status === 403 || status === 401 ? 'Доступ запрещён' : 'Комментарии не сохранены',
    description: message,
    color: 'error',
    icon: 'i-lucide-circle-x',
  })
}

async function saveComments(comments: GraderComment[]) {
  if (commentSaving.value) {
    commentDirty = true
    return
  }
  commentSaving.value = true
  try {
    await api.post(
      `/learns/${props.id}/save-comments`,
      { grader_comment: comments },
      { silent: true },
    )
    // Успешное сохранение сбрасывает «глушилку»: та же ошибка покажется снова.
    lastCommentError = ''
  } catch (error: any) {
    showCommentSaveError(error)
  } finally {
    commentSaving.value = false
    if (commentDirty) {
      commentDirty = false
      saveComments(currentComments.value)
    }
  }
}

// Штрихи комментариев на досках изменились (GradeRender эмитит с дебонсом
// 0.2 сек). Незаметно сохраняем их без оценки; попап тоже уведомляем, если открыт.
// Эмит приходит и при инициализации доски документами ответов (с пометками из
// begin), поэтому неизменный набор повторно не сохраняем.
function onGraderCommentChanged({ grader_comment }: { grader_comment: GraderComment[] }) {
  const next = grader_comment ?? []
  const same = JSON.stringify(next) === JSON.stringify(currentComments.value)
  currentComments.value = next
  if (gradeConfirmGrade.value !== null) gradeConfirmComment.value = currentComments.value
  if (!same) saveComments(currentComments.value)
}

// Сохранение итоговой оценки: POST /learns/{learn}/grade.
// Баллы в попапе (0.0…5.0) — только отображение; на сервер уходит нормализованная
// оценка 0..1 из GradeRender как есть, комментарий — штрихи по order.
async function confirmGrade() {
  if (gradeSaving.value || gradeConfirmGrade.value === null || !canGrade.value) return
  gradeSaving.value = true
  //console.log('grade', gradeConfirmNormalized.value, 'grader_comment', JSON.stringify(gradeConfirmComment.value));
  try {
    await api.post(
      `/learns/${props.id}/grade`,
      {
        grade: gradeConfirmNormalized.value,
        grader_comment: gradeConfirmComment.value,
        grade_info: gradeConfirmInfo.value,
      },
    )
    // Успех — попап закрываем, прохождение перечитываем (статус graded).
    gradeConfirmGrade.value = null
    gradeConfirmWarning.value = null
    gradeConfirmComment.value = []
    gradeConfirmInfo.value = []
    // Перечитываем прохождение (статус graded) — не блокируем закрытие попапа.
    void load(props.id)
  } catch {
    // Ошибку показал useApi (тост). Попап оставляем открытым для повтора.
  } finally {
    gradeSaving.value = false
  }
}

// Закрытие модалки по Esc.
function onGradeConfirmKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') closeGradeConfirm()
}
</script>

<template>
  <div class="flex flex-col gap-2 p-2 max-w-3xl mx-auto w-full">
    <LoadingOverlay :loading="pending">
      <div v-if="error" class="py-8 text-center text-sm text-[var(--ui-text-muted,#9ca3af)]">
        Не удалось загрузить прохождение
      </div>
      <template v-else-if="data != null">
        <!-- Ученик ещё не завершил работу: оценивать нельзя, комментарии — можно. -->
        <div
          v-if="isInProgress"
          class="mb-2 flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/30 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
        >
          <UIcon name="i-lucide-clock-alert" class="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Ученик ещё не завершил работу — оценить её пока нельзя.
            Комментарии в ответах ученика оставлять можно: они сохраняются автоматически.
          </span>
        </div>
        <GradeRender
          :key="String(props.id)"
          ref="gradeRenderRef"
          :data="data"
          mode="grade"
          @grade-pressed="openGradeConfirm"
          @grader-comment-changed="onGraderCommentChanged"
        />
      </template>
    </LoadingOverlay>
  </div>

  <!-- Попап подтверждения итоговой оценки -->
  <Teleport to="body">
    <div
      v-if="gradeConfirmGrade !== null"
      ref="gradeConfirmEl"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="grade-confirm-title"
      tabindex="-1"
      @click.self="closeGradeConfirm"
      @keydown="onGradeConfirmKeydown"
    >
      <div class="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 p-5 shadow-xl">
        <h3
          id="grade-confirm-title"
          class="text-base font-semibold text-slate-800 dark:text-slate-100"
        >
          Оценка работы
        </h3>

        <p class="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Вы действительно хотите оценить работу в
          <span class="font-semibold" :style="{ color: confirmGradeColor }">{{ confirmGradeValue.toFixed(1) }}</span>
          баллов?
        </p>

        <!-- Предупреждение от GradeRender (например, оценки не поправлены). -->
        <p
          v-if="gradeConfirmWarning"
          class="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/30 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
        >
          <UIcon name="i-lucide-triangle-alert" class="mt-0.5 h-4 w-4 shrink-0" />
          <span>{{ gradeConfirmWarning }}</span>
        </p>

        <div class="mt-5 flex justify-end gap-2">
          <button
            type="button"
            class="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
            :disabled="gradeSaving"
            @click="closeGradeConfirm"
          >
            Отмена
          </button>
          <button
            type="button"
            class="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 active:opacity-80 disabled:opacity-60"
            :style="{ backgroundColor: confirmGradeColor }"
            :disabled="gradeSaving"
            @click="confirmGrade"
          >
            {{ gradeSaving ? 'Сохраняем…' : 'Сохранить оценку' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
