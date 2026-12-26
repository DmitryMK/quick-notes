export type RepeatType = 'none' | 'daily' | 'weekdays' | 'weekly'
export type ThemeMode = 'dark' | 'light'
export type LangCode = 'en' | 'es' | 'pt' | 'fr' | 'de' | 'ru' | 'uk' | 'zh' | 'ja' | 'ko'
export type NoteSource = 'watch' | 'phone'

export interface SyncNoteReminder {
  triggerAt: number
  repeat: RepeatType
  weekDays: number[]
  done: boolean
  lastCompletedAt: number
}

export interface NoteReminder extends SyncNoteReminder {
  alarmId: number
  snoozeAlarmId: number
}

export interface Note {
  id: string
  text: string
  createdAt: number
  updatedAt: number
  deleted: boolean
  purged: boolean
  source: NoteSource
  color: string | null
  category: string | null
  reminder: NoteReminder | null
}

export interface SyncNote {
  id: string
  text: string
  createdAt: number
  updatedAt: number
  deleted: boolean
  purged: boolean
  source: NoteSource
  color: string | null
  category: string | null
  reminder: SyncNoteReminder | null
}

export interface AppPrefs {
  snoozeMin: number
  timeFormat: '24h'
  theme: ThemeMode
  language: LangCode
  phoneSync: boolean
  updatedAt: number
}

export interface AppState {
  notes: Note[]
  prefs: AppPrefs
  lastSyncAt: number
}

export interface SyncPayload {
  notes: SyncNote[]
  prefs: AppPrefs
}

export interface NowContext {
  utcMs: number
  year: number
  month: number
  day: number
  hours: number
  minutes: number
  seconds: number
  dow: number
  tzOffsetMs: number
}

export interface LocalDateParts {
  year: number
  month: number
  day: number
  dow: number
}

export interface LocalDateTimeParts {
  year: number
  month: number
  day: number
  hours: number
  minutes: number
  seconds: number
  dow: number
}

export interface ParsedReminder {
  title: string
  triggerAt: number
  repeat: RepeatType
  weekDays: number[]
  parsedTime: boolean
  confidence: 'exact' | 'inferred' | 'default'
  rawText: string
}

export interface ThemeColors {
  bg: number
  surface: number
  surfacePress: number
  cardAlt: number
  wheelHighlight: number
  notePrimary: number
  notePress: number
  noteAccent: number
  remPrimary: number
  remPress: number
  remAccent: number
  success: number
  successPress: number
  danger: number
  dangerPress: number
  text: number
  onPrimary: number
  muted: number
  warn: number
  error: number
  border: number
}
