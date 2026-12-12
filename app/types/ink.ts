/**
 * JSON-модель штрихов Whiteboard.
 * Формат максимально плоский, чтобы его можно было один-в-один
 * смапить в InkML <trace> (x y pressure на точку).
 */

export interface InkPoint {
  /** X в CSS-пикселях холста (как в InkML <trace>). */
  x: number
  /** Y в CSS-пикселях холста. */
  y: number
  /** Нормализованное давление 0..1. */
  pressure: number
  /**
   * Время точки в мс от начала штриха (необязательно; в старых документах его
   * нет). Сохраняет скорость и паузы письма между сессиями — как t в
   * эталонном capture.js.
   */
  t?: number
  /** Наклон пера по X, градусы (−90..90); 0 — стилус вертикально. */
  tiltX?: number
  /** Наклон пера по Y, градусы (−90..90). */
  tiltY?: number
}

export interface InkStroke {
  /** Уникальный id штриха (для частичного обновления/ключей). */
  id: string
  /** Метка времени начала штриха (ISO 8601) — можно писать в <annotation>. */
  startedAt: string
  /** Цвет чернил (#rrggbb). Для ластика не применяется. */
  color: string
  /** Толщина пера в CSS-пикселях. */
  size: number
  /** Был ли штрих нарисован ластиком. */
  eraser: boolean
  points: InkPoint[]
}

/** Полезная нагрузка события strokeComplete / пропсы strokes. */
export interface InkDocument {
  /** Версия схемы — на будущее, при изменениях формата. */
  version: 1
  strokes: InkStroke[]
  /** Позиция линии «Зона ответа» (px от верхнего края доски), если задана. */
  answer_size?: number
  /** Отступ полосы «поля тетради» от правого края доски (px), если задан. */
  margin_size?: number
  /** Высота доски на момент сохранения (px) — пишется рядом со strokes в ответе. */
  whiteboard_height?: number | null
  /** Реальная ширина доски на момент сохранения (px) — пишется рядом со strokes в ответе. */
  whiteboard_width?: number | null
  /**
   * Штрихи комментатора (модель commentator_strokes). Отдельный слой поверх
   * strokes: комментатор не меняет штрихи автора, а рисует свои. Приходит в
   * документ ответа, когда доска открыта в режиме 'commentator'.
   */
  commentator_strokes?: InkStroke[]
}

/**
 * Блок штриха из серверного ответа testsWithAnswers.student_answer.strokeBlocks:
 * points — последовательность точек пера (открытая полилиния, как у штриха ученика).
 */
export interface InkStrokeBlock {
  points: InkPoint[]
}

/**
 * Ответ ученика из серверного testsWithAnswers.student_answer.
 * Может прийти готовым InkDocument (со strokes) или набором strokeBlocks,
 * которые нужно развернуть в штрихи на клиенте.
 */
export interface InkStudentAnswer extends Partial<Omit<InkDocument, 'strokes'>> {
  strokes?: InkStroke[]
  strokeBlocks?: InkStrokeBlock[]
}
