import { readFileSync, writeFileSync } from '@zos/fs';
import { localStorage } from '@zos/storage';
import { DEFAULT_PREFS, MAX_NOTES, normalizeNote, normalizeNoteReminder, normalizePrefs, } from '../shared/sync-merge';
import { generateId } from '../shared/time-utils';
const DATA_FILE = 'notes_reminders_v1.json';
const STORAGE_KEY = 'notes_reminders_v1';
function createEmptyState() {
    return {
        notes: [],
        prefs: { ...DEFAULT_PREFS },
        lastSyncAt: 0,
    };
}
function capNotes(list) {
    const active = list
        .filter((i) => !i.deleted)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const binned = list
        .filter((i) => i.deleted && !i.purged)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const purged = list
        .filter((i) => i.deleted && i.purged)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const keptActive = active.slice(0, MAX_NOTES);
    const keptBinned = binned.slice(0, Math.max(0, MAX_NOTES - keptActive.length));
    const keptPurged = purged.slice(0, Math.max(0, MAX_NOTES - keptActive.length - keptBinned.length));
    return [...keptActive, ...keptBinned, ...keptPurged];
}
function migrateLegacyReminders(notes, legacyReminders) {
    if (!Array.isArray(legacyReminders) || legacyReminders.length === 0) {
        return notes;
    }
    const byId = new Map(notes.map((n) => [n.id, n]));
    const out = [...notes];
    for (const raw of legacyReminders) {
        if (!raw || typeof raw !== 'object')
            continue;
        const rem = raw;
        if (rem.deleted)
            continue;
        const normalizedRem = normalizeNoteReminder({
            triggerAt: rem.triggerAt,
            repeat: rem.repeat,
            weekDays: rem.weekDays,
            done: rem.done,
            lastCompletedAt: rem.lastCompletedAt,
            alarmId: rem.alarmId,
            snoozeAlarmId: rem.snoozeAlarmId,
        });
        if (!normalizedRem)
            continue;
        const target = rem.noteId ? byId.get(String(rem.noteId)) : null;
        if (target && !target.deleted && !target.reminder) {
            target.reminder = normalizedRem;
        }
        else if (!target) {
            const migratedNote = normalizeNote({
                id: rem.id || generateId('n'),
                text: rem.title || 'Reminder',
                createdAt: rem.createdAt || rem.updatedAt || Date.now(),
                updatedAt: rem.updatedAt || rem.createdAt || Date.now(),
                deleted: false,
                source: rem.source || 'watch',
                reminder: normalizedRem,
            });
            if (migratedNote && !byId.has(migratedNote.id)) {
                byId.set(migratedNote.id, migratedNote);
                out.push(migratedNote);
            }
        }
    }
    return out;
}
function parseStateJson(raw) {
    if (!raw || typeof raw !== 'string')
        return createEmptyState();
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object')
            return createEmptyState();
        let notes = Array.isArray(parsed.notes)
            ? parsed.notes.map(normalizeNote).filter((n) => n !== null)
            : [];
        if (Array.isArray(parsed.reminders) && parsed.reminders.length > 0) {
            notes = migrateLegacyReminders(notes, parsed.reminders);
        }
        return {
            notes: capNotes(notes),
            prefs: normalizePrefs(parsed.prefs),
            lastSyncAt: typeof parsed.lastSyncAt === 'number' && Number.isFinite(parsed.lastSyncAt)
                ? parsed.lastSyncAt
                : 0,
        };
    }
    catch (_) {
        return createEmptyState();
    }
}
export function loadState() {
    try {
        const raw = readFileSync({
            path: DATA_FILE,
            options: { encoding: 'utf8' },
        });
        if (raw && typeof raw === 'string') {
            return parseStateJson(raw);
        }
    }
    catch (_) { }
    try {
        const fallback = localStorage.getItem(STORAGE_KEY, '');
        if (fallback && typeof fallback === 'string') {
            return parseStateJson(fallback);
        }
    }
    catch (_) { }
    return createEmptyState();
}
export function saveState(state) {
    const safeState = {
        notes: Array.isArray(state.notes) ? state.notes : [],
        prefs: normalizePrefs(state.prefs),
        lastSyncAt: typeof state.lastSyncAt === 'number' && Number.isFinite(state.lastSyncAt)
            ? state.lastSyncAt
            : 0,
    };
    const serialized = JSON.stringify(safeState);
    let savedFs = false;
    try {
        writeFileSync({
            path: DATA_FILE,
            data: serialized,
            options: { encoding: 'utf8' },
        });
        savedFs = true;
    }
    catch (_) { }
    if (!savedFs) {
        try {
            localStorage.setItem(STORAGE_KEY, serialized);
        }
        catch (_) { }
    }
    return safeState;
}
export function getActiveNotes(state) {
    return (state.notes || [])
        .filter((n) => n && !n.deleted)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
export function getDeletedNotes(state) {
    return (state.notes || [])
        .filter((n) => n && n.deleted && !n.purged)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
export function countActiveReminders(state, nowMs = Date.now()) {
    return (state.notes || []).filter((n) => n &&
        !n.deleted &&
        n.reminder &&
        !n.reminder.done &&
        typeof n.reminder.triggerAt === 'number' &&
        n.reminder.triggerAt > nowMs).length;
}
export function findNoteById(state, id) {
    if (!id)
        return null;
    return (state.notes || []).find((n) => n && n.id === id) || null;
}
export function addNote(state, text, nowMs = Date.now(), opts = {}) {
    const clean = String(text || '').trim().slice(0, 1000);
    if (!clean)
        return null;
    const note = normalizeNote({
        id: generateId('n'),
        text: clean,
        createdAt: nowMs,
        updatedAt: nowMs,
        deleted: false,
        source: 'watch',
        color: opts && opts.color ? opts.color : null,
        category: opts && opts.category ? opts.category : null,
        reminder: null,
    });
    if (!note)
        return null;
    state.notes = capNotes([note, ...(state.notes || [])]);
    saveState(state);
    return note;
}
export function updateNoteText(state, id, text, nowMs = Date.now()) {
    const clean = String(text || '').trim().slice(0, 1000);
    if (!clean)
        return null;
    const existing = findNoteById(state, id);
    if (!existing)
        return null;
    existing.text = clean;
    existing.updatedAt = nowMs;
    existing.deleted = false;
    saveState(state);
    return existing;
}
export function setNoteReminder(state, id, reminderData, nowMs = Date.now()) {
    const existing = findNoteById(state, id);
    if (!existing || existing.deleted)
        return null;
    existing.reminder = normalizeNoteReminder({
        ...(existing.reminder || {}),
        ...reminderData,
    });
    existing.updatedAt = nowMs;
    saveState(state);
    return existing;
}
export function clearNoteReminder(state, id, nowMs = Date.now()) {
    const existing = findNoteById(state, id);
    if (!existing)
        return null;
    existing.reminder = null;
    existing.updatedAt = nowMs;
    saveState(state);
    return existing;
}
export function deleteNote(state, id, nowMs = Date.now()) {
    const existing = findNoteById(state, id);
    if (!existing)
        return false;
    existing.deleted = true;
    existing.purged = false;
    existing.reminder = null;
    existing.updatedAt = nowMs;
    saveState(state);
    return true;
}
export function restoreNote(state, id, nowMs = Date.now()) {
    const existing = findNoteById(state, id);
    if (!existing)
        return null;
    existing.deleted = false;
    existing.purged = false;
    existing.updatedAt = nowMs;
    saveState(state);
    return existing;
}
export function permanentlyDeleteNote(state, id, nowMs = Date.now()) {
    const existing = findNoteById(state, id);
    if (!existing)
        return false;
    existing.deleted = true;
    existing.purged = true;
    existing.text = '';
    existing.reminder = null;
    existing.updatedAt = nowMs;
    saveState(state);
    return true;
}
export function emptyRecycleBin(state, nowMs = Date.now()) {
    let count = 0;
    for (const n of state.notes || []) {
        if (n && n.deleted && !n.purged) {
            n.purged = true;
            n.text = '';
            n.reminder = null;
            n.updatedAt = nowMs;
            count += 1;
        }
    }
    if (count > 0) {
        saveState(state);
    }
    return count;
}
export function updatePrefs(state, patch, nowMs = Date.now()) {
    state.prefs = normalizePrefs({
        ...(state.prefs || {}),
        ...(patch || {}),
        updatedAt: nowMs,
    });
    saveState(state);
    return state.prefs;
}
