# טיפות

An installable web app (PWA) that reminds a person to take eye drops after laser surgery. Hebrew, right to left, made for iPhone.

- `rx.js`: the schedule as data. All dates come from one constant, `surgery`. The daily vitamin C reminder is not from the sheet.
- `core.js`: the logic (hours, waits, status, times and texts of the reminders). No DOM.
- `flower.js`, `app.js`, `styles.css`: the interface.
- `push.js`, `sw.js`, `worker/`: the reminders. A Cloudflare Worker sends a push at the time of each round, and one more after 15 minutes if the round is not marked. It sends nothing on Shabbat (`worker/shabbat.js`, Israel times until the end of the treatment).
- `alarms/*.ics`: old calendar files. The app does not use them. They stay online only for a phone that still has the old calendar.

After a change in `rx.js` or `core.js`:

```bash
npm test
```

There is no tracking. What a person marks stays on their phone. If they turn on the reminders, the server stores the push address of the phone and a list of times: no name, no medicine. The name comes from the link (`#name=...`), and a browser does not send that part to the server.

This app repeats a prescription sheet. It does not give medical advice.
