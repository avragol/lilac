# טיפות

An installable web app (PWA) that reminds a person to take eye drops after laser surgery. Hebrew, right to left, made for iPhone.

- `rx.js`: the schedule as data. All dates come from one constant, `surgery`.
- `core.js`: the logic (hours, waits, status, calendar files). No DOM.
- `flower.js`, `app.js`, `styles.css`: the interface.
- `alarms/*.ics`: calendar files, one for each possible hour of the first round. The alarms ring from the calendar of the phone.

After a change in `rx.js` or `core.js`:

```bash
npm run build && npm test
```

There is no server and no tracking. Everything a person marks stays on their phone. The name comes from the link (`#name=...`), and a browser does not send that part to the server.

This app repeats a prescription sheet. It does not give medical advice.
