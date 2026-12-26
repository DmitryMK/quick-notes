import { BasePage } from '@zeppos/zml/base-page';
import { createWidget, deleteWidget, widget, align, prop, event, setStatusBarVisible, createKeyboard, deleteKeyboard, inputType, } from '@zos/ui';
import { setScrollMode, SCROLL_MODE_FREE } from '@zos/page';
import { push } from '@zos/router';
import { SCREEN_HEIGHT, SIDE_PAD, CONTENT_WIDTH, HALF_WIDTH, TOP_PAD, BOTTOM_PAD, GAP, FONT, getThemeColors, createBgWidget, hasSystemKeyboard, setNotesViewMode, toast, } from '../utils/ui-helpers';
import { loadState, saveState, addNote, getActiveNotes, countActiveReminders, } from '../utils/storage';
import { getNowContext } from '../utils/clock';
import { reconcileAlarms } from '../utils/alarm-manager';
import { MAX_NOTES, mergeNotes, mergePrefs, serializeForSync, } from '../shared/sync-merge';
import { t } from '../shared/i18n';
Page(BasePage({
    state: {
        syncLabel: '',
        syncing: false,
        appState: null,
        widgets: [],
        keyboardOpen: false,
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
        this.refreshFromStorage();
        this.render();
        this.syncWithPhone();
    },
    onResume() {
        this.refreshFromStorage();
        this.render();
    },
    onCall(data) {
        if (data && data.method === 'PHONE_UPDATED') {
            this.syncWithPhone();
        }
    },
    onDestroy() {
        this.closeKeyboard();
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
    openInput(mode) {
        const prefs = (this.state.appState && this.state.appState.prefs) || {};
        const lang = prefs.language || 'en';
        if (!hasSystemKeyboard()) {
            toast(t(lang, 'voiceNeedsOs4'));
            return;
        }
        const selectedType = mode === 'voice' && inputType.VOICE !== undefined
            ? inputType.VOICE
            : inputType.CHAR;
        this.closeKeyboard();
        this.state.keyboardOpen = true;
        try {
            // Call createKeyboard directly without gating on JSKB-only checkVoiceInputAvailable()
            createKeyboard({
                inputType: selectedType,
                text: '',
                onComplete: (_, result) => {
                    this.closeKeyboard();
                    const text = result && result.data ? String(result.data).trim() : '';
                    if (text)
                        this.handleNewNote(text);
                },
                onCancel: () => {
                    this.closeKeyboard();
                },
            });
        }
        catch (_) {
            this.closeKeyboard();
            toast(t(lang, 'inputUnavailable'));
        }
    },
    handleNewNote(text) {
        const nowCtx = getNowContext();
        const current = this.state.appState || loadState();
        const note = addNote(current, text, nowCtx.utcMs);
        if (!note)
            return;
        this.state.appState = current;
        this.syncWithPhone();
        push({
            url: 'page/note',
            params: JSON.stringify({
                id: note.id,
                isNew: true,
            }),
        });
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
            this.state.syncLabel = 'synced';
            this.render();
        })
            .catch(() => {
            this.state.syncing = false;
            this.state.syncLabel = 'offline';
            this.render();
        });
    },
    renderIconTile({ x, y, w, h, radius, bgColor, pressColor, iconSrc, iconSize, badgeText, badgeBg, badgeColor, onTap, }) {
        const tileBg = this.addWidget(widget.FILL_RECT, {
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
        const touchTargets = [tileBg, iconImg];
        if (badgeText) {
            const badgeSize = Math.max(36, Math.round(Math.min(w, h) * 0.24));
            const badgeW = badgeText.length > 2 ? Math.round(badgeSize * 1.3) : badgeSize;
            const bx = x + w - badgeW - 12;
            const by = y + 12;
            const bBg = this.addWidget(widget.FILL_RECT, {
                x: bx,
                y: by,
                w: badgeW,
                h: badgeSize,
                radius: Math.round(badgeSize / 2),
                color: badgeBg,
            });
            const bTxt = this.addWidget(widget.TEXT, {
                x: bx,
                y: by,
                w: badgeW,
                h: badgeSize,
                text: badgeText,
                color: badgeColor,
                text_size: Math.max(18, Math.round(badgeSize * 0.5)),
                align_h: align.CENTER_H,
                align_v: align.CENTER_V,
            });
            touchTargets.push(bBg, bTxt);
        }
        const setTileColor = (col) => {
            if (tileBg && typeof tileBg.setProperty === 'function') {
                try {
                    tileBg.setProperty(prop.COLOR, col);
                }
                catch (_) { }
            }
        };
        let downX = 0;
        let downY = 0;
        let active = false;
        let dragged = false;
        for (const target of touchTargets) {
            if (!target || typeof target.addEventListener !== 'function')
                continue;
            target.addEventListener(event.CLICK_DOWN, (infoObj) => {
                active = true;
                dragged = false;
                downX = infoObj && typeof infoObj.x === 'number' ? infoObj.x : 0;
                downY = infoObj && typeof infoObj.y === 'number' ? infoObj.y : 0;
                setTileColor(pressColor);
            });
            target.addEventListener(event.MOVE, (infoObj) => {
                if (!active)
                    return;
                const mx = infoObj && typeof infoObj.x === 'number' ? infoObj.x : downX;
                const my = infoObj && typeof infoObj.y === 'number' ? infoObj.y : downY;
                if (Math.abs(mx - downX) > 12 || Math.abs(my - downY) > 12) {
                    dragged = true;
                    setTileColor(bgColor);
                }
            });
            target.addEventListener(event.MOVE_OUT, () => {
                if (active) {
                    dragged = true;
                    setTileColor(bgColor);
                }
            });
            target.addEventListener(event.CLICK_UP, () => {
                setTileColor(bgColor);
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
        const notes = getActiveNotes(appState);
        const nowCtx = getNowContext();
        const activeReminders = countActiveReminders(appState, nowCtx.utcMs);
        createBgWidget((type, props) => this.addWidget(type, props), colors, SCREEN_HEIGHT);
        let y = TOP_PAD;
        // Header
        const titleH = Math.ceil(FONT.title * 1.18);
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: titleH,
            text: t(lang, 'appTitle'),
            color: colors.text,
            text_size: FONT.title,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += titleH;
        // Compact status line
        const statusH = Math.ceil(FONT.status * 1.35);
        const noteText = notes.length === 1
            ? t(lang, 'noteOne', { n: notes.length })
            : t(lang, 'noteMany', { n: notes.length });
        const remText = activeReminders === 1
            ? t(lang, 'remOne', { n: activeReminders })
            : t(lang, 'remMany', { n: activeReminders });
        const counts = `${noteText} · ${remText}`;
        const subtitle = this.state.syncLabel
            ? `${counts} · ${t(lang, this.state.syncLabel)}`
            : counts;
        const subColor = this.state.syncLabel === 'synced'
            ? colors.noteAccent
            : this.state.syncLabel === 'offline'
                ? colors.warn
                : colors.muted;
        this.addWidget(widget.TEXT, {
            x: SIDE_PAD,
            y,
            w: CONTENT_WIDTH,
            h: statusH,
            text: subtitle,
            color: subColor,
            text_size: FONT.status,
            align_h: align.CENTER_H,
            align_v: align.CENTER_V,
        });
        y += statusH + GAP;
        // Full-screen 2x2 icon grid (no text labels on action tiles)
        const availH = SCREEN_HEIGHT - y - BOTTOM_PAD;
        const tileW = HALF_WIDTH;
        const tileH = Math.max(96, Math.floor((availH - GAP) / 2));
        const radius = Math.round(Math.min(tileW, tileH) * 0.2);
        const iconSize = Math.round(Math.min(tileW, tileH) * 0.56);
        const col2X = SIDE_PAD + tileW + GAP;
        const row2Y = y + tileH + GAP;
        // Top-left: Dictate Note (microphone)
        this.renderIconTile({
            x: SIDE_PAD,
            y,
            w: tileW,
            h: tileH,
            radius,
            bgColor: colors.notePrimary,
            pressColor: colors.notePress,
            iconSrc: 'ic_mic.png',
            iconSize,
            onTap: () => this.openInput('voice'),
        });
        // Top-right: Type Note (keyboard)
        this.renderIconTile({
            x: col2X,
            y,
            w: tileW,
            h: tileH,
            radius,
            bgColor: colors.surface,
            pressColor: colors.surfacePress,
            iconSrc: isLight ? 'ic_type_l.png' : 'ic_type_d.png',
            iconSize,
            onTap: () => this.openInput('char'),
        });
        // Bottom-left: Show Notes (note list + count badge)
        this.renderIconTile({
            x: SIDE_PAD,
            y: row2Y,
            w: tileW,
            h: tileH,
            radius,
            bgColor: colors.surface,
            pressColor: colors.surfacePress,
            iconSrc: isLight ? 'ic_notes_l.png' : 'ic_notes_d.png',
            iconSize,
            badgeText: notes.length > 0 ? (notes.length > 99 ? '99+' : String(notes.length)) : '',
            badgeBg: colors.notePrimary,
            badgeColor: colors.onPrimary,
            onTap: () => {
                setNotesViewMode('notes');
                push({ url: 'page/notes' });
            },
        });
        // Bottom-right: Settings (gear)
        this.renderIconTile({
            x: col2X,
            y: row2Y,
            w: tileW,
            h: tileH,
            radius,
            bgColor: colors.surface,
            pressColor: colors.surfacePress,
            iconSrc: isLight ? 'ic_set_l.png' : 'ic_set_d.png',
            iconSize,
            onTap: () => push({ url: 'page/settings' }),
        });
    },
}));
