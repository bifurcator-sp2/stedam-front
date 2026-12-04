<!-- app/components/Education/GradeLabel.vue -->
<script setup lang="ts">
// Плашка оценки: 0.0…1.0 → 0.0…5.0 (normalizeGradeToRuScale), цвет — gradeMarkColor.
// Один и тот же рендер использует GradeRender.vue и LearnGradesSearch.vue.
import { computed } from 'vue'
import { gradeMarkColor, normalizeGradeToRuScale } from '~/types/lesson'

const props = withDefaults(defineProps<{
  /** Оценка 0.0…1.0. null/undefined — нет данных (рисуется прочерк). */
  value?: number | null
  /** text-xs | text-sm | text-base — размер плашки. */
  size?: 'xs' | 'sm' | 'md'
}>(), {
  value: null,
  size: 'sm',
})

const hasValue = computed<boolean>(() =>
  props.value !== null && props.value !== undefined && Number.isFinite(Number(props.value)),
)

// Пока идёт нажатие (pointerdown до release) — показываем реальное значение
// без нормализации, с точностью до сотых.
const pressed = ref(false)

function onPointerDown() {
  pressed.value = true
}

function onPointerUp() {
  pressed.value = false
}

onBeforeUnmount(() => {
  pressed.value = false
})

// Обычное (нормализованное) значение или точное float в момент нажатия.
const display = computed<string>(() => {
  // Пока идёт нажатие — показываем исходное значение (0.0…1.0) до 3 знаков.
  if (pressed.value && hasValue.value) return Number(props.value).toFixed(3)
  return normalizeGradeToRuScale(Number(props.value)).toFixed(1)
})

// Цвет — по той же шкале, что и в GradeRender (округление вверх до целой оценки).
const color = computed<string>(() => gradeMarkColor(normalizeGradeToRuScale(Number(props.value))))

const sizeClass = computed<string>(() => {
  const map = {
    xs: 'px-1.5 py-0.5 text-[10px]',
    sm: 'px-1.5 py-0.5 text-xs',
    md: 'px-2 py-0.5 text-sm',
  }
  return map[props.size]
})
</script>

<template>
  <span
    v-if="hasValue"
    class="inline-flex shrink-0 cursor-pointer select-none items-center justify-center rounded-md text-center font-mono font-semibold tabular-nums text-white"
    :class="sizeClass"
    :style="{ backgroundColor: color }"
    :title="pressed ? `Точное значение: ${display}` : 'Нажмите, чтобы увидеть точное значение'"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
    @pointerleave="onPointerUp"
    @pointercancel="onPointerUp"
  >
    {{ display }}
  </span>
  <span
    v-else
    class="inline-flex shrink-0 items-center justify-center rounded-md text-center font-mono font-semibold tabular-nums bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
    :class="sizeClass"
  >
    —
  </span>
</template>
