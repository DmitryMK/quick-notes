import { BasePage } from '@zeppos/zml/base-page';
import { createWidget, deleteWidget, widget, align, text_style, setStatusBarVisible, } from '@zos/ui';
import { setScrollMode, SCROLL_MODE_FREE } from '@zos/page';
import { setPageBrightTime, resetPageBrightTime, pauseDropWristScreenOff, resetDropWristScreenOff, } from '@zos/display';
import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT, } from '@zos/sensor';
import { exit } from '@zos/router';
import { SCREEN_HEIGHT, SIDE_PAD, CONTENT_WIDTH, TOP_PAD, BOTTOM_PAD, GAP, HALF_WIDTH, FONT, SIZES, getThemeColors, createBgWidget, measureTextHeight, parseRouteParams, toast, } from '../utils/ui-helpers';
import { loadState, saveState, findNoteById } from '../utils/storage';
import { getNowContext, is24HourClock } from '../utils/clock';
import { cancelNoteAlarms, scheduleNoteSnooze, safeCancel, } from '../utils/alarm-manager';
import { computeNextRepeatUtcMs, formatClockTime, formatRepeatLabel, } from '../shared/time-utils';
import { serializeForSync } from '../shared/sync-merge';
import { t } from '../shared/i18n';
// Gentle reminder: one light tap on wake, one soft follow-up 8s later, then silent
const MAX_VIBRATE_PULSES = 2;
const VIBRATE_INTERVAL_MS = 8000;
function resolveNoteId(rawParam) {
    if (!rawParam)
        return '';
    if (typeof rawParam === 'object' && rawParam.id) {
        return String(rawParam.id);
    }
    const str = String(rawParam).trim();
    if (!str)
        return '';
    const parsed = parseRouteParams(str);
    if (parsed && parsed.id)
        return String(parsed.id);
    if (parsed && parsed.raw)
        return String(parsed.raw);
    return str;
}
Page(BasePage({
    state: {
        appState: null,
        note: null,
        vibrator: null,
        vibrateTimer: null,
        pulseCount: 0,
        widgets: [],
    },
    onInit(params) {
        const appState = loadState();
        this.state.appState = appState;
        const nowCtx = getNowContext();
        let targetId = resolveNoteId(params);
        if (!targetId) {
            try {
                const app = getApp();
                if (app && app.globalData && app.globalData.launchParam) {
                    targetId = resolveNoteId(app.globalData.launchParam);
                    app.globalData.launchParam = '';
                }
            }
            catch (_) { }
        }
        let note = targetId ? findNoteById(appState, targetId) : null;
        if (!note || note.deleted || !note.reminder || note.reminder.done) {
            const due = (appState.notes || [])
                .filter((n) => n &&
                !n.deleted &&
                n.reminder &&
                !n.reminder.done &&
                n.reminder.triggerAt <= nowCtx.utcMs + 90000)
                .sort((a, b) => Math.abs(nowCtx.utcMs - (a.reminder ? a.reminder.triggerAt : 0)) -
                Math.abs(nowCtx.utcMs - (b.reminder ? b.reminder.triggerAt : 0)));
            note = due[0] || null;
        }
        this.state.note = note;
    },
    build() {
        if (typeof setStatusBarVisible === 'function') {
            try {
                setStatusBarVisible(false);
            }
            catch (_) { }
        }
        if (typeof setScrollMode === 'function' && typeof SCROLL_MODE_FREE !== 'undefined') {
            try {
                setScrollMode({ mode: SCROLL_MODE_FREE });
            }
            catch (_) { }
        }
        try {
            setPageBrightTime({ brightTime: 60000 });
        }
        catch (_) { }
        try {
            pauseDropWristScreenOff({ duration: 60000 });
        }
        catch (_) { }
        this.render();
        this.startVibration();
    },
    onDestroy() {
        this.stopVibration();
        try {
            resetPageBrightTime();
        }
        catch (_) { }
        try {
            resetDropWristScreenOff();
        }
        catch (_) { }
        this.clearWidgets();
    },
    clearWidgets() {
        for (const w of this.state.widgets) {
            try {
                deleteWidget(w);
            }
            catch (_) { }
        }
        this.state.widgets = [];
    },
    addWidget(type, props) {
        const w = createWidget(type, props);
        this.state.widgets.push(w);
        return w;
    },
    triggerOnePulse() {
        try {
            if (!this.state.vibrator) {
                this.state.vibrator = new Vibrator();
            }
            const vib = this.state.vibrator;
            if (typeof VIBRATOR_SCENE_SHORT_LIGHT === 'number') {
                vib.setMode(VIBRATOR_SCENE_SHORT_LIGHT);
                vib.start();
                return;
            }
            if (typeof vib.getType === 'function') {
                const types = vib.getType();
                if (types && typeof types.GENTLE_SHORT === 'number') {
                    vib.start([{ type: types.GENTLE_SHORT, duration: 120 }]);
                    return;
                }
            }
            vib.start();
        }
        catch (_) { }
    },
    startVibration() {
        this.stopVibration();
        this.state.pulseCount = 1;
        this.triggerOnePulse();
        this.state.vibrateTimer = setInterval(() => {
            this.state.pulseCount += 1;
            if (this.state.pulseCount > MAX_VIBRATE_PULSES) {
                this.stopVibration();
                return;
            }
            this.triggerOnePulse();
        }, VIBRATE_INTERVAL_MS);
    },
    stopVibration() {
        if (this.state.vibrateTimer) {
            try {
                clearInterval(this.state.vibrateTimer);
            }
            catch (_) { }
            this.state.vibrateTimer = null;
        }
        if (this.state.vibrator) {
            try {
                this.state.vibrator.stop();
            }
            catch (_) { }
        }
    },
    pushSync() {
        try {
            if (typeof this.call === 'function' && this.state.appState) {
                this.call({
                    method: 'SYNC_STATE',
                    params: JSON.stringify(serializeForSync(this.state.appState)),
                });
            }
        }
        catch (_) { }
    },
    handleDone() {
        this.stopVibration();
        const note = this.state.note;
        const appState = this.state.appState || loadState();
        const lang = appState.prefs && appState.prefs.language;
        const nowCtx = getNowContext();
        if (note && note.reminder) {
            safeCancel(note.reminder.snoozeAlarmId);
            note.reminder.snoozeAlarmId = 0;
            note.reminder.lastCompletedAt = nowCtx.utcMs;
            note.updatedAt = nowCtx.utcMs;
            if (note.reminder.repeat && note.reminder.repeat !== 'none') {
                note.reminder.triggerAt = computeNextRepeatUtcMs(note.reminder, nowCtx);
                note.reminder.done = false;
            }
            else {
                cancelNoteAlarms(note);
                note.reminder.done = true;
            }
            saveState(appState);
            this.pushSync();
        }
        toast(t(lang, 'done'));
        exit();
    },
    handleSnooze(minutes) {
        this.stopVibration();
        const note = this.state.note;
        const appState = this.state.appState || loadState();
        const lang = appState.prefs && appState.prefs.language;
        const nowCtx = getNowContext();
        if (note && note.reminder) {
            scheduleNoteSnooze(note, minutes, nowCtx);
            note.updatedAt = nowCtx.utcMs;
            saveState(appState);
            this.pushSync();
        }
        toast(t(lang, 'snoozedToast', { n: minutes }));
        exit();
    },
    render() {
        this.clearWidgets();
        const appState = this.state.appState || loadState();
        const prefs = appState.prefs || {};
        const colors = getThemeColors(prefs.theme);
        const lang = prefs.language || 'en';
        const nowCtx = getNowContext();
        const is24h = is24HourClock(prefs.timeFormat);
        const defaultSnooze = Number(prefs.snoozeMin) || 5;
        const altSnooze = defaultSnooze === 15 ? 10 : 15;
        const note = this.state.note;
        const titleText = note ? note.text : t(lang, 'reminderFallback');
        const clockText = formatClockTime(nowCtx.hours, nowCtx.minutes, is24h);
        const repTag = note && note.reminder && note.reminder.repeat !== 'none'
            ? ` · ${formatRepeatLabel(note.reminder.repeat, note.reminder.weekDays, lang)}`
            : '';
        const badgeH = Math.ceil(FONT.status * 1.25);
        const timeH = Math.ceil(FONT.body * 1.25);
        const doneH = Math.round(SIZES.buttonH * 1.15);
        const snoozeRowH = SIZES.buttonH;
        const snooze1hH = Math.round(SIZES.chipH * 0.92);
        const buttonsTotal = doneH + GAP + snoozeRowH + GAP + snooze1hH + BOTTOM_PAD;
        const innerW = CONTENT_WIDTH - SIZES.cardPadX * 2;
        const headerBottom = TOP_PAD + badgeH + timeH + GAP;
        const minCardH = Math.max(FONT.alertTitle * 2, SCREEN_HEIGHT - headerBottom - buttonsTotal - GAP);
        const textH = measureTextHeight(titleText, FONT.alertTitle, innerW);
        const cardH = Math.max(minCardH, textH + SIZES.cardPadY * 2);
        const totalH = headerBottom + cardH + GAP + buttonsTotal;
        createBgWidget((type, props) => this.addWidget(type, props), colors, totalH);
        let y = TOP_PAD;
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: badgeH,
            text: t(lang, 'alertBadge'),
            color: colors.remAccent,
            text_size: FONT.status,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += badgeH;
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: timeH,
            text: `${clockText}${repTag}`,
            color: colors.muted,
            text_size: FONT.body,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += timeH + GAP;
        this.addWidget(widget.FILL_RECT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: cardH,
            radius: SIZES.cardRadius,
            color: colors.surface,
        });
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD + SIZES.cardPadX,
            y: y + SIZES.cardPadY,
            w: innerW,
            h: cardH - SIZES.cardPadY * 2,
            text: titleText,
            color: colors.text,
            text_size: FONT.alertTitle,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
            text_style: text_style.WRAP,
        });
        y += cardH + GAP;
        // Done button
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: doneH,
            radius: Math.round(doneH * 0.35),
            normal_color: colors.success,
            press_color: colors.successPress,
            text: t(lang, 'done'),
            text_size: FONT.alertTitle,
            color: colors.onPrimary,
            click_func: () => this.handleDone(),
        });
        y += doneH + GAP;
        // Snooze default | Snooze alt
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y,
            w: HALF_WIDTH,
            h: snoozeRowH,
            radius: Math.round(snoozeRowH * 0.35),
            normal_color: colors.remPrimary,
            press_color: colors.remPress,
            text: t(lang, 'snoozeMin', { n: defaultSnooze }),
            text_size: FONT.chip,
            color: colors.onPrimary,
            click_func: () => this.handleSnooze(defaultSnooze),
        });
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD + HALF_WIDTH + GAP,
            y,
            w: HALF_WIDTH,
            h: snoozeRowH,
            radius: Math.round(snoozeRowH * 0.35),
            normal_color: colors.remPrimary,
            press_color: colors.remPress,
            text: t(lang, 'snoozeMin', { n: altSnooze }),
            text_size: FONT.chip,
            color: colors.onPrimary,
            click_func: () => this.handleSnooze(altSnooze),
        });
        y += snoozeRowH + GAP;
        // Secondary Snooze 1h
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: snooze1hH,
            radius: Math.round(snooze1hH * 0.35),
            normal_color: colors.surface,
            press_color: colors.surfacePress,
            text: t(lang, 'snooze1h'),
            text_size: FONT.chip,
            color: colors.remAccent,
            click_func: () => this.handleSnooze(60),
        });
    },
}));
