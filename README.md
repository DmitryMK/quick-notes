# Quick Notes

A lightweight Zepp OS 4.0+ app for voice and typed notes with reminders and phone companion sync.

## Development

```bash
npm install
npm test      # Run unit tests (Node built-in test runner)
npm run build # Build installable .zab package with Zeus CLI
npm run preview
```

## Notes
* The app is tested on Amazfit Bip Max.

* Zepp OS system keyboards (`createKeyboard`) control key-press vibration and the `"Tap to dictate"` prompt at the OS level; apps cannot disable keyboard haptics (it can be done in keyboard settings) or auto-start dictation.


## License

MIT — Copyright (c) 2026 Dmitry Kolosov
