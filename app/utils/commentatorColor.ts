// app/utils/commentatorColor.ts
//
// Цвет штрихов комментатора. По умолчанию — красный; проверяющий (GradeRender)
// переопределяет его цветом оценки задания через provide('comment-color').

// Стандартный красный цвет комментариев.
export const COMMENTATOR_RED = '#e11d48'

// Красный (в HSV): тон около 0° с широким допуском, достаточная насыщенность.
export function isRed(color: string): boolean {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(color.trim())
  if (!m) return false
  const n = parseInt(m[1]!, 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max === 0 || max - min < 100) return false
  const hue = max === r
    ? ((g - b) / (max - min)) * 60
    : max === g
      ? ((b - r) / (max - min) + 2) * 60
      : ((r - g) / (max - min) + 4) * 60
  const h = (hue + 360) % 360
  return h <= 20 || h >= 340
}
