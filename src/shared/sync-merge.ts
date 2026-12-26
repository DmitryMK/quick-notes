import { normalizeLang } from './i18n.js'
import type {
  AppPrefs,
  Note,
  NoteReminder,
  RepeatType,
  SyncNote,
  SyncPayload,
  ThemeMode,
} from './types.js'

export const MAX_NOTES = 80
export const TOMBSTONE_TTL_MS = 30 * 24 * 3600 * 1000

export const DEFAULT_PREFS: AppPrefs = {
  snoozeMin: 5,
  timeFormat: '24h',
  theme: 'dark',
  language: 'en',
  phoneSync: true,
  updatedAt: 0,
}

const VALID_SNOOZE: number[] = [5, 10, 15, 30]
const VALID_THEMES: ThemeMode[] = ['dark', 'light']
const VALID_REPEATS: RepeatType[] = ['none', 'daily', 'weekdays', 'weekly']

export interface MergeNotesOptions {
  nowMs?: number
  maxItems?: number
  preserveWatchAlarmFields?: boolean
}

export function normalizeNoteReminder(rem: unknown): NoteReminder | null {
  if (!rem || typeof rem !== 'object') return null
  const src = rem as Record<string, unknown>
  const triggerAt =
    typeof src.triggerAt === 'number' && Number.isFinite(src.triggerAt)
      ? src.triggerAt
      : Date.now() + 2 * 60 * 60 * 1000
  const repeat: RepeatType = VALID_REPEATS.includes(src.repeat as RepeatType)
    ? (src.repeat as RepeatType)
    : 'none'
  const weekDays = Array.isArray(src.weekDays)
    ? Array.from(
        new Set(
          src.weekDays
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        )
      ).sort((a, b) => a - b)
    : []

  return {
    triggerAt,
    repeat,
    weekDays,
    done: Boolean(src.done),
    lastCompletedAt:
      typeof src.lastCompletedAt === 'number' && Number.isFinite(src.lastCompletedAt)
        ? src.lastCompletedAt
        : 0,
    alarmId: typeof src.alarmId === 'number' && src.alarmId > 0 ? src.alarmId : 0,
    snoozeAlarmId:
      typeof src.snoozeAlarmId === 'number' && src.snoozeAlarmId > 0
        ? src.snoozeAlarmId
        : 0,
  }
}

export function hasSameReminderSchedule(
  a: Partial<NoteReminder> | null | undefined,
  b: Partial<NoteReminder> | null | undefined
): boolean {
  if (!a || !b) return false
  const daysA = Array.isArray(a.weekDays) ? [...a.weekDays].sort((x, y) => x - y).join(',') : ''
  const daysB = Array.isArray(b.weekDays) ? [...b.weekDays].sort((x, y) => x - y).join(',') : ''
  return (
    a.triggerAt === b.triggerAt &&
    (a.repeat || 'none') === (b.repeat || 'none') &&
    daysA === daysB &&
    Boolean(a.done) === Boolean(b.done)
  )
}

export function normalizeNote(item: unknown): Note | null {
  if (!item || typeof item !== 'object') return null
  const src = item as Record<string, unknown>
  if (!src.id) return null
  const now = Date.now()
  const createdAt =
    typeof src.createdAt === 'number' && Number.isFinite(src.createdAt)
      ? src.createdAt
      : now
  const updatedAt =
    typeof src.updatedAt === 'number' && Number.isFinite(src.updatedAt)
      ? src.updatedAt
      : createdAt
  const deleted = Boolean(src.deleted)
  const purged = deleted && Boolean(src.purged)
  const rawColor = typeof src.color === 'string' ? src.color.trim().slice(0, 32) : ''
  const rawCategory = typeof src.category === 'string' ? src.category.trim().slice(0, 64) : ''

  return {
    id: String(src.id),
    text: purged ? '' : String(src.text || '').trim().slice(0, 1000),
    createdAt,
    updatedAt,
    deleted,
    purged,
    source: src.source === 'phone' ? 'phone' : 'watch',
    color: rawColor || null,
    category: rawCategory || null,
    reminder: deleted ? null : normalizeNoteReminder(src.reminder),
  }
}

export function normalizePrefs(prefs: unknown): AppPrefs {
  const src = prefs && typeof prefs === 'object' ? (prefs as Record<string, unknown>) : {}
  const snoozeMin = VALID_SNOOZE.includes(Number(src.snoozeMin))
    ? Number(src.snoozeMin)
    : DEFAULT_PREFS.snoozeMin
  const timeFormat = '24h' as const
  const theme: ThemeMode = VALID_THEMES.includes(src.theme as ThemeMode)
    ? (src.theme as ThemeMode)
    : DEFAULT_PREFS.theme
  const language = normalizeLang(src.language)
  const phoneSync =
    typeof src.phoneSync === 'boolean' ? src.phoneSync : DEFAULT_PREFS.phoneSync
  const updatedAt =
    typeof src.updatedAt === 'number' && Number.isFinite(src.updatedAt)
      ? src.updatedAt
      : 0
  return { snoozeMin, timeFormat, theme, language, phoneSync, updatedAt }
}

/**
 * Strip watch-only alarm IDs before sending notes to phone storage.
 */
export function serializeForSync(
  state: { notes?: Array<Note | null | undefined>; prefs?: unknown } | null | undefined
): SyncPayload {
  const sourceNotes = state && Array.isArray(state.notes) ? state.notes : []
  const notes: SyncNote[] = sourceNotes
    .map((n): SyncNote | null => {
          if (!n) return null
          return {
            id: n.id,
            text: n.deleted && n.purged ? '' : n.text,
            createdAt: n.createdAt,
            updatedAt: n.updatedAt,
            deleted: Boolean(n.deleted),
            purged: Boolean(n.deleted && n.purged),
            source: n.source === 'phone' ? 'phone' : 'watch',
            color:
              typeof n.color === 'string' && n.color.trim()
                ? n.color.trim().slice(0, 32)
                : null,
            category:
              typeof n.category === 'string' && n.category.trim()
                ? n.category.trim().slice(0, 64)
                : null,
            reminder:
              !n.deleted && n.reminder
                ? {
                    triggerAt: n.reminder.triggerAt,
                    repeat: n.reminder.repeat || 'none',
                    weekDays: Array.isArray(n.reminder.weekDays) ? n.reminder.weekDays : [],
                    done: Boolean(n.reminder.done),
                    lastCompletedAt: n.reminder.lastCompletedAt || 0,
                  }
                : null,
          }
        })
        .filter((n): n is SyncNote => n !== null)

  return {
    notes,
    prefs: normalizePrefs(state && state.prefs),
  }
}

/**
 * Last-write-wins merge for unified Note objects (each may carry an optional reminder).
 * - Tie-break deterministically prefers remote when updatedAt is equal.
 * - When preserveWatchAlarmFields is true and remote wins:
 *   - If both local.reminder and remote.reminder exist with the SAME schedule,
 *     local alarmId & snoozeAlarmId are carried over.
 *   - Otherwise alarmId & snoozeAlarmId are reset to 0 so reconcileAlarms cancels
 *     the stale orphan alarm and registers a fresh one.
 */
export function mergeNotes(
  localNotes: unknown,
  remoteNotes: unknown,
  options: MergeNotesOptions = {}
): Note[] {
  const {
    nowMs = Date.now(),
    maxItems = MAX_NOTES,
    preserveWatchAlarmFields = false,
  } = options

  const byId = new Map<string, Note>()

  for (const raw of Array.isArray(localNotes) ? localNotes : []) {
    const item = normalizeNote(raw)
    if (!item) continue
    byId.set(item.id, item)
  }

  for (const raw of Array.isArray(remoteNotes) ? remoteNotes : []) {
    const remote = normalizeNote(raw)
    if (!remote) continue
    const local = byId.get(remote.id)

    if (!local) {
      if (preserveWatchAlarmFields && remote.reminder) {
        remote.reminder = { ...remote.reminder, alarmId: 0, snoozeAlarmId: 0 }
      }
      byId.set(remote.id, remote)
      continue
    }

    const remoteWins = (remote.updatedAt || 0) >= (local.updatedAt || 0)
    if (!remoteWins) continue

    if (preserveWatchAlarmFields && remote.reminder) {
      if (local.reminder && hasSameReminderSchedule(local.reminder, remote.reminder)) {
        remote.reminder = {
          ...remote.reminder,
          alarmId: local.reminder.alarmId || 0,
          snoozeAlarmId: local.reminder.snoozeAlarmId || 0,
        }
      } else {
        remote.reminder = {
          ...remote.reminder,
          alarmId: 0,
          snoozeAlarmId: 0,
        }
      }
    }

    byId.set(remote.id, remote)
  }

  const cutoff = nowMs - TOMBSTONE_TTL_MS
  const active: Note[] = []
  const binned: Note[] = []
  const purged: Note[] = []

  for (const item of byId.values()) {
    if (!item.deleted) {
      active.push(item)
    } else if ((item.updatedAt || 0) >= cutoff) {
      if (item.purged) {
        purged.push(item)
      } else {
        binned.push(item)
      }
    }
  }

  active.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
  binned.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
  purged.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))

  const keptActive = active.slice(0, maxItems)
  const keptBinned = binned.slice(0, Math.max(0, maxItems - keptActive.length))
  const keptPurged = purged.slice(0, Math.max(0, maxItems - keptActive.length - keptBinned.length))

  return [...keptActive, ...keptBinned, ...keptPurged]
}

export function mergePrefs(localPrefs: unknown, remotePrefs: unknown): AppPrefs {
  const local = normalizePrefs(localPrefs)
  const remote = normalizePrefs(remotePrefs)
  return remote.updatedAt >= local.updatedAt ? remote : local
}
