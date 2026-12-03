<!-- app/components/PrintDocument.vue -->
<script setup lang="ts">
import { nextTick, onBeforeUnmount } from 'vue'

/**
 * Кнопка печати указанного DOM-элемента.
 *
 * Принцип тот же, что в Constructor/Lesson.vue: перед window.print() элементу
 * добавляется класс-маркер `is-printing`, а глобальные стили (@media print ниже)
 * скрывают всё, что не является предком/потомком этого элемента. После печати
 * (событие afterprint) класс и слушатели снимаются.
 *
 * Использование:
 *   <div ref="contentRef">…</div>
 *   <PrintDocument :target="contentRef" title="Печать" />
 */
const props = withDefaults(defineProps<{
  /** Указатель на элемент (ref), который надо распечатать. */
  target: HTMLElement | null | undefined
  /** Подсказка кнопки (title/aria-label). */
  title?: string
  /** CSS-класс кнопки. */
  class?: string
}>(), {
  title: 'Печать',
})

let printCleanup: (() => void) | null = null

function handleAfterPrint(e: UIEvent) {
  if (e.target === props.target) printCleanup?.()
}

function print() {
  if (!import.meta.client) return
  const el = props.target
  if (!el) return

  // Снимаем возможную предыдущую изоляцию.
  printCleanup?.()

  el.classList.add('is-printing')
  el.addEventListener('afterprint', handleAfterPrint)

  printCleanup = () => {
    el.classList.remove('is-printing')
    el.removeEventListener('afterprint', handleAfterPrint)
    printCleanup = null
  }

  // Даём браузеру применить класс до открытия диалога печати.
  nextTick(() => window.print())
}

onBeforeUnmount(() => printCleanup?.())
</script>

<template>
  <button
    type="button"
    class="inline-flex items-center justify-center rounded p-0.5 transition-colors hover:text-[var(--ui-primary,#3b82f6)] print:hidden"
    :title="title"
    :aria-label="title"
    @click.stop="print"
  >
    <UIcon name="i-lucide-printer" />
  </button>
</template>

<style>
/* ==================== Печать отдельного документа ==================== */
@media print {
  /*
   * Печатаем только элемент с классом .is-printing.
   * A4, поля по ГОСТ Р 7.0.97-2016 (левое 30, правое 15, верх/низ 20 мм).
   */
  @page {
    size: A4 portrait;
    margin: 20mm 15mm 20mm 30mm;
  }

  html,
  body {
    width: auto !important;
    height: auto !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow: visible !important;
    background: #fff !important;
  }

  /* Всё, кроме дерева, содержащего печатаемый документ, скрываем. */
  body:has(.is-printing) *:not(:has(.is-printing)):not(.is-printing):not(.is-printing *) {
    display: none !important;
  }

  /* Обёртки документа не обрезают и не скроллят контент. */
  body:has(.is-printing),
  body:has(.is-printing) *:has(.is-printing) {
    position: static !important;
    display: block !important;
    overflow: visible !important;
    width: auto !important;
    height: auto !important;
    max-width: none !important;
    max-height: none !important;
    margin: 0 !important;
    padding: 0 !important;
    transform: none !important;
  }

  .is-printing {
    position: static !important;
    display: block !important;
    width: 100% !important;
    max-width: none !important;
    min-height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow: visible !important;
    color: #000 !important;
    background: #fff !important;
    gap: 0 !important;
    font-size: 12pt;
    line-height: 1.4;
  }

  /* Кнопки-иконки (печать и т.п.) не печатаем. */
  .is-printing button {
    display: none !important;
  }

  .is-printing * {
    max-width: 100% !important;
    box-shadow: none !important;
  }

  .is-printing img,
  .is-printing svg,
  .is-printing canvas {
    max-width: 100% !important;
    height: auto !important;
  }

  .is-printing table {
    width: 100% !important;
    border-collapse: collapse;
  }

  .is-printing input,
  .is-printing textarea {
    border: none !important;
    background: transparent !important;
    outline: none !important;
    padding: 0 !important;
    color: #000 !important;
  }
}
</style>
