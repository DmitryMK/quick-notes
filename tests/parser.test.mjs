import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSpokenReminder } from '../shared/reminder-parser.js'
import { buildNowContextFromParts, utcMsToLocalParts } from '../shared/time-utils.js'

// Fixed anchor: Friday 2026-12-25 14:15:00 local (UTC-3 => 17:15:00Z)
const FIXED_NOW = buildNowContextFromParts({
  utcMs: Date.UTC(2026, 11, 25, 17, 15, 0),
  year: 2026,
  month: 12,
  day: 25,
  hours: 14,
  minutes: 15,
  seconds: 0,
})

function localOf(utcMs) {
  return utcMsToLocalParts(utcMs, FIXED_NOW.tzOffsetMs)
}

test('relative durations', () => {
  const cases = [
    {
      input: 'Remind me in 15 minutes to check the oven',
      title: 'Check the oven',
      deltaMs: 15 * 60 * 1000,
    },
    {
      input: 'In half an hour stretch',
      title: 'Stretch',
      deltaMs: 30 * 60 * 1000,
    },
    {
      input: 'In a quarter of an hour drink water',
      title: 'Drink water',
      deltaMs: 15 * 60 * 1000,
    },
    {
      input: 'In an hour and a half leave for airport',
      title: 'Leave for airport',
      deltaMs: 90 * 60 * 1000,
    },
    {
      input: 'In 1.5 hours check laundry',
      title: 'Check laundry',
      deltaMs: 90 * 60 * 1000,
    },
    {
      input: 'In two hours and 30 minutes pick up package',
      title: 'Pick up package',
      deltaMs: 150 * 60 * 1000,
    },
    {
      input: 'In 45 seconds flip pancake',
      title: 'Flip pancake',
      deltaMs: 45 * 1000,
    },
    {
      input: 'Buy 2 apples in 10 minutes',
      title: 'Buy 2 apples',
      deltaMs: 10 * 60 * 1000,
    },
    {
      input: 'In twenty minutes call Alex',
      title: 'Call Alex',
      deltaMs: 20 * 60 * 1000,
    },
    {
      input: 'Set a reminder in 1 hour 15 min to turn off lights',
      title: 'Turn off lights',
      deltaMs: 75 * 60 * 1000,
    },
  ]

  for (const tc of cases) {
    const res = parseSpokenReminder(tc.input, FIXED_NOW)
    assert.equal(res.parsedTime, true, `parsedTime for: ${tc.input}`)
    assert.equal(res.title, tc.title, `title for: ${tc.input}`)
    assert.equal(res.triggerAt - FIXED_NOW.utcMs, tc.deltaMs, `deltaMs for: ${tc.input}`)
    assert.equal(res.repeat, 'none', `repeat for: ${tc.input}`)
  }
})

test('explicit clock times and rollover', () => {
  const cases = [
    {
      input: 'Call mom at 5:30 pm',
      title: 'Call mom',
      expected: { year: 2026, month: 12, day: 25, hours: 17, minutes: 30 },
    },
    {
      input: 'Call room 5 at 3pm',
      title: 'Call room 5',
      expected: { year: 2026, month: 12, day: 25, hours: 15, minutes: 0 },
    },
    {
      input: 'Meeting at 14:30',
      title: 'Meeting',
      expected: { year: 2026, month: 12, day: 25, hours: 14, minutes: 30 },
    },
    {
      input: 'Wake up at 6 30 am',
      title: 'Wake up',
      expected: { year: 2026, month: 12, day: 26, hours: 6, minutes: 30 },
    },
    {
      input: 'At noon eat lunch',
      title: 'Eat lunch',
      // 12:00 already passed at 14:15 => tomorrow noon
      expected: { year: 2026, month: 12, day: 26, hours: 12, minutes: 0 },
    },
    {
      input: 'Backup server at midnight',
      title: 'Backup server',
      expected: { year: 2026, month: 12, day: 26, hours: 0, minutes: 0 },
    },
    {
      input: 'Check email at 9:00 a.m.',
      title: 'Check email',
      expected: { year: 2026, month: 12, day: 26, hours: 9, minutes: 0 },
    },
    {
      input: 'Take tea at 4 o\'clock',
      title: 'Take tea',
      expected: { year: 2026, month: 12, day: 25, hours: 16, minutes: 0 },
    },
  ]

  for (const tc of cases) {
    const res = parseSpokenReminder(tc.input, FIXED_NOW)
    assert.equal(res.parsedTime, true, `parsedTime for: ${tc.input}`)
    assert.equal(res.title, tc.title, `title for: ${tc.input}`)
    const lp = localOf(res.triggerAt)
    assert.equal(lp.year, tc.expected.year, `year for: ${tc.input}`)
    assert.equal(lp.month, tc.expected.month, `month for: ${tc.input}`)
    assert.equal(lp.day, tc.expected.day, `day for: ${tc.input}`)
    assert.equal(lp.hours, tc.expected.hours, `hours for: ${tc.input}`)
    assert.equal(lp.minutes, tc.expected.minutes, `minutes for: ${tc.input}`)
  }
})

test('date and day-part phrases', () => {
  const cases = [
    {
      input: 'Tomorrow at 9am take meds',
      title: 'Take meds',
      expected: { year: 2026, month: 12, day: 26, hours: 9, minutes: 0 },
    },
    {
      input: 'Remind me tomorrow to call mom',
      title: 'Call mom',
      expected: { year: 2026, month: 12, day: 26, hours: 9, minutes: 0 },
    },
    {
      input: 'Take out trash tonight',
      title: 'Take out trash',
      expected: { year: 2026, month: 12, day: 25, hours: 20, minutes: 0 },
    },
    {
      input: 'Lock doors tonight at 11',
      title: 'Lock doors',
      expected: { year: 2026, month: 12, day: 25, hours: 23, minutes: 0 },
    },
    {
      input: 'Monday at 10am standup',
      title: 'Standup',
      expected: { year: 2026, month: 12, day: 28, hours: 10, minutes: 0 },
    },
    {
      input: 'Next Friday at 3:15 pm dentist',
      title: 'Dentist',
      expected: { year: 2027, month: 1, day: 1, hours: 15, minutes: 15 },
    },
    {
      input: 'Pay rent on January 5 at 9am',
      title: 'Pay rent',
      expected: { year: 2027, month: 1, day: 5, hours: 9, minutes: 0 },
    },
    {
      input: 'Renew passport 12th of March at 10:30 am',
      title: 'Renew passport',
      expected: { year: 2027, month: 3, day: 12, hours: 10, minutes: 30 },
    },
    {
      input: 'Day after tomorrow at 8am flight',
      title: 'Flight',
      expected: { year: 2026, month: 12, day: 27, hours: 8, minutes: 0 },
    },
    {
      input: 'In 2 days at 9am water plants',
      title: 'Water plants',
      expected: { year: 2026, month: 12, day: 27, hours: 9, minutes: 0 },
    },
    {
      input: 'Tomorrow evening call Sarah',
      title: 'Call Sarah',
      expected: { year: 2026, month: 12, day: 26, hours: 19, minutes: 0 },
    },
  ]

  for (const tc of cases) {
    const res = parseSpokenReminder(tc.input, FIXED_NOW)
    assert.equal(res.parsedTime, true, `parsedTime for: ${tc.input}`)
    assert.equal(res.title, tc.title, `title for: ${tc.input}`)
    const lp = localOf(res.triggerAt)
    assert.equal(lp.year, tc.expected.year, `year for: ${tc.input}`)
    assert.equal(lp.month, tc.expected.month, `month for: ${tc.input}`)
    assert.equal(lp.day, tc.expected.day, `day for: ${tc.input}`)
    assert.equal(lp.hours, tc.expected.hours, `hours for: ${tc.input}`)
    assert.equal(lp.minutes, tc.expected.minutes, `minutes for: ${tc.input}`)
  }
})

test('repeating phrases', () => {
  const daily = parseSpokenReminder('Every day at 8am stretch', FIXED_NOW)
  assert.equal(daily.parsedTime, true)
  assert.equal(daily.title, 'Stretch')
  assert.equal(daily.repeat, 'daily')
  assert.deepEqual(localOf(daily.triggerAt), {
    year: 2026, month: 12, day: 26, hours: 8, minutes: 0, seconds: 0, dow: 6,
  })

  const daily2 = parseSpokenReminder('Daily at 9:30 pm journal', FIXED_NOW)
  assert.equal(daily2.title, 'Journal')
  assert.equal(daily2.repeat, 'daily')
  assert.deepEqual(localOf(daily2.triggerAt), {
    year: 2026, month: 12, day: 25, hours: 21, minutes: 30, seconds: 0, dow: 5,
  })

  const weekdays = parseSpokenReminder('Weekdays at 7:30 am commute', FIXED_NOW)
  assert.equal(weekdays.title, 'Commute')
  assert.equal(weekdays.repeat, 'weekdays')
  assert.deepEqual(weekdays.weekDays, [1, 2, 3, 4, 5])
  // Fri 14:15 -> next weekday 7:30am is Monday Dec 28
  assert.deepEqual(localOf(weekdays.triggerAt), {
    year: 2026, month: 12, day: 28, hours: 7, minutes: 30, seconds: 0, dow: 1,
  })

  const monWed = parseSpokenReminder('Every Monday and Wednesday at 6pm gym', FIXED_NOW)
  assert.equal(monWed.title, 'Gym')
  assert.equal(monWed.repeat, 'weekly')
  assert.deepEqual(monWed.weekDays, [1, 3])
  assert.deepEqual(localOf(monWed.triggerAt), {
    year: 2026, month: 12, day: 28, hours: 18, minutes: 0, seconds: 0, dow: 1,
  })
})

test('fallbacks for missing time and empty title', () => {
  const noTime = parseSpokenReminder('Buy eggs', FIXED_NOW)
  assert.equal(noTime.parsedTime, false)
  assert.equal(noTime.confidence, 'default')
  assert.equal(noTime.title, 'Buy eggs')
  assert.equal(noTime.triggerAt - FIXED_NOW.utcMs, 2 * 60 * 60 * 1000)

  const emptyTitle = parseSpokenReminder('Remind me in 10 minutes', FIXED_NOW)
  assert.equal(emptyTitle.parsedTime, true)
  assert.equal(emptyTitle.title, 'Reminder')
  assert.equal(emptyTitle.triggerAt - FIXED_NOW.utcMs, 10 * 60 * 1000)
})

test('unclear or evening dates stay on today and avoid false weekday matches', () => {
  // Evening anchor: Friday 2026-12-25 20:16 local (UTC-3 => 23:16Z)
  const eveNow = buildNowContextFromParts({
    utcMs: Date.UTC(2026, 11, 25, 23, 16, 0),
    year: 2026,
    month: 12,
    day: 25,
    hours: 20,
    minutes: 16,
    seconds: 0,
  })
  const eveLocal = (ms) => utcMsToLocalParts(ms, eveNow.tzOffsetMs)

  for (const input of ['Call doctor today', 'Take out trash tonight', 'Do laundry this evening']) {
    const res = parseSpokenReminder(input, eveNow)
    const lp = eveLocal(res.triggerAt)
    assert.equal(lp.year, 2026, `year for: ${input}`)
    assert.equal(lp.month, 12, `month for: ${input}`)
    assert.equal(lp.day, 25, `day must stay today for: ${input}`)
  }

  // Words "sat" / "sun" must not trigger Saturday / Sunday
  const satProse = parseSpokenReminder('I sat in traffic', eveNow)
  assert.equal(satProse.parsedTime, false)
  assert.equal(satProse.triggerAt - eveNow.utcMs, 2 * 60 * 60 * 1000)

  const sunProse = parseSpokenReminder('Buy sun screen', eveNow)
  assert.equal(sunProse.parsedTime, false)
  assert.equal(sunProse.triggerAt - eveNow.utcMs, 2 * 60 * 60 * 1000)

  // Invalid date falls back to today +2h
  const badDate = parseSpokenReminder('Meeting on Feb 30', FIXED_NOW)
  assert.equal(badDate.parsedTime, false)
  assert.equal(badDate.triggerAt - FIXED_NOW.utcMs, 2 * 60 * 60 * 1000)

  // Qualified short weekday ("on Sat") STILL matches Saturday
  const qualSat = parseSpokenReminder('Call on Sat at 5pm', FIXED_NOW)
  assert.equal(qualSat.parsedTime, true)
  assert.deepEqual(localOf(qualSat.triggerAt), {
    year: 2026, month: 12, day: 26, hours: 17, minutes: 0, seconds: 0, dow: 6,
  })
})
