import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TOMBSTONE_TTL_MS,
  hasSameReminderSchedule,
  mergeNotes,
  mergePrefs,
  normalizeNote,
  serializeForSync,
} from '../shared/sync-merge.js'
import {
  buildNowContextFromParts,
  computeNextRepeatUtcMs,
  daysInMonth,
  formatDateOnly,
  formatLastUpdate,
  formatReminderTime,
  getArrowRepeatDelayMs,
  localPartsToUtcMs,
  stepByHalfHour,
  utcMsToLocalParts,
} from '../shared/time-utils.js'
import { t } from '../shared/i18n.js'

test('last-write-wins merge across watch and phone for unified notes', () => {
  const nowMs = 1_700_000_000_000
  const local = [
    { id: 'n1', text: 'Old watch text', updatedAt: nowMs - 5000, createdAt: nowMs - 10000, deleted: false },
    { id: 'n2', text: 'Newer watch text', updatedAt: nowMs - 1000, createdAt: nowMs - 10000, deleted: false },
  ]
  const remote = [
    { id: 'n1', text: 'Newer phone text', updatedAt: nowMs - 2000, createdAt: nowMs - 10000, deleted: false },
    { id: 'n2', text: 'Stale phone text', updatedAt: nowMs - 4000, createdAt: nowMs - 10000, deleted: false },
    { id: 'n3', text: 'Added on phone', updatedAt: nowMs - 500, createdAt: nowMs - 500, deleted: false, source: 'phone' },
  ]

  const merged = mergeNotes(local, remote, { nowMs, maxItems: 80 })
  const byId = new Map(merged.map((x) => [x.id, x]))

  assert.equal(byId.size, 3)
  assert.equal(byId.get('n1').text, 'Newer phone text')
  assert.equal(byId.get('n2').text, 'Newer watch text')
  assert.equal(byId.get('n3').text, 'Added on phone')
})

test('tombstone beats stale active note and newer edit beats older tombstone', () => {
  const nowMs = 1_700_000_000_000
  const local = [
    {
      id: 'a',
      text: 'Still active locally',
      updatedAt: nowMs - 5000,
      deleted: false,
      reminder: { triggerAt: nowMs + 60000, repeat: 'none', weekDays: [], done: false, alarmId: 12 },
    },
    { id: 'b', text: 'Deleted earlier', updatedAt: nowMs - 5000, deleted: true },
  ]
  const remote = [
    { id: 'a', text: 'Deleted on phone', updatedAt: nowMs - 1000, deleted: true },
    { id: 'b', text: 'Re-edited on phone', updatedAt: nowMs - 1000, deleted: false },
  ]

  const merged = mergeNotes(local, remote, { nowMs, maxItems: 80, preserveWatchAlarmFields: true })
  const byId = new Map(merged.map((x) => [x.id, x]))

  assert.equal(byId.get('a').deleted, true)
  assert.equal(byId.get('a').reminder, null)
  assert.equal(byId.get('b').deleted, false)
  assert.equal(byId.get('b').text, 'Re-edited on phone')
})

test('preserveWatchAlarmFields keeps alarmId on unchanged schedule and resets when schedule changed', () => {
  const nowMs = 1_700_000_000_000
  const t1 = nowMs + 3600000
  const t2 = nowMs + 7200000

  const local = [
    {
      id: 'n_same',
      text: 'Original text',
      updatedAt: nowMs - 5000,
      deleted: false,
      reminder: { triggerAt: t1, repeat: 'daily', weekDays: [], done: false, alarmId: 42, snoozeAlarmId: 77 },
    },
    {
      id: 'n_changed',
      text: 'Rescheduled note',
      updatedAt: nowMs - 5000,
      deleted: false,
      reminder: { triggerAt: t1, repeat: 'none', weekDays: [], done: false, alarmId: 91, snoozeAlarmId: 92 },
    },
  ]

  const remote = [
    {
      id: 'n_same',
      text: 'Edited text on phone',
      updatedAt: nowMs - 1000,
      deleted: false,
      reminder: { triggerAt: t1, repeat: 'daily', weekDays: [], done: false },
    },
    {
      id: 'n_changed',
      text: 'Rescheduled note',
      updatedAt: nowMs - 1000,
      deleted: false,
      reminder: { triggerAt: t2, repeat: 'none', weekDays: [], done: false },
    },
  ]

  assert.equal(hasSameReminderSchedule(local[0].reminder, remote[0].reminder), true)
  assert.equal(hasSameReminderSchedule(local[1].reminder, remote[1].reminder), false)

  const merged = mergeNotes(local, remote, {
    nowMs,
    maxItems: 80,
    preserveWatchAlarmFields: true,
  })
  const byId = new Map(merged.map((x) => [x.id, x]))

  // Text updated, schedule unchanged => alarm IDs preserved
  assert.equal(byId.get('n_same').text, 'Edited text on phone')
  assert.equal(byId.get('n_same').reminder.alarmId, 42)
  assert.equal(byId.get('n_same').reminder.snoozeAlarmId, 77)

  // Schedule changed => alarm IDs reset to 0 so reconcileAlarms reschedules
  assert.equal(byId.get('n_changed').reminder.triggerAt, t2)
  assert.equal(byId.get('n_changed').reminder.alarmId, 0)
  assert.equal(byId.get('n_changed').reminder.snoozeAlarmId, 0)
})

test('serializeForSync strips watch-only alarmId and snoozeAlarmId', () => {
  const nowMs = 1_700_000_000_000
  const note = normalizeNote({
    id: 'n_sync',
    text: 'Buy milk',
    updatedAt: nowMs,
    reminder: {
      triggerAt: nowMs + 7200000,
      repeat: 'none',
      weekDays: [],
      done: false,
      alarmId: 123,
      snoozeAlarmId: 456,
    },
  })

  const payload = serializeForSync({ notes: [note], prefs: { snoozeMin: 10, timeFormat: '24h', updatedAt: nowMs } })
  assert.equal(payload.notes.length, 1)
  assert.equal('reminders' in payload, false)
  assert.equal('alarmId' in payload.notes[0].reminder, false)
  assert.equal('snoozeAlarmId' in payload.notes[0].reminder, false)
  assert.equal(payload.notes[0].reminder.triggerAt, nowMs + 7200000)
})

test('tombstone TTL pruning and collection cap favor active notes', () => {
  const nowMs = 1_700_000_000_000
  const items = [
    { id: 'old_tomb', text: 'Expired', updatedAt: nowMs - TOMBSTONE_TTL_MS - 1000, deleted: true },
    { id: 'fresh_tomb', text: 'Recent', updatedAt: nowMs - 1000, deleted: true },
    { id: 'act1', text: 'Active 1', updatedAt: nowMs - 2000, deleted: false },
    { id: 'act2', text: 'Active 2', updatedAt: nowMs - 3000, deleted: false },
  ]

  const pruned = mergeNotes(items, [], { nowMs, maxItems: 10 })
  const ids = pruned.map((x) => x.id)
  assert.ok(!ids.includes('old_tomb'))
  assert.ok(ids.includes('fresh_tomb'))

  const capped = mergeNotes(items, [], { nowMs, maxItems: 2 })
  assert.deepEqual(
    capped.map((x) => x.id).sort(),
    ['act1', 'act2']
  )
})

test('mergePrefs chooses newer updatedAt, always enforces 24h, and validates snooze, theme, language, and phoneSync', () => {
  const local = { snoozeMin: 10, timeFormat: '12h', theme: 'light', language: 'es', phoneSync: false, updatedAt: 200 }
  const remoteOld = { snoozeMin: 30, timeFormat: 'auto', theme: 'dark', language: 'fr', phoneSync: true, updatedAt: 100 }
  const remoteNew = { snoozeMin: 99, timeFormat: 'bad', theme: 'neon', language: 'zz', phoneSync: 'invalid', updatedAt: 300 }

  assert.deepEqual(mergePrefs(local, remoteOld), {
    snoozeMin: 10,
    timeFormat: '24h',
    theme: 'light',
    language: 'es',
    phoneSync: false,
    updatedAt: 200,
  })
  assert.deepEqual(mergePrefs(local, remoteNew), {
    snoozeMin: 5,
    timeFormat: '24h',
    theme: 'dark',
    language: 'en',
    phoneSync: true,
    updatedAt: 300,
  })
})

test('getArrowRepeatDelayMs accelerates from 0.5s down to 0.1s cap', () => {
  assert.equal(getArrowRepeatDelayMs(0), 500)
  assert.equal(getArrowRepeatDelayMs(1000), 500)
  assert.equal(getArrowRepeatDelayMs(1999), 500)
  assert.equal(getArrowRepeatDelayMs(2000), 250)
  assert.equal(getArrowRepeatDelayMs(3000), 150)
  assert.equal(getArrowRepeatDelayMs(4000), 125)
  assert.equal(getArrowRepeatDelayMs(5000), 100)
  assert.equal(getArrowRepeatDelayMs(8000), 100)
})

test('stepByHalfHour snaps +30/-30 min to 30-minute boundaries', () => {
  const tzOffsetMs = -3 * 3600000 // UTC-3
  const at = (y, m, d, hh, mm, ss = 0) => Date.UTC(y, m - 1, d, hh, mm, ss) - tzOffsetMs
  const hm = (utcMs) => {
    const p = utcMsToLocalParts(utcMs, tzOffsetMs)
    return `${p.hours}:${String(p.minutes).padStart(2, '0')}`
  }

  assert.equal(hm(stepByHalfHour(at(2026, 12, 26, 2, 33), 30, tzOffsetMs)), '3:00')
  assert.equal(hm(stepByHalfHour(at(2026, 12, 26, 2, 10), 30, tzOffsetMs)), '2:30')
  assert.equal(hm(stepByHalfHour(at(2026, 12, 26, 2, 30), 30, tzOffsetMs)), '3:00')
  assert.equal(hm(stepByHalfHour(at(2026, 12, 26, 2, 33), -30, tzOffsetMs)), '2:30')
  assert.equal(hm(stepByHalfHour(at(2026, 12, 26, 2, 30), -30, tzOffsetMs)), '2:00')
  assert.equal(hm(stepByHalfHour(at(2026, 12, 26, 2, 0), -30, tzOffsetMs)), '1:30')
  assert.equal(hm(stepByHalfHour(at(2026, 12, 26, 2, 30, 15), -30, tzOffsetMs)), '2:00')
  const rollover = utcMsToLocalParts(stepByHalfHour(at(2026, 12, 26, 23, 45), 30, tzOffsetMs), tzOffsetMs)
  assert.equal(rollover.day, 27)
  assert.equal(rollover.hours, 0)
  assert.equal(rollover.minutes, 0)
})

test('i18n translations and localized date/reminder formatting', () => {
  assert.equal(t('en', 'snoozeMin', { n: 5 }), 'Snooze 5m')
  assert.equal(t('es', 'themeLight'), 'Claro')
  assert.equal(t('pt', 'saveReminder'), 'Salvar Lembrete')
  assert.equal(t('ru', 'settingsTitle'), 'Настройки')
  assert.equal(t('zh', 'settingsTitle'), '设置')
  assert.equal(t('ja', 'recycleBin'), 'ゴミ箱')
  assert.equal(t('ko', 'aboutTitle'), '정보')
  assert.equal(t('unknown', 'settingsTitle'), 'Settings')

  const nowCtx = buildNowContextFromParts({
    utcMs: Date.UTC(2026, 11, 25, 17, 15, 0),
    year: 2026,
    month: 12,
    day: 25,
    hours: 14,
    minutes: 15,
    seconds: 0,
  })

  assert.equal(formatDateOnly(nowCtx.utcMs, nowCtx, 'es'), 'Hoy · Dic 25')
  assert.equal(formatDateOnly(nowCtx.utcMs + 86400000, nowCtx, 'pt'), 'Amanhã · Dez 26')
  assert.equal(formatReminderTime(nowCtx.utcMs + 3600000, nowCtx, true, 'ru'), 'Сегодня 15:15')
  assert.equal(formatDateOnly(nowCtx.utcMs, nowCtx, 'zh'), '今天 · 12月 25')
  assert.equal(formatDateOnly(nowCtx.utcMs + 86400000, nowCtx, 'ja'), '明日 · 12月 26')
  assert.equal(formatReminderTime(nowCtx.utcMs + 3600000, nowCtx, true, 'ko'), '오늘 15:15')
})

test('computeNextRepeatUtcMs handles daily, weekdays Fri->Mon, and weekly [1,3]', () => {
  const friNow = buildNowContextFromParts({
    utcMs: Date.UTC(2026, 11, 25, 11, 0, 0),
    year: 2026,
    month: 12,
    day: 25,
    hours: 8,
    minutes: 0,
    seconds: 0,
  })

  const dailyNext = computeNextRepeatUtcMs({ triggerAt: friNow.utcMs, repeat: 'daily', weekDays: [] }, friNow)
  assert.deepEqual(utcMsToLocalParts(dailyNext, friNow.tzOffsetMs), {
    year: 2026, month: 12, day: 26, hours: 8, minutes: 0, seconds: 0, dow: 6,
  })

  const weekdaysNext = computeNextRepeatUtcMs(
    { triggerAt: friNow.utcMs, repeat: 'weekdays', weekDays: [1, 2, 3, 4, 5] },
    friNow
  )
  assert.deepEqual(utcMsToLocalParts(weekdaysNext, friNow.tzOffsetMs), {
    year: 2026, month: 12, day: 28, hours: 8, minutes: 0, seconds: 0, dow: 1,
  })

  const monNow = buildNowContextFromParts({
    utcMs: Date.UTC(2026, 11, 28, 11, 0, 0),
    year: 2026,
    month: 12,
    day: 28,
    hours: 8,
    minutes: 0,
    seconds: 0,
  })
  const weeklyNext = computeNextRepeatUtcMs(
    { triggerAt: monNow.utcMs, repeat: 'weekly', weekDays: [1, 3] },
    monNow
  )
  assert.deepEqual(utcMsToLocalParts(weeklyNext, monNow.tzOffsetMs), {
    year: 2026, month: 12, day: 30, hours: 8, minutes: 0, seconds: 0, dow: 3,
  })
})

test('localPartsToUtcMs and utcMsToLocalParts round-trip in UTC-3 and UTC+5:30', () => {
  const utcMinus3 = buildNowContextFromParts({
    utcMs: Date.UTC(2026, 11, 25, 17, 15, 0),
    year: 2026,
    month: 12,
    day: 25,
    hours: 14,
    minutes: 15,
    seconds: 0,
  })
  const targetA = { year: 2026, month: 12, day: 31, hours: 23, minutes: 45, seconds: 0 }
  const roundA = utcMsToLocalParts(localPartsToUtcMs(utcMinus3, targetA), utcMinus3.tzOffsetMs)
  assert.equal(roundA.year, 2026)
  assert.equal(roundA.month, 12)
  assert.equal(roundA.day, 31)
  assert.equal(roundA.hours, 23)
  assert.equal(roundA.minutes, 45)

  const utcPlus530 = buildNowContextFromParts({
    utcMs: Date.UTC(2026, 11, 25, 12, 0, 0),
    year: 2026,
    month: 12,
    day: 25,
    hours: 17,
    minutes: 30,
    seconds: 0,
  })
  const targetB = { year: 2027, month: 1, day: 1, hours: 0, minutes: 15, seconds: 0 }
  const roundB = utcMsToLocalParts(localPartsToUtcMs(utcPlus530, targetB), utcPlus530.tzOffsetMs)
  assert.equal(roundB.year, 2027)
  assert.equal(roundB.month, 1)
  assert.equal(roundB.day, 1)
  assert.equal(roundB.hours, 0)
  assert.equal(roundB.minutes, 15)
})

test('daysInMonth and formatDateOnly handle leap years and relative labels', () => {
  assert.equal(daysInMonth(2024, 2), 29)
  assert.equal(daysInMonth(2025, 2), 28)
  assert.equal(daysInMonth(2026, 2), 28)
  assert.equal(daysInMonth(2026, 4), 30)
  assert.equal(daysInMonth(2026, 12), 31)

  const nowCtx = buildNowContextFromParts({
    utcMs: Date.UTC(2026, 11, 25, 17, 15, 0),
    year: 2026,
    month: 12,
    day: 25,
    hours: 14,
    minutes: 15,
    seconds: 0,
  })

  assert.equal(formatDateOnly(nowCtx.utcMs, nowCtx), 'Today · Dec 25')
  assert.equal(formatDateOnly(nowCtx.utcMs + 86400000, nowCtx), 'Tomorrow · Dec 26')
  assert.equal(formatDateOnly(nowCtx.utcMs + 3 * 86400000, nowCtx), 'Mon · Dec 28')
  const jan5 = localPartsToUtcMs(nowCtx, { year: 2027, month: 1, day: 5, hours: 9, minutes: 0 })
  assert.equal(formatDateOnly(jan5, nowCtx), 'Jan 5, 2027')
})

test('optional note color and category default to null and round-trip through sync', () => {
  const nowMs = 1_700_000_000_000
  const plain = normalizeNote({ id: 'n_plain', text: 'Plain note', updatedAt: nowMs })
  assert.equal(plain.color, null)
  assert.equal(plain.category, null)

  const tagged = normalizeNote({
    id: 'n_tag',
    text: 'Work item',
    updatedAt: nowMs,
    color: '  #0d9488  ',
    category: '  work  ',
  })
  assert.equal(tagged.color, '#0d9488')
  assert.equal(tagged.category, 'work')

  const serialized = serializeForSync({ notes: [plain, tagged], prefs: {} })
  assert.equal(serialized.notes[0].color, null)
  assert.equal(serialized.notes[0].category, null)
  assert.equal(serialized.notes[1].color, '#0d9488')
  assert.equal(serialized.notes[1].category, 'work')

  const merged = mergeNotes([], serialized.notes, { nowMs, maxItems: 80 })
  const byId = new Map(merged.map((n) => [n.id, n]))
  assert.equal(byId.get('n_tag').color, '#0d9488')
  assert.equal(byId.get('n_tag').category, 'work')
  assert.equal(byId.get('n_plain').color, null)
  assert.equal(byId.get('n_plain').category, null)
})

test('formatLastUpdate always includes clock time for today, yesterday, and older dates', () => {
  const nowCtx = buildNowContextFromParts({
    utcMs: Date.UTC(2026, 11, 25, 17, 15, 0),
    year: 2026,
    month: 12,
    day: 25,
    hours: 14,
    minutes: 15,
    seconds: 0,
  })

  assert.equal(formatLastUpdate(nowCtx.utcMs, nowCtx, false, 'en'), 'Today 2:15 PM')
  assert.equal(formatLastUpdate(nowCtx.utcMs, nowCtx, true, 'en'), 'Today 14:15')
  assert.equal(formatLastUpdate(nowCtx.utcMs - 86400000, nowCtx, false, 'en'), 'Yesterday 2:15 PM')
  assert.equal(formatLastUpdate(nowCtx.utcMs - 3 * 86400000, nowCtx, true, 'en'), 'Dec 22 14:15')
})

test('recycle bin: binned note keeps text, restore updates updatedAt, purge clears text and beats stale copies', () => {
  const nowMs = 1_700_000_000_000
  const binned = normalizeNote({
    id: 'n_bin',
    text: 'Keep me in bin',
    createdAt: nowMs - 10000,
    updatedAt: nowMs - 5000,
    deleted: true,
    purged: false,
  })
  assert.equal(binned.deleted, true)
  assert.equal(binned.purged, false)
  assert.equal(binned.text, 'Keep me in bin')

  const restored = normalizeNote({
    ...binned,
    deleted: false,
    updatedAt: nowMs - 2000,
  })
  assert.equal(restored.deleted, false)
  assert.equal(restored.purged, false)
  assert.equal(restored.text, 'Keep me in bin')

  const mergedRestore = mergeNotes([binned], [restored], { nowMs, maxItems: 80 })
  assert.equal(mergedRestore.length, 1)
  assert.equal(mergedRestore[0].deleted, false)
  assert.equal(mergedRestore[0].updatedAt, nowMs - 2000)

  const purged = normalizeNote({
    ...binned,
    deleted: true,
    purged: true,
    updatedAt: nowMs - 1000,
  })
  assert.equal(purged.purged, true)
  assert.equal(purged.text, '')
  assert.equal(purged.reminder, null)

  const serialized = serializeForSync({ notes: [purged], prefs: {} })
  assert.equal(serialized.notes[0].purged, true)
  assert.equal(serialized.notes[0].text, '')

  const mergedPurge = mergeNotes([restored], [purged], { nowMs, maxItems: 80 })
  assert.equal(mergedPurge.length, 1)
  assert.equal(mergedPurge[0].deleted, true)
  assert.equal(mergedPurge[0].purged, true)
  assert.equal(mergedPurge[0].text, '')
})
