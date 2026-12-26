const KEY_NOTES = 'sync_notes_json'
const KEY_PREFS = 'sync_prefs_json'
const KEY_LAST_SYNC = 'sync_last_at'
const KEY_STATUS = 'sync_status_msg'
const KEY_SET_NOTE_REMINDER = 'phone_set_note_reminder_req'
const KEY_SYNC_TRIGGER = 'phone_sync_trigger'

const MAX_NOTES = 80

const DEFAULT_PREFS = {
  snoozeMin: 5,
  timeFormat: '24h',
  theme: 'dark',
  language: 'en',
  updatedAt: 0,
}

const LANGUAGE_OPTIONS = [
  { name: 'English', value: 'en' },
  { name: 'Español', value: 'es' },
  { name: 'Português', value: 'pt' },
  { name: 'Français', value: 'fr' },
  { name: 'Deutsch', value: 'de' },
  { name: 'Русский', value: 'ru' },
  { name: 'Українська', value: 'uk' },
]

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

function parseJson(raw, fallback) {
  if (!raw) return fallback
  try {
    return JSON.parse(raw)
  } catch (_) {
    return fallback
  }
}

function generateId(prefix) {
  const rand = Math.floor(Math.random() * 0x100000)
    .toString(36)
    .slice(-4)
  return `${prefix}_${Date.now().toString(36)}_${rand}`
}

function formatDateTime(ms, is24h) {
  if (!ms || !Number.isFinite(ms)) return ''
  const d = new Date(ms)
  const mon = MONTH_NAMES[d.getMonth()]
  const day = d.getDate()
  const h = d.getHours()
  const m = d.getMinutes()
  const mStr = m < 10 ? `0${m}` : String(m)
  if (is24h) {
    const hStr = h < 10 ? `0${h}` : String(h)
    return `${mon} ${day}, ${hStr}:${mStr}`
  }
  const suffix = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${mon} ${day}, ${h12}:${mStr} ${suffix}`
}

function formatRepeat(repeat) {
  if (repeat === 'daily') return 'Daily'
  if (repeat === 'weekdays') return 'Weekdays'
  if (repeat === 'weekly') return 'Weekly'
  return ''
}

function triggerSync(settingsStorage) {
  settingsStorage.setItem(KEY_SYNC_TRIGGER, String(Date.now()))
}

function saveNotes(settingsStorage, notes) {
  settingsStorage.setItem(KEY_NOTES, JSON.stringify(notes.slice(0, MAX_NOTES)))
  triggerSync(settingsStorage)
}

function savePrefs(settingsStorage, prefs) {
  settingsStorage.setItem(
    KEY_PREFS,
    JSON.stringify({
      snoozeMin: Number(prefs.snoozeMin) || 5,
      timeFormat: '24h',
      theme: prefs.theme === 'light' ? 'light' : 'dark',
      language: prefs.language || 'en',
      updatedAt: Date.now(),
    })
  )
  triggerSync(settingsStorage)
}

AppSettingsPage({
  build(props) {
    const { settingsStorage } = props

    const allNotes = parseJson(settingsStorage.getItem(KEY_NOTES), [])
    const prefs = Object.assign(
      {},
      DEFAULT_PREFS,
      parseJson(settingsStorage.getItem(KEY_PREFS), {})
    )
    const lastSyncMs = Number(settingsStorage.getItem(KEY_LAST_SYNC) || 0)
    const statusMsg =
      settingsStorage.getItem(KEY_STATUS) ||
      'Notes sync automatically when Quick Notes opens on your watch.'

    const is24h = true

    const activeNotes = (Array.isArray(allNotes) ? allNotes : [])
      .filter((n) => n && !n.deleted)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))

    const reminderCount = activeNotes.filter(
      (n) => n.reminder && !n.reminder.done
    ).length

    const bannerChildren = [
      Text(
        {
          style: {
            fontSize: '14px',
            fontWeight: 'bold',
            color: '#115E59',
          },
        },
        lastSyncMs > 0
          ? `Last sync: ${formatDateTime(lastSyncMs, is24h)}`
          : 'Waiting for first watch sync'
      ),
      Text(
        {
          style: {
            fontSize: '12px',
            color: '#475569',
            marginTop: '4px',
          },
        },
        statusMsg
      ),
    ]

    const noteChildren = []
    if (activeNotes.length === 0) {
      noteChildren.push(
        Text(
          {
            style: { fontSize: '13px', color: '#64748B', padding: '8px 16px' },
          },
          'No notes yet. Add one above or dictate on your watch.'
        )
      )
    } else {
      for (const note of activeNotes) {
        const activeRem =
          note.reminder && !note.reminder.done ? note.reminder : null

        const cardItems = [
          Text(
            { style: { fontSize: '14px', color: '#0F172A', fontWeight: 'bold' } },
            note.text || ''
          ),
          Text(
            { style: { fontSize: '11px', color: '#64748B', marginTop: '4px' } },
            `Last update: ${formatDateTime(note.updatedAt, is24h)} · ${note.source === 'phone' ? 'Phone' : 'Watch'}`
          ),
        ]

        if (activeRem) {
          const rep = formatRepeat(activeRem.repeat)
          const remText = rep
            ? `Reminder: ${formatDateTime(activeRem.triggerAt, is24h)} · ${rep}`
            : `Reminder: ${formatDateTime(activeRem.triggerAt, is24h)}`

          cardItems.push(
            Text(
              {
                style: {
                  fontSize: '12px',
                  fontWeight: 'bold',
                  color: '#B45309',
                  marginTop: '4px',
                },
              },
              remText
            )
          )
          cardItems.push(
            Button({
              label: 'Remove Reminder',
              style: {
                marginTop: '6px',
                backgroundColor: '#FEF3C7',
                color: '#92400E',
                borderRadius: '6px',
              },
              onClick: () => {
                const next = allNotes.map((item) =>
                  item && item.id === note.id
                    ? Object.assign({}, item, {
                        reminder: null,
                        updatedAt: Date.now(),
                      })
                    : item
                )
                saveNotes(settingsStorage, next)
              },
            })
          )
        }

        cardItems.push(
          TextInput({
            label: 'Edit / Copy Note',
            value: note.text || '',
            placeholder: 'Note text',
            onChange: (val) => {
              const clean = String(val || '').trim()
              if (!clean || clean === note.text) return
              const next = allNotes.map((item) =>
                item && item.id === note.id
                  ? Object.assign({}, item, { text: clean, updatedAt: Date.now() })
                  : item
              )
              saveNotes(settingsStorage, next)
            },
          })
        )

        cardItems.push(
          TextInput({
            label: activeRem ? 'Change Reminder' : 'Set Reminder',
            subText: 'e.g. in 2 hours, tomorrow at 9am (defaults to 2h if blank time)',
            value: '',
            placeholder: 'e.g. tomorrow at 9am',
            onChange: (val) => {
              const clean = String(val || '').trim()
              if (!clean) return
              settingsStorage.setItem(
                KEY_SET_NOTE_REMINDER,
                JSON.stringify({ noteId: note.id, rawTime: clean })
              )
            },
          })
        )

        cardItems.push(
          Button({
            label: 'Delete Note',
            style: {
              marginTop: '6px',
              backgroundColor: '#FEE2E2',
              color: '#B91C1C',
              borderRadius: '6px',
            },
            onClick: () => {
              const next = allNotes.map((item) =>
                item && item.id === note.id
                  ? Object.assign({}, item, {
                      deleted: true,
                      reminder: null,
                      updatedAt: Date.now(),
                    })
                  : item
              )
              saveNotes(settingsStorage, next)
            },
          })
        )

        noteChildren.push(
          View(
            {
              style: {
                padding: '10px 14px',
                marginBottom: '8px',
                borderRadius: '8px',
                backgroundColor: activeRem ? '#FFFBEB' : '#F8FAFC',
                borderLeft: activeRem ? '4px solid #D97706' : '4px solid #0D9488',
              },
            },
            cardItems
          )
        )
      }
    }

    return Section({}, [
      View(
        {
          style: {
            padding: '12px 16px',
            marginBottom: '8px',
            borderRadius: '8px',
            backgroundColor: '#CCFBF1',
          },
        },
        bannerChildren
      ),

      Button({
        label: 'Sync with Watch',
        style: {
          margin: '4px 0 12px',
          backgroundColor: '#0D9488',
          color: '#FFFFFF',
          borderRadius: '8px',
        },
        onClick: () => {
          settingsStorage.setItem(KEY_STATUS, 'Sending sync signal to watch...')
          triggerSync(settingsStorage)
        },
      }),

      View({ style: { padding: '8px 0 4px' } }, [
        Text(
          { style: { fontSize: '15px', fontWeight: 'bold', color: '#0F172A' } },
          'Quick Add'
        ),
      ]),

      TextInput({
        label: '+ Add Note',
        subText: 'Saves immediately; you can set a reminder on the note below',
        placeholder: 'Write a note...',
        value: '',
        onChange: (val) => {
          const clean = String(val || '').trim()
          if (!clean) return
          const now = Date.now()
          const newNote = {
            id: generateId('n'),
            text: clean.slice(0, 1000),
            createdAt: now,
            updatedAt: now,
            deleted: false,
            source: 'phone',
            color: null,
            category: null,
            reminder: null,
          }
          saveNotes(settingsStorage, [newNote, ...allNotes])
          settingsStorage.setItem(KEY_STATUS, 'Added note. Syncs when watch app opens.')
        },
      }),

      View({ style: { padding: '14px 0 6px' } }, [
        Text(
          { style: { fontSize: '15px', fontWeight: 'bold', color: '#0F172A' } },
          `Notes (${activeNotes.length}) · ${reminderCount} with reminders`
        ),
      ]),

      View({}, noteChildren),

      View({ style: { padding: '14px 0 6px' } }, [
        Text(
          { style: { fontSize: '15px', fontWeight: 'bold', color: '#0F172A' } },
          'Preferences'
        ),
      ]),

      Select({
        label: 'Theme',
        title: 'Choose Watch Theme',
        value: prefs.theme === 'light' ? 'light' : 'dark',
        options: [
          { name: 'Dark', value: 'dark' },
          { name: 'Light', value: 'light' },
        ],
        onChange: (val) => {
          savePrefs(
            settingsStorage,
            Object.assign({}, prefs, { theme: val === 'light' ? 'light' : 'dark' })
          )
        },
      }),

      Select({
        label: 'Language',
        title: 'Choose Watch App Language',
        value: prefs.language || 'en',
        options: LANGUAGE_OPTIONS,
        onChange: (val) => {
          savePrefs(
            settingsStorage,
            Object.assign({}, prefs, { language: val || 'en' })
          )
        },
      }),

      Select({
        label: 'Default Snooze',
        title: 'Choose Default Snooze Duration',
        value: String(prefs.snoozeMin || 5),
        options: [
          { name: '5 min', value: '5' },
          { name: '10 min', value: '10' },
          { name: '15 min', value: '15' },
          { name: '30 min', value: '30' },
        ],
        onChange: (val) => {
          savePrefs(
            settingsStorage,
            Object.assign({}, prefs, { snoozeMin: Number(val) || 5 })
          )
        },
      }),

      View({ style: { padding: '14px 0 6px' } }, [
        Text(
          { style: { fontSize: '15px', fontWeight: 'bold', color: '#0F172A' } },
          'About'
        ),
      ]),

      View(
        {
          style: {
            padding: '12px 14px',
            borderRadius: '8px',
            backgroundColor: '#F8FAFC',
          },
        },
        [
          Text(
            { style: { fontSize: '13px', color: '#0F172A' } },
            'Voice & typed notes with reminders and phone sync.'
          ),
          Text(
            { style: { fontSize: '12px', color: '#475569', marginTop: '6px' } },
            'Version: 0.2.0'
          ),
          Text(
            { style: { fontSize: '12px', color: '#475569', marginTop: '2px' } },
            'License: MIT'
          ),
          Text(
            { style: { fontSize: '12px', color: '#475569', marginTop: '2px' } },
            'Author: Dmitry'
          ),
          Text(
            { style: { fontSize: '12px', color: '#0D9488', marginTop: '2px' } },
            'GitHub: https://github.com/DmitryMK/quick-notes'
          ),
        ]
      ),
    ])
  },
})
