const KEY_NOTES = "sync_notes_json";
const KEY_SYNC_TRIGGER = "phone_sync_trigger";
const MONTH_NAMES = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
];
function parseJson(raw, fallback) {
    if (!raw)
        return fallback;
    try {
        return JSON.parse(raw);
    }
    catch (_) {
        return fallback;
    }
}
function formatDateTime24h(ms) {
    if (!ms || !Number.isFinite(ms))
        return "";
    const d = new Date(ms);
    const mon = MONTH_NAMES[d.getMonth()];
    const day = d.getDate();
    const h = d.getHours();
    const m = d.getMinutes();
    const hStr = h < 10 ? `0${h}` : String(h);
    const mStr = m < 10 ? `0${m}` : String(m);
    return `${mon} ${day}, ${hStr}:${mStr}`;
}
AppSettingsPage({
    build(props) {
        const { settingsStorage } = props;
        const allNotes = parseJson(settingsStorage.getItem(KEY_NOTES), []);
        const activeNotes = (Array.isArray(allNotes) ? allNotes : [])
            .filter((n) => Boolean(n && !n.deleted))
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        const noteCards = [];
        if (activeNotes.length === 0) {
            noteCards.push(View({
                style: {
                    padding: "16px",
                    borderRadius: "10px",
                    backgroundColor: "#F8FAFC",
                },
            }, [
                Text({
                    style: {
                        fontSize: "14px",
                        color: "#64748B",
                    },
                }, "No notes yet."),
            ]));
        }
        else {
            for (const note of activeNotes) {
                const activeRem = note.reminder && !note.reminder.done ? note.reminder : null;
                const cardItems = [
                    Text({
                        style: {
                            fontSize: "15px",
                            color: "#0F172A",
                            lineHeight: "22px",
                            whiteSpace: "pre-wrap",
                        },
                    }, note.text || ""),
                ];
                if (activeRem) {
                    cardItems.push(Text({
                        style: {
                            fontSize: "12px",
                            fontWeight: "bold",
                            color: "#B45309",
                            marginTop: "8px",
                        },
                    }, `Reminder: ${formatDateTime24h(activeRem.triggerAt)}`));
                }
                noteCards.push(View({
                    style: {
                        padding: "12px 14px",
                        marginBottom: "10px",
                        borderRadius: "10px",
                        backgroundColor: "#F8FAFC",
                        borderLeft: "4px solid #0D9488",
                    },
                }, cardItems));
            }
        }
        return Section({}, [
            View({
                style: {
                    padding: "16px",
                },
            }, [
                Button({
                    label: "Sync with Watch",
                    style: {
                        width: "100%",
                        marginBottom: "16px",
                        padding: "12px 16px",
                        backgroundColor: "#0D9488",
                        color: "#FFFFFF",
                        borderRadius: "10px",
                        fontSize: "15px",
                        fontWeight: "bold",
                    },
                    onClick: () => {
                        settingsStorage.setItem(KEY_SYNC_TRIGGER, String(Date.now()));
                    },
                }),
                ...noteCards,
            ]),
        ]);
    },
});
export {};
