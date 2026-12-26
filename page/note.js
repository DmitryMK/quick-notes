import { BasePage } from '@zeppos/zml/base-page';
import { createWidget, deleteWidget, widget, align, text_style, prop, event, setStatusBarVisible, createKeyboard, deleteKeyboard, inputType, } from '@zos/ui';
import { setScrollMode, SCROLL_MODE_FREE } from '@zos/page';
import { back, push, replace } from '@zos/router';
import { SCREEN_HEIGHT, SIDE_PAD, CONTENT_WIDTH, TOP_PAD, BOTTOM_PAD, GAP, HALF_WIDTH, THIRD_WIDTH, FOURTH_WIDTH, FONT, SIZES, getThemeColors, createBgWidget, measureTextHeight, hasSystemKeyboard, parseRouteParams, setNotesViewMode, toast, } from '../utils/ui-helpers';
import { loadState, findNoteById, updateNoteText, deleteNote, restoreNote, permanentlyDeleteNote, } from '../utils/storage';
import { getNowContext, is24HourClock } from '../utils/clock';
import { cancelNoteAlarms } from '../utils/alarm-manager';
import { formatLastUpdate, formatReminderTime, formatRelativeTime, } from '../shared/time-utils';
import { serializeForSync } from '../shared/sync-merge';
import { t } from '../shared/i18n';
Page(BasePage({
    state: {
        noteId: '',
        isNew: false,
        fromBin: false,
        appState: null,
        note: null,
        confirmDelete: false,
        editMode: false,
        widgets: [],
        keyboardOpen: false,
    },
    onInit(params) {
        const parsed = parseRouteParams(params);
        this.state.noteId = parsed.id || '';
        this.state.isNew = Boolean(parsed.isNew);
        this.state.fromBin = Boolean(parsed.fromBin);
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
        this.reload();
        this.render();
    },
    onResume() {
        this.state.editMode = false;
        this.reload();
        this.render();
    },
    onDestroy() {
        this.closeKeyboard();
        this.clearWidgets();
    },
    reload() {
        const appState = loadState();
        this.state.appState = appState;
        const note = findNoteById(appState, this.state.noteId);
        if (this.state.fromBin) {
            this.state.note = note && note.deleted && !note.purged ? note : null;
        }
        else {
            this.state.note = note && !note.deleted ? note : null;
        }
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
    closeKeyboard() {
        if (!this.state.keyboardOpen)
            return;
        this.state.keyboardOpen = false;
        if (typeof deleteKeyboard === 'function') {
            try {
                deleteKeyboard();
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
    openEditText(mode = 'char') {
        if (!this.state.note)
            return;
        const note = this.state.note;
        const appState = this.state.appState;
        const prefs = (appState && appState.prefs) || {};
        const lang = prefs.language || 'en';
        if (!hasSystemKeyboard()) {
            toast(t(lang, 'keyboardNeedsOs4'));
            return;
        }
        const isVoice = mode === 'voice' && inputType.VOICE !== undefined;
        const selectedType = isVoice ? inputType.VOICE : inputType.CHAR;
        this.closeKeyboard();
        this.state.keyboardOpen = true;
        try {
            createKeyboard({
                inputType: selectedType,
                text: isVoice ? '' : (note.text || ''),
                onComplete: (_, result) => {
                    this.closeKeyboard();
                    this.state.editMode = false;
                    const nextText = result && result.data ? String(result.data).trim() : '';
                    if (nextText && appState) {
                        const existing = String(note.text || '').trim();
                        const finalText = isVoice && existing ? `${existing}\n${nextText}` : nextText;
                        const nowCtx = getNowContext();
                        updateNoteText(appState, note.id, finalText, nowCtx.utcMs);
                        this.state.confirmDelete = false;
                        this.reload();
                        toast(t(lang, 'noteUpdated'));
                        this.render();
                        this.pushSync();
                    }
                    else {
                        this.render();
                    }
                },
                onCancel: () => {
                    this.closeKeyboard();
                    this.state.editMode = false;
                    this.render();
                },
            });
        }
        catch (_) {
            this.closeKeyboard();
            this.state.editMode = false;
            toast(t(lang, 'inputUnavailable'));
            this.render();
        }
    },
    goToNotesList() {
        setNotesViewMode('notes');
        if (this.state.isNew) {
            replace({ url: 'page/notes' });
        }
        else {
            back();
        }
    },
    handleReminderAction() {
        if (!this.state.note)
            return;
        push({
            url: 'page/reminder',
            params: JSON.stringify({
                id: this.state.note.id,
            }),
        });
    },
    handleDelete() {
        if (!this.state.note || !this.state.appState)
            return;
        const prefs = (this.state.appState && this.state.appState.prefs) || {};
        const lang = prefs.language || 'en';
        if (!this.state.confirmDelete) {
            this.state.confirmDelete = true;
            toast(t(lang, 'confirmQ'));
            this.render();
            return;
        }
        const nowCtx = getNowContext();
        cancelNoteAlarms(this.state.note);
        deleteNote(this.state.appState, this.state.note.id, nowCtx.utcMs);
        this.pushSync();
        toast(t(lang, 'movedToBin'));
        back();
    },
    handleRestore() {
        if (!this.state.note || !this.state.appState)
            return;
        const prefs = (this.state.appState && this.state.appState.prefs) || {};
        const lang = prefs.language || 'en';
        const nowCtx = getNowContext();
        restoreNote(this.state.appState, this.state.note.id, nowCtx.utcMs);
        this.pushSync();
        toast(t(lang, 'noteRestored'));
        setNotesViewMode('bin');
        back();
    },
    handlePermanentDelete() {
        if (!this.state.note || !this.state.appState)
            return;
        const prefs = (this.state.appState && this.state.appState.prefs) || {};
        const lang = prefs.language || 'en';
        if (!this.state.confirmDelete) {
            this.state.confirmDelete = true;
            toast(t(lang, 'confirmQ'));
            this.render();
            return;
        }
        const nowCtx = getNowContext();
        cancelNoteAlarms(this.state.note);
        permanentlyDeleteNote(this.state.appState, this.state.note.id, nowCtx.utcMs);
        this.pushSync();
        toast(t(lang, 'noteDeletedForever'));
        setNotesViewMode('bin');
        back();
    },
    renderIconButton({ x, y, w, h, radius, bgColor, pressColor, iconSrc, iconSize, onTap, }) {
        const btnBg = this.addWidget(widget.FILL_RECT, {
            x,
            y,
            w,
            h,
            radius,
            color: bgColor,
        });
        const iconImg = this.addWidget(widget.IMG, {
            x: x + Math.floor((w - iconSize) / 2),
            y: y + Math.floor((h - iconSize) / 2),
            w: iconSize,
            h: iconSize,
            src: iconSrc,
            auto_scale: true,
            auto_scale_obj_fit: false,
        });
        const setColor = (col) => {
            if (btnBg && typeof btnBg.setProperty === 'function') {
                try {
                    btnBg.setProperty(prop.COLOR, col);
                }
                catch (_) { }
            }
        };
        let downX = 0;
        let downY = 0;
        let active = false;
        let dragged = false;
        for (const target of [btnBg, iconImg]) {
            if (!target || typeof target.addEventListener !== 'function')
                continue;
            target.addEventListener(event.CLICK_DOWN, (infoObj) => {
                active = true;
                dragged = false;
                downX = infoObj && typeof infoObj.x === 'number' ? infoObj.x : 0;
                downY = infoObj && typeof infoObj.y === 'number' ? infoObj.y : 0;
                setColor(pressColor);
            });
            target.addEventListener(event.MOVE, (infoObj) => {
                if (!active)
                    return;
                const mx = infoObj && typeof infoObj.x === 'number' ? infoObj.x : downX;
                const my = infoObj && typeof infoObj.y === 'number' ? infoObj.y : downY;
                if (Math.abs(mx - downX) > 12 || Math.abs(my - downY) > 12) {
                    dragged = true;
                    setColor(bgColor);
                }
            });
            target.addEventListener(event.MOVE_OUT, () => {
                if (active) {
                    dragged = true;
                    setColor(bgColor);
                }
            });
            target.addEventListener(event.CLICK_UP, () => {
                setColor(bgColor);
                if (active && !dragged && typeof onTap === 'function') {
                    onTap();
                }
                active = false;
                dragged = false;
            });
        }
    },
    render() {
        this.clearWidgets();
        const appState = this.state.appState || loadState();
        const prefs = appState.prefs || {};
        const isLight = prefs.theme === 'light';
        const colors = getThemeColors(prefs.theme);
        const lang = prefs.language || 'en';
        if (!this.state.note) {
            createBgWidget((type, props) => this.addWidget(type, props), colors, SCREEN_HEIGHT);
            let y = TOP_PAD;
            const titleH = Math.ceil(FONT.title * 1.2);
            this.addWidget(widget.TEXT, {
                x: SIDE_PAD,
                y,
                w: CONTENT_WIDTH,
                h: titleH,
                text: t(lang, 'noteTitle'),
                color: colors.noteAccent,
                text_size: FONT.title,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            y += titleH;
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
        const is24h = is24HourClock(prefs.timeFormat);
        const metaText = t(lang, 'lastUpdate', {
            t: formatLastUpdate(this.state.note.updatedAt, nowCtx, is24h, lang),
        });
        const metaH = Math.ceil(FONT.meta * 1.3);
        const noteRem = this.state.note.reminder && !this.state.note.reminder.done
            ? this.state.note.reminder
            : null;
        const isReminderActive = Boolean(noteRem && noteRem.triggerAt > nowCtx.utcMs);
        const remText = noteRem
            ? `${t(lang, 'reminderLabel', {
                t: formatReminderTime(noteRem.triggerAt, nowCtx, is24h, lang),
            })} (${formatRelativeTime(noteRem.triggerAt, nowCtx)})`
            : '';
        const remH = noteRem ? Math.ceil(FONT.meta * 1.35) + 2 : 0;
        const btnH = Math.max(68, Math.round(SCREEN_HEIGHT * 0.145));
        const btnRadius = Math.round(Math.min(FOURTH_WIDTH, btnH) * 0.28);
        const iconSize = Math.round(Math.min(FOURTH_WIDTH, btnH) * 0.56);
        const headerBottom = TOP_PAD + metaH + remH + Math.max(6, Math.floor(GAP * 0.6));
        const footerTotal = GAP + btnH + BOTTOM_PAD;
        const innerW = CONTENT_WIDTH - SIZES.cardPadX * 2;
        const minCardH = Math.max(FONT.body * 4, SCREEN_HEIGHT - headerBottom - footerTotal);
        const measuredTextH = measureTextHeight(this.state.note.text, FONT.body, innerW);
        const cardH = Math.max(minCardH, measuredTextH + SIZES.cardPadY * 2);
        const totalH = headerBottom + cardH + footerTotal;
        createBgWidget((type, props) => this.addWidget(type, props), colors, totalH);
        let y = TOP_PAD;
        // Slim last-update line
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: metaH,
            text: metaText,
            color: colors.muted,
            text_size: FONT.meta,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += metaH;
        // Show reminder time ONLY when a reminder is actually set on this note
        if (noteRem) {
            this.addWidget(widget.TEXT, {
                x: SIDE_PAD,
                y: y + 2,
                w: CONTENT_WIDTH,
                h: Math.ceil(FONT.meta * 1.35),
                text: remText,
                color: isReminderActive ? colors.remAccent : colors.error,
                text_size: FONT.meta,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            y += remH;
        }
        y += Math.max(6, Math.floor(GAP * 0.6));
        // Full-screen note card (read-only; edit via Edit icon)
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
            text: this.state.note.text,
            color: colors.text,
            text_size: FONT.body,
            align_h: align.LEFT,
            align_v: align.TOP,
            text_style: text_style.WRAP,
        });
        y += cardH + GAP;
        if (this.state.fromBin) {
            // Recycle bin note view: 3 icon buttons — Back | Restore | Permanently Delete
            const binBtnRadius = Math.round(Math.min(THIRD_WIDTH, btnH) * 0.28);
            const binIconSize = Math.round(Math.min(THIRD_WIDTH, btnH) * 0.56);
            this.renderIconButton({
                x: SIDE_PAD,
                y,
                w: THIRD_WIDTH,
                h: btnH,
                radius: binBtnRadius,
                bgColor: colors.surface,
                pressColor: colors.surfacePress,
                iconSrc: isLight ? 'ic_back_l.png' : 'ic_back_d.png',
                iconSize: binIconSize,
                onTap: () => {
                    setNotesViewMode('bin');
                    back();
                },
            });
            this.renderIconButton({
                x: SIDE_PAD + THIRD_WIDTH + GAP,
                y,
                w: THIRD_WIDTH,
                h: btnH,
                radius: binBtnRadius,
                bgColor: colors.success,
                pressColor: colors.successPress,
                iconSrc: 'ic_restore.png',
                iconSize: binIconSize,
                onTap: () => this.handleRestore(),
            });
            this.renderIconButton({
                x: SIDE_PAD + (THIRD_WIDTH + GAP) * 2,
                y,
                w: THIRD_WIDTH,
                h: btnH,
                radius: binBtnRadius,
                bgColor: this.state.confirmDelete ? colors.danger : colors.surface,
                pressColor: this.state.confirmDelete ? colors.dangerPress : colors.surfacePress,
                iconSrc: this.state.confirmDelete
                    ? 'ic_bin_on.png'
                    : isLight
                        ? 'ic_bin_l.png'
                        : 'ic_bin_d.png',
                iconSize: binIconSize,
                onTap: () => this.handlePermanentDelete(),
            });
        }
        else if (this.state.editMode) {
            // Edit mode bottom bar: 2 icons — Keyboard (type) | Microphone (dictate)
            const editRadius = Math.round(Math.min(HALF_WIDTH, btnH) * 0.28);
            const editIconSize = Math.round(Math.min(HALF_WIDTH, btnH) * 0.56);
            this.renderIconButton({
                x: SIDE_PAD,
                y,
                w: HALF_WIDTH,
                h: btnH,
                radius: editRadius,
                bgColor: colors.surface,
                pressColor: colors.surfacePress,
                iconSrc: isLight ? 'ic_type_l.png' : 'ic_type_d.png',
                iconSize: editIconSize,
                onTap: () => this.openEditText('char'),
            });
            this.renderIconButton({
                x: SIDE_PAD + HALF_WIDTH + GAP,
                y,
                w: HALF_WIDTH,
                h: btnH,
                radius: editRadius,
                bgColor: colors.notePrimary,
                pressColor: colors.notePress,
                iconSrc: 'ic_mic.png',
                iconSize: editIconSize,
                onTap: () => this.openEditText('voice'),
            });
        }
        else {
            // Bottom row: 4 icon buttons — Notes List (left arrow) | Edit (pencil) | Reminder (alarm) | Delete (bin)
            this.renderIconButton({
                x: SIDE_PAD,
                y,
                w: FOURTH_WIDTH,
                h: btnH,
                radius: btnRadius,
                bgColor: colors.surface,
                pressColor: colors.surfacePress,
                iconSrc: isLight ? 'ic_back_l.png' : 'ic_back_d.png',
                iconSize,
                onTap: () => this.goToNotesList(),
            });
            this.renderIconButton({
                x: SIDE_PAD + FOURTH_WIDTH + GAP,
                y,
                w: FOURTH_WIDTH,
                h: btnH,
                radius: btnRadius,
                bgColor: colors.surface,
                pressColor: colors.surfacePress,
                iconSrc: isLight ? 'ic_edit_l.png' : 'ic_edit_d.png',
                iconSize,
                onTap: () => {
                    this.state.editMode = true;
                    this.state.confirmDelete = false;
                    this.render();
                },
            });
            this.renderIconButton({
                x: SIDE_PAD + (FOURTH_WIDTH + GAP) * 2,
                y,
                w: FOURTH_WIDTH,
                h: btnH,
                radius: btnRadius,
                bgColor: isReminderActive ? colors.remPrimary : colors.surface,
                pressColor: isReminderActive ? colors.remPress : colors.surfacePress,
                iconSrc: isReminderActive
                    ? 'ic_alarm_on.png'
                    : isLight
                        ? 'ic_alarm_l.png'
                        : 'ic_alarm_d.png',
                iconSize,
                onTap: () => this.handleReminderAction(),
            });
            this.renderIconButton({
                x: SIDE_PAD + (FOURTH_WIDTH + GAP) * 3,
                y,
                w: FOURTH_WIDTH,
                h: btnH,
                radius: btnRadius,
                bgColor: this.state.confirmDelete ? colors.danger : colors.surface,
                pressColor: this.state.confirmDelete ? colors.dangerPress : colors.surfacePress,
                iconSrc: this.state.confirmDelete
                    ? 'ic_bin_on.png'
                    : isLight
                        ? 'ic_bin_l.png'
                        : 'ic_bin_d.png',
                iconSize,
                onTap: () => this.handleDelete(),
            });
        }
        y += btnH + BOTTOM_PAD;
        this.addWidget(widget.FILL_RECT, {
            x: 0,
            y,
            w: 1,
            h: 1,
            color: colors.bg,
        });
    },
}));
