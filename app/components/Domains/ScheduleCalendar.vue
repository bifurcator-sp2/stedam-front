// app/components/Domains/ScheduleCalendar.vue
<script setup lang="ts" generic="TDay extends ScheduleViewDay">
import type {
  ScheduleCalendarDayColumn,
  ScheduleCalendarLessonBlock,
  ScheduleCalendarWeek,
  ScheduleViewDay
} from '~/utils/scheduleViews'

const WEEKDAY_HEADERS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const EMPTY_KEYS = new Set<string>()

const props = defineProps<{
  calendarWeeks: ScheduleCalendarWeek<TDay>[]
  usesFullWeekCalendar: boolean
  todayDate?: string
  dragValidBaseKeys?: Set<string>
  dragHoverKeys?: Set<string>
}>()

const emit = defineEmits<{
  'slot-dragover': [slot: TDay['slots'][number], event: DragEvent]
  'slot-dragleave': [event: DragEvent]
  'slot-drop': [slot: TDay['slots'][number], event: DragEvent]
  'slot-click': [date: string, slot: TDay['slots'][number]]
  'conflict-click': [date: string, slot: TDay['slots'][number]]
}>()

const validBaseKeys = computed(() => props.dragValidBaseKeys ?? EMPTY_KEYS)
const hoverKeys = computed(() => props.dragHoverKeys ?? EMPTY_KEYS)

interface HoveredCalendarLesson {
  weekKey: string
  date: string
  startLabel: string
  breakMinutes: number | null
  topPct: number
}

const hoveredCalendarLesson = ref<HoveredCalendarLesson | null>(null)

function isToday(date: string): boolean {
  return Boolean(props.todayDate) && date === props.todayDate
}

function onCalendarLessonEnter(
  calendar: ScheduleCalendarWeek<TDay>,
  column: ScheduleCalendarDayColumn<TDay>,
  block: ScheduleCalendarLessonBlock<TDay['slots'][number]>
): void {
  hoveredCalendarLesson.value = {
    weekKey: calendar.week.key,
    date: column.day.date,
    startLabel: block.startLabel,
    breakMinutes: block.breakMinutes,
    topPct: block.topPct
  }
}

function clearCalendarLessonHover(): void {
  hoveredCalendarLesson.value = null
}

let slotScrollTimer: ReturnType<typeof setInterval> | null = null
let slotScrollElement: HTMLElement | null = null

function stopSlotAutoScroll(): void {
  if (slotScrollTimer) {
    clearInterval(slotScrollTimer)
    slotScrollTimer = null
  }
  slotScrollElement = null
}

function onSlotContentEnter(event: MouseEvent): void {
  const element = event.currentTarget
  if (!(element instanceof HTMLElement)) return

  const overflow = element.scrollWidth - element.clientWidth
  if (overflow <= 0) return

  stopSlotAutoScroll()
  slotScrollElement = element

  if (element.scrollLeft >= overflow - 1) element.scrollLeft = 0

  slotScrollTimer = setInterval(() => {
    const target = slotScrollElement
    if (!target) return

    const maxScroll = target.scrollWidth - target.clientWidth
    target.scrollLeft = Math.min(target.scrollLeft + 30, maxScroll)
    if (target.scrollLeft >= maxScroll) stopSlotAutoScroll()
  }, 50)
}

function onSlotContentLeave(event: MouseEvent): void {
  const element = event.currentTarget
  stopSlotAutoScroll()
  if (element instanceof HTMLElement) {
    element.scrollTo({ left: 0, behavior: 'smooth' })
  }
}

onBeforeUnmount(() => {
  stopSlotAutoScroll()
})
</script>

<template>
  <div class="space-y-5">
    <slot name="before" />

    <div
      v-if="usesFullWeekCalendar"
      class="grid sticky top-0 z-10 border-b border-default bg-[var(--ui-bg,#ffffff)]"
      :style="{ gridTemplateColumns: '40px repeat(7, minmax(0, 1fr))' }"
    >
      <div />
      <div
        v-for="weekday in WEEKDAY_HEADERS"
        :key="weekday"
        class="px-2 py-1 text-left text-[11px] font-bold"
        :class="weekday === 'Сб' || weekday === 'Вс' ? 'text-error' : 'text-muted'"
      >
        {{ weekday }}
      </div>
    </div>

    <div
      v-for="calendar in calendarWeeks"
      :key="calendar.week.key"
    >
      <div
        v-if="!usesFullWeekCalendar"
        class="mb-2 text-xs font-medium text-muted"
      >
        {{ calendar.week.label }}
      </div>

      <div>
        <div
          class="grid border-b border-default"
          :style="{ gridTemplateColumns: '40px repeat(' + calendar.week.days.length + ', minmax(0, 1fr))' }"
        >
          <div class="border-r border-default px-2 py-2" />
          <div
            v-for="(day, dayIndex) in calendar.week.days"
            :key="day.date"
            class="relative border-default px-2 py-2"
            :class="[
              dayIndex === calendar.week.days.length - 1 ? '' : 'border-r',
              isToday(day.date) ? 'bg-primary/5' : ''
            ]"
            :aria-current="isToday(day.date) ? 'date' : undefined"
            :title="isToday(day.date) ? 'Сегодня' : undefined"
          >
            <span
              v-if="isToday(day.date)"
              class="pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary"
              aria-hidden="true"
            />
            <div class="flex min-w-0 items-baseline gap-1">
              <span
                v-if="!usesFullWeekCalendar"
                class="shrink-0 text-[10px]"
                :class="isToday(day.date)
                  ? 'text-primary'
                  : (day.holiday || isSandboxWeekend(day.date) ? 'text-error' : 'text-muted')"
              >
                {{ sandboxWeekdayLabel(day.date) }}
              </span>
              <span
                class="shrink-0 font-bold leading-none"
                :class="isToday(day.date)
                  ? 'inline-flex size-6 items-center justify-center rounded-full bg-primary text-xs text-white'
                  : [
                    'text-sm',
                    day.holiday || isSandboxWeekend(day.date) ? 'text-error' : 'text-highlighted'
                  ]"
              >
                {{ sandboxDateParts(day.date).day }}
              </span>
              <span class="truncate text-[10px] text-muted">
                {{ sandboxDateParts(day.date).rest }}
              </span>
            </div>
          </div>
        </div>

        <div
          v-if="calendar.hasLessons"
          class="relative grid grid-rows-1 border-b border-default"
          :style="{
            gridTemplateColumns: '40px repeat(' + calendar.week.days.length + ', minmax(0, 1fr))',
            height: calendar.heightPx + 'px'
          }"
          @mouseleave="clearCalendarLessonHover"
        >
          <div class="relative h-full border-r border-default">
            <span class="absolute right-1 top-0 font-mono text-[11px] tabular-nums text-muted">
              {{ calendar.startLabel }}
            </span>
            <span class="absolute bottom-0 right-1 font-mono text-[11px] tabular-nums text-muted">
              {{ calendar.endLabel }}
            </span>
          </div>

          <div
            v-for="(column, dayIndex) in calendar.dayColumns"
            :key="column.day.date"
            class="relative h-full min-w-0 overflow-hidden border-default"
            :class="[
              dayIndex === calendar.dayColumns.length - 1 ? '' : 'border-r',
              isToday(column.day.date) ? 'bg-primary/[0.035]' : ''
            ]"
          >
            <div
              v-for="block in column.blocks"
              :key="block.slot.start + column.day.date"
              class="absolute left-1 right-1 transition-shadow"
              :class="[
                block.hasEntries
                  ? 'overflow-y-auto overflow-x-hidden rounded-md border p-1'
                  : 'max-h-4 rounded-md border border-dashed border-default/70',
                block.hasEntries
                  ? (block.slot.conflict ? 'border-warning/60 bg-warning/5' : 'border-default/50 bg-elevated/20')
                  : 'bg-transparent',
                validBaseKeys.has(block.slot.start) ? 'ring-1 ring-primary/40' : '',
                hoverKeys.has(block.slot.start) ? 'ring-2 ring-primary bg-primary/10' : ''
              ]"
              :style="{ top: block.topPct + '%', height: block.heightPct + '%' }"
              @mouseenter="block.hasEntries && onCalendarLessonEnter(calendar, column, block)"
              @mouseleave="clearCalendarLessonHover"
              @click="block.hasEntries && emit('slot-click', column.day.date, block.slot)"
              @dragover="emit('slot-dragover', block.slot, $event)"
              @dragleave="emit('slot-dragleave', $event)"
              @drop="emit('slot-drop', block.slot, $event)"
            >
              <template v-if="block.hasEntries">
                <div class="flex min-w-0 items-start gap-1">
                  <div
                    data-slot-scroll
                    class="min-w-0 flex-1 space-y-1 overflow-x-auto"
                    @mouseenter="onSlotContentEnter"
                    @mouseleave="onSlotContentLeave"
                  >
                    <slot
                      name="entries"
                      :calendar="calendar"
                      :column="column"
                      :block="block"
                      :day="column.day"
                    />
                  </div>
                  <button
                    v-if="block.slot.conflict"
                    type="button"
                    class="shrink-0 inline-flex cursor-pointer items-center rounded p-0.5 text-warning transition-colors hover:bg-warning/10"
                    title="Конфликт в слоте"
                    aria-label="Конфликт в слоте"
                    @click.stop="emit('conflict-click', column.day.date, block.slot)"
                  >
                    <UIcon
                      name="i-lucide-triangle-alert"
                      class="size-3.5"
                    />
                  </button>
                </div>
              </template>
            </div>

            <div
              v-if="column.day.holiday"
              class="pointer-events-none absolute inset-1 z-10 flex items-center justify-center rounded-md border border-error/30 bg-[var(--ui-bg,#ffffff)] px-2 text-center text-xs font-medium text-error"
            >
              {{ column.day.holiday_title || 'Праздник' }}
            </div>
          </div>

          <template v-if="hoveredCalendarLesson?.weekKey === calendar.week.key">
            <div
              class="pointer-events-none absolute inset-x-0 z-20"
              :style="{ top: hoveredCalendarLesson.topPct + '%' }"
            >
              <div class="h-px w-full bg-primary/60" />
            </div>
            <div
              class="pointer-events-none absolute left-0 z-30 min-w-[72px] whitespace-nowrap rounded-md border border-default bg-default px-1.5 py-0.5 text-right shadow-sm"
              :class="hoveredCalendarLesson.topPct > 50 ? '-translate-y-full' : ''"
              :style="{ top: hoveredCalendarLesson.topPct + '%' }"
            >
              <div class="font-mono text-[11px] font-medium leading-none text-primary">
                {{ hoveredCalendarLesson.startLabel }}
              </div>
              <div class="mt-0.5 text-[10px] leading-none text-muted">
                {{ hoveredCalendarLesson.breakMinutes !== null && hoveredCalendarLesson.breakMinutes > 0
                  ? 'перерыв ' + hoveredCalendarLesson.breakMinutes + ' мин'
                  : 'без перерыва' }}
              </div>
            </div>
          </template>
        </div>
      </div>

      <div
        v-if="!calendar.hasLessons"
        class="border-b border-default px-2 py-1.5 text-center text-xs text-muted"
      >
        <template v-if="calendar.week.days.some(day => day.holiday)">
          {{ calendar.week.days.filter(day => day.holiday).map(day => day.holiday_title || 'Праздник').join(' · ') }}
        </template>
        <template v-else>
          Нет уроков
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
[data-slot-scroll] {
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

[data-slot-scroll]::-webkit-scrollbar {
  display: none;
}
</style>
