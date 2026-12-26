import { addLocalDays, localPartsToUtcMs } from './time-utils.js';
export const DEFAULT_REMINDER_DELAY_MS = 2 * 60 * 60 * 1000;
const WORD_NUMBERS = {
    a: 1,
    an: 1,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
    twenty: 20,
    thirty: 30,
    forty: 40,
    fifty: 50,
    sixty: 60,
};
const WORD_NUM_KEYS = 'forty[\\s-]+five|twenty[\\s-]+five|thirty[\\s-]+five|fifty[\\s-]+five|' +
    'twenty[\\s-]+one|twenty[\\s-]+two|twenty[\\s-]+three|twenty[\\s-]+four|' +
    'nineteen|eighteen|seventeen|sixteen|fifteen|fourteen|thirteen|twelve|' +
    'eleven|ten|nine|eight|seven|six|five|four|three|two|one|twenty|thirty|forty|fifty|sixty|an|a';
const NUM_TOKEN = `(?:\\d+(?:\\.\\d+)?|${WORD_NUM_KEYS})`;
const BARE_HOUR_TOKEN = '(?:1[0-2]|0?[1-9]|twelve|eleven|ten|nine|eight|seven|six|five|four|three|two|one)';
const WEEKDAY_MAP = {
    sun: 0,
    sunday: 0,
    sundays: 0,
    mon: 1,
    monday: 1,
    mondays: 1,
    tue: 2,
    tues: 2,
    tuesday: 2,
    tuesdays: 2,
    wed: 3,
    weds: 3,
    wednesday: 3,
    wednesdays: 3,
    thu: 4,
    thur: 4,
    thurs: 4,
    thursday: 4,
    thursdays: 4,
    fri: 5,
    friday: 5,
    fridays: 5,
    sat: 6,
    saturday: 6,
    saturdays: 6,
};
const FULL_WEEKDAY_PATTERN = 'sundays?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?';
const SHORT_WEEKDAY_PATTERN = 'sun|mon|tues?|weds?|thurs?|fri|sat';
const WEEKDAY_PATTERN = `${FULL_WEEKDAY_PATTERN}|${SHORT_WEEKDAY_PATTERN}`;
const MONTH_MAP = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12,
};
const MONTH_PATTERN = 'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept?|october|oct|november|nov|december|dec';
const DAY_PART_DEFAULTS = {
    morning: { hours: 9, minutes: 0, bias: 'am' },
    afternoon: { hours: 14, minutes: 0, bias: 'pm' },
    evening: { hours: 19, minutes: 0, bias: 'pm' },
    night: { hours: 20, minutes: 0, bias: 'pm' },
    tonight: { hours: 20, minutes: 0, bias: 'pm' },
};
function parseNumberToken(raw) {
    if (!raw)
        return NaN;
    const clean = String(raw).trim().toLowerCase();
    if (/^\d+(?:\.\d+)?$/.test(clean)) {
        return parseFloat(clean);
    }
    if (Object.prototype.hasOwnProperty.call(WORD_NUMBERS, clean)) {
        return WORD_NUMBERS[clean];
    }
    const parts = clean.split(/[\s-]+/);
    if (parts.length === 2) {
        const a = WORD_NUMBERS[parts[0]];
        const b = WORD_NUMBERS[parts[1]];
        if (a !== undefined && b !== undefined) {
            return a + b;
        }
    }
    return NaN;
}
function normalizeSpokenIdioms(text) {
    return String(text || '')
        .replace(/\ba\.\s*m\.?(?=\s|$|[,.!?])/gi, 'am')
        .replace(/\bp\.\s*m\.?(?=\s|$|[,.!?])/gi, 'pm')
        .replace(/\bo['’`]?clock\b/gi, 'oclock');
}
function removeMatch(text, regex, onMatch) {
    const match = text.match(regex);
    if (!match)
        return { text, matched: false };
    onMatch(match);
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const next = `${text.slice(0, start)} ${text.slice(end)}`;
    return { text: next, matched: true };
}
function isValidCalendarDate(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31)
        return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return (d.getUTCFullYear() === year &&
        d.getUTCMonth() + 1 === month &&
        d.getUTCDate() === day);
}
function cleanTitle(raw) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    s = s.replace(/^[,.:;\-–—]+\s*/, '').replace(/\s*[,.:;\-–—]+$/, '').trim();
    // Strip up to three passes for nested phrases like "remind me tomorrow to call mom"
    for (let i = 0; i < 3; i++) {
        const prev = s;
        s = s.replace(/^(?:please(?:\s+|$))?(?:set\s+(?:a\s+)?reminder(?:\s+for\s+me)?|remind\s+me|remember|alarm|reminder)(?:\s+|$)/i, '');
        s = s.replace(/^(?:to|about|that|for)(?:\s+|$)/i, '');
        s = s.replace(/^[,.:;\-–—]+\s*/, '').trim();
        if (s === prev)
            break;
    }
    // Strip dangling trailing prepositions left after removing time/date spans
    for (let i = 0; i < 2; i++) {
        const prev = s;
        s = s.replace(/\s+(?:at|in|on|for|by|to|every|from|this|next|the)$/i, '');
        s = s.replace(/\s*[,.:;\-–—]+$/, '').trim();
        if (s === prev)
            break;
    }
    s = s.replace(/\s+/g, ' ').trim();
    if (!s)
        return 'Reminder';
    return s.charAt(0).toUpperCase() + s.slice(1);
}
function nextDayOffsetForWeekday(nowDow, targetDow, forceNextWeek) {
    let diff = (targetDow - nowDow + 7) % 7;
    if (forceNextWeek && diff === 0)
        diff = 7;
    return diff;
}
function parseWeekdayList(listText) {
    const regex = new RegExp(`\\b(${WEEKDAY_PATTERN})\\b`, 'gi');
    const days = [];
    let m;
    while ((m = regex.exec(listText)) !== null) {
        const key = m[1].toLowerCase();
        if (Object.prototype.hasOwnProperty.call(WEEKDAY_MAP, key)) {
            days.push(WEEKDAY_MAP[key]);
        }
    }
    return Array.from(new Set(days)).sort((a, b) => a - b);
}
/**
 * Parse a natural-language spoken/typed reminder string into a structured schedule.
 * Pure JS (no @zos/* imports) so watch pages, app-side, and Node tests share it.
 */
export function parseSpokenReminder(rawText, nowCtx) {
    const original = String(rawText || '').trim();
    let working = normalizeSpokenIdioms(original);
    let repeat = 'none';
    let weekDays = [];
    let hasRepeat = false;
    let relativeMs = 0;
    let relativeDays = null;
    let hasRelative = false;
    let dateParts = null;
    let hasExplicitDate = false;
    let dateSource = 'none';
    let forceNextWeekday = false;
    let periodHint = null;
    let defaultDayPartTime = null;
    let explicitTime = null;
    let hasExplicitTime = false;
    // 1. Repeat expressions
    const repeatChecks = [
        {
            regex: /\b(?:every\s+weekdays?|on\s+weekdays?|weekdays?|monday\s+(?:to|through|thru|-)\s+friday|mon\s*(?:to|-)\s*fri)\b/i,
            apply: () => {
                repeat = 'weekdays';
                weekDays = [1, 2, 3, 4, 5];
                hasRepeat = true;
            },
        },
        {
            regex: /\b(?:every\s+weekends?|on\s+weekends?|weekends?)\b/i,
            apply: () => {
                repeat = 'weekly';
                weekDays = [0, 6];
                hasRepeat = true;
            },
        },
        {
            regex: /\b(?:every\s+day|everyday|daily)\b/i,
            apply: () => {
                repeat = 'daily';
                weekDays = [];
                hasRepeat = true;
            },
        },
        {
            regex: new RegExp(`\\bevery\\s+((?:(?:${WEEKDAY_PATTERN})(?:\\s*(?:,|and|&|\\s)\\s*)?)+)(?=\\s+(?:at|for|by|in|morning|afternoon|evening|night)\\b|\\s*[,.:;!?]|\\s*$|\\s+)`, 'i'),
            apply: (match) => {
                // Ensure we only consume actual weekday tokens and connectors
                const chunk = match[1].trim();
                const pureCheck = new RegExp(`^(?:${WEEKDAY_PATTERN})(?:\\s*(?:,|and|&)\\s*(?:${WEEKDAY_PATTERN}))*$`, 'i');
                if (!pureCheck.test(chunk)) {
                    return false;
                }
                const parsed = parseWeekdayList(chunk);
                if (parsed.length === 0)
                    return false;
                if (parsed.length === 7) {
                    repeat = 'daily';
                    weekDays = [];
                }
                else if (parsed.join(',') === '1,2,3,4,5') {
                    repeat = 'weekdays';
                    weekDays = parsed;
                }
                else {
                    repeat = 'weekly';
                    weekDays = parsed;
                }
                hasRepeat = true;
                return true;
            },
        },
        {
            regex: /\b(?:every\s+week|weekly)\b/i,
            apply: () => {
                repeat = 'weekly';
                weekDays = [nowCtx.dow];
                hasRepeat = true;
            },
        },
    ];
    for (const check of repeatChecks) {
        const match = working.match(check.regex);
        if (match) {
            const ok = check.apply(match);
            if (ok !== false) {
                const start = match.index ?? 0;
                const end = start + match[0].length;
                working = `${working.slice(0, start)} ${working.slice(end)}`;
                break;
            }
        }
    }
    // Fallback for "every monday" followed directly by task words ("every monday gym")
    if (!hasRepeat) {
        const listRegex = new RegExp(`\\bevery\\s+((?:${WEEKDAY_PATTERN})(?:\\s*(?:,|and|&)\\s*(?:${WEEKDAY_PATTERN}))*)\\b`, 'i');
        const res = removeMatch(working, listRegex, (match) => {
            const parsed = parseWeekdayList(match[1]);
            if (parsed.length > 0) {
                repeat = parsed.length === 7 ? 'daily' : parsed.join(',') === '1,2,3,4,5' ? 'weekdays' : 'weekly';
                weekDays = repeat === 'daily' ? [] : parsed;
                hasRepeat = true;
            }
        });
        if (res.matched && hasRepeat)
            working = res.text;
    }
    // 2. Relative durations
    const relIdioms = [
        {
            regex: /\bin\s+(?:an?\s+|one\s+)?hour\s+and\s+a\s+half\b/i,
            apply: () => {
                relativeMs += 90 * 60 * 1000;
                hasRelative = true;
            },
        },
        {
            regex: /\bin\s+(?:a\s+)?half\s+(?:an?\s+)?hour\b/i,
            apply: () => {
                relativeMs += 30 * 60 * 1000;
                hasRelative = true;
            },
        },
        {
            regex: /\bin\s+(?:a\s+)?quarter\s+(?:of\s+an?\s+)?hour\b/i,
            apply: () => {
                relativeMs += 15 * 60 * 1000;
                hasRelative = true;
            },
        },
        {
            regex: new RegExp(`\\bin\\s+(${NUM_TOKEN})\\s*(?:hours?|hrs?|h)\\s*(?:and\\s+)?(${NUM_TOKEN})\\s*(?:minutes?|mins?|m)\\b`, 'i'),
            apply: (m) => {
                const h = parseNumberToken(m[1]);
                const min = parseNumberToken(m[2]);
                if (!Number.isNaN(h) && !Number.isNaN(min)) {
                    relativeMs += (h * 60 + min) * 60 * 1000;
                    hasRelative = true;
                }
            },
        },
        {
            regex: new RegExp(`\\bin\\s+(${NUM_TOKEN})\\s*(?:hours?|hrs?|h)\\b`, 'i'),
            apply: (m) => {
                const h = parseNumberToken(m[1]);
                if (!Number.isNaN(h)) {
                    relativeMs += Math.round(h * 60) * 60 * 1000;
                    hasRelative = true;
                }
            },
        },
        {
            regex: new RegExp(`\\bin\\s+(${NUM_TOKEN})\\s*(?:minutes?|mins?|m)\\b`, 'i'),
            apply: (m) => {
                const min = parseNumberToken(m[1]);
                if (!Number.isNaN(min)) {
                    relativeMs += Math.round(min * 60) * 1000;
                    hasRelative = true;
                }
            },
        },
        {
            regex: new RegExp(`\\bin\\s+(${NUM_TOKEN})\\s*(?:seconds?|secs?|s)\\b`, 'i'),
            apply: (m) => {
                const sec = parseNumberToken(m[1]);
                if (!Number.isNaN(sec)) {
                    relativeMs += Math.max(5, Math.round(sec)) * 1000;
                    hasRelative = true;
                }
            },
        },
        {
            regex: new RegExp(`\\bin\\s+(${NUM_TOKEN})\\s*(?:days?|d)\\b`, 'i'),
            apply: (m) => {
                const days = parseNumberToken(m[1]);
                if (!Number.isNaN(days)) {
                    relativeDays = Math.round(days);
                    const target = addLocalDays(nowCtx, relativeDays);
                    dateParts = { year: target.year, month: target.month, day: target.day };
                    hasExplicitDate = true;
                    dateSource = 'relative_days';
                }
            },
        },
    ];
    for (const r of relIdioms) {
        const res = removeMatch(working, r.regex, r.apply);
        if (res.matched) {
            working = res.text;
            // Stop after matching a relative time offset (except "in N days", which may pair with "at 9am")
            if (hasRelative)
                break;
        }
    }
    // 3. Date & day-part phrases
    if (!hasExplicitDate) {
        const dayAfterRes = removeMatch(working, /\b(?:the\s+)?day\s+after\s+tomorrow(?:\s+(morning|afternoon|evening|night))?\b/i, (m) => {
            const target = addLocalDays(nowCtx, 2);
            dateParts = { year: target.year, month: target.month, day: target.day };
            hasExplicitDate = true;
            dateSource = 'relative_days';
            if (m[1]) {
                const dp = DAY_PART_DEFAULTS[m[1].toLowerCase()];
                if (dp) {
                    defaultDayPartTime = { hours: dp.hours, minutes: dp.minutes };
                    periodHint = dp.bias;
                }
            }
        });
        if (dayAfterRes.matched)
            working = dayAfterRes.text;
    }
    if (!hasExplicitDate) {
        const tomRes = removeMatch(working, /\b(?:on\s+)?(?:tomorrow|mañana|manana|amanhã|amanha|morgen|demain|завтра)(?:\s+(morning|afternoon|evening|night))?\b/i, (m) => {
            const target = addLocalDays(nowCtx, 1);
            dateParts = { year: target.year, month: target.month, day: target.day };
            hasExplicitDate = true;
            dateSource = 'tomorrow';
            if (m[1]) {
                const dp = DAY_PART_DEFAULTS[m[1].toLowerCase()];
                if (dp) {
                    defaultDayPartTime = { hours: dp.hours, minutes: dp.minutes };
                    periodHint = dp.bias;
                }
            }
        });
        if (tomRes.matched)
            working = tomRes.text;
    }
    if (!hasExplicitDate) {
        const tonightRes = removeMatch(working, /\btonight\b/i, () => {
            dateParts = { year: nowCtx.year, month: nowCtx.month, day: nowCtx.day };
            hasExplicitDate = true;
            dateSource = 'today';
            defaultDayPartTime = { hours: 20, minutes: 0 };
            periodHint = 'pm';
        });
        if (tonightRes.matched)
            working = tonightRes.text;
    }
    if (!hasExplicitDate) {
        const todayRes = removeMatch(working, /\b(?:today|this)\s+(morning|afternoon|evening|night)\b/i, (m) => {
            dateParts = { year: nowCtx.year, month: nowCtx.month, day: nowCtx.day };
            hasExplicitDate = true;
            dateSource = 'today';
            const dp = DAY_PART_DEFAULTS[m[1].toLowerCase()];
            if (dp) {
                defaultDayPartTime = { hours: dp.hours, minutes: dp.minutes };
                periodHint = dp.bias;
            }
        });
        if (todayRes.matched)
            working = todayRes.text;
    }
    if (!hasExplicitDate) {
        const plainToday = removeMatch(working, /\b(?:today|hoy|hoje|heute|aujourd['’]hui|сегодня|сьогодні)\b/i, () => {
            dateParts = { year: nowCtx.year, month: nowCtx.month, day: nowCtx.day };
            hasExplicitDate = true;
            dateSource = 'today';
        });
        if (plainToday.matched)
            working = plainToday.text;
    }
    // Explicit month + day ("on January 5", "Jan 5th", "5th of January")
    if (!hasExplicitDate) {
        const mdyRegex = new RegExp(`\\b(?:on\\s+)?(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'i');
        const mdyRes = removeMatch(working, mdyRegex, (m) => {
            const month = MONTH_MAP[m[1].toLowerCase()];
            const day = parseInt(m[2], 10);
            const explicitYear = m[3] ? parseInt(m[3], 10) : nowCtx.year;
            if (isValidCalendarDate(explicitYear, month, day)) {
                dateParts = { year: explicitYear, month, day };
                hasExplicitDate = true;
                dateSource = 'month_day';
            }
        });
        if (mdyRes.matched && hasExplicitDate)
            working = mdyRes.text;
    }
    if (!hasExplicitDate) {
        const dmyRegex = new RegExp(`\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PATTERN})(?:,?\\s+(\\d{4}))?\\b`, 'i');
        const dmyRes = removeMatch(working, dmyRegex, (m) => {
            const day = parseInt(m[1], 10);
            const month = MONTH_MAP[m[2].toLowerCase()];
            const explicitYear = m[3] ? parseInt(m[3], 10) : nowCtx.year;
            if (isValidCalendarDate(explicitYear, month, day)) {
                dateParts = { year: explicitYear, month, day };
                hasExplicitDate = true;
                dateSource = 'month_day';
            }
        });
        if (dmyRes.matched && hasExplicitDate)
            working = dmyRes.text;
    }
    // Weekday date: full weekday names match freely; short abbreviations ("sat", "sun")
    // require an explicit qualifier ("on", "next", "this") to avoid false matches on prose.
    if (!hasExplicitDate && !hasRepeat) {
        const wdRegex = new RegExp(`\\b(?:(on|next|this)\\s+)?(${FULL_WEEKDAY_PATTERN})(?:\\s+(morning|afternoon|evening|night))?\\b|` +
            `\\b(on|next|this)\\s+(${SHORT_WEEKDAY_PATTERN})(?:\\s+(morning|afternoon|evening|night))?\\b`, 'i');
        const wdRes = removeMatch(working, wdRegex, (m) => {
            const qualifier = (m[1] || m[4] || '').toLowerCase();
            const dayToken = (m[2] || m[5]).toLowerCase();
            const partToken = m[3] || m[6];
            const targetDow = WEEKDAY_MAP[dayToken];
            forceNextWeekday = qualifier === 'next';
            const offset = nextDayOffsetForWeekday(nowCtx.dow, targetDow, forceNextWeekday);
            const target = addLocalDays(nowCtx, offset);
            dateParts = { year: target.year, month: target.month, day: target.day };
            hasExplicitDate = true;
            dateSource = 'weekday';
            if (partToken) {
                const dp = DAY_PART_DEFAULTS[partToken.toLowerCase()];
                if (dp) {
                    defaultDayPartTime = { hours: dp.hours, minutes: dp.minutes };
                    periodHint = dp.bias;
                }
            }
        });
        if (wdRes.matched)
            working = wdRes.text;
    }
    // 4. Explicit clock times
    // 4a. Noon / midnight
    const noonRes = removeMatch(working, /\b(?:at\s+|by\s+|for\s+)?noon\b/i, () => {
        explicitTime = { hours: 12, minutes: 0, ambiguous12h: false };
        hasExplicitTime = true;
    });
    if (noonRes.matched)
        working = noonRes.text;
    if (!hasExplicitTime) {
        const midRes = removeMatch(working, /\b(?:at\s+|by\s+|for\s+)?midnight\b/i, () => {
            explicitTime = { hours: 0, minutes: 0, ambiguous12h: false };
            hasExplicitTime = true;
            if (!hasExplicitDate) {
                const target = addLocalDays(nowCtx, 1);
                dateParts = { year: target.year, month: target.month, day: target.day };
            }
        });
        if (midRes.matched)
            working = midRes.text;
    }
    // 4b. Explicit AM/PM clock time ("at 5:30 pm", "5pm", "6 30 am")
    if (!hasExplicitTime) {
        const ampmRes = removeMatch(working, /(?:\b(?:at|for|by)\s+)?\b(\d{1,2})(?::([0-5]\d)|\s+([0-5]\d))?\s*(am|pm)\b/i, (m) => {
            let h = parseInt(m[1], 10);
            const min = m[2] !== undefined ? parseInt(m[2], 10) : m[3] !== undefined ? parseInt(m[3], 10) : 0;
            const mer = m[4].toLowerCase();
            if (h < 1 || h > 12)
                return;
            if (mer === 'am') {
                h = h === 12 ? 0 : h;
            }
            else {
                h = h === 12 ? 12 : h + 12;
            }
            explicitTime = { hours: h, minutes: min, ambiguous12h: false };
            hasExplicitTime = true;
        });
        if (ampmRes.matched && hasExplicitTime)
            working = ampmRes.text;
    }
    // 4c. 24-hour clock time ("at 14:30", "08:00")
    if (!hasExplicitTime) {
        const h24Res = removeMatch(working, /(?:\b(?:at|for|by)\s+)?\b([01]?\d|2[0-3]):([0-5]\d)\b/i, (m) => {
            const h = parseInt(m[1], 10);
            const min = parseInt(m[2], 10);
            explicitTime = { hours: h, minutes: min, ambiguous12h: false };
            hasExplicitTime = true;
        });
        if (h24Res.matched)
            working = h24Res.text;
    }
    // 4d. Bare hour ("at 8", "at 8 in the morning", "8 oclock")
    if (!hasExplicitTime) {
        const bareAtRegex = new RegExp(`\\b(?:at|for|by)\\s+(${BARE_HOUR_TOKEN})(?:\\s*oclock)?(?:\\s+(?:in\\s+the\\s+|at\\s+)?(morning|afternoon|evening|night))?\\b`, 'i');
        const bareRes = removeMatch(working, bareAtRegex, (m) => {
            const h = parseNumberToken(m[1]);
            if (Number.isNaN(h) || h < 1 || h > 12)
                return;
            const localHint = m[2] ? DAY_PART_DEFAULTS[m[2].toLowerCase()].bias : periodHint;
            if (localHint === 'am') {
                explicitTime = { hours: h === 12 ? 0 : h, minutes: 0, ambiguous12h: false };
            }
            else if (localHint === 'pm') {
                explicitTime = { hours: h === 12 ? 12 : h + 12, minutes: 0, ambiguous12h: false };
            }
            else {
                explicitTime = { hours: h, minutes: 0, ambiguous12h: true };
            }
            hasExplicitTime = true;
        });
        if (bareRes.matched && hasExplicitTime)
            working = bareRes.text;
    }
    if (!hasExplicitTime) {
        const oclockRegex = new RegExp(`\\b(${BARE_HOUR_TOKEN})\\s*oclock(?:\\s+(?:in\\s+the\\s+|at\\s+)?(morning|afternoon|evening|night))?\\b`, 'i');
        const ocRes = removeMatch(working, oclockRegex, (m) => {
            const h = parseNumberToken(m[1]);
            if (Number.isNaN(h) || h < 1 || h > 12)
                return;
            const localHint = m[2] ? DAY_PART_DEFAULTS[m[2].toLowerCase()].bias : periodHint;
            if (localHint === 'am') {
                explicitTime = { hours: h === 12 ? 0 : h, minutes: 0, ambiguous12h: false };
            }
            else if (localHint === 'pm') {
                explicitTime = { hours: h === 12 ? 12 : h + 12, minutes: 0, ambiguous12h: false };
            }
            else {
                explicitTime = { hours: h, minutes: 0, ambiguous12h: true };
            }
            hasExplicitTime = true;
        });
        if (ocRes.matched && hasExplicitTime)
            working = ocRes.text;
    }
    // Remaining standalone period hint ("in the morning" / "this afternoon")
    if (!hasExplicitTime && !defaultDayPartTime) {
        const periodRes = removeMatch(working, /\b(?:in\s+the\s+)(morning|afternoon|evening)\b|\bat\s+(night)\b/i, (m) => {
            const key = (m[1] || m[2]).toLowerCase();
            const dp = DAY_PART_DEFAULTS[key];
            if (dp) {
                defaultDayPartTime = { hours: dp.hours, minutes: dp.minutes };
                periodHint = dp.bias;
            }
        });
        if (periodRes.matched)
            working = periodRes.text;
    }
    // 5. Assemble final triggerAt timestamp
    // Snap values updated inside regex callbacks so TypeScript does not narrow them to initial literals.
    const finalRepeat = repeat;
    const finalDateSource = dateSource;
    const finalExplicitTime = explicitTime;
    const finalDefaultDayPartTime = defaultDayPartTime;
    const parsedTime = hasRelative || hasExplicitDate || hasExplicitTime || hasRepeat || !!finalDefaultDayPartTime;
    let triggerAt = nowCtx.utcMs + DEFAULT_REMINDER_DELAY_MS;
    let confidence = 'default';
    if (hasRelative && !hasExplicitTime && !hasExplicitDate) {
        triggerAt = nowCtx.utcMs + relativeMs;
        confidence = 'exact';
    }
    else if (parsedTime) {
        const baseDate = dateParts || { year: nowCtx.year, month: nowCtx.month, day: nowCtx.day };
        let hours;
        let minutes;
        if (hasExplicitTime && finalExplicitTime) {
            minutes = finalExplicitTime.minutes;
            if (finalExplicitTime.ambiguous12h) {
                const h12 = finalExplicitTime.hours;
                if (hasExplicitDate) {
                    // Future date without AM/PM: 7..11 -> AM, 12 -> noon, 1..6 -> PM
                    hours = h12 === 12 ? 12 : h12 >= 7 ? h12 : h12 + 12;
                }
                else {
                    // Today without AM/PM: pick the next upcoming AM or PM occurrence
                    const amHour = h12 === 12 ? 0 : h12;
                    const pmHour = h12 === 12 ? 12 : h12 + 12;
                    const amUtc = localPartsToUtcMs(nowCtx, { ...baseDate, hours: amHour, minutes, seconds: 0 });
                    const pmUtc = localPartsToUtcMs(nowCtx, { ...baseDate, hours: pmHour, minutes, seconds: 0 });
                    if (amUtc > nowCtx.utcMs + 10000) {
                        hours = amHour;
                    }
                    else if (pmUtc > nowCtx.utcMs + 10000) {
                        hours = pmHour;
                    }
                    else {
                        // Both passed today; default to morning/reasonable next day
                        hours = h12 === 12 ? 12 : h12 >= 7 ? h12 : h12 + 12;
                    }
                }
            }
            else {
                hours = finalExplicitTime.hours;
            }
            confidence = 'exact';
        }
        else if (finalDefaultDayPartTime) {
            hours = finalDefaultDayPartTime.hours;
            minutes = finalDefaultDayPartTime.minutes;
            confidence = 'inferred';
        }
        else {
            // Date or repeat given without clock time -> default 09:00 local
            hours = 9;
            minutes = 0;
            confidence = 'inferred';
        }
        // If repeating on specific weekdays/weekly without an explicit date, pick soonest matching day
        if (hasRepeat && !hasExplicitDate && (finalRepeat === 'weekdays' || finalRepeat === 'weekly')) {
            const allowed = finalRepeat === 'weekdays' ? [1, 2, 3, 4, 5] : weekDays;
            let chosen = null;
            for (let offset = 0; offset <= 7; offset++) {
                const d = addLocalDays(nowCtx, offset);
                if (allowed.length > 0 && !allowed.includes(d.dow))
                    continue;
                const cand = localPartsToUtcMs(nowCtx, {
                    year: d.year,
                    month: d.month,
                    day: d.day,
                    hours,
                    minutes,
                    seconds: 0,
                });
                if (cand > nowCtx.utcMs + 10000) {
                    chosen = cand;
                    break;
                }
            }
            triggerAt = chosen !== null
                ? chosen
                : localPartsToUtcMs(nowCtx, { ...addLocalDays(nowCtx, 1), hours, minutes, seconds: 0 });
        }
        else {
            triggerAt = localPartsToUtcMs(nowCtx, {
                year: baseDate.year,
                month: baseDate.month,
                day: baseDate.day,
                hours,
                minutes,
                seconds: 0,
            });
            // Roll past times forward appropriately based on dateSource
            if (triggerAt <= nowCtx.utcMs + 10000) {
                if (finalDateSource === 'today') {
                    // Stay strictly on today's date (never jump +7 days!)
                    const todayEnd2355 = localPartsToUtcMs(nowCtx, {
                        year: nowCtx.year,
                        month: nowCtx.month,
                        day: nowCtx.day,
                        hours: 23,
                        minutes: 55,
                        seconds: 0,
                    });
                    const todayMax2359 = localPartsToUtcMs(nowCtx, {
                        year: nowCtx.year,
                        month: nowCtx.month,
                        day: nowCtx.day,
                        hours: 23,
                        minutes: 59,
                        seconds: 0,
                    });
                    const soonToday = Math.min(nowCtx.utcMs + DEFAULT_REMINDER_DELAY_MS, todayEnd2355);
                    triggerAt =
                        soonToday > nowCtx.utcMs + 10000
                            ? soonToday
                            : Math.min(nowCtx.utcMs + 5 * 60 * 1000, todayMax2359);
                }
                else if (!hasExplicitDate) {
                    const next = addLocalDays(baseDate, 1);
                    triggerAt = localPartsToUtcMs(nowCtx, {
                        year: next.year,
                        month: next.month,
                        day: next.day,
                        hours,
                        minutes,
                        seconds: 0,
                    });
                }
                else if (finalDateSource === 'month_day' && !hasRepeat) {
                    triggerAt = localPartsToUtcMs(nowCtx, {
                        year: baseDate.year + 1,
                        month: baseDate.month,
                        day: baseDate.day,
                        hours,
                        minutes,
                        seconds: 0,
                    });
                }
                else if (finalDateSource === 'weekday' && !hasRepeat) {
                    const nextWeek = addLocalDays(baseDate, 7);
                    triggerAt = localPartsToUtcMs(nowCtx, {
                        year: nextWeek.year,
                        month: nextWeek.month,
                        day: nextWeek.day,
                        hours,
                        minutes,
                        seconds: 0,
                    });
                }
            }
        }
        // Ensure non-empty weekDays when weekly repeat is used without explicit weekday
        if (finalRepeat === 'weekly' && weekDays.length === 0) {
            weekDays = [nowCtx.dow];
        }
    }
    else {
        // Fallback when no time expression matched: +2 hours
        triggerAt = nowCtx.utcMs + DEFAULT_REMINDER_DELAY_MS;
        confidence = 'default';
    }
    return {
        title: cleanTitle(working),
        triggerAt,
        repeat: finalRepeat,
        weekDays,
        parsedTime,
        confidence,
        rawText: original,
    };
}
