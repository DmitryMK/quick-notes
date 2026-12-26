import { BaseSideService, settingsLib } from '@zeppos/zml/base-side'
import { parseSpokenReminder } from '../shared/reminder-parser'
import {
  buildNowContextFromDate,
  formatReminderTime,
} from '../shared/time-utils'
import {
  DEFAULT_PREFS,
  MAX_NOTES,
  mergeNotes,
  mergePrefs,
  normalizeNote,
  normalizeNoteReminder,
  normalizePrefs,
} from '../shared/sync-merge'
import type { AppPrefs, Note } from '../shared/types'

interface PhoneState {
  notes: Note[]
  prefs: AppPrefs
}

const KEY_NOTES = 'sync_notes_json'
const KEY_PREFS = 'sync_prefs_json'
const KEY_LAST_SYNC = 'sync_last_at'
const KEY_STATUS = 'sync_status_msg'
const KEY_SET_NOTE_REMINDER = 'phone_set_note_reminder_req'
const KEY_SYNC_TRIGGER = 'phone_sync_trigger'

function getSetting(key: string, fallback = ''): unknown {
  try {
    if (settingsLib && typeof settingsLib.getItem === 'function') {
      const val = settingsLib.getItem(key)
      if (val !== undefined && val !== null && val !== '') {
        return val
      }
    }
    if (
      typeof settings !== 'undefined' &&
      settings.settingsStorage &&
      typeof settings.settingsStorage.getItem === 'function'
    ) {
      const val = settings.settingsStorage.getItem(key)
      if (val !== undefined && val !== null && val !== '') {
        return val
      }
    }
  } catch (err) {
    console.log('settings read error:', err)
  }
  return fallback
}

function setSetting(key: string, value: string): void {
  try {
    if (settingsLib && typeof settingsLib.setItem === 'function') {
      settingsLib.setItem(key, value)
      return
    }
    if (
      typeof settings !== 'undefined' &&
      settings.settingsStorage &&
      typeof settings.settingsStorage.setItem === 'function'
    ) {
      settings.settingsStorage.setItem(key, value)
    }
  } catch (err) {
    console.log('settings write error:', err)
  }
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (!raw) return fallback
  if (typeof raw === 'object') return raw as T
  try {
    return JSON.parse(String(raw)) as T
  } catch (_) {
    return fallback
  }
}

function loadPhoneState(): PhoneState {
  const rawNotes = parseJson<unknown>(getSetting(KEY_NOTES, '[]'), [])
  const rawPrefs = parseJson<unknown>(getSetting(KEY_PREFS, '{}'), DEFAULT_PREFS)
  return {
    notes: Array.isArray(rawNotes)
      ? rawNotes.map(normalizeNote).filter((n): n is Note => n !== null)
      : [],
    prefs: normalizePrefs(rawPrefs),
  }
}

function savePhoneState(state: PhoneState, statusMsg = ''): number {
  const nowMs = Date.now()
  setSetting(KEY_NOTES, JSON.stringify(state.notes || []))
  setSetting(KEY_PREFS, JSON.stringify(normalizePrefs(state.prefs)))
  setSetting(KEY_LAST_SYNC, String(nowMs))
  if (statusMsg) {
    setSetting(KEY_STATUS, statusMsg)
  }
  return nowMs
}

function handleSyncPayload(rawParams: unknown) {
  const watchData = parseJson<{ notes?: unknown; prefs?: unknown }>(rawParams, {})
  const phoneState = loadPhoneState()
  const nowMs = Date.now()

  const mergedNotes = mergeNotes(phoneState.notes, watchData.notes, {
    nowMs,
    maxItems: MAX_NOTES,
  })
  const mergedPrefs = mergePrefs(phoneState.prefs, watchData.prefs)

  const merged = {
    notes: mergedNotes,
    prefs: mergedPrefs,
  }

  const activeNotes = mergedNotes.filter((n) => !n.deleted).length
  const activeRems = mergedNotes.filter(
    (n) => !n.deleted && n.reminder && !n.reminder.done
  ).length
  const syncedAt = savePhoneState(
    merged,
    `Synced ${activeNotes} notes, ${activeRems} with reminders.`
  )

  return {
    ok: true,
    notes: mergedNotes,
    prefs: mergedPrefs,
    syncedAt,
  }
}

function notifyWatch(service: { call?: (data: { method: string; params: Record<string, any> }) => void }): void {
  try {
    if (service && typeof service.call === 'function') {
      service.call({
        method: 'PHONE_UPDATED',
        params: {},
      })
    }
  } catch (_) {}
}

AppSideService(
  BaseSideService({
    onInit() {
      console.log('Quick Notes side service initialized')
    },

    onRequest(req: { method?: string; params?: unknown }, res: (err: unknown, data: unknown) => void) {
      const method = req && req.method
      if (method === 'SYNC_STATE') {
        const result = handleSyncPayload(req && req.params)
        res(null, result)
        return
      }

      res(null, { ok: false, error: `Unknown method: ${method}` })
    },

    onCall(data: { method?: string; params?: unknown }) {
      const method = data && data.method
      if (method === 'SYNC_STATE') {
        handleSyncPayload(data && data.params)
      }
    },

    onSettingsChange({ key, newValue }: { key: string; newValue: unknown }) {
      if (key === KEY_SET_NOTE_REMINDER) {
        const req = parseJson<{ noteId?: string; rawTime?: string } | null>(newValue, null)
        if (!req || !req.noteId) return

        const phoneState = loadPhoneState()
        const target = phoneState.notes.find((n) => n && n.id === req.noteId && !n.deleted)
        setSetting(KEY_SET_NOTE_REMINDER, '')
        if (!target) return

        const rawInput = String(req.rawTime || '').trim()
        const textToParse = !rawInput || rawInput.toLowerCase() === 'auto' ? target.text : rawInput
        const nowCtx = buildNowContextFromDate(new Date())
        const parsed = parseSpokenReminder(textToParse, nowCtx)

        const reminder = normalizeNoteReminder({
          triggerAt: parsed.triggerAt,
          repeat: parsed.repeat,
          weekDays: parsed.weekDays || [],
          done: false,
          lastCompletedAt: 0,
        })
        target.reminder = reminder
        target.updatedAt = nowCtx.utcMs

        const lang = (phoneState.prefs && phoneState.prefs.language) || 'en'
        const formatted = formatReminderTime(
          reminder ? reminder.triggerAt : parsed.triggerAt,
          nowCtx,
          true,
          lang
        )
        savePhoneState(
          phoneState,
          `Reminder set for "${target.text.slice(0, 28)}": ${formatted}. Syncs when watch opens.`
        )
        notifyWatch(this)
        return
      }

      if (key === KEY_SYNC_TRIGGER) {
        notifyWatch(this)
        setSetting(KEY_STATUS, 'Sync signal sent. Open Quick Notes on your watch if offline.')
      }
    },

    onRun() {},
    onDestroy() {},
  })
)
