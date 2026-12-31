import type { QuotaCredential } from '@/lib/api/management/quota'

export type WeeklyCalendarDay = {
  dateKey: string
  dayOffset: number
  dateMs: number
  items: QuotaCredential[]
}

export type WeeklyQuotaCalendar = {
  days: WeeklyCalendarDay[]
  unscheduled: QuotaCredential[]
}

const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_DAYS = 7

function toUtcDayStartMs(ms: number): number {
  const date = new Date(ms)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}

function toUtcDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function parseIsoTimestampMs(value: string | null | undefined): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

export function resolveCredentialResetMs(credential: QuotaCredential): number | null {
  const directMs = parseIsoTimestampMs(credential.earliestResetAt)
  if (directMs !== null) return directMs

  let earliest: number | null = null
  for (const win of credential.primaryWindows) {
    const winMs = parseIsoTimestampMs(win.resetAt)
    if (winMs !== null && (earliest === null || winMs < earliest)) {
      earliest = winMs
    }
  }
  return earliest
}

export function buildWeeklyQuotaCalendar(
  items: readonly QuotaCredential[],
  nowMs = Date.now(),
): WeeklyQuotaCalendar {
  const startOfTodayMs = toUtcDayStartMs(nowMs)
  const endOfWeekMs = startOfTodayMs + WEEK_DAYS * DAY_MS

  const days: WeeklyCalendarDay[] = []
  const dayByKey = new Map<string, WeeklyCalendarDay>()
  for (let offset = 0; offset < WEEK_DAYS; offset += 1) {
    const dateMs = startOfTodayMs + offset * DAY_MS
    const dateKey = toUtcDateKey(dateMs)
    const bucket: WeeklyCalendarDay = {
      dateKey,
      dayOffset: offset,
      dateMs,
      items: [],
    }
    days.push(bucket)
    dayByKey.set(dateKey, bucket)
  }

  const unscheduled: QuotaCredential[] = []
  for (const item of items) {
    const resetMs = resolveCredentialResetMs(item)
    if (resetMs === null || resetMs < startOfTodayMs || resetMs >= endOfWeekMs) {
      unscheduled.push(item)
      continue
    }
    const dateKey = toUtcDateKey(resetMs)
    const bucket = dayByKey.get(dateKey)
    if (bucket) {
      bucket.items.push(item)
    } else {
      unscheduled.push(item)
    }
  }

  for (const day of days) {
    day.items.sort((a, b) => {
      const aMs = resolveCredentialResetMs(a) ?? Number.MAX_SAFE_INTEGER
      const bMs = resolveCredentialResetMs(b) ?? Number.MAX_SAFE_INTEGER
      return aMs - bMs
    })
  }

  return { days, unscheduled }
}
