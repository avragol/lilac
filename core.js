/* Pure schedule logic. No DOM, no storage. Runs in the browser and in node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MIN = 60000;
  const WINDOW = 120;   // minutes: half of a 4-hour round. After this a dose is "missed"
  const EARLY = 20;     // minutes: a round may start this early

  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayKey(d); };
  function addMonths(s, n) {
    const d = parseDay(s), date = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return dayKey(d);
  }
  const utc = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
  const at = (day, min) => { const d = parseDay(day); d.setHours(0, min, 0, 0); return d.getTime(); };
  const hhmm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const clock = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  const startDay = (rx) => rx.phases[0].from;
  const endDay = (rx) => rx.phases[rx.phases.length - 1].to;
  const phaseOn = (rx, day) => rx.phases.find((p) => day >= p.from && day <= p.to) || null;

  /* One day: [{ id, day, min, ts, petal, doses: [{ key, med }] }] */
  function daySlots(rx, first, day) {
    const phase = phaseOn(rx, day);
    if (!phase) return [];
    return phase.slots.map(([offset, petal, meds]) => {
      const min = toMin(first) + offset;
      return {
        id: `${day}|${offset}`, day, min, ts: at(day, min), petal,
        doses: meds.map((med) => ({ key: `${day}|${offset}|${med}`, med })),
      };
    });
  }

  function countOn(rx, day, med) {
    const p = phaseOn(rx, day);
    return p ? p.slots.filter((s) => s[2].includes(med)).length : 0;
  }

  /*
   * Adds to each slot: opensAt (tears wait one hour after the real time of Lotemax) and
   * status: done | next | due | missed | before (from before she started to use the app).
   */
  function withStatus(rx, slots, state, now) {
    return slots.map((s, i) => {
      let opensAt = s.ts;
      if (s.doses[0].med === 'tears') {
        for (const p of slots) {
          for (const d of p.doses) {
            const t = d.med === 'lotemax' && state.log[d.key];
            if (t && p.ts < s.ts && t < s.ts + WINDOW * MIN) opensAt = Math.max(opensAt, t + rx.tearsGap * MIN);
          }
        }
      }
      const again = slots.slice(i + 1).find((x) => x.doses[0].med === s.doses[0].med);
      const begun = Math.max(0, ...s.doses.map((d) => state.log[d.key] || 0));      // a started round stays open
      const until = Math.min(Math.max(s.ts, opensAt, begun) + WINDOW * MIN, again ? again.ts : Infinity);
      let status;
      if (s.doses.every((d) => state.log[d.key])) status = 'done';
      else if (now < s.ts) status = 'next';
      else if (now < until) status = 'due';
      else status = s.ts < state.since - 30 * MIN ? 'before' : 'missed';
      return { ...s, opensAt, status };
    });
  }

  const dayView = (rx, state, day, now) => withStatus(rx, daySlots(rx, state.first, day), state, now);

  /* The slot to act on: the oldest open one, else the next one. Null when the treatment is over. */
  function focus(rx, state, now) {
    const today = dayKey(new Date(now));
    const list = dayView(rx, state, today, now);
    const open = list.find((s) => s.status === 'due') || list.find((s) => s.status === 'next');
    if (open) return open;
    const next = today < startDay(rx) ? startDay(rx) : addDays(today, 1);
    return daySlots(rx, state.first, next).length ? dayView(rx, state, next, now)[0] : null;
  }

  /* What to do inside a slot: a drop to take, a wait, or finished. */
  function step(rx, slot, state, now) {
    const i = slot.doses.findIndex((d) => !state.log[d.key]);
    if (i < 0) return { kind: 'done' };
    const dose = slot.doses[i];
    const until = i > 0 ? state.log[slot.doses[i - 1].key] + rx.gap * MIN : slot.opensAt > slot.ts ? slot.opensAt : 0;
    return until > now ? { kind: 'wait', dose, until, from: until - (i > 0 ? rx.gap : rx.tearsGap) * MIN } : { kind: 'drop', dose };
  }

  /* The four petals of one day: done | half | due | next | missed | before */
  function petals(view) {
    return [0, 1, 2, 3].map((p) => {
      const st = view.filter((s) => s.petal === p).map((s) => s.status);
      if (!st.length) return 'none';
      if (st.every((x) => x === 'done')) return 'done';
      if (st.includes('due')) return 'due';
      if (st.includes('missed')) return 'missed';
      if (st.includes('done')) return 'half';
      return st.includes('next') ? 'next' : 'before';
    });
  }

  /* When a slot asks for its next drop: five minutes after the first drop of the round, else its hour. */
  function opens(rx, state, s) {
    const i = s.doses.findIndex((d) => !state.log[d.key]);
    return i > 0 ? state.log[s.doses[i - 1].key] + rx.gap * MIN : s.opensAt || s.ts;
  }

  /*
   * When the server should send a push: at the time of each round, and 15 minutes later. After the
   * five-minute wait it is one minute late, so the timer on the screen comes first.
   * Marking a round takes its times off the list.
   */
  function pushTimes(rx, state, now) {
    const out = new Set(), today = dayKey(new Date(now)), from = addDays(today, -1);      // late tears can pass midnight
    for (let d = from > startDay(rx) ? from : startDay(rx); d <= endDay(rx); d = addDays(d, 1)) {
      for (const s of d <= today ? dayView(rx, state, d, now) : daySlots(rx, state.first, d)) {
        if (s.doses.every((x) => state.log[x.key])) continue;
        const open = opens(rx, state, s);
        out.add(state.log[s.doses[0].key] ? open + MIN : open);
        out.add(open + 15 * MIN);
      }
    }
    return [...out].filter((t) => t > now).sort((a, b) => a - b);
  }

  /* The text of a push, from what is true on the phone at this moment. It names the drops that opened last. */
  function message(rx, state, now) {
    const name = (d) => rx.meds[d.med].name;
    const left = (s) => s.doses.filter((d) => !state.log[d.key]).map(name).join(' ואז ');
    const you = state.name ? `${state.name}, ` : '';
    const soon = now + MIN, today = dayKey(new Date(now));                  // the clock of the phone can be a little behind
    const due = [addDays(today, -1), today].flatMap((d) => dayView(rx, state, d, soon))
      .filter((s) => s.status === 'due' && opens(rx, state, s) <= soon)
      .sort((a, b) => opens(rx, state, b) - opens(rx, state, a));
    if (!due.length) {
      const next = focus(rx, state, now);
      if (!next) return { title: 'הטיפול הסתיים', body: 'אין יותר תזכורות.' };
      return { title: 'הכול מסומן', body: `הטיפות הבאות: ${left(next)} ב־${clock(opens(rx, state, next))}.` };
    }
    const [s, older] = due, open = opens(rx, state, s);
    const also = older ? ` גם הסבב של ${hhmm(older.min)} עוד לא סומן.` : '';
    if (now >= open + 10 * MIN) return { title: `${you}הסבב של ${hhmm(s.min)} עוד לא סומן`, body: `${left(s)}. כבר טפטפת? אפשר לסמן באפליקציה.${also}` };
    const why = state.log[s.doses[0].key] ? `עברו ${rx.gap} דקות מאז ${name(s.doses[0])}.` : s.opensAt > s.ts ? 'עברה שעה מאז לוטמקס.' : `הסבב של ${hhmm(s.min)}.`;
    return { title: `${you}עכשיו ${left(s)}`, body: why + also };
  }

  function changesOn(rx, day) {
    return Object.keys(rx.meds)
      .map((med) => ({ med, was: countOn(rx, addDays(day, -1), med), now: countOn(rx, day, med) }))
      .filter((c) => c.was !== c.now);
  }

  function stats(rx, state, now) {
    const by = {};
    const today = dayKey(new Date(now));
    for (let d = startDay(rx); d <= endDay(rx) && d <= today; d = addDays(d, 1)) {
      for (const s of dayView(rx, state, d, now)) {
        for (const x of s.doses) {
          const m = (by[x.med] = by[x.med] || { done: 0, missed: 0 });
          if (state.log[x.key]) m.done++;
          else if (s.status === 'missed') m.missed++;
        }
      }
    }
    return by;
  }

  /* ---------- Hebrew ---------- */

  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const dateText = (s) => { const d = parseDay(s); return `${d.getDate()} ב${MONTHS[d.getMonth()]}`; };
  const weekday = (s) => { const n = parseDay(s).getDay(); return n === 6 ? 'שבת' : `יום ${DAYS[n]}`; };
  const times = (n) => (n === 1 ? 'פעם ביום' : n === 2 ? 'פעמיים ביום' : `${n} פעמים ביום`);
  function until(ms) {
    const m = Math.max(0, Math.ceil(ms / MIN));
    if (m < 1) return 'עכשיו';
    if (m === 1) return 'בעוד דקה';
    if (m === 2) return 'בעוד שתי דקות';
    if (m < 60) return `בעוד ${m} דקות`;
    const h = Math.floor(m / 60), r = m % 60;
    const ht = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
    return `בעוד ${ht}${r === 0 ? '' : r === 1 ? ' ודקה' : r === 2 ? ' ושתי דקות' : ` ו־${r} דקות`}`;
  }

  return {
    MIN, WINDOW, EARLY, dayKey, parseDay, addDays, addMonths, diffDays, at, hhmm, toMin, clock,
    startDay, endDay, phaseOn, daySlots, countOn, dayView, focus, step, petals, pushTimes, message, changesOn, stats,
    dateText, weekday, times, until,
  };
});
