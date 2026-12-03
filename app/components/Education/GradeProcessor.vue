<!-- app/components/Education/GradeProcessor.vue -->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LearnSnapshotBlock } from '~/composables/useLearnApi'
import { gradeMarkColor } from '~/types/lesson'
import GradeRender from '~/components/Education/GradeRender.vue'

const props = defineProps<{ id: number | string }>()

const api = useApi()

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

// ==================== Попап подтверждения оценки ====================

/**
 * Полезная нагрузка события grade-pressed из GradeRender.vue:
 * блоки урока (RenderBlock), итоговая оценка урока в шкале 0.0…5.0
 * и текст предупреждения (null — предупреждать не о чем).
 */
interface GradePressedPayload {
  blocks: LearnSnapshotBlock[]
  grade: number
  warning: string | null
}

// Итоговая оценка, для которой открыт попап (0.0…5.0); null — попап закрыт.
const gradeConfirmGrade = ref<number | null>(null)
// Текст предупреждения для открытого попапа (null — выводить нечего).
const gradeConfirmWarning = ref<string | null>(null)
const gradeConfirmEl = ref<HTMLElement | null>(null)

// Оценка в попапе с округлением до 1 знака (соответствует кнопке в GradeRender).
const confirmGradeValue = computed<number>(() =>
  Math.round((gradeConfirmGrade.value ?? 0) * 10) / 10,
)

// Цвет итоговой оценки — та же шкала, что в GradeRender (0.0…5.0 → gradeMarkColor).
const confirmGradeColor = computed<string>(() => gradeMarkColor(confirmGradeValue.value))

function openGradeConfirm({ grade, warning }: GradePressedPayload) {
  gradeConfirmGrade.value = grade
  gradeConfirmWarning.value = warning
  // Фокус на модалку, чтобы Esc срабатывал без клика по ней.
  nextTick(() => gradeConfirmEl.value?.focus())
}

function closeGradeConfirm() {
  gradeConfirmGrade.value = null
  gradeConfirmWarning.value = null
}

// Сохранение итоговой оценки (API появится позже).
function confirmGrade() {
  gradeConfirmGrade.value = null
  gradeConfirmWarning.value = null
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
      <GradeRender
        v-else-if="data != null"
        :data="data"
        mode="grade"
        @grade-pressed="openGradeConfirm"
      />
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
            class="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            @click="closeGradeConfirm"
          >
            Отмена
          </button>
          <button
            type="button"
            class="rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 active:opacity-80"
            :style="{ backgroundColor: confirmGradeColor }"
            @click="confirmGrade"
          >
            Сохранить оценку
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
