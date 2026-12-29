<script setup lang="ts">
/**
 * Полноэкранная праздничная анимация в честь завершения курса.
 * Показывается глобально (app.vue) по push CourseDone или при прочтении
 * уведомления CourseDone (см. useCourseDoneCelebration).
 *
 * Вся графика — один анимированный SVG, растянутый на весь экран:
 *   viewBox 1200×800 + preserveAspectRatio="slice" держит медаль по центру
 *   и на десктопе, и на телефоне; заголовок — HTML с clamp() для читаемого
 *   размера на любой ширине. Длительность — 3 секунды, после чего компонент
 *   сам скрывается (плюс fade-out в последних кадрах).
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  COURSE_DONE_CELEBRATION_MS,
  useCourseDoneCelebration
} from '~/composables/useCourseDoneCelebration'

interface ConfettiPiece {
  x: number
  y: number
  dx: number
  dy: number
  rotateStart: number
  rotate: number
  delay: number
  duration: number
  color: string
  size: number
  shape: 'rect' | 'circle' | 'ribbon'
}

interface Sparkle {
  x: number
  y: number
  size: number
  delay: number
}

/** Детерминированный ПСЧ, чтобы разлёт конфетти не менялся при перерисовке. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/** Палитра проекта (primary = blue) + белый; fallback'и — на случай старой сборки. */
const CONFETTI_COLORS = [
  'var(--ui-color-primary-100, #dbeafe)',
  'var(--ui-color-primary-200, #bfdbfe)',
  'var(--ui-color-primary-300, #93c5fd)',
  'var(--ui-color-primary-400, #60a5fa)',
  'var(--ui-color-primary-500, #3b82f6)',
  'var(--ui-color-primary-600, #2563eb)',
  '#ffffff'
]

const CONFETTI_SHAPES: ConfettiPiece['shape'][] = [
  'rect', 'rect', 'rect', 'circle', 'ribbon'
]

function createConfetti(): ConfettiPiece[] {
  const random = mulberry32(0x57ED4A)
  const pieces: ConfettiPiece[] = []
  const total = 64

  for (let index = 0; index < total; index += 1) {
    // Первые — компактный разлёт вокруг медали (виден на узком телефоне),
    // дальше — широкий разлёт по десктопному экрану и «дождь» сверху.
    const kind = index < 22 ? 'near' : index < 48 ? 'far' : 'fall'

    let x = 600
    let y = 330
    let dx = 0
    let dy = 0

    if (kind === 'near') {
      const angle = random() * Math.PI * 2
      const distance = 70 + random() * 150
      dx = Math.cos(angle) * distance
      dy = Math.sin(angle) * distance - 24
    } else if (kind === 'far') {
      const angle = random() * Math.PI * 2
      const distance = 230 + random() * 430
      x = 600 + (random() - 0.5) * 90
      y = 330 + (random() - 0.5) * 90
      dx = Math.cos(angle) * distance * 1.2
      dy = Math.sin(angle) * distance * 0.85
    } else {
      x = 110 + random() * 980
      y = -40
      dx = (random() - 0.5) * 160
      dy = 520 + random() * 380
    }

    const size = kind === 'fall' ? 4 + random() * 5 : 3.5 + random() * 6

    pieces.push({
      x,
      y,
      dx,
      dy,
      rotateStart: random() * 360 - 180,
      rotate: 180 + random() * 700,
      delay: Number((random() * 0.5).toFixed(2)),
      duration: Number((1.7 + random() * 0.8).toFixed(2)),
      color: CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)]!,
      size,
      shape: CONFETTI_SHAPES[Math.floor(random() * CONFETTI_SHAPES.length)]!
    })
  }

  return pieces
}

const confetti = createConfetti()

const rays = Array.from({ length: 14 }, (_, index) => ({
  angle: (360 / 14) * index,
  length: index % 2 === 0 ? 470 : 405
}))

const sparkles: Sparkle[] = [
  { x: 438, y: 170, size: 15, delay: 0.35 },
  { x: 772, y: 142, size: 19, delay: 0.55 },
  { x: 832, y: 268, size: 11, delay: 0.7 },
  { x: 376, y: 318, size: 13, delay: 0.45 },
  { x: 520, y: 124, size: 10, delay: 0.85 },
  { x: 706, y: 236, size: 9, delay: 0.62 }
]

function confettiStyle(piece: ConfettiPiece): Record<string, string> {
  return {
    '--cc-dx': `${piece.dx.toFixed(1)}px`,
    '--cc-dy': `${piece.dy.toFixed(1)}px`,
    '--cc-rotate': `${Math.round(piece.rotate)}deg`,
    '--cc-rotate-start': `${Math.round(piece.rotateStart)}deg`,
    '--cc-delay': `${piece.delay}s`,
    '--cc-duration': `${piece.duration}s`
  }
}

function sparkleStyle(sparkle: Sparkle): Record<string, string> {
  return { '--cc-delay': `${sparkle.delay}s` }
}

const { t } = useI18n()
const { visible, runKey, finish } = useCourseDoneCelebration()
const title = computed(() => t('courseDoneCelebration.title'))
const subtitle = computed(() => t('courseDoneCelebration.subtitle'))

const overlayEl = ref<HTMLElement | null>(null)
let fallbackTimer: ReturnType<typeof setTimeout> | null = null

function clearFallbackTimer(): void {
  if (fallbackTimer) {
    clearTimeout(fallbackTimer)
    fallbackTimer = null
  }
}

// Страховка на случай, если animationend не придёт (reduced motion, скрытая
// вкладка и т.п.): закрываемся чуть позже заявленных 3 секунд.
function scheduleFallbackTimer(): void {
  clearFallbackTimer()
  fallbackTimer = setTimeout(finish, COURSE_DONE_CELEBRATION_MS + 400)
}

watch([visible, runKey], ([open]) => {
  if (open) scheduleFallbackTimer()
  else clearFallbackTimer()
}, { immediate: true })

onBeforeUnmount(clearFallbackTimer)

function onOverlayAnimationEnd(event: AnimationEvent): void {
  // События дочерних элементов (конфетти, текста) всплывают сюда — реакция
  // только на собственную lifetime-анимацию корневого оверлея.
  if (event.target !== overlayEl.value) return
  finish()
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      :key="runKey"
      ref="overlayEl"
      data-cc="overlay"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      @click="finish"
      @wheel.prevent
      @animationend="onOverlayAnimationEnd"
    >
      <svg
        data-cc="art"
        viewBox="0 0 1200 800"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient
            id="cc-bg"
            x1="0"
            y1="0"
            x2="1"
            y2="1"
          >
            <stop
              offset="0"
              style="stop-color: var(--ui-color-primary-700, #1d4ed8)"
              stop-opacity="0.32"
            />
            <stop
              offset="0.52"
              style="stop-color: var(--ui-color-primary-600, #2563eb)"
              stop-opacity="0.26"
            />
            <stop
              offset="1"
              style="stop-color: var(--ui-color-primary-950, #172554)"
              stop-opacity="0.46"
            />
          </linearGradient>

          <radialGradient
            id="cc-bg-glow"
            cx="50%"
            cy="50%"
            r="50%"
          >
            <stop
              offset="0"
              style="stop-color: var(--ui-color-primary-200, #bfdbfe)"
              stop-opacity="0.75"
            />
            <stop
              offset="0.45"
              style="stop-color: var(--ui-color-primary-300, #93c5fd)"
              stop-opacity="0.32"
            />
            <stop
              offset="1"
              style="stop-color: var(--ui-color-primary-500, #3b82f6)"
              stop-opacity="0"
            />
          </radialGradient>

          <linearGradient
            id="cc-medal"
            x1="0"
            y1="0"
            x2="1"
            y2="1"
          >
            <stop
              offset="0"
              style="stop-color: var(--ui-color-primary-100, #dbeafe)"
            />
            <stop
              offset="0.5"
              style="stop-color: var(--ui-color-primary-300, #93c5fd)"
            />
            <stop
              offset="1"
              style="stop-color: var(--ui-color-primary-500, #3b82f6)"
            />
          </linearGradient>
        </defs>

        <!-- Фон: градиент в цветах оформления проекта -->
        <rect
          width="1200"
          height="800"
          fill="url(#cc-bg)"
        />

        <!-- Мягкое свечение за медалью -->
        <circle
          data-cc="bg-glow"
          cx="600"
          cy="330"
          r="430"
          fill="url(#cc-bg-glow)"
        />

        <!-- Лучи, расходящиеся из-за медали -->
        <g transform="translate(600 330)">
          <g data-cc="rays">
            <rect
              v-for="ray in rays"
              :key="ray.angle"
              x="-4"
              :y="-ray.length"
              width="8"
              :height="ray.length - 130"
              rx="4"
              fill="var(--ui-color-primary-100, #dbeafe)"
              :transform="`rotate(${ray.angle})`"
            />
          </g>
        </g>

        <!-- Конфетти -->
        <g
          v-for="(piece, index) in confetti"
          :key="index"
          :transform="`translate(${piece.x.toFixed(1)} ${piece.y.toFixed(1)})`"
        >
          <g
            data-cc="confetti"
            :style="confettiStyle(piece)"
          >
            <circle
              v-if="piece.shape === 'circle'"
              :r="piece.size"
              :fill="piece.color"
            />
            <path
              v-else-if="piece.shape === 'ribbon'"
              :d="`M0 -${piece.size} Q ${piece.size * 0.9} 0 0 ${piece.size} Q -${piece.size * 0.9} 0 0 -${piece.size} Z`"
              :fill="piece.color"
            />
            <rect
              v-else
              :x="-piece.size / 2"
              :y="-(piece.size * 1.6) / 2"
              :width="piece.size"
              :height="piece.size * 1.6"
              :rx="piece.size * 0.22"
              :fill="piece.color"
            />
          </g>
        </g>

        <!-- Медаль с галочкой -->
        <g transform="translate(600 330)">
          <circle
            data-cc="medal-glow"
            r="190"
            fill="url(#cc-bg-glow)"
          />

          <g data-cc="ring">
            <circle
              r="142"
              fill="none"
              stroke="var(--ui-color-primary-100, #dbeafe)"
              stroke-opacity="0.45"
              stroke-width="3"
              stroke-dasharray="10 18"
              stroke-linecap="round"
            />
          </g>

          <g data-cc="medal-pop">
            <circle
              r="116"
              fill="url(#cc-medal)"
            />
            <circle
              r="116"
              fill="none"
              stroke="#ffffff"
              stroke-opacity="0.35"
              stroke-width="4"
            />
            <circle
              r="96"
              fill="none"
              stroke="#ffffff"
              stroke-opacity="0.18"
              stroke-width="2"
            />
            <path
              data-cc="check"
              d="M-42 2 L-14 32 L46 -32"
              fill="none"
              stroke="#ffffff"
              stroke-width="20"
              stroke-linecap="round"
              stroke-linejoin="round"
              pathLength="100"
              stroke-dasharray="100"
              stroke-dashoffset="100"
            />
          </g>
        </g>

        <!-- Искры -->
        <g
          v-for="(sparkle, index) in sparkles"
          :key="`sparkle-${index}`"
          :transform="`translate(${sparkle.x} ${sparkle.y})`"
        >
          <g
            data-cc="sparkle"
            :style="sparkleStyle(sparkle)"
          >
            <path
              d="M0 -12 Q2.2 -2.2 12 0 Q2.2 2.2 0 12 Q-2.2 2.2 -12 0 Q-2.2 -2.2 0 -12 Z"
              fill="var(--ui-color-primary-100, #dbeafe)"
              :transform="`scale(${sparkle.size / 12})`"
            />
          </g>
        </g>
      </svg>

      <div data-cc="content">
        <p data-cc="title">
          {{ title }}
        </p>
        <p data-cc="subtitle">
          {{ subtitle }}
        </p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
[data-cc="overlay"] {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: rgba(23, 37, 84, 0.42);
  background: color-mix(in srgb, var(--ui-color-primary-950, #172554) 42%, transparent);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  cursor: pointer;
  user-select: none;
  touch-action: none;
  overscroll-behavior: contain;
  -webkit-tap-highlight-color: transparent;
  animation: cc-lifetime 3s ease-in-out both;
}

[data-cc="art"] {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

[data-cc="content"] {
  position: absolute;
  left: 50%;
  top: 66%;
  display: flex;
  flex-direction: column;
  gap: clamp(4px, 0.9vw, 12px);
  width: min(88vw, 720px);
  margin: 0;
  color: #ffffff;
  text-align: center;
  pointer-events: none;
  transform: translate(-50%, -50%);
}

[data-cc="title"] {
  margin: 0;
  font-size: clamp(1.75rem, min(5vw, 7vh), 3.5rem);
  font-weight: 800;
  line-height: 1.05;
  letter-spacing: -0.02em;
  text-wrap: balance;
  text-shadow: 0 10px 30px rgba(15, 23, 42, 0.35);
  animation: cc-text-rise 0.75s cubic-bezier(0.2, 0.9, 0.2, 1) 0.7s both;
}

[data-cc="subtitle"] {
  margin: 0;
  font-size: clamp(0.85rem, min(1.8vw, 2.8vh), 1.3rem);
  font-weight: 500;
  line-height: 1.3;
  color: rgba(255, 255, 255, 0.86);
  text-shadow: 0 6px 18px rgba(15, 23, 42, 0.3);
  animation: cc-text-rise 0.75s cubic-bezier(0.2, 0.9, 0.2, 1) 1.02s both;
}

[data-cc="bg-glow"] {
  transform-box: fill-box;
  transform-origin: center;
  animation: cc-bg-glow 2.8s ease-in-out both;
}

[data-cc="rays"] {
  transform-box: fill-box;
  transform-origin: center;
  opacity: 0;
  animation: cc-rays 3s ease-out both;
}

[data-cc="confetti"] {
  opacity: 0;
  transform-box: fill-box;
  transform-origin: center;
  animation: cc-confetti-fly var(--cc-duration, 2.2s) cubic-bezier(0.16, 0.62, 0.32, 1) var(--cc-delay, 0s) both;
}

[data-cc="medal-glow"] {
  transform-box: fill-box;
  transform-origin: center;
  opacity: 0;
  animation: cc-medal-glow 2.6s ease-in-out both;
}

[data-cc="ring"] {
  transform-box: fill-box;
  transform-origin: center;
  opacity: 0;
  animation: cc-ring-spin 3s ease-out both;
}

[data-cc="medal-pop"] {
  opacity: 0;
  transform-box: fill-box;
  transform-origin: center;
  animation: cc-medal-pop 0.95s cubic-bezier(0.2, 1.25, 0.35, 1) both;
}

[data-cc="check"] {
  animation: cc-check-draw 0.7s ease-out 0.6s both;
}

[data-cc="sparkle"] {
  opacity: 0;
  transform-box: fill-box;
  transform-origin: center;
  animation: cc-twinkle 1.1s ease-in-out var(--cc-delay, 0s) 2 both;
}

@keyframes cc-lifetime {
  0% {
    opacity: 0;
  }
  5% {
    opacity: 1;
  }
  91% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}

@keyframes cc-bg-glow {
  0% {
    opacity: 0;
    transform: scale(0.6);
  }
  30% {
    opacity: 1;
    transform: scale(1);
  }
  100% {
    opacity: 0.55;
    transform: scale(1.12);
  }
}

@keyframes cc-rays {
  0% {
    opacity: 0;
    transform: rotate(-18deg) scale(0.55);
  }
  22% {
    opacity: 0.5;
  }
  100% {
    opacity: 0.12;
    transform: rotate(34deg) scale(1.12);
  }
}

@keyframes cc-confetti-fly {
  0% {
    opacity: 0;
    transform: translate(0, 0) rotate(var(--cc-rotate-start, 0deg)) scale(0.3);
  }
  8% {
    opacity: 1;
  }
  70% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(var(--cc-dx, 0px), var(--cc-dy, 0px)) rotate(var(--cc-rotate, 360deg)) scale(1);
  }
}

@keyframes cc-medal-glow {
  0% {
    opacity: 0;
    transform: scale(0.5);
  }
  35% {
    opacity: 0.9;
    transform: scale(1.05);
  }
  100% {
    opacity: 0.35;
    transform: scale(1.1);
  }
}

@keyframes cc-ring-spin {
  0% {
    opacity: 0;
    transform: rotate(-40deg) scale(0.7);
  }
  25% {
    opacity: 0.8;
  }
  100% {
    opacity: 0.2;
    transform: rotate(150deg) scale(1);
  }
}

@keyframes cc-medal-pop {
  0% {
    opacity: 0;
    transform: scale(0.25) rotate(-18deg);
  }
  55% {
    opacity: 1;
    transform: scale(1.06) rotate(3deg);
  }
  78% {
    transform: scale(0.98) rotate(-1deg);
  }
  100% {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }
}

@keyframes cc-check-draw {
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes cc-twinkle {
  0% {
    opacity: 0;
    transform: scale(0.2) rotate(0deg);
  }
  35% {
    opacity: 1;
    transform: scale(1) rotate(25deg);
  }
  65% {
    opacity: 0.65;
    transform: scale(0.8) rotate(40deg);
  }
  100% {
    opacity: 0;
    transform: scale(0.3) rotate(60deg);
  }
}

@keyframes cc-text-rise {
  0% {
    opacity: 0;
    transform: translateY(18px) scale(0.95);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-cc="confetti"],
  [data-cc="sparkle"] {
    display: none;
  }

  [data-cc="bg-glow"],
  [data-cc="rays"],
  [data-cc="medal-glow"],
  [data-cc="ring"],
  [data-cc="medal-pop"],
  [data-cc="check"],
  [data-cc="title"],
  [data-cc="subtitle"] {
    animation: none !important;
  }

  [data-cc="medal-pop"],
  [data-cc="title"],
  [data-cc="subtitle"] {
    opacity: 1;
  }

  [data-cc="check"] {
    stroke-dashoffset: 0;
  }
}
</style>
