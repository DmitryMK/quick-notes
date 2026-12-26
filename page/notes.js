import { BasePage } from '@zeppos/zml/base-page';
import { createWidget, deleteWidget, widget, align, text_style, prop, event, setStatusBarVisible, } from '@zos/ui';
import { setScrollMode, SCROLL_MODE_FREE } from '@zos/page';
import { back, push } from '@zos/router';
import { SCREEN_WIDTH, SCREEN_HEIGHT, IS_ROUND, SIDE_PAD, CONTENT_WIDTH, TOP_PAD, BOTTOM_PAD, GAP, FONT, SIZES, getThemeColors, createBgWidget, measureTextHeight, truncateText, bindTap, resetPageScroll, getNotesViewMode, setNotesViewMode, toast, } from '../utils/ui-helpers';
import { loadState, saveState, getActiveNotes, getDeletedNotes, emptyRecycleBin, countActiveReminders, } from '../utils/storage';
import { getNowContext, is24HourClock } from '../utils/clock';
import { reconcileAlarms } from '../utils/alarm-manager';
import { formatReminderTime } from '../shared/time-utils';
import { MAX_NOTES, mergeNotes, mergePrefs, serializeForSync, } from '../shared/sync-merge';
import { t } from '../shared/i18n';
Page(BasePage({
    state: {
        appState: null,
        viewMode: 'notes',
        confirmEmptyBin: false,
        syncing: false,
        widgets: [],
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
        this.state.viewMode = getNotesViewMode();
        this.refreshFromStorage();
        this.render();
    },
    onResume() {
        this.state.viewMode = getNotesViewMode();
        this.refreshFromStorage();
        this.render();
    },
    onCall(data) {
        if (data && data.method === 'PHONE_UPDATED') {
            this.syncWithPhone();
        }
    },
    onDestroy() {
        this.clearWidgets();
    },
    refreshFromStorage() {
        const appState = loadState();
        const nowCtx = getNowContext();
        if (reconcileAlarms(appState.notes, nowCtx)) {
            saveState(appState);
        }
        this.state.appState = appState;
    },
    syncWithPhone() {
        if (this.state.syncing || typeof this.request !== 'function')
            return;
        this.state.syncing = true;
        const payload = serializeForSync(this.state.appState || loadState());
        this.request({
            method: 'SYNC_STATE',
            params: JSON.stringify(payload),
        })
            .then((res) => {
            this.state.syncing = false;
            if (!res || res.ok === false)
                return;
            const nowCtx = getNowContext();
            const current = this.state.appState || loadState();
            current.notes = mergeNotes(current.notes, res.notes, {
                nowMs: nowCtx.utcMs,
                maxItems: MAX_NOTES,
                preserveWatchAlarmFields: true,
            });
            current.prefs = mergePrefs(current.prefs, res.prefs);
            current.lastSyncAt = res.syncedAt || nowCtx.utcMs;
            reconcileAlarms(current.notes, nowCtx);
            saveState(current);
            this.state.appState = current;
            this.render();
        })
            .catch(() => {
            this.state.syncing = false;
        });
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
    renderHeaderIconButton(x, y, size, iconSrc, colors, onTap) {
        const btnBg = this.addWidget(widget.FILL_RECT, {
            x,
            y,
            w: size,
            h: size,
            radius: Math.round(size * 0.35),
            color: colors.surface,
        });
        const iconSize = Math.round(size * 0.56);
        const btnIcon = this.addWidget(widget.IMG, {
            x: x + Math.floor((size - iconSize) / 2),
            y: y + Math.floor((size - iconSize) / 2),
            w: iconSize,
            h: iconSize,
            src: iconSrc,
            auto_scale: true,
            auto_scale_obj_fit: false,
        });
        const setBtnColor = (col) => {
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
        for (const target of [btnBg, btnIcon]) {
            if (!target || typeof target.addEventListener !== 'function')
                continue;
            target.addEventListener(event.CLICK_DOWN, (infoObj) => {
                active = true;
                dragged = false;
                downX = infoObj && typeof infoObj.x === 'number' ? infoObj.x : 0;
                downY = infoObj && typeof infoObj.y === 'number' ? infoObj.y : 0;
                setBtnColor(colors.surfacePress);
            });
            target.addEventListener(event.MOVE, (infoObj) => {
                if (!active)
                    return;
                const mx = infoObj && typeof infoObj.x === 'number' ? infoObj.x : downX;
                const my = infoObj && typeof infoObj.y === 'number' ? infoObj.y : downY;
                if (Math.abs(mx - downX) > 12 || Math.abs(my - downY) > 12) {
                    dragged = true;
                    setBtnColor(colors.surface);
                }
            });
            target.addEventListener(event.MOVE_OUT, () => {
                if (active) {
                    dragged = true;
                    setBtnColor(colors.surface);
                }
            });
            target.addEventListener(event.CLICK_UP, () => {
                setBtnColor(colors.surface);
                if (active && !dragged && typeof onTap === 'function') {
                    onTap();
                }
                active = false;
                dragged = false;
            });
        }
    },
    handleEmptyBin() {
        const appState = this.state.appState || loadState();
        const prefs = appState.prefs || {};
        const lang = prefs.language || 'en';
        if (!this.state.confirmEmptyBin) {
            this.state.confirmEmptyBin = true;
            this.render();
            return;
        }
        const nowCtx = getNowContext();
        emptyRecycleBin(appState, nowCtx.utcMs);
        this.state.appState = appState;
        this.state.confirmEmptyBin = false;
        this.pushSync();
        toast(t(lang, 'binEmptied'));
        this.render();
        resetPageScroll();
    },
    render() {
        this.clearWidgets();
        const appState = this.state.appState || loadState();
        const prefs = appState.prefs || {};
        const isLight = prefs.theme === 'light';
        const colors = getThemeColors(prefs.theme);
        const lang = prefs.language || 'en';
        const nowCtx = getNowContext();
        const is24h = is24HourClock(prefs.timeFormat);
        const isBin = this.state.viewMode === 'bin';
        const activeNotes = getActiveNotes(appState);
        const deletedNotes = getDeletedNotes(appState);
        const notes = isBin ? deletedNotes : activeNotes;
        const activeReminders = countActiveReminders(appState, nowCtx.utcMs);
        const titleH = Math.ceil(FONT.title * 1.2);
        const backSize = Math.max(48, titleH);
        const headerH = Math.max(titleH, backSize);
        const backX = IS_ROUND ? Math.max(SIDE_PAD, Math.round(SCREEN_WIDTH * 0.14)) : SIDE_PAD;
        const binX = SCREEN_WIDTH - backX - backSize;
        const titleX = backX + backSize + 6;
        const titleW = Math.max(80, SCREEN_WIDTH - titleX * 2);
        const statusH = Math.ceil(FONT.status * 1.45);
        const innerW = CONTENT_WIDTH - SIZES.barW - SIZES.cardPadX * 2;
        // Pre-measure all note cards so background FILL_RECT spans full scroll height
        const layouts = notes.map((note) => {
            const rem = !isBin && note.reminder && !note.reminder.done ? note.reminder : null;
            const hasActiveRem = Boolean(rem);
            const preview = truncateText(note.text, 64);
            const previewH = measureTextHeight(preview, FONT.cardTitle, innerW);
            const maxPreviewH = Math.ceil(FONT.cardTitle * 1.42 * 2) + 8;
            const textH = Math.min(previewH, maxPreviewH);
            const remLineH = hasActiveRem ? 6 + Math.ceil(FONT.meta * 1.35) : 0;
            const cardH = SIZES.cardPadY + textH + remLineH + SIZES.cardPadY;
            return { note, rem, hasActiveRem, preview, textH, cardH };
        });
        const deleteAllH = isBin && layouts.length > 0 ? SIZES.buttonH + GAP : 0;
        const totalListH = layouts.reduce((sum, item) => sum + item.cardH + GAP, 0);
        const totalH = Math.max(SCREEN_HEIGHT, TOP_PAD + headerH + statusH + GAP + totalListH + deleteAllH + BOTTOM_PAD);
        createBgWidget((type, props) => this.addWidget(type, props), colors, totalH);
        let y = TOP_PAD;
        // Top-left back icon button (Home from Notes, Notes from Bin)
        this.renderHeaderIconButton(backX, y, backSize, isLight ? 'ic_back_l.png' : 'ic_back_d.png', colors, () => {
            if (isBin) {
                setNotesViewMode('notes');
                this.state.viewMode = 'notes';
                this.state.confirmEmptyBin = false;
                this.render();
                resetPageScroll();
            }
            else {
                back();
            }
        });
        // Top-right Recycle Bin icon button on Notes screen
        if (!isBin) {
            this.renderHeaderIconButton(binX, y, backSize, isLight ? 'ic_bin_l.png' : 'ic_bin_d.png', colors, () => {
                setNotesViewMode('bin');
                this.state.viewMode = 'bin';
                this.state.confirmEmptyBin = false;
                this.render();
                resetPageScroll();
            });
        }
        this.addWidget(widget.TEXT, {
            x: titleX,
            y,
            w: titleW,
            h: headerH,
            text: isBin ? t(lang, 'recycleBin') : t(lang, 'notesTitle'),
            color: colors.text,
            text_size: FONT.title,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += headerH;
        const noteText = notes.length === 1
            ? t(lang, 'noteOne', { n: notes.length })
            : t(lang, 'noteMany', { n: notes.length });
        let statusLine = noteText;
        if (!isBin) {
            const remText = activeReminders === 1
                ? t(lang, 'remOne', { n: activeReminders })
                : t(lang, 'remMany', { n: activeReminders });
            statusLine = `${noteText} · ${remText}`;
        }
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: statusH,
            text: statusLine,
            color: colors.muted,
            text_size: FONT.status,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += statusH + GAP;
        if (layouts.length === 0) {
            const cardH = Math.max(180, SCREEN_HEIGHT - y - BOTTOM_PAD);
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
                y,
                w: CONTENT_WIDTH - SIZES.cardPadX * 2,
                h: cardH,
                text: isBin ? t(lang, 'binEmpty') : t(lang, 'noNotes'),
                color: colors.muted,
                text_size: FONT.body,
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
                text_style: text_style.WRAP,
            });
            return;
        }
        const textX = SIDE_PAD + SIZES.barW + SIZES.cardPadX;
        for (const item of layouts) {
            const { note, rem, hasActiveRem, preview, textH, cardH } = item;
            const openNote = () => {
                this.state.confirmEmptyBin = false;
                push({
                    url: 'page/note',
                    params: JSON.stringify(isBin ? { id: note.id, fromBin: true } : { id: note.id }),
                });
            };
            const bg = this.addWidget(widget.FILL_RECT, {
                x: SIDE_PAD,
                y,
                w: CONTENT_WIDTH,
                h: cardH,
                radius: SIZES.cardRadius,
                color: colors.surface,
            });
            const bar = this.addWidget(widget.FILL_RECT, {
                x: SIDE_PAD,
                y: y + 10,
                w: SIZES.barW,
                h: Math.max(16, cardH - 20),
                radius: Math.floor(SIZES.barW / 2),
                color: isBin ? colors.muted : colors.notePrimary,
            });
            const titleW = this.addWidget(widget.TEXT, {
                x: textX,
                y: y + SIZES.cardPadY,
                w: innerW,
                h: textH,
                text: preview,
                color: colors.text,
                text_size: FONT.cardTitle,
                align_h: align.LEFT,
                align_v: align.TOP,
                text_style: text_style.WRAP,
            });
            bindTap(bg, openNote);
            bindTap(bar, openNote);
            bindTap(titleW, openNote);
            if (hasActiveRem && rem) {
                const isOverdue = rem.triggerAt < nowCtx.utcMs - 30000;
                const remW = this.addWidget(widget.TEXT, {
                    x: textX,
                    y: y + SIZES.cardPadY + textH + 6,
                    w: innerW,
                    h: Math.ceil(FONT.meta * 1.35),
                    text: t(lang, 'reminderLabel', {
                        t: formatReminderTime(rem.triggerAt, nowCtx, is24h, lang),
                    }),
                    color: isOverdue ? colors.error : colors.remAccent,
                    text_size: FONT.meta,
                    align_h: align.LEFT,
                    align_v: align.CENTER_V,
                });
                bindTap(remW, openNote);
            }
            y += cardH + GAP;
        }
        if (isBin && layouts.length > 0) {
            this.addWidget(widget.BUTTON, {
                x: SIDE_PAD,
                y,
                w: CONTENT_WIDTH,
                h: SIZES.buttonH,
                radius: SIZES.radius,
                normal_color: this.state.confirmEmptyBin ? colors.danger : colors.surface,
                press_color: this.state.confirmEmptyBin ? colors.dangerPress : colors.surfacePress,
                text: this.state.confirmEmptyBin
                    ? t(lang, 'tapAgainDeleteAll')
                    : t(lang, 'deleteAll'),
                text_size: FONT.chip,
                color: this.state.confirmEmptyBin ? colors.onPrimary : colors.error,
                click_func: () => this.handleEmptyBin(),
            });
            y += SIZES.buttonH + GAP;
        }
        y += BOTTOM_PAD;
        this.addWidget(widget.FILL_RECT, {
            x: 0,
            y,
            w: 1,
            h: 1,
            color: colors.bg,
        });
    },
}));
