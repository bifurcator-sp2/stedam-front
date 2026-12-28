// app/components/Domains/ScheduleGantt.vue
<script setup lang="ts">
import type { ScheduleGanttData, ScheduleGanttRow } from '~/utils/scheduleViews'
import { schedulePlanColor } from '~/utils/scheduleViews'
import { formatSandboxDateTime, formatSandboxDateTimeWithWeekday, formatSandboxLocalDate } from '~/utils/sandbox'

interface GanttTickTooltip {
  text: string
  x: number
  y: number
}

const props = defineProps<{
  data: ScheduleGanttData
  viewFrom: string
  viewTo: string
  timeZone: string
}>()

const emit = defineEmits<{
  (e: 'select', row: ScheduleGanttRow): void
}>()

const ganttZoom = ref(1)
const ganttScrollRef = ref<HTMLElement | null>(null)
const ganttTickTooltip = ref<GanttTickTooltip | null>(null)
const ganttHoverPct = ref<number | null>(null)
const ganttHoverIso = ref('')
const ganttNowMs = ref(Date.now())
let ganttNowTimer: ReturnType<typeof setInterval> | null = null

const ganttTrackStyle = computed(() => ({ width: `${ganttZoom.value * 100}%` }))
const ganttZoomLabel = computed(() => `${Math.round(ganttZoom.value * 100)}%`)

const GANTT_MIN_ZOOM = 1
const GANTT_MAX_ZOOM = 30

const ganttNowPct = computed<number | null>(() => {
  const start = Date.parse(props.data.rangeStartIso)
  const end = Date.parse(props.data.rangeEndIso)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null

  const now = ganttNowMs.value
  if (now < start || now > end) return null

  return ((now - start) / (end - start)) * 100
})

function ganttBarStyle(row: ScheduleGanttRow): Record<string, string> {
  if (row.kind === 'plan') {
    const color = schedulePlanColor(row.colorIndex)
    return {
      left: `${row.leftPct}%`,
      width: `${row.widthPct}%`,
      backgroundColor: `${color}33`,
      borderColor: color
    }
  }

  return {
    left: `${row.leftPct}%`,
    width: `${row.widthPct}%`,
    backgroundColor: 'var(--ui-bg-elevated)',
    borderColor: 'var(--ui-border)'
  }
}

function ganttBarTitle(row: ScheduleGanttRow): string {
  const start = formatSandboxDateTime(row.dateFrom, props.timeZone)
  const end = row.dateTo ? formatSandboxDateTime(row.dateTo, props.timeZone) : '—'
  return `${row.title}: ${start} — ${end}`
}

function ganttPositionStyle(pct: number): Record<string, string> {
  return {
    left: `clamp(1px, ${pct}%, calc(100% - 1px))`
  }
}

function ganttTickColor(row: ScheduleGanttRow): string {
  return row.kind === 'plan' ? schedulePlanColor(row.colorIndex) : 'var(--ui-border)'
}

function ganttSegmentStyle(
  row: ScheduleGanttRow,
  segment: { startPct: number, widthPct: number }
): Record<string, string> {
  return {
    left: `${segment.startPct}%`,
    width: `${Math.max(segment.widthPct, 0)}%`,
    backgroundColor: ganttTickColor(row)
  }
}

function ganttTickText(iso: string): string {
  return formatSandboxDateTimeWithWeekday(iso, props.timeZone)
}

function showGanttTickTooltip(tick: { iso: string }, event: MouseEvent): void {
  if (typeof window === 'undefined') return
  const halfWidth = Math.min(160, window.innerWidth / 2)
  const x = Math.min(Math.max(halfWidth, event.clientX), window.innerWidth - halfWidth)
  const y = Math.max(60, event.clientY - 8)
  ganttTickTooltip.value = {
    text: ganttTickText(tick.iso),
    x,
    y
  }
}

function closeGanttTickTooltip(): void {
  ganttTickTooltip.value = null
}

function clearGanttHover(): void {
  ganttHoverPct.value = null
  ganttHoverIso.value = ''
}

function onGanttMouseMove(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  const track = target?.closest('[data-gantt-track]') as HTMLElement | null
  if (!track) {
    clearGanttHover()
    return
  }

  const start = Date.parse(props.data.rangeStartIso)
  const end = Date.parse(props.data.rangeEndIso)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    clearGanttHover()
    return
  }

  const rect = track.getBoundingClientRect()
  if (rect.width <= 0) {
    clearGanttHover()
    return
  }

  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  ganttHoverPct.value = ratio * 100
  ganttHoverIso.value = new Date(start + ratio * (end - start)).toISOString()
}

function clampGanttZoom(value: number): number {
  if (!Number.isFinite(value)) return ganttZoom.value
  return Math.max(GANTT_MIN_ZOOM, Math.min(GANTT_MAX_ZOOM, value))
}

function onGanttWheel(event: WheelEvent): void {
  closeGanttTickTooltip()
  clearGanttHover()
  if (event.shiftKey) return
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY) && ganttZoom.value > GANTT_MIN_ZOOM) return

  event.preventDefault()
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1
  const delta = event.deltaY * unit
  if (delta === 0) return

  const sensitivity = event.ctrlKey ? 0.01 : 0.0015
  const nextZoom = clampGanttZoom(ganttZoom.value * Math.exp(-delta * sensitivity))
  if (nextZoom === ganttZoom.value) return

  const scrollEl = ganttScrollRef.value
  const oldWidth = scrollEl?.scrollWidth ?? 0
  const oldLeft = scrollEl?.scrollLeft ?? 0
  const rect = scrollEl?.getBoundingClientRect()
  const pointerX = rect ? event.clientX - rect.left : 0
  const ratio = oldWidth > 0 ? (oldLeft + pointerX) / oldWidth : 0

  ganttZoom.value = nextZoom
  void nextTick(() => {
    if (!scrollEl) return
    scrollEl.scrollLeft = Math.max(0, ratio * scrollEl.scrollWidth - pointerX)
  })
}

let ganttTouchStartDistance = 0
let ganttTouchStartZoom = 1

function ganttTouchDistance(touches: TouchList): number {
  const first = touches[0]
  const second = touches[1]
  if (!first || !second) return 0
  return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY)
}

function onGanttTouchStart(event: TouchEvent): void {
  closeGanttTickTooltip()
  clearGanttHover()
  if (event.touches.length !== 2) return
  ganttTouchStartDistance = ganttTouchDistance(event.touches)
  ganttTouchStartZoom = ganttZoom.value
}

function onGanttTouchMove(event: TouchEvent): void {
  if (event.touches.length !== 2 || ganttTouchStartDistance <= 0) return
  event.preventDefault()
  const distance = ganttTouchDistance(event.touches)
  if (distance <= 0) return
  ganttZoom.value = clampGanttZoom(ganttTouchStartZoom * (distance / ganttTouchStartDistance))
}

function onGanttTouchEnd(event: TouchEvent): void {
  if (event.touches.length < 2) ganttTouchStartDistance = 0
}

onMounted(() => {
  ganttNowMs.value = Date.now()
  ganttNowTimer = setInterval(() => {
    ganttNowMs.value = Date.now()
  }, 60000)
  document.addEventListener('click', closeGanttTickTooltip)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', closeGanttTickTooltip)
  if (ganttNowTimer) {
    clearInterval(ganttNowTimer)
    ganttNowTimer = null
  }
})
</script>

<template>
  <div
    class="space-y-3"
    style="touch-action: pan-x pan-y"
    @wheel="onGanttWheel"
    @mousemove="onGanttMouseMove"
    @mouseleave="clearGanttHover"
    @touchstart="onGanttTouchStart"
    @touchmove="onGanttTouchMove"
    @touchend="onGanttTouchEnd"
    @touchcancel="onGanttTouchEnd"
  >
    <div
      v-if="data.rangeStartIso"
      class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted"
    >
      <span>{{ formatSandboxLocalDate(viewFrom) }}</span>
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-medium text-highlighted">Линия времени</span>
        <UBadge
          v-if="ganttHoverIso"
          color="primary"
          variant="subtle"
        >
          {{ formatSandboxDateTimeWithWeekday(ganttHoverIso, timeZone) }}
        </UBadge>
        <UBadge
          color="neutral"
          variant="subtle"
        >
          {{ ganttZoomLabel }}
        </UBadge>
        <UButton
          v-if="ganttZoom > 1"
          size="xs"
          color="neutral"
          variant="link"
          class="px-0"
          label="Сбросить масштаб"
          @click="ganttZoom = 1"
        />
      </div>
      <span>{{ formatSandboxLocalDate(viewTo) }}</span>
    </div>

    <p
      v-if="data.rangeStartIso"
      class="text-[11px] text-muted"
    >
      Колесо мыши / пинч — масштаб. Shift+колесо, горизонтальный жест или скроллбар — прокрутка.
    </p>

    <div
      ref="ganttScrollRef"
      class="overflow-x-auto pb-1"
    >
      <div
        class="space-y-2"
        :style="ganttTrackStyle"
      >
        <div
          v-for="row in data.rows"
          :key="row.id"
          class="flex cursor-pointer items-center gap-3"
          @click="emit('select', row)"
        >
          <div class="sticky left-0 z-20 w-36 min-w-0 shrink-0 bg-default pr-2 sm:w-56">
            <div class="flex items-center gap-1.5">
              <span
                v-if="row.kind === 'plan'"
                class="size-2.5 shrink-0 rounded-full"
                :style="{ backgroundColor: schedulePlanColor(row.colorIndex) }"
                aria-hidden="true"
              />
              <span
                v-else
                class="size-2.5 shrink-0 rounded-sm bg-elevated ring ring-default"
                aria-hidden="true"
              />
              <span class="truncate text-xs font-medium text-highlighted">
                {{ row.title }}
              </span>
            </div>
            <div class="mt-0.5 truncate text-[11px] text-muted">
              {{ row.startMs !== null ? formatSandboxDateTime(row.dateFrom, timeZone) : '—' }}
              <template v-if="row.dateTo">
                — {{ formatSandboxDateTime(row.dateTo, timeZone) }}
              </template>
            </div>
            <p
              v-if="row.status === 'error'"
              class="truncate text-[11px] text-error"
            >
              {{ row.errorMessage ?? 'План не удалось разместить' }}
            </p>
          </div>

          <div
            data-gantt-track
            class="relative isolate h-8 min-w-0 flex-1 overflow-hidden rounded-md bg-elevated/50"
          >
            <div
              v-if="row.startMs !== null && row.endMs !== null && row.widthPct > 0"
              class="absolute inset-y-1 rounded-md border"
              :style="ganttBarStyle(row)"
              :title="ganttBarTitle(row)"
            />
            <span
              v-for="(segment, segmentIndex) in row.slotSegments"
              :key="segmentIndex"
              class="pointer-events-none absolute bottom-1 z-[5] h-1.5 min-w-0.5 rounded-full opacity-80"
              :style="ganttSegmentStyle(row, segment)"
              aria-hidden="true"
            />
            <button
              v-for="(tick, tickIndex) in row.slotTicks"
              :key="tickIndex"
              type="button"
              class="absolute inset-y-0 z-10 flex w-3 -translate-x-1/2 cursor-pointer items-center justify-center border-0 bg-transparent p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              :style="ganttPositionStyle(tick.pct)"
              :aria-label="ganttTickText(tick.iso)"
              @click.stop="showGanttTickTooltip(tick, $event)"
            >
              <span
                class="block h-full w-0.5 rounded-full"
                :style="{ backgroundColor: ganttTickColor(row) }"
                aria-hidden="true"
              />
            </button>
            <span
              v-if="ganttHoverPct !== null"
              class="pointer-events-none absolute inset-y-0 z-20 w-px -translate-x-1/2 bg-primary/60"
              :style="ganttPositionStyle(ganttHoverPct)"
              aria-hidden="true"
            />
            <span
              v-if="ganttNowPct !== null"
              class="pointer-events-none absolute inset-y-0 z-30 w-0.5 -translate-x-1/2 bg-error"
              :style="ganttPositionStyle(ganttNowPct)"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div
        v-if="ganttTickTooltip"
        class="pointer-events-none fixed z-[80] max-w-xs -translate-x-1/2 -translate-y-full rounded-md border border-default bg-default px-2 py-1 text-center text-xs text-highlighted shadow-lg"
        role="tooltip"
        :style="{
          left: ganttTickTooltip.x + 'px',
          top: ganttTickTooltip.y + 'px'
        }"
      >
        {{ ganttTickTooltip.text }}
      </div>
    </Teleport>
  </div>
</template>
