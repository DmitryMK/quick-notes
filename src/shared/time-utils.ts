import { getLocaleArrays, t } from './i18n.js'
import type {
  LocalDateParts,
  LocalDateTimeParts,
  NowContext,
  RepeatType,
} from './types.js'

const MONTH_NAMES: string[] = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

const WEEKDAY_NAMES: string[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * Build a timezone-aware "now" context from explicit local wall-clock parts
 * (e.g. from Zepp OS @zos/sensor Time) plus the UTC epoch in ms.
 * Never depends on the JS engine's own local timezone.
 */
export function buildNowContextFromParts({
  utcMs,
  year,
  month,
  day,
  hours,
  minutes,
  seconds,
}: {
  utcMs: number
  year: number
  month: number
  day: number
  hours: number
  minutes: number
  seconds?: number
}): NowContext {
  const localAsUtcMs = Date.UTC(year, month - 1, day, hours, minutes, seconds || 0)
  const tzOffsetMs = Math.round((localAsUtcMs - utcMs) / 60000) * 60000
  const dow = new Date(localAsUtcMs).getUTCDay() // 0=Sun..6=Sat
  return {
    utcMs,
    year,
    month,
    day,
    hours,
    minutes,
    seconds: seconds || 0,
    dow,
    tzOffsetMs,
  }
}

/**
 * Build a nowCtx from a standard JS Date (used in app-side and Node tests).
 */
export function buildNowContextFromDate(date: Date | number | string = new Date()): NowContext {
  const d = date instanceof Date ? date : new Date(date)
  return buildNowContextFromParts({
    utcMs: d.getTime(),
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hours: d.getHours(),
    minutes: d.getMinutes(),
    seconds: d.getSeconds(),
  })
}

/**
 * Convert local wall-clock parts to a UTC epoch timestamp in ms,
 * anchored to nowCtx so watch engines without TZ data compute exact offsets.
 */
export function localPartsToUtcMs(
  nowCtx: NowContext,
  {
    year,
    month,
    day,
    hours,
    minutes,
    seconds = 0,
  }: {
    year: number
    month: number
    day: number
    hours: number
    minutes: number
    seconds?: number
  }
): number {
  const targetAsUtc = Date.UTC(year, month - 1, day, hours, minutes, seconds)
  const nowAsUtc = Date.UTC(
    nowCtx.year,
    nowCtx.month - 1,
    nowCtx.day,
    nowCtx.hours,
    nowCtx.minutes,
    nowCtx.seconds || 0
  )
  return nowCtx.utcMs + (targetAsUtc - nowAsUtc)
}

/**
 * Convert a UTC epoch ms timestamp into local wall-clock parts using tzOffsetMs.
 */
export function utcMsToLocalParts(utcMs: number, tzOffsetMs = 0): LocalDateTimeParts {
  const shifted = new Date(utcMs + tzOffsetMs)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    seconds: shifted.getUTCSeconds(),
    dow: shifted.getUTCDay(),
  }
}

/**
 * Add calendar days to a { year, month, day } date without TZ drift.
 */
export function addLocalDays(
  { year, month, day }: { year: number; month: number; day: number },
  offsetDays: number
): LocalDateParts {
  const d = new Date(Date.UTC(year, month - 1, day + offsetDays))
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    dow: d.getUTCDay(),
  }
}

/**
 * Difference in local calendar days (target - base).
 */
export function localCalendarDayDiff(
  targetParts: { year: number; month: number; day: number },
  baseParts: { year: number; month: number; day: number }
): number {
  const a = Date.UTC(targetParts.year, targetParts.month - 1, targetParts.day)
  const b = Date.UTC(baseParts.year, baseParts.month - 1, baseParts.day)
  return Math.round((a - b) / 86400000)
}

/**
 * Number of days in a 1-indexed month (1..12) for the given year.
 */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function formatDateOnly(utcMs: number, nowCtx: NowContext, lang = 'en'): string {
  const { months, weekdays } = getLocaleArrays(lang)
  const parts = utcMsToLocalParts(utcMs, nowCtx.tzOffsetMs)
  const dayDiff = localCalendarDayDiff(parts, nowCtx)
  const shortDate = `${months[parts.month - 1]} ${parts.day}`

  if (dayDiff === 0) return `${t(lang, 'today')} · ${shortDate}`
  if (dayDiff === 1) return `${t(lang, 'tomorrow')} · ${shortDate}`
  if (dayDiff === -1) return `${t(lang, 'yesterday')} · ${shortDate}`
  if (dayDiff > 1 && dayDiff < 7) return `${weekdays[parts.dow]} · ${shortDate}`
  return `${shortDate}, ${parts.year}`
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function formatClockTime(hours: number, minutes: number, is24Hour = false): string {
  if (is24Hour) {
    return `${pad2(hours)}:${pad2(minutes)}`
  }
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const h12 = hours % 12 === 0 ? 12 : hours % 12
  return `${h12}:${pad2(minutes)} ${suffix}`
}

export function formatRelativeTime(utcMs: number, nowCtx: NowContext): string {
  const diffSec = Math.round((utcMs - nowCtx.utcMs) / 1000)
  const absSec = Math.abs(diffSec)

  if (absSec < 45) return 'now'

  const totalMin = Math.round(absSec / 60)
  const suffix = diffSec < 0 ? ' ago' : ''
  const prefix = diffSec >= 0 ? 'in ' : ''

  if (totalMin < 60) {
    return `${prefix}${Math.max(1, totalMin)}m${suffix}`
  }

  const totalHours = Math.floor(totalMin / 60)
  const remMin = totalMin % 60
  if (totalHours < 24) {
    return remMin > 0
      ? `${prefix}${totalHours}h ${remMin}m${suffix}`
      : `${prefix}${totalHours}h${suffix}`
  }

  const days = Math.round(totalHours / 24)
  return `${prefix}${Math.max(1, days)}d${suffix}`
}

export function formatReminderTime(
  utcMs: number,
  nowCtx: NowContext,
  is24Hour = false,
  lang = 'en'
): string {
  const { months, weekdays } = getLocaleArrays(lang)
  const parts = utcMsToLocalParts(utcMs, nowCtx.tzOffsetMs)
  const clock = formatClockTime(parts.hours, parts.minutes, is24Hour)
  const dayDiff = localCalendarDayDiff(parts, nowCtx)

  let label
  if (dayDiff === 0) {
    label = `${t(lang, 'today')} ${clock}`
  } else if (dayDiff === 1) {
    label = `${t(lang, 'tomShort')} ${clock}`
  } else if (dayDiff === -1) {
    label = `${t(lang, 'yestShort')} ${clock}`
  } else if (dayDiff > 1 && dayDiff < 7) {
    label = `${weekdays[parts.dow]} ${clock}`
  } else {
    label = `${months[parts.month - 1]} ${parts.day} ${clock}`
  }

  if (utcMs < nowCtx.utcMs - 30000) {
    return `${t(lang, 'overdue')} · ${label}`
  }
  return label
}

export function formatNoteDate(
  utcMs: number,
  nowCtx: NowContext,
  is24Hour = false,
  lang = 'en'
): string {
  const { months } = getLocaleArrays(lang)
  const diffMs = nowCtx.utcMs - utcMs
  if (diffMs >= -60000 && diffMs < 60000) {
    return t(lang, 'justNow')
  }
  if (diffMs >= 60000 && diffMs < 3600000) {
    return `${Math.floor(diffMs / 60000)}m ago`
  }

  const parts = utcMsToLocalParts(utcMs, nowCtx.tzOffsetMs)
  const dayDiff = localCalendarDayDiff(parts, nowCtx)
  if (dayDiff === 0) {
    return `${t(lang, 'today')} ${formatClockTime(parts.hours, parts.minutes, is24Hour)}`
  }
  if (dayDiff === -1) {
    return t(lang, 'yesterday')
  }
  return `${months[parts.month - 1]} ${parts.day}`
}

export function formatLastUpdate(
  utcMs: number,
  nowCtx: NowContext,
  is24Hour = false,
  lang = 'en'
): string {
  const { months } = getLocaleArrays(lang)
  const parts = utcMsToLocalParts(utcMs, nowCtx.tzOffsetMs)
  const clock = formatClockTime(parts.hours, parts.minutes, is24Hour)
  const dayDiff = localCalendarDayDiff(parts, nowCtx)

  if (dayDiff === 0) {
    return `${t(lang, 'today')} ${clock}`
  }
  if (dayDiff === -1) {
    return `${t(lang, 'yesterday')} ${clock}`
  }
  return `${months[parts.month - 1]} ${parts.day} ${clock}`
}

export function formatRepeatLabel(
  repeat: RepeatType | string | null | undefined,
  weekDays: number[] = [],
  lang = 'en'
): string {
  if (!repeat || repeat === 'none') return t(lang, 'once')
  if (repeat === 'daily') return t(lang, 'daily')
  if (repeat === 'weekdays') return t(lang, 'weekdays')

  if (repeat === 'weekly') {
    const { weekdays } = getLocaleArrays(lang)
    const days = Array.isArray(weekDays)
      ? Array.from(new Set(weekDays.filter((d) => d >= 0 && d <= 6))).sort((a, b) => a - b)
      : []
    if (days.length === 2 && days[0] === 0 && days[1] === 6) return t(lang, 'weekends')
    if (days.length === 5 && days.join(',') === '1,2,3,4,5') return t(lang, 'weekdays')
    if (days.length === 7) return t(lang, 'daily')
    if (days.length >= 1) {
      return t(lang, 'everyDays', { d: days.map((d) => weekdays[d]).join(', ') })
    }
    return t(lang, 'weekly')
  }

  return t(lang, 'once')
}

/**
 * Compute the next future trigger UTC ms for a repeating reminder,
 * preserving its local (hours, minutes) wall-clock time strictly after nowCtx.utcMs + 10s.
 */
export function computeNextRepeatUtcMs(
  reminder: { triggerAt?: number; repeat?: RepeatType | string; weekDays?: number[] } | null | undefined,
  nowCtx: NowContext
): number {
  const repeat = reminder && reminder.repeat
  if (!repeat || repeat === 'none') {
    return reminder && reminder.triggerAt ? reminder.triggerAt : nowCtx.utcMs + 15 * 60 * 1000
  }

  const baseParts = utcMsToLocalParts(
    reminder.triggerAt || nowCtx.utcMs,
    nowCtx.tzOffsetMs
  )
  const targetH = baseParts.hours
  const targetM = baseParts.minutes
  const minUtcMs = nowCtx.utcMs + 10000

  let allowedDays: number[] | null = null
  if (repeat === 'weekdays') {
    allowedDays = [1, 2, 3, 4, 5]
  } else if (repeat === 'weekly') {
    const rawDays = Array.isArray(reminder.weekDays)
      ? reminder.weekDays.filter((d) => d >= 0 && d <= 6)
      : []
    allowedDays = rawDays.length > 0 ? Array.from(new Set(rawDays)) : [baseParts.dow]
  }

  for (let offset = 0; offset <= 8; offset++) {
    const d = addLocalDays(nowCtx, offset)
    if (allowedDays && !allowedDays.includes(d.dow)) continue
    const candidate = localPartsToUtcMs(nowCtx, {
      year: d.year,
      month: d.month,
      day: d.day,
      hours: targetH,
      minutes: targetM,
      seconds: 0,
    })
    if (candidate > minUtcMs) {
      return candidate
    }
  }

  const fallback = addLocalDays(nowCtx, 1)
  return localPartsToUtcMs(nowCtx, {
    year: fallback.year,
    month: fallback.month,
    day: fallback.day,
    hours: targetH,
    minutes: targetM,
    seconds: 0,
  })
}

const ARROW_REPEAT_DELAYS_MS = [500, 250, 150, 125, 100]

/**
 * Repeat delay (ms) for holding time-picker arrow buttons:
 * 1s -> 500ms, 2s -> 250ms, 3s -> 150ms, 4s -> 125ms, 5s+ -> 100ms.
 */
export function getArrowRepeatDelayMs(elapsedMs: number): number {
  const elapsedSec = Math.max(0, Number(elapsedMs) || 0) / 1000
  const idx = Math.min(
    ARROW_REPEAT_DELAYS_MS.length - 1,
    Math.max(0, Math.floor(elapsedSec) - 1)
  )
  return ARROW_REPEAT_DELAYS_MS[idx]
}

/**
 * Snap a UTC timestamp forward (direction >= 0) or backward (direction < 0)
 * to the next/previous 30-minute boundary (:00 / :30) in the local timezone.
 * Truncates seconds first so e.g. 2:30:15 steps cleanly to 2:00 / 3:00.
 */
export function stepByHalfHour(utcMs: number, direction: number, tzOffsetMs = 0): number {
  const localMin = Math.floor((utcMs + tzOffsetMs) / 60000)
  const snappedMin =
    direction >= 0
      ? (Math.floor(localMin / 30) + 1) * 30
      : (Math.ceil(localMin / 30) - 1) * 30
  return snappedMin * 60000 - tzOffsetMs
}

export function generateId(prefix = 'i'): string {
  const rand = Math.floor(Math.random() * 0x100000)
    .toString(36)
    .slice(-4)
    .padStart(4, '0')
  return `${prefix}_${Date.now().toString(36)}_${rand}`
}

export { WEEKDAY_NAMES, MONTH_NAMES }
