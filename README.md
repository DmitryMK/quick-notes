# Quick Notes

A lightweight Zepp OS 4.0+ app for voice and typed notes with reminders and phone companion sync.

## Features

- **Quick Capture (2×2 Home Grid)**: Dictate a note, type a note, browse notes, or open Settings with a single tap.
- **Unified Notes & Reminders**: Each note can optionally carry a reminder.
  - Natural-language offline time parsing (e.g., `"in 30 minutes"`, `"tomorrow at 9:00"`, defaults to +2 hours if unspecified).
  - Dedicated Reminder Time editor with separate Date and 24-hour Time pickers, press-and-hold accelerated arrows (`0.5s → 0.25s → 0.15s → 0.125s → 0.10s`), and half-hour snapping `-30 min` / `+30 min` buttons.
  - Confirmation prompt when setting a reminder in the past; past reminders are excluded from the home screen count.
  - Gentle watch vibration alerts with Done and Snooze options.
- **Edit with Keyboard or Voice**: Switch the note's bottom bar to Keyboard (replace/edit text) or Microphone (append dictated text).
- **Clear Navigation**: Left-arrow back buttons on Settings, Notes list, and Note view.
- **Always 24-Hour Time** across watch and phone.
- **Customization**: Dark/Light theme, 7 languages (`en`, `es`, `pt`, `fr`, `de`, `ru`, `uk`), configurable snooze duration, and an About screen.
- **Phone Sync**: Two-way LWW sync with tombstone deletion support and phone companion management UI via `@zeppos/zml`.

## Project Structure

- `page/` — Watch UI pages (`index`, `notes`, `note`, `reminder`, `alert`, `settings`)
- `utils/` — Watch-side helpers (storage, alarms, clock, UI theme & layout)
- `shared/` — Pure JS modules shared by watch, phone, and Node tests (parser, time math, sync merge, i18n)
- `app-side/` — Phone companion background sync service
- `setting/` — Phone companion settings UI
- `tests/` — Node unit tests

## Development

```bash
npm install
npm test      # Run unit tests (Node built-in test runner)
npm run build # Build installable .zab package with Zeus CLI
npm run preview
```

> **Note**: Zepp OS system keyboards (`createKeyboard`) control key-press vibration and the `"Tap to dictate"` prompt at the OS level; apps cannot disable keyboard haptics or auto-start dictation.

## License

MIT — Copyright (c) 2026 Dmitry  
Repository: https://github.com/DmitryMK/quick-notes
