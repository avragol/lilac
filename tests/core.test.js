process.env.TZ = 'Asia/Jerusalem';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../core.js');
const RX = require('../rx.js');

const ts = (day, t) => C.at(day, C.toMin(t));
const S = (o = {}) => ({ first: '08:00', log: {}, since: ts('2026-12-31', '07:00'), ...o });
const all = Array.from({ length: C.diffDays(C.startDay(RX), C.endDay(RX)) + 1 }, (_, i) => C.addDays(C.startDay(RX), i));
const show = (day) => C.daySlots(RX, '08:00', day).map((s) => `${C.hhmm(s.min)} ${s.doses.map((d) => RX.meds[d.med].no).join('+')}`);

test('the sheet: weekdays and dates', () => {
  assert.equal(C.weekday(RX.surgery), 'יום שלישי');
  assert.equal(C.weekday(C.startDay(RX)), 'יום חמישי');        // sheet: "starting on Thursday"
  assert.equal(RX.phases[0].to, '2027-01-05');                  // sheet, by hand: "until 5/1"
  assert.equal(RX.phases[2].from, '2027-01-22');                // one month after the surgery
  assert.equal(C.endDay(RX), '2027-04-21');                     // three months from there
});

test('the sheet: how many times a day', () => {
  for (const d of all) {
    assert.equal(C.countOn(RX, d, 'vigamox'), d <= '2027-01-05' ? 4 : 0, d);
    assert.equal(C.countOn(RX, d, 'lotemax'), d < '2027-01-22' ? 4 : 3, d);
    assert.equal(C.countOn(RX, d, 'tears'), 4, d);
  }
  assert.equal(C.countOn(RX, '2027-04-22', 'tears'), 0);
  assert.equal(C.countOn(RX, '2026-12-23', 'tears'), 0);
});

test('phases follow each other with no hole and no overlap', () => {
  RX.phases.slice(1).forEach((p, i) => assert.equal(p.from, C.addDays(RX.phases[i].to, 1)));
});

test('the exact hours in each phase', () => {
  assert.deepEqual(show('2027-01-05'), ['08:00 1+2', '09:05 3', '12:00 1+2', '13:05 3', '16:00 1+2', '17:05 3', '20:00 1+2', '21:05 3']);
  assert.deepEqual(show('2027-01-06'), ['08:00 2', '09:05 3', '12:00 2', '13:05 3', '16:00 2', '17:05 3', '20:00 2', '21:05 3']);
  assert.deepEqual(show('2027-01-22'), ['08:00 2', '09:05 3', '13:05 3', '14:15 2', '17:05 3', '20:00 2', '21:05 3']);
});

test('at least one hour between Lotemax and tears, in both directions, on every day', () => {
  for (const d of all) {
    const slots = C.daySlots(RX, '08:00', d);
    for (const a of slots) for (const b of slots) {
      if (a.doses.some((x) => x.med === 'lotemax') && b.doses[0].med === 'tears') assert.ok(Math.abs(a.min - b.min) >= 60, d);
    }
  }
});

test('all rounds stay inside one calendar day for each first time', () => {
  for (const t of RX.firstTimes) for (const s of C.daySlots(RX, t, '2027-01-01')) assert.ok(s.min < 1440);
});

test('five minutes between 1 and 2, counted from the real time', () => {
  const st = S(), now = ts('2027-01-01', '08:20');
  const slot = C.focus(RX, st, now);
  assert.equal(C.step(RX, slot, st, now).dose.med, 'vigamox');
  st.log[slot.doses[0].key] = now;
  assert.deepEqual([C.step(RX, slot, st, now + 299000).kind, C.step(RX, slot, st, now + 300000).kind], ['wait', 'drop']);
  st.log[slot.doses[1].key] = now + 6 * C.MIN;
  assert.equal(C.step(RX, slot, st, now + 6 * C.MIN).kind, 'done');
});

test('tears wait a full hour after a late Lotemax', () => {
  const st = S(), late = ts('2027-01-01', '08:40');
  st.log['2027-01-01|0|vigamox'] = late - 5 * C.MIN;
  st.log['2027-01-01|0|lotemax'] = late;
  const slot = C.focus(RX, st, ts('2027-01-01', '09:10'));
  assert.equal(slot.doses[0].med, 'tears');
  assert.equal(C.clock(slot.opensAt), '09:40');
  assert.equal(C.step(RX, slot, st, ts('2027-01-01', '09:39')).kind, 'wait');
  assert.equal(C.step(RX, slot, st, ts('2027-01-01', '09:40')).kind, 'drop');
});

test('a late round comes before the tears that follow it', () => {
  const f = C.focus(RX, S(), ts('2027-01-01', '09:30'));
  assert.equal(C.hhmm(f.min), '08:00');
  assert.equal(f.status, 'due');
});

test('missed only after two hours, and never blamed for days before the app', () => {
  const st = (now, o) => C.dayView(RX, S(o), '2027-01-01', now)[0].status;
  assert.equal(st(ts('2027-01-01', '07:59')), 'next');
  assert.equal(st(ts('2027-01-01', '09:59')), 'due');
  assert.equal(st(ts('2027-01-01', '10:00')), 'missed');
  assert.equal(st(ts('2027-01-01', '15:00'), { since: ts('2027-01-01', '14:00') }), 'before');
  assert.deepEqual(C.petals(C.dayView(RX, S(), '2026-12-25', ts('2027-01-01', '08:00'))), Array(4).fill('before'));
});

test('a round that started just before the limit can still be finished', () => {
  const log = { '2027-01-01|0|vigamox': ts('2027-01-01', '09:58') };
  assert.equal(C.dayView(RX, S({ log }), '2027-01-01', ts('2027-01-01', '10:04'))[0].status, 'due');
});

test('after the last round comes tomorrow, and after the last day nothing', () => {
  const st = S();
  for (const s of C.daySlots(RX, '08:00', '2027-01-01')) for (const d of s.doses) st.log[d.key] = s.ts;
  assert.equal(C.focus(RX, st, ts('2027-01-01', '21:30')).day, '2027-01-02');
  assert.deepEqual(C.petals(C.dayView(RX, st, '2027-01-01', ts('2027-01-01', '21:30'))), Array(4).fill('done'));
  assert.equal(C.focus(RX, st, ts('2027-04-22', '09:00')), null);
});

test('clock change in March keeps the local hour', () => {
  for (const d of ['2027-03-25', '2027-03-26', '2027-03-27']) assert.equal(C.clock(C.daySlots(RX, '08:00', d)[0].ts), '08:00');
});

test('changes are announced on the right days', () => {
  assert.deepEqual(C.changesOn(RX, '2027-01-06'), [{ med: 'vigamox', was: 4, now: 0 }]);
  assert.deepEqual(C.changesOn(RX, '2027-01-22'), [{ med: 'lotemax', was: 4, now: 3 }]);
  assert.deepEqual(C.changesOn(RX, '2027-01-10'), []);
});

/* Reads the calendar file back, on its own, and compares every alarm with the schedule. */
function expand(text) {
  const out = [];
  for (const e of text.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1)) {
    const [, y, m, d, h, mi] = e.match(/DTSTART:(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)00/);
    const count = +e.match(/COUNT=(\d+)/)[1];
    assert.equal(e.match(/BEGIN:VALARM/g).length, 1);
    assert.ok(e.includes('TRIGGER:PT0S'));
    const names = Object.keys(RX.meds).filter((k) => e.match(/SUMMARY:(.*)/)[1].includes(RX.meds[k].name));
    for (let i = 0; i < count; i++) out.push(`${C.dayKey(new Date(+y, m - 1, +d + i))} ${h}:${mi} ${names}`);
  }
  return out.sort();
}

test('calendar files hold exactly the scheduled alarms, for each first time', () => {
  for (const t of RX.firstTimes) {
    const want = all.filter((d) => d >= RX.alarmsFrom).flatMap((d) => C.daySlots(RX, t, d))
      .map((s) => `${s.day} ${C.hhmm(s.min)} ${s.doses.map((d) => d.med)}`).sort();
    const text = C.ics(RX, t);
    assert.deepEqual(expand(text), want);
    for (const l of text.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l);
    const uids = text.match(/^UID:.*$/gm);
    assert.equal(new Set(uids).size, uids.length);
  }
});

test('the published calendar files are up to date', () => {
  for (const [name, text] of Object.entries(require('../scripts/build-alarms.js'))) {
    assert.equal(fs.readFileSync(path.join(__dirname, '..', 'alarms', name), 'utf8'), text, `${name}: run npm run build`);
  }
});

test('Hebrew counts', () => {
  assert.equal(C.until(72 * C.MIN), 'בעוד שעה ו־12 דקות');
  assert.equal(C.until(60 * C.MIN), 'בעוד שעה');
  assert.equal(C.dateText('2027-01-05'), '5 בינואר');
});
