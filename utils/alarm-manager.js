import { set as setAlarm, cancel as cancelAlarm, getAllAlarms, REPEAT_ONCE, REPEAT_DAY, REPEAT_WEEK, WEEK_MON, WEEK_TUE, WEEK_WED, WEEK_THU, WEEK_FRI, WEEK_SAT, WEEK_SUN, } from '@zos/alarm';
import { computeNextRepeatUtcMs, utcMsToLocalParts } from '../shared/time-utils';
// IMPORTANT: Zepp OS @zos/alarm url must NOT include the .js extension
export const ALERT_PAGE_URL = 'page/alert';
const JS_DAY_TO_ZOS = [
    WEEK_SUN, // 0
    WEEK_MON, // 1
    WEEK_TUE, // 2
    WEEK_WED, // 3
    WEEK_THU, // 4
    WEEK_FRI, // 5
    WEEK_SAT, // 6
];
export function mapJsDaysToZosMask(days) {
    let mask = 0;
    for (const d of Array.isArray(days) ? days : []) {
        if (d >= 0 && d <= 6 && typeof JS_DAY_TO_ZOS[d] === 'number') {
            mask |= JS_DAY_TO_ZOS[d];
        }
    }
    return mask;
}
export function safeCancel(alarmId) {
    if (!alarmId || alarmId <= 0)
        return;
    try {
        cancelAlarm(alarmId);
    }
    catch (_) { }
}
export function cancelNoteAlarms(note) {
    if (!note || !note.reminder)
        return;
    safeCancel(note.reminder.alarmId);
    safeCancel(note.reminder.snoozeAlarmId);
    note.reminder.alarmId = 0;
    note.reminder.snoozeAlarmId = 0;
}
/**
 * Schedule (or reschedule) the primary @zos/alarm for a note's reminder.
 * Time passed to @zos/alarm is ALWAYS UTC seconds.
 */
export function scheduleNoteAlarm(note, nowCtx) {
    if (!note || !note.reminder)
        return 0;
    const rem = note.reminder;
    safeCancel(rem.alarmId);
    rem.alarmId = 0;
    if (note.deleted || rem.done) {
        safeCancel(rem.snoozeAlarmId);
        rem.snoozeAlarmId = 0;
        return 0;
    }
    // Do not schedule a system alarm for a one-shot reminder intentionally saved in the past
    if ((!rem.repeat || rem.repeat === 'none') && rem.triggerAt <= nowCtx.utcMs) {
        safeCancel(rem.snoozeAlarmId);
        rem.snoozeAlarmId = 0;
        return 0;
    }
    const fireUtcMs = Math.max(rem.triggerAt, nowCtx.utcMs + 5000);
    const option = {
        url: ALERT_PAGE_URL,
        param: note.id,
        time: Math.floor(fireUtcMs / 1000),
        store: true,
        repeat_type: REPEAT_ONCE,
    };
    if (rem.repeat === 'daily') {
        option.repeat_type = REPEAT_DAY;
    }
    else if (rem.repeat === 'weekdays') {
        option.repeat_type = REPEAT_WEEK;
        option.week_days = mapJsDaysToZosMask([1, 2, 3, 4, 5]);
    }
    else if (rem.repeat === 'weekly') {
        option.repeat_type = REPEAT_WEEK;
        const days = Array.isArray(rem.weekDays) && rem.weekDays.length > 0
            ? rem.weekDays
            : [utcMsToLocalParts(fireUtcMs, nowCtx.tzOffsetMs).dow];
        const mask = mapJsDaysToZosMask(days);
        if (mask > 0)
            option.week_days = mask;
    }
    try {
        const id = setAlarm(option);
        if (typeof id === 'number' && id > 0) {
            rem.alarmId = id;
            return id;
        }
    }
    catch (_) { }
    return 0;
}
/**
 * Snooze a note's reminder by snoozeMinutes.
 * - One-shot reminders move triggerAt forward and reschedule alarmId.
 * - Repeating reminders keep alarmId intact and attach a one-shot snoozeAlarmId.
 */
export function scheduleNoteSnooze(note, snoozeMinutes, nowCtx) {
    if (!note || !note.reminder)
        return 0;
    const rem = note.reminder;
    const mins = Math.max(1, Number(snoozeMinutes) || 5);
    const snoozeUtcMs = nowCtx.utcMs + mins * 60 * 1000;
    safeCancel(rem.snoozeAlarmId);
    rem.snoozeAlarmId = 0;
    if (!rem.repeat || rem.repeat === 'none') {
        rem.triggerAt = snoozeUtcMs;
        rem.done = false;
        note.updatedAt = nowCtx.utcMs;
        return scheduleNoteAlarm(note, nowCtx);
    }
    try {
        const id = setAlarm({
            url: ALERT_PAGE_URL,
            param: note.id,
            time: Math.floor(snoozeUtcMs / 1000),
            store: true,
            repeat_type: REPEAT_ONCE,
        });
        if (typeof id === 'number' && id > 0) {
            rem.snoozeAlarmId = id;
            return id;
        }
    }
    catch (_) { }
    return 0;
}
/**
 * Keep system @zos/alarm registrations aligned with stored notes:
 * - Cancel alarms for deleted, reminder-less, or done notes
 * - Advance past repeating reminders to their next occurrence
 * - Schedule missing alarms for active future reminders
 * - Cancel any orphan alarm IDs not referenced by any active note
 */
export function reconcileAlarms(notes, nowCtx) {
    let changed = false;
    let existingList = [];
    try {
        const res = getAllAlarms();
        if (Array.isArray(res))
            existingList = res;
    }
    catch (_) { }
    const existingIds = new Set(existingList);
    const validIds = new Set();
    for (const note of Array.isArray(notes) ? notes : []) {
        if (!note || !note.reminder)
            continue;
        const rem = note.reminder;
        if (note.deleted || rem.done) {
            if (rem.alarmId > 0 || rem.snoozeAlarmId > 0) {
                cancelNoteAlarms(note);
                changed = true;
            }
            continue;
        }
        if (rem.repeat && rem.repeat !== 'none' && rem.triggerAt <= nowCtx.utcMs) {
            rem.triggerAt = computeNextRepeatUtcMs(rem, nowCtx);
            note.updatedAt = nowCtx.utcMs;
            safeCancel(rem.alarmId);
            rem.alarmId = 0;
            changed = true;
        }
        if (rem.triggerAt > nowCtx.utcMs) {
            if (!rem.alarmId || !existingIds.has(rem.alarmId)) {
                const newId = scheduleNoteAlarm(note, nowCtx);
                if (newId > 0 || rem.alarmId === 0) {
                    changed = true;
                }
            }
        }
        if (rem.alarmId > 0)
            validIds.add(rem.alarmId);
        if (rem.snoozeAlarmId > 0 && existingIds.has(rem.snoozeAlarmId)) {
            validIds.add(rem.snoozeAlarmId);
        }
        else if (rem.snoozeAlarmId > 0 && !existingIds.has(rem.snoozeAlarmId)) {
            rem.snoozeAlarmId = 0;
            changed = true;
        }
    }
    for (const id of existingIds) {
        if (!validIds.has(id)) {
            safeCancel(id);
        }
    }
    return changed;
}
