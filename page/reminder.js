import { BasePage } from '@zeppos/zml/base-page';
import { createWidget, deleteWidget, widget, align, text_style, prop, event, setStatusBarVisible, } from '@zos/ui';
import { setScrollMode, setScrollLock, SCROLL_MODE_FREE } from '@zos/page';
import { onDigitalCrown, offDigitalCrown } from '@zos/interaction';
import { back } from '@zos/router';
import { SCREEN_WIDTH, SCREEN_HEIGHT, SIDE_PAD, CONTENT_WIDTH, TOP_PAD, BOTTOM_PAD, GAP, HALF_WIDTH, THIRD_WIDTH, FONT, SIZES, getThemeColors, createBgWidget, measureTextHeight, truncateText, bindTap, parseRouteParams, resetPageScroll, toast, } from '../utils/ui-helpers';
import { loadState, saveState, findNoteById, setNoteReminder, clearNoteReminder, } from '../utils/storage';
import { getNowContext } from '../utils/clock';
import { scheduleNoteAlarm, cancelNoteAlarms, } from '../utils/alarm-manager';
import { parseSpokenReminder } from '../shared/reminder-parser';
import { daysInMonth, formatClockTime, formatDateOnly, formatRelativeTime, getArrowRepeatDelayMs, localPartsToUtcMs, pad2, stepByHalfHour, utcMsToLocalParts, } from '../shared/time-utils';
import { serializeForSync } from '../shared/sync-merge';
import { getLocaleArrays, t } from '../shared/i18n';
const CROWN_STEP_DEG = 15;
function formatHourDisplay(hours24) {
    return pad2(hours24);
}
function stepHourValue(hours24, delta) {
    return (hours24 + delta + 24) % 24;
}
Page(BasePage({
    state: {
        noteId: '',
        isEditReminder: false,
        viewMode: 'main',
        lastViewMode: 'main',
        appState: null,
        note: null,
        draft: null,
        pickDate: null,
        pickTime: null,
        activeWheel: 'min',
        wheelRefs: null,
        wheelColors: null,
        holdTimer: null,
        holdActive: false,
        holdStart: 0,
        holdBtnKey: '',
        holdBtnBg: null,
        holdNormalColor: 0,
        crownAccum: 0,
        crownBound: false,
        confirmRemove: false,
        widgets: [],
    },
    onInit(params) {
        const parsed = parseRouteParams(params);
        const appState = loadState();
        this.state.appState = appState;
        this.state.noteId = parsed.id || '';
        const note = findNoteById(appState, this.state.noteId);
        if (!note || note.deleted) {
            this.state.note = null;
            this.state.draft = null;
            return;
        }
        this.state.note = note;
        const nowCtx = getNowContext();
        if (note.reminder && !note.reminder.done) {
            this.state.isEditReminder = true;
            this.state.draft = {
                triggerAt: note.reminder.triggerAt,
                repeat: note.reminder.repeat || 'none',
                weekDays: Array.isArray(note.reminder.weekDays) ? [...note.reminder.weekDays] : [],
                parsedTime: true,
            };
        }
        else {
            this.state.isEditReminder = false;
            const result = parseSpokenReminder(note.text, nowCtx);
            this.state.draft = {
                triggerAt: result.triggerAt,
                repeat: result.repeat || 'none',
                weekDays: result.weekDays || [],
                parsedTime: Boolean(result.parsedTime),
            };
        }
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
        this.render();
    },
    onDestroy() {
        this.stopHoldRepeat();
        this.releaseTimePickerControls();
        this.clearWidgets();
    },
    stopHoldRepeat() {
        if (this.state.holdTimer) {
            try {
                clearTimeout(this.state.holdTimer);
            }
            catch (_) { }
            this.state.holdTimer = null;
        }
        if (this.state.holdBtnBg && typeof this.state.holdBtnBg.setProperty === 'function') {
            try {
                this.state.holdBtnBg.setProperty(prop.COLOR, this.state.holdNormalColor);
            }
            catch (_) { }
        }
        this.state.holdActive = false;
        this.state.holdStart = 0;
        this.state.holdBtnKey = '';
        this.state.holdBtnBg = null;
    },
    startHoldRepeat(btnKey, bgWidget, colors, role, delta) {
        const now = Date.now();
        if (this.state.holdActive && this.state.holdBtnKey === btnKey && now - this.state.holdStart < 80) {
            return;
        }
        this.stopHoldRepeat();
        if (bgWidget && typeof bgWidget.setProperty === 'function') {
            try {
                bgWidget.setProperty(prop.COLOR, colors.surfacePress);
            }
            catch (_) { }
        }
        this.stepWheel(role, delta);
        this.state.holdActive = true;
        this.state.holdStart = now;
        this.state.holdBtnKey = btnKey;
        this.state.holdBtnBg = bgWidget;
        this.state.holdNormalColor = colors.surface;
        const holdStart = now;
        const scheduleNext = (delayMs) => {
            this.state.holdTimer = setTimeout(() => {
                if (!this.state.holdActive || this.state.viewMode !== 'time') {
                    this.stopHoldRepeat();
                    return;
                }
                this.stepWheel(role, delta);
                const nextDelay = getArrowRepeatDelayMs(Date.now() - holdStart);
                scheduleNext(nextDelay);
            }, delayMs);
        };
        scheduleNext(1000);
    },
    clearWidgets() {
        this.state.wheelRefs = null;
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
    lockPageScroll(lock) {
        if (typeof setScrollLock === 'function') {
            try {
                setScrollLock({ lock: Boolean(lock) });
            }
            catch (_) { }
        }
    },
    bindCrown() {
        if (this.state.crownBound || typeof onDigitalCrown !== 'function')
            return;
        this.state.crownAccum = 0;
        try {
            onDigitalCrown({
                callback: (_key, degree) => {
                    if (this.state.viewMode !== 'time' || !this.state.pickTime)
                        return;
                    const deg = Number(degree) || 0;
                    if (!deg)
                        return;
                    if (this.state.crownAccum !== 0 && Math.sign(deg) !== Math.sign(this.state.crownAccum)) {
                        this.state.crownAccum = 0;
                    }
                    this.state.crownAccum += deg;
                    if (Math.abs(this.state.crownAccum) >= CROWN_STEP_DEG) {
                        const steps = Math.trunc(this.state.crownAccum / CROWN_STEP_DEG);
                        this.state.crownAccum -= steps * CROWN_STEP_DEG;
                        const stepDelta = steps > 0 ? 1 : -1;
                        for (let i = 0; i < Math.abs(steps); i++) {
                            this.stepWheel(this.state.activeWheel, stepDelta);
                        }
                    }
                },
            });
            this.state.crownBound = true;
        }
        catch (_) { }
    },
    releaseTimePickerControls() {
        this.lockPageScroll(false);
        if (this.state.crownBound && typeof offDigitalCrown === 'function') {
            try {
                offDigitalCrown();
            }
            catch (_) { }
        }
        this.state.crownBound = false;
        this.state.crownAccum = 0;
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
    adjustByMinutes(deltaMin) {
        if (!this.state.draft)
            return;
        const nowCtx = getNowContext();
        this.state.draft.triggerAt = stepByHalfHour(this.state.draft.triggerAt, deltaMin, nowCtx.tzOffsetMs);
        this.render();
    },
    openDatePicker() {
        if (!this.state.draft)
            return;
        this.releaseTimePickerControls();
        const nowCtx = getNowContext();
        const parts = utcMsToLocalParts(this.state.draft.triggerAt, nowCtx.tzOffsetMs);
        this.state.pickDate = {
            year: parts.year,
            month: parts.month,
            day: parts.day,
        };
        this.state.viewMode = 'date';
        this.render();
    },
    openTimePicker() {
        if (!this.state.draft)
            return;
        const nowCtx = getNowContext();
        const parts = utcMsToLocalParts(this.state.draft.triggerAt, nowCtx.tzOffsetMs);
        this.state.pickTime = {
            hours: parts.hours,
            minutes: parts.minutes,
        };
        this.state.activeWheel = 'min';
        this.state.viewMode = 'time';
        this.render();
        this.lockPageScroll(true);
        this.bindCrown();
    },
    stepDateMonth(delta) {
        const d = this.state.pickDate;
        if (!d)
            return;
        let next = d.month + delta;
        if (next > 12)
            next = 1;
        if (next < 1)
            next = 12;
        d.month = next;
        const maxD = daysInMonth(d.year, d.month);
        if (d.day > maxD)
            d.day = maxD;
        this.render();
    },
    stepDateDay(delta) {
        const d = this.state.pickDate;
        if (!d)
            return;
        const maxD = daysInMonth(d.year, d.month);
        let next = d.day + delta;
        if (next > maxD)
            next = 1;
        if (next < 1)
            next = maxD;
        d.day = next;
        this.render();
    },
    stepDateYear(delta) {
        const d = this.state.pickDate;
        if (!d)
            return;
        const minYear = getNowContext().year;
        const maxYear = minYear + 5;
        d.year = Math.min(maxYear, Math.max(minYear, d.year + delta));
        const maxD = daysInMonth(d.year, d.month);
        if (d.day > maxD)
            d.day = maxD;
        this.render();
    },
    applyDatePicker() {
        if (!this.state.draft || !this.state.pickDate)
            return;
        const nowCtx = getNowContext();
        const cur = utcMsToLocalParts(this.state.draft.triggerAt, nowCtx.tzOffsetMs);
        this.state.draft.triggerAt = localPartsToUtcMs(nowCtx, {
            year: this.state.pickDate.year,
            month: this.state.pickDate.month,
            day: this.state.pickDate.day,
            hours: cur.hours,
            minutes: cur.minutes,
            seconds: 0,
        });
        this.state.pickDate = null;
        this.state.viewMode = 'main';
        this.render();
    },
    stepWheel(role, delta) {
        const tm = this.state.pickTime;
        if (!tm)
            return;
        this.state.activeWheel = role;
        if (role === 'hour') {
            tm.hours = stepHourValue(tm.hours, delta);
        }
        else {
            tm.minutes = (tm.minutes + delta + 60) % 60;
        }
        this.updateTimeWheelDisplay();
    },
    updateTimeWheelDisplay() {
        const refs = this.state.wheelRefs;
        const tm = this.state.pickTime;
        const colors = this.state.wheelColors;
        if (!refs || !tm || !colors)
            return;
        const setTxt = (w, str) => {
            if (w && typeof w.setProperty === 'function') {
                try {
                    w.setProperty(prop.TEXT, str);
                }
                catch (_) { }
            }
        };
        const setCol = (w, col) => {
            if (w && typeof w.setProperty === 'function') {
                try {
                    w.setProperty(prop.COLOR, col);
                }
                catch (_) { }
            }
        };
        setTxt(refs.preview, formatClockTime(tm.hours, tm.minutes, true));
        setTxt(refs.hourPrev, formatHourDisplay(stepHourValue(tm.hours, 1)));
        setTxt(refs.hourCur, formatHourDisplay(tm.hours));
        setTxt(refs.hourNext, formatHourDisplay(stepHourValue(tm.hours, -1)));
        setTxt(refs.minPrev, pad2((tm.minutes + 1) % 60));
        setTxt(refs.minCur, pad2(tm.minutes));
        setTxt(refs.minNext, pad2((tm.minutes + 59) % 60));
        const hourFocused = this.state.activeWheel === 'hour';
        setCol(refs.hourCur, hourFocused ? colors.remAccent : colors.text);
        setCol(refs.minCur, !hourFocused ? colors.remAccent : colors.text);
    },
    applyTimePicker() {
        this.stopHoldRepeat();
        if (!this.state.draft || !this.state.pickTime)
            return;
        const nowCtx = getNowContext();
        const cur = utcMsToLocalParts(this.state.draft.triggerAt, nowCtx.tzOffsetMs);
        this.state.draft.triggerAt = localPartsToUtcMs(nowCtx, {
            year: cur.year,
            month: cur.month,
            day: cur.day,
            hours: this.state.pickTime.hours,
            minutes: this.state.pickTime.minutes,
            seconds: 0,
        });
        this.releaseTimePickerControls();
        this.state.pickTime = null;
        this.state.viewMode = 'main';
        this.render();
    },
    cancelSubPicker() {
        this.stopHoldRepeat();
        this.releaseTimePickerControls();
        this.state.pickDate = null;
        this.state.pickTime = null;
        this.state.viewMode = 'main';
        this.render();
    },
    handleSave() {
        if (!this.state.note || !this.state.draft)
            return;
        const nowCtx = getNowContext();
        if (this.state.draft.triggerAt <= nowCtx.utcMs) {
            this.state.viewMode = 'confirm_past';
            this.render();
            return;
        }
        this.commitSave(false);
    },
    commitSave(isPast) {
        if (!this.state.note || !this.state.draft || !this.state.appState)
            return;
        const prefs = (this.state.appState && this.state.appState.prefs) || {};
        const lang = prefs.language || 'en';
        const nowCtx = getNowContext();
        const updated = setNoteReminder(this.state.appState, this.state.note.id, {
            triggerAt: this.state.draft.triggerAt,
            repeat: this.state.draft.repeat || 'none',
            weekDays: this.state.draft.weekDays || [],
            done: false,
        }, nowCtx.utcMs);
        if (updated) {
            scheduleNoteAlarm(updated, nowCtx);
            saveState(this.state.appState);
        }
        this.pushSync();
        toast(t(lang, isPast ? 'savedPastReminder' : 'reminderSet'));
        back();
    },
    handleRemove() {
        if (!this.state.note || !this.state.appState)
            return;
        const prefs = (this.state.appState && this.state.appState.prefs) || {};
        const lang = prefs.language || 'en';
        if (!this.state.confirmRemove) {
            this.state.confirmRemove = true;
            this.render();
            return;
        }
        const nowCtx = getNowContext();
        cancelNoteAlarms(this.state.note);
        clearNoteReminder(this.state.appState, this.state.note.id, nowCtx.utcMs);
        this.pushSync();
        toast(t(lang, 'reminderRemoved'));
        back();
    },
    render() {
        this.clearWidgets();
        const prefs = (this.state.appState && this.state.appState.prefs) || {};
        const colors = getThemeColors(prefs.theme);
        const lang = prefs.language || 'en';
        if (!this.state.note || !this.state.draft) {
            createBgWidget((type, props) => this.addWidget(type, props), colors, SCREEN_HEIGHT);
            let y = TOP_PAD;
            const msgH = Math.max(120, SCREEN_HEIGHT - y - SIZES.buttonH - GAP - BOTTOM_PAD);
            this.addWidget(widget.TEXT, {
                x: SIDE_PAD,
                y,
                w: CONTENT_WIDTH,
                h: msgH,
                text: t(lang, 'noteNotFound'),
                color: colors.muted,
                text_size: FONT.body,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            y += msgH + GAP;
            this.addWidget(widget.BUTTON, {
                x: SIDE_PAD,
                y,
                w: CONTENT_WIDTH,
                h: SIZES.buttonH,
                radius: SIZES.radius,
                normal_color: colors.surface,
                press_color: colors.surfacePress,
                text: t(lang, 'back'),
                text_size: FONT.button,
                color: colors.text,
                click_func: () => back(),
            });
            return;
        }
        const nowCtx = getNowContext();
        if (this.state.viewMode === 'date') {
            this.renderDatePicker(nowCtx, colors, lang);
        }
        else if (this.state.viewMode === 'time') {
            this.renderTimePicker(colors, lang);
        }
        else if (this.state.viewMode === 'confirm_past') {
            this.renderConfirmPast(nowCtx, true, colors, lang);
        }
        else {
            this.renderMainView(nowCtx, true, colors, lang);
        }
        if (this.state.lastViewMode !== this.state.viewMode) {
            this.state.lastViewMode = this.state.viewMode;
            resetPageScroll();
        }
    },
    renderConfirmPast(nowCtx, is24h, colors, lang) {
        createBgWidget((type, props) => this.addWidget(type, props), colors, SCREEN_HEIGHT);
        const draft = this.state.draft;
        const parts = utcMsToLocalParts(draft.triggerAt, nowCtx.tzOffsetMs);
        const formatted = `${formatDateOnly(draft.triggerAt, nowCtx, lang)} ${formatClockTime(parts.hours, parts.minutes, is24h)}`;
        const titleH = Math.ceil(FONT.title * 1.2);
        const bodyText = t(lang, 'pastReminderBody', { t: formatted });
        const innerW = CONTENT_WIDTH - SIZES.cardPadX * 2;
        const btnH = SIZES.buttonH;
        const buttonsTotal = btnH * 2 + GAP + BOTTOM_PAD;
        const cardTop = TOP_PAD + titleH + GAP;
        const minCardH = Math.max(FONT.body * 3, SCREEN_HEIGHT - cardTop - buttonsTotal - GAP);
        const bodyH = measureTextHeight(bodyText, FONT.body, innerW);
        const cardH = Math.max(minCardH, bodyH + SIZES.cardPadY * 2);
        let y = TOP_PAD;
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: titleH,
            text: t(lang, 'pastReminderTitle'),
            color: colors.warn,
            text_size: FONT.title,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += titleH + GAP;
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
            text: bodyText,
            color: colors.text,
            text_size: FONT.body,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
            text_style: text_style.WRAP,
        });
        y += cardH + GAP;
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: btnH,
            radius: Math.round(btnH * 0.35),
            normal_color: colors.remPrimary,
            press_color: colors.remPress,
            text: t(lang, 'saveAsPast'),
            text_size: FONT.button,
            color: colors.onPrimary,
            click_func: () => this.commitSave(true),
        });
        y += btnH + GAP;
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: btnH,
            radius: Math.round(btnH * 0.35),
            normal_color: colors.surface,
            press_color: colors.surfacePress,
            text: t(lang, 'changeTime'),
            text_size: FONT.button,
            color: colors.text,
            click_func: () => {
                this.state.viewMode = 'main';
                this.render();
            },
        });
    },
    renderMainView(nowCtx, is24h, colors, lang) {
        createBgWidget((type, props) => this.addWidget(type, props), colors, SCREEN_HEIGHT);
        const draft = this.state.draft;
        const parts = utcMsToLocalParts(draft.triggerAt, nowCtx.tzOffsetMs);
        let y = TOP_PAD;
        const titleH = Math.ceil(FONT.title * 1.15);
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: titleH,
            text: t(lang, 'reminderTime'),
            color: colors.remAccent,
            text_size: FONT.title,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += titleH;
        const subH = Math.ceil(FONT.status * 1.25);
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: subH,
            text: truncateText(this.state.note.text, 30),
            color: colors.text,
            text_size: FONT.status,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += subH;
        const caption = formatRelativeTime(draft.triggerAt, nowCtx);
        const captionColor = colors.muted;
        const capH = Math.ceil(FONT.meta * 1.25);
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: capH,
            text: caption,
            color: captionColor,
            text_size: FONT.meta,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += capH + GAP;
        const removeH = this.state.isEditReminder ? Math.round(SCREEN_HEIGHT * 0.115) : 0;
        const removeTotal = this.state.isEditReminder ? removeH + GAP : 0;
        const availH = SCREEN_HEIGHT - y - BOTTOM_PAD - removeTotal;
        const rowsAvail = Math.max(280, availH - GAP * 3);
        const cardH = Math.floor(rowsAvail * 0.27);
        const adjustH = Math.floor(rowsAvail * 0.23);
        const saveH = rowsAvail - cardH * 2 - adjustH;
        y = this.renderSelectorCard({
            y,
            cardH,
            label: t(lang, 'dateLabel'),
            value: formatDateOnly(draft.triggerAt, nowCtx, lang),
            colors,
            onTap: () => this.openDatePicker(),
        });
        y = this.renderSelectorCard({
            y,
            cardH,
            label: t(lang, 'timeLabel'),
            value: formatClockTime(parts.hours, parts.minutes, is24h),
            colors,
            onTap: () => this.openTimePicker(),
        });
        // ONLY 2 quick-adjust buttons: -30 min | +30 min
        const btnRadius = Math.round(adjustH * 0.35);
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y,
            w: HALF_WIDTH,
            h: adjustH,
            radius: btnRadius,
            normal_color: colors.surface,
            press_color: colors.surfacePress,
            text: '-30 min',
            text_size: FONT.button,
            color: colors.text,
            click_func: () => this.adjustByMinutes(-30),
        });
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD + HALF_WIDTH + GAP,
            y,
            w: HALF_WIDTH,
            h: adjustH,
            radius: btnRadius,
            normal_color: colors.surface,
            press_color: colors.surfacePress,
            text: '+30 min',
            text_size: FONT.button,
            color: colors.text,
            click_func: () => this.adjustByMinutes(30),
        });
        y += adjustH + GAP;
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: saveH,
            radius: Math.round(saveH * 0.35),
            normal_color: colors.success,
            press_color: colors.successPress,
            text: t(lang, 'saveReminder'),
            text_size: FONT.button,
            color: colors.onPrimary,
            click_func: () => this.handleSave(),
        });
        y += saveH + GAP;
        if (this.state.isEditReminder) {
            this.addWidget(widget.BUTTON, {
                x: SIDE_PAD,
                y,
                w: CONTENT_WIDTH,
                h: removeH,
                radius: Math.round(removeH * 0.35),
                normal_color: this.state.confirmRemove ? colors.danger : colors.cardAlt,
                press_color: this.state.confirmRemove ? colors.dangerPress : colors.surfacePress,
                text: this.state.confirmRemove
                    ? t(lang, 'tapAgainRemove')
                    : t(lang, 'removeReminder'),
                text_size: FONT.chip,
                color: this.state.confirmRemove ? colors.onPrimary : colors.error,
                click_func: () => this.handleRemove(),
            });
        }
    },
    renderSelectorCard({ y, cardH, label, value, colors, onTap, }) {
        const lblH = Math.ceil(FONT.meta * 1.15);
        const valH = Math.max(FONT.schedule, cardH - lblH - 18);
        const chevW = Math.round(SCREEN_WIDTH * 0.08);
        const innerW = CONTENT_WIDTH - SIZES.cardPadX * 2 - chevW;
        const padTop = Math.max(8, Math.floor((cardH - lblH - valH) / 2));
        const bg = this.addWidget(widget.FILL_RECT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: cardH,
            radius: SIZES.cardRadius,
            color: colors.surface,
        });
        const lblW = this.addWidget(widget.TEXT, {
            x: SIDE_PAD + SIZES.cardPadX,
            y: y + padTop,
            w: innerW,
            h: lblH,
            text: label,
            color: colors.muted,
            text_size: FONT.meta,
            align_h: align.LEFT,
            align_v: align.CENTER_V,
        });
        const valW = this.addWidget(widget.TEXT, {
            x: SIDE_PAD + SIZES.cardPadX,
            y: y + padTop + lblH,
            w: innerW,
            h: valH,
            text: value,
            color: colors.remAccent,
            text_size: FONT.schedule,
            align_h: align.LEFT,
            align_v: align.CENTER_V,
        });
        const chevWgt = this.addWidget(widget.TEXT, {
            x: SIDE_PAD + CONTENT_WIDTH - SIZES.cardPadX - chevW,
            y,
            w: chevW,
            h: cardH,
            text: '›',
            color: colors.muted,
            text_size: FONT.title,
            align_h: align.RIGHT,
            align_v: align.CENTER_V,
        });
        bindTap(bg, onTap);
        bindTap(lblW, onTap);
        bindTap(valW, onTap);
        bindTap(chevWgt, onTap);
        return y + cardH + GAP;
    },
    renderDatePicker(nowCtx, colors, lang) {
        createBgWidget((type, props) => this.addWidget(type, props), colors, SCREEN_HEIGHT);
        const { months, weekdays } = getLocaleArrays(lang);
        const d = this.state.pickDate;
        const previewUtc = localPartsToUtcMs(nowCtx, {
            year: d.year,
            month: d.month,
            day: d.day,
            hours: 12,
            minutes: 0,
            seconds: 0,
        });
        const previewDow = weekdays[utcMsToLocalParts(previewUtc, nowCtx.tzOffsetMs).dow];
        const previewStr = `${previewDow}, ${months[d.month - 1]} ${d.day}, ${d.year}`;
        let y = TOP_PAD;
        const titleH = Math.ceil(FONT.title * 1.15);
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: titleH,
            text: t(lang, 'selectDate'),
            color: colors.remAccent,
            text_size: FONT.title,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += titleH;
        const prevH = Math.ceil(FONT.body * 1.3);
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: prevH,
            text: previewStr,
            color: colors.text,
            text_size: FONT.body,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += prevH + GAP;
        const lblH = Math.ceil(FONT.meta * 1.2);
        const actionBtnH = SIZES.buttonH;
        const colAvail = SCREEN_HEIGHT - y - lblH - 6 - GAP - actionBtnH - BOTTOM_PAD;
        const stepGap = 8;
        const stepBtnH = Math.max(54, Math.floor((colAvail - stepGap * 2) / 3));
        const valBoxH = Math.max(54, colAvail - stepBtnH * 2 - stepGap * 2);
        const cols = [
            {
                label: t(lang, 'monShort'),
                val: months[d.month - 1],
                inc: () => this.stepDateMonth(1),
                dec: () => this.stepDateMonth(-1),
            },
            {
                label: t(lang, 'dayShort'),
                val: String(d.day),
                inc: () => this.stepDateDay(1),
                dec: () => this.stepDateDay(-1),
            },
            {
                label: t(lang, 'yearShort'),
                val: String(d.year),
                inc: () => this.stepDateYear(1),
                dec: () => this.stepDateYear(-1),
            },
        ];
        for (let i = 0; i < cols.length; i++) {
            const cx = SIDE_PAD + i * (THIRD_WIDTH + GAP);
            const c = cols[i];
            this.addWidget(widget.TEXT, {
                x: cx,
                y,
                w: THIRD_WIDTH,
                h: lblH,
                text: c.label,
                color: colors.muted,
                text_size: FONT.meta,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            this.addWidget(widget.BUTTON, {
                x: cx,
                y: y + lblH + 6,
                w: THIRD_WIDTH,
                h: stepBtnH,
                radius: Math.round(stepBtnH * 0.35),
                normal_color: colors.surface,
                press_color: colors.surfacePress,
                text: '+',
                text_size: FONT.title,
                color: colors.text,
                click_func: c.inc,
            });
            this.addWidget(widget.FILL_RECT, {
                x: cx,
                y: y + lblH + 6 + stepBtnH + stepGap,
                w: THIRD_WIDTH,
                h: valBoxH,
                radius: SIZES.cardRadius,
                color: colors.cardAlt,
            });
            this.addWidget(widget.TEXT, {
                x: cx,
                y: y + lblH + 6 + stepBtnH + stepGap,
                w: THIRD_WIDTH,
                h: valBoxH,
                text: c.val,
                color: colors.remAccent,
                text_size: FONT.body,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            this.addWidget(widget.BUTTON, {
                x: cx,
                y: y + lblH + 6 + stepBtnH + stepGap + valBoxH + stepGap,
                w: THIRD_WIDTH,
                h: stepBtnH,
                radius: Math.round(stepBtnH * 0.35),
                normal_color: colors.surface,
                press_color: colors.surfacePress,
                text: '−',
                text_size: FONT.title,
                color: colors.text,
                click_func: c.dec,
            });
        }
        y += lblH + 6 + stepBtnH + stepGap + valBoxH + stepGap + stepBtnH + GAP;
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y,
            w: HALF_WIDTH,
            h: actionBtnH,
            radius: Math.round(actionBtnH * 0.35),
            normal_color: colors.surface,
            press_color: colors.surfacePress,
            text: t(lang, 'cancel'),
            text_size: FONT.chip,
            color: colors.muted,
            click_func: () => this.cancelSubPicker(),
        });
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD + HALF_WIDTH + GAP,
            y,
            w: HALF_WIDTH,
            h: actionBtnH,
            radius: Math.round(actionBtnH * 0.35),
            normal_color: colors.success,
            press_color: colors.successPress,
            text: t(lang, 'applyDate'),
            text_size: FONT.chip,
            color: colors.onPrimary,
            click_func: () => this.applyDatePicker(),
        });
    },
    renderTimePicker(colors, lang) {
        createBgWidget((type, props) => this.addWidget(type, props), colors, SCREEN_HEIGHT);
        const tm = this.state.pickTime;
        this.state.wheelColors = colors;
        let y = TOP_PAD;
        const titleH = Math.ceil(FONT.title * 1.1);
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: titleH,
            text: t(lang, 'selectTime'),
            color: colors.remAccent,
            text_size: FONT.title,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += titleH;
        const prevH = Math.ceil(FONT.schedule * 1.15);
        const previewW = this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: prevH,
            text: formatClockTime(tm.hours, tm.minutes, true),
            color: colors.text,
            text_size: FONT.schedule,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += prevH + Math.max(8, Math.floor(GAP * 0.7));
        const lblH = Math.ceil(FONT.meta * 1.1);
        const actionBtnH = Math.round(SIZES.buttonH * 0.92);
        const colAvail = SCREEN_HEIGHT - y - lblH - 4 - GAP - actionBtnH - BOTTOM_PAD;
        const arrowH = Math.max(54, Math.floor(colAvail * 0.24));
        const drumH = Math.max(126, colAvail - arrowH * 2 - 12);
        const rowH = Math.floor(drumH / 3);
        const centerRowH = drumH - rowH * 2;
        const colW = HALF_WIDTH;
        const createArrowButton = (x, btnY, symbol, role, delta) => {
            const btnKey = `${role}_${delta > 0 ? 'up' : 'dn'}`;
            const bg = this.addWidget(widget.FILL_RECT, {
                x,
                y: btnY,
                w: colW,
                h: arrowH,
                radius: Math.round(arrowH * 0.35),
                color: colors.surface,
            });
            const txt = this.addWidget(widget.TEXT, {
                x,
                y: btnY,
                w: colW,
                h: arrowH,
                text: symbol,
                color: colors.text,
                text_size: FONT.title,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            const onDown = () => this.startHoldRepeat(btnKey, bg, colors, role, delta);
            const onUp = () => this.stopHoldRepeat();
            for (const w of [bg, txt]) {
                if (w && typeof w.addEventListener === 'function') {
                    try {
                        w.addEventListener(event.CLICK_DOWN, onDown);
                        w.addEventListener(event.CLICK_UP, onUp);
                        w.addEventListener(event.MOVE_OUT, onUp);
                    }
                    catch (_) { }
                }
            }
        };
        const buildWheel = (x, label, role, prevVal, curVal, nextVal) => {
            this.addWidget(widget.TEXT, {
                x,
                y,
                w: colW,
                h: lblH,
                text: label,
                color: colors.muted,
                text_size: Math.max(14, FONT.meta - 2),
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            const topY = y + lblH + 4;
            createArrowButton(x, topY, '▲', role, 1);
            const drumY = topY + arrowH + 6;
            this.addWidget(widget.FILL_RECT, {
                x,
                y: drumY,
                w: colW,
                h: drumH,
                radius: SIZES.cardRadius,
                color: colors.surface,
            });
            this.addWidget(widget.FILL_RECT, {
                x: x + 4,
                y: drumY + rowH,
                w: colW - 8,
                h: centerRowH,
                radius: Math.max(8, Math.round(SIZES.cardRadius * 0.6)),
                color: colors.wheelHighlight,
            });
            const prevW = this.addWidget(widget.TEXT, {
                x,
                y: drumY,
                w: colW,
                h: rowH,
                text: prevVal,
                color: colors.muted,
                text_size: FONT.chip,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            const focused = this.state.activeWheel === role;
            const curW = this.addWidget(widget.TEXT, {
                x,
                y: drumY + rowH,
                w: colW,
                h: centerRowH,
                text: curVal,
                color: focused ? colors.remAccent : colors.text,
                text_size: FONT.schedule,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            const nextW = this.addWidget(widget.TEXT, {
                x,
                y: drumY + rowH + centerRowH,
                w: colW,
                h: rowH,
                text: nextVal,
                color: colors.muted,
                text_size: FONT.chip,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            const botY = drumY + drumH + 6;
            createArrowButton(x, botY, '▼', role, -1);
            return { prevW, curW, nextW };
        };
        const hWheel = buildWheel(SIDE_PAD, t(lang, 'hourShort'), 'hour', formatHourDisplay(stepHourValue(tm.hours, 1)), formatHourDisplay(tm.hours), formatHourDisplay(stepHourValue(tm.hours, -1)));
        const mWheel = buildWheel(SIDE_PAD + colW + GAP, t(lang, 'minShort'), 'min', pad2((tm.minutes + 1) % 60), pad2(tm.minutes), pad2((tm.minutes + 59) % 60));
        this.state.wheelRefs = {
            preview: previewW,
            hourPrev: hWheel.prevW,
            hourCur: hWheel.curW,
            hourNext: hWheel.nextW,
            minPrev: mWheel.prevW,
            minCur: mWheel.curW,
            minNext: mWheel.nextW,
        };
        const actionY = y + lblH + 4 + arrowH * 2 + drumH + 12 + GAP;
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD,
            y: actionY,
            w: HALF_WIDTH,
            h: actionBtnH,
            radius: Math.round(actionBtnH * 0.35),
            normal_color: colors.surface,
            press_color: colors.surfacePress,
            text: t(lang, 'cancel'),
            text_size: FONT.chip,
            color: colors.muted,
            click_func: () => this.cancelSubPicker(),
        });
        this.addWidget(widget.BUTTON, {
            x: SIDE_PAD + HALF_WIDTH + GAP,
            y: actionY,
            w: HALF_WIDTH,
            h: actionBtnH,
            radius: Math.round(actionBtnH * 0.35),
            normal_color: colors.success,
            press_color: colors.successPress,
            text: t(lang, 'applyTime'),
            text_size: FONT.chip,
            color: colors.onPrimary,
            click_func: () => this.applyTimePicker(),
        });
    },
}));
