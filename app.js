(() => {
  'use strict';
  const C = self.Core, RX = self.RX, Flower = self.Flower, Push = self.Push;
  const KEY = 'lilac.v1';
  const $ = (s, root = document) => root.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  const todayKey = () => C.dayKey(new Date(now()));
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const med = (id) => RX.meds[id];

  /* ---------- state ---------- */

  const blank = { name: '', browser: false, checked: false, first: '', since: 0, log: {}, heard: '', theme: 'auto', voice: false };
  let S = load();
  let tab = 'today', session = null, picked = null, lastStep = '';

  function load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* start clean */ }
    s = { ...blank, ...s };
    if (!RX.firstTimes.includes(s.first)) s.first = '';
    if (!s.log || typeof s.log !== 'object') s.log = {};
    return s;
  }
  function store() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('השמירה נכשלה. אולי הזיכרון בטלפון מלא.'); }
  }
  function save() { store(); syncPush(); }

  /* ---------- reminders ---------- */

  let running = null, again = false;
  function syncPush() {
    const p = S.push;
    if (!p || !p.on || !S.first) return Promise.resolve();
    again = true;
    running = running || (async () => {
      try {
        while (again && S.push === p) {
          again = false;
          const { name, first, since, log } = S;
          await (await caches.open('lilac-state')).put('state', new Response(JSON.stringify({ name, first, since, log })));
          p.rev = Math.max(now(), p.rev + 1);
          store();
          await Push.sync(p, C.pushTimes(RX, S, now()));
        }
        p.failed = false;
      } catch (e) { p.failed = true; }                            // tried again when she opens the app or the network is back
      store();
    })().finally(() => { running = null; });
    return running;
  }

  async function startPush() {
    let answer = 'denied';
    try { answer = await Notification.requestPermission(); } catch (e) { /* same as a no */ }
    if (answer !== 'granted') { toast('ההתראות חסומות. אפשר לאשר אותן בהגדרות הטלפון: עדכונים, טיפות.'); return; }
    const before = S.push;
    S.push = { on: true, id: Push.newId(), rev: 0, failed: false };
    toast('מתחברים');
    await syncPush();
    if (S.push.failed) { S.push = before; store(); render(); toast('אין חיבור לשרת. אפשר לנסות שוב עוד מעט.'); return; }
    S.heard = ''; store(); render(); scrollTo(0, 0); testPush();
  }
  async function stopPush() {
    const { id } = S.push;
    S.push = { on: false }; store(); render();
    toast('ההתראות כבויות. הטלפון לא יזכיר לטפטף.');
    await running;                                                // a sync on its way must not turn them on again
    Push.stop(id).catch(() => {});
  }
  async function testPush() {
    try {
      try { await Push.test(S.push.id); } catch (e) {
        if (e.status !== 410 && e.status !== 404) throw e;
        await syncPush();                                         // gets a new push address
        await Push.test(S.push.id);
      }
      toast('עוד רגע תגיע התראת ניסיון.');
    } catch (e) { toast('ההתראה לא נשלחה. אפשר לנסות שוב עוד כמה שניות.'); }
  }

  const fromLink = (new URLSearchParams(location.hash.slice(1)).get('name') || '').trim().slice(0, 30);
  if (fromLink && !S.name) { S.name = fromLink; save(); }
  const hello = (text) => (S.name ? `${text}, ${esc(S.name)}` : text);

  /* ---------- small parts ---------- */

  const put = (el, html) => { if (el && el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } };
  const no = (id) => `<i class="no no${med(id).no}">${med(id).no}</i>`;
  const names = (slot) => slot.doses.map((d) => med(d.med).name).join(' ואז ');
  const button = (act, text, cls = 'main', extra = '') => `<button class="btn ${cls}" data-act="${act}" ${extra}>${text}</button>`;

  let toastTimer;
  function toast(text, undo) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(text)}</span>${undo ? '<button>ביטול</button>' : ''}`;
    if (undo) $('button', el).onclick = () => { el.classList.remove('on'); undo(); };
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), undo ? 7000 : 3500);
  }

  function theme() {
    const dark = S.theme === 'dark' || (S.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelectorAll('meta[name=theme-color]').forEach((m) => { m.content = dark ? '#1C1428' : '#D9CBEB'; });
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);

  let audio;
  function unlockSound() {
    try { audio = audio || new (self.AudioContext || self.webkitAudioContext)(); audio.resume(); } catch (e) { audio = null; }
  }
  function chime() {
    if (!audio) return;
    [523.25, 659.25, 783.99].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.24;
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 1.6);
    });
  }
  function speak(text) {
    if (!S.voice || !self.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'he-IL'; u.rate = 0.95;
    speechSynthesis.speak(u);
  }

  let lock;
  async function keepScreenOn(on) {
    try {
      if (on && navigator.wakeLock) lock = await navigator.wakeLock.request('screen');
      else if (lock) { await lock.release(); lock = null; }
    } catch (e) { /* the timer still works, the screen may turn off */ }
  }

  /* ---------- first use ---------- */

  function installView() {
    const full = Array.from({ length: C.diffDays(C.startDay(RX), C.endDay(RX)) + 1 }, (_, i) => ({ day: i, petals: ['done', 'done', 'done', 'done'] }));
    return `<div class="page intro">${Flower.branch(full)}
      <h1>${hello('היי')}</h1>
      <p class="lead">כאן נמצאות כל הטיפות שלך עד ${C.dateText(C.endDay(RX))}: מה לטפטף, מתי, וכמה לחכות בין טיפה לטיפה.</p>
      <h2>קודם שמים אותי על מסך הבית</h2>
      <ol class="steps">
        <li>ב־Safari, לוחצים על <b>שיתוף</b> <svg viewBox="0 0 24 24" class="ico"><path d="M12 15V3M7.5 7 12 2.8 16.5 7M7 11H5v10h14V11h-2"/></svg><small>לא רואים אותו? לוחצים קודם על <b>⋯</b></small></li>
        <li>בוחרים <b>הוספה למסך הבית</b> <svg viewBox="0 0 24 24" class="ico"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/></svg></li>
        <li>פותחים את <b>טיפות</b> מהאייקון החדש. משם ממשיכים.</li>
      </ol>
      ${button('browser', 'להמשיך כאן, בלי להתקין', 'quiet')}
    </div>`;
  }

  function checkView() {
    const p = RX.phases;
    return `<div class="page intro">
      <h1>${hello('נעים להכיר')}</h1>
      <p class="lead">לפני שמתחילים, בודקים יחד מול הדף מהמרפאה.</p>
      ${S.name ? '' : '<label class="field">איך קוראים לך?<input id="name" maxlength="30" autocomplete="given-name"></label>'}
      <dl class="facts">
        <div><dt>הניתוח היה</dt><dd>${C.weekday(RX.surgery)}, ${C.dateText(RX.surgery)}</dd></div>
        <div><dt>ויגמוקס עד</dt><dd>${C.dateText(p[0].to)}<small>זה התאריך שכתוב ביד על הדף</small></dd></div>
      </dl>
      ${button('dates-ok', 'שני התאריכים נכונים')}
      ${button('dates-bad', 'משהו לא נכון', 'quiet')}
      <div id="bad" class="note warn" hidden>לא להשתמש בתזכורות עד שהתאריכים מתוקנים. כל הלוח נספר מיום הניתוח. צריך לכתוב למי ששלח לך את הקישור מה התאריך הנכון.</div>
    </div>`;
  }

  function timeView() {
    const pick = picked || '08:00';
    const slots = C.daySlots(RX, pick, todayKey() < C.startDay(RX) ? C.startDay(RX) : todayKey());
    const at = (id) => slots.filter((s) => s.doses.some((d) => d.med === id)).map((s) => C.hhmm(s.min + s.doses.findIndex((d) => d.med === id) * RX.gap)).join(' · ');
    return `<div class="page intro">
      <h1>מתי הסבב הראשון בבוקר?</h1>
      <p class="lead">שאר השעות מסתדרות לבד, לפי הדף.</p>
      <div class="chips" role="radiogroup" aria-label="שעת הסבב הראשון">${RX.firstTimes.map((t) => `<button role="radio" aria-checked="${t === pick}" data-act="pick" data-time="${t}">${t}</button>`).join('')}</div>
      <ul class="plan">${Object.keys(RX.meds).filter((id) => at(id)).map((id) => `<li>${no(id)}<div><b>${med(id).name}</b><span class="hours">${at(id)}</span></div></li>`).join('')}</ul>
      ${button('time-ok', `להתחיל כל יום ב־${pick}`)}
    </div>`;
  }

  const noPush = () => (installed ? 'צריך iOS 16.4 או חדש יותר. באייפון: הגדרות, כללי, עדכון תוכנה.' : 'הן עובדות רק אחרי שמוסיפים את האפליקציה למסך הבית.');

  function pushView() {
    if (!Push.can) return `<div class="page intro"><h1>כאן אין התראות</h1><p class="lead">${noPush()}</p>${button('push-later', 'להמשיך בלי התראות', 'second')}</div>`;
    return `<div class="page intro">
      <h1>נשאר להפעיל את ההתראות</h1>
      <p class="lead">בזמן של כל סבב תגיע התראה. אם הסבב לא סומן, תגיע עוד אחת אחרי 15 דקות. בשבת אין התראות.</p>
      ${button('push-on', 'להפעיל את ההתראות')}
      <p class="small">ההתראות מגיעות רק כשיש לטלפון אינטרנט. לשרת נשלחות רק השעות, בלי שם ובלי תרופות.</p>
      ${button('push-later', 'אחר כך', 'quiet')}
    </div>`;
  }

  /* ---------- today ---------- */

  function greeting() {
    const h = new Date(now()).getHours();
    return h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 21 ? 'ערב טוב' : 'לילה טוב';
  }

  function todayShell() {
    return `<div class="page today">
      <header><div><p id="hello"></p><p id="day"></p></div>
        <button class="round" data-act="theme" aria-label="החלפה בין מסך בהיר לכהה"><svg viewBox="0 0 24 24" class="ico"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/></svg></button></header>
      <div id="bloom"></div><section id="card" class="card"></section><div id="notes"></div>
      <h2 id="listhead"></h2><ul id="list" class="list"></ul></div>`;
  }

  function cardHtml(slot, t) {
    if (!slot) return `<p class="eyebrow">${C.dateText(C.endDay(RX))}</p><h1>הטיפול הסתיים</h1><p>כל הענף מאחורייך. מכאן ממשיכים רק לפי מה שאומרים במרפאה.</p>${button('tab', 'לראות את הענף', 'main', 'data-tab="branch"')}`;
    const st = C.step(RX, slot, S, t);
    const badges = slot.doses.map((d) => no(d.med)).join('');
    if (st.kind === 'wait' && slot.doses.length > 1) {
      return `<p class="eyebrow">באמצע הסבב של ${C.hhmm(slot.min)}</p><h1>${no(st.dose.med)} ${med(st.dose.med).name}</h1><p class="when">${C.until(st.until - t)}</p>${button('start', 'חזרה לטיימר')}`;
    }
    if (st.kind === 'wait') {
      return `<p class="eyebrow">שעה אחרי לוטמקס</p><h1>${badges} ${names(slot)}</h1><p class="when"><b>${C.clock(st.until)}</b> ${C.until(st.until - t)}</p>${button('did', 'כבר טפטפתי', 'quiet')}`;
    }
    if (slot.status === 'due') {
      const late = Math.floor((t - slot.opensAt) / C.MIN);
      return `<p class="eyebrow now">${late < 10 ? 'עכשיו' : `הסבב של ${C.hhmm(slot.min)} מחכה לך`}</p><h1>${badges} ${names(slot)}</h1>${button('start', 'להתחיל')}${button('did', 'כבר טפטפתי', 'quiet')}`;
    }
    const tomorrow = slot.day !== todayKey();
    return `<p class="eyebrow">${tomorrow ? 'סיימת להיום. הטיפות הבאות מחר' : 'הטיפות הבאות'}</p>
      <h1>${badges} ${names(slot)}</h1><p class="when"><b>${C.hhmm(slot.min)}</b> ${tomorrow ? '' : C.until(slot.ts - t)}</p>
      ${slot.ts - t <= C.EARLY * C.MIN ? button('start', 'להתחיל עכשיו') : ''}`;
  }

  /* One message at a time: the most useful one. */
  function noteHtml(view, t) {
    if (todayKey() > C.endDay(RX)) return '';
    if (!S.push || !S.push.on) {
      return Push.can ? `<div class="note"><p><b>ההתראות כבויות.</b> הטלפון לא יזכיר לטפטף.</p>${button('push-on', 'להפעיל עכשיו', 'second')}</div>`
        : `<div class="note"><p><b>כאן אין התראות.</b> ${noPush()}</p></div>`;
    }
    if (Notification.permission !== 'granted') return '<div class="note"><p><b>ההתראות חסומות בטלפון.</b> בהגדרות: עדכונים, טיפות. מפעילים שם עדכונים וצלילים.</p></div>';
    if (S.push.failed) return `<div class="note"><p><b>העדכון האחרון לא הגיע לשרת.</b> בודקים שיש אינטרנט. בינתיים ההתראות מגיעות לפי מה שהיה קודם.</p>${button('push-retry', 'לנסות שוב', 'second')}</div>`;
    if (!S.heard) return `<div class="note"><p>שלחתי התראת ניסיון. היא הגיעה?</p><div class="row">${button('heard-yes', 'כן', 'second')}${button('heard-no', 'לא', 'second')}</div></div>`;
    if (S.heard === 'no') {
      return `<div class="note"><p><b>מסדרים את ההתראות:</b></p><ol><li>הגדרות, עדכונים, טיפות: מפעילים עדכונים וצלילים.</li><li>בודקים שהטלפון לא על שקט ולא במצב ריכוז.</li><li>בודקים שיש אינטרנט.</li></ol>${button('push-test', 'לשלוח שוב', 'second')}</div>`;
    }
    if (/:/.test(S.alarms)) return `<div class="note"><p><b>היומן "טיפות עיניים" כבר לא נחוץ.</b> כדי שלא יהיו התראות כפולות, מסירים אותו: באפליקציה לוח שנה, לוחצים על <b>לוחות שנה</b>, על ⓘ ליד השם, ומסירים.</p>${button('calendar-gone', 'הסרתי', 'second')}</div>`;
    const extra = C.daily(RX, S, todayKey(), t);
    if (extra && extra.status === 'due') return `<div class="note"><p><b>${extra.name}</b> של ${C.hhmm(extra.min)}</p>${button('daily', 'לקחתי', 'second')}</div>`;
    const line = (html) => `<div class="note"><p>${html}</p></div>`;
    const change = (day, c, when) => c.now === 0
      ? `<b>${when} כבר בלי ${med(c.med).name}.</b> לפי הדף, מפסיקים אחרי ${C.dateText(C.addDays(day, -1))}.`
      : `<b>${when} ${med(c.med).name} ${C.times(c.now)}</b> במקום ${c.was}. ההתראות כבר מעודכנות.`;
    const today = todayKey(), next = C.addDays(today, 1);
    if (today > C.startDay(RX)) { const c = C.changesOn(RX, today)[0]; if (c) return line(change(today, c, 'מהיום')); }
    if (next <= C.endDay(RX)) { const c = C.changesOn(RX, next)[0]; if (c) return line(change(next, c, 'ממחר')); }
    if (today === C.endDay(RX)) return line('<b>היום האחרון בלוח.</b> ארבעה עלי כותרת אחרונים.');
    const missed = view.filter((s) => s.status === 'missed').pop();
    if (missed) return line(`הסבב של ${C.hhmm(missed.min)} לא סומן. אם טפטפת, אפשר לסמן ברשימה למטה. אם לא, ממשיכים מהסבב הבא ולא מכפילים.`);
    const y = C.addDays(today, -1);
    if (C.petals(C.dayView(RX, S, y, t)).every((x) => x === 'done')) return line('אתמול נפתחו כל ארבעת עלי הכותרת. הפרח כבר על הענף.');
    return '';
  }

  const STATUS = { done: 'סומן', next: '', due: 'עכשיו', missed: 'לא סומן', before: 'לפני האפליקציה' };

  function renderToday() {
    const t = now(), day = todayKey();
    const view = C.dayView(RX, S, day, t);
    if (!$('#bloom')) $('#app').innerHTML = todayShell() + tabs();
    const starts = [0, 1, 2, 3].map((p) => { const s = view.find((x) => x.petal === p); return s ? C.hhmm(s.min) : ''; });
    const shape = starts.join();
    if ($('#bloom').dataset.shape !== shape) { $('#bloom').innerHTML = view.length ? Flower.big(starts) : ''; $('#bloom').dataset.shape = shape; }
    const n = C.diffDays(C.startDay(RX), day) + 1;
    put($('#hello'), hello(greeting()));
    put($('#day'), view.length ? `${C.weekday(day)}, יום ${n} לטיפות` : C.weekday(day));
    paintFlower(view);
    put($('#card'), cardHtml(C.focus(RX, S, t), t));
    put($('#notes'), noteHtml(view, t));
    put($('#listhead'), view.length ? 'כל התזכורות של היום' : '');
    const rows = view.map((s) => [s.min, `<li><button data-act="petal" data-petal="${s.petal}" class="${s.status}"><b>${C.hhmm(s.min)}</b><span>${s.doses.map((d) => no(d.med)).join('')} ${names(s)}</span><em>${STATUS[s.status]}</em></button></li>`]);
    const x = C.daily(RX, S, day, t);
    if (x) rows.push([x.min, `<li><button data-act="daily" class="${x.status}"><b>${C.hhmm(x.min)}</b><span>${x.name}</span><em>${STATUS[x.status]}</em></button></li>`]);
    put($('#list'), rows.sort((a, b) => a[0] - b[0]).map((r) => r[1]).join(''));
  }

  const SPOT = [[65, -65], [65, 65], [-65, 65], [-65, -65]];
  function paintFlower(view) {
    const svg = $('#flower');
    if (!svg) return;
    C.petals(view).forEach((state, p) => {
      const el = svg.querySelector(`.petal[data-petal="${p}"]`);
      if (el.dataset.state === state) return;
      const falls = el.dataset.state && (state === 'done' || state === 'half');
      const label = { done: 'הושלם', half: 'חלקי', due: 'עכשיו', next: 'בהמשך', missed: 'לא סומן', before: 'לפני האפליקציה', none: '' }[state];
      el.setAttribute('aria-label', `${el.querySelector('text').textContent} ${label}`);
      if (!falls || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.dataset.state = state; return; }
      const drop = $('.fall', svg);                                       // a drop falls on the petal, and it opens
      drop.style.setProperty('--x', `${SPOT[p][0]}px`); drop.style.setProperty('--y', `${SPOT[p][1]}px`);
      drop.classList.remove('go'); void drop.getBoundingClientRect(); drop.classList.add('go');
      setTimeout(() => { el.dataset.state = state; }, 720);
    });
  }

  /* ---------- branch ---------- */

  function lucky(day) {
    if (day === RX.phases[0].to) return 'היום האחרון של ויגמוקס';
    if (day === RX.phases[2].from) return 'חודש מהניתוח';
    if (day === C.endDay(RX)) return 'היום האחרון של הטיפות';
    return '';
  }

  function renderBranch() {
    const t = now(), today = todayKey(), days = [];
    for (let d = C.startDay(RX); d <= C.endDay(RX); d = C.addDays(d, 1)) {
      days.push({ day: d, future: d > today, today: d === today, lucky: !!lucky(d), petals: d > today ? [] : C.petals(C.dayView(RX, S, d, t)) });
    }
    const passed = days.filter((d) => !d.future).length;
    const left = days.length - passed;
    const stats = C.stats(RX, S, t);
    const ids = Object.keys(RX.meds);
    $('#app').innerHTML = `<div class="page branch">
      <h1>${left > 0 ? `עוד ${left === 1 ? 'יום אחד' : left === 2 ? 'יומיים' : left <= 10 ? `${left} ימים` : `${left} יום`}, והענף כולו פורח` : 'הענף כולו פרח'}</h1>
      ${Flower.branch(days)}
      <p id="caption" class="caption">כל פרח הוא יום, וכל עלה כותרת הוא סבב. לחיצה על פרח מספרת עליו.</p>
      <h2>התאריכים שלך</h2>
      <ul class="dates">
        ${RX.phases.map((p, i) => `<li class="${today > p.to ? 'past' : today >= p.from ? 'here' : ''}"><b>${C.dateText(p.from)} עד ${C.dateText(p.to)}</b>${ids.filter((id) => C.countOn(RX, p.from, id)).map((id) => `<span>${no(id)} ${med(id).name}, ${i === 2 && id === 'lotemax' ? 'בוקר, צהריים וערב' : C.times(C.countOn(RX, p.from, id))}</span>`).join('')}</li>`).join('')}
      </ul>
      <h2>סיכום למרפאה</h2>
      <ul class="plan">${ids.filter((id) => stats[id]).map((id) => { const s = stats[id]; const all = s.done + s.missed; return `<li>${no(id)}<div><b>${med(id).name}</b><span>${all ? `סומנו ${s.done} מתוך ${all}` : 'עוד אין סימונים'}</span></div></li>`; }).join('')}</ul>
      ${button('share', 'לשתף את הסיכום', 'second')}
    </div>${tabs()}`;
  }

  function tellDay(day) {
    const p = C.petals(C.dayView(RX, S, day, now()));
    const n = p.filter((x) => x === 'done').length;
    const head = `${C.weekday(day)}, ${C.dateText(day)}`;
    const what = day > todayKey() ? 'עוד לא נפתח' : p.every((x) => x === 'before') ? 'לפני האפליקציה' : `${n} מתוך 4 סבבים`;
    const luck = lucky(day) ? ` <b>${lucky(day)}.</b> לכן יש לו חמישה עלי כותרת. אומרים שלילך כזה מביא מזל.` : '';
    put($('#caption'), `${head}: ${what}.${luck}`);
    document.querySelectorAll('.day.on').forEach((x) => x.classList.remove('on'));
    $(`.day[data-day="${day}"]`).classList.add('on');
  }

  async function share() {
    const stats = C.stats(RX, S, now());
    const text = [`סיכום טיפות${S.name ? ` של ${S.name}` : ''}, נכון ל־${C.dateText(todayKey())}`,
      ...Object.keys(stats).map((id) => `${med(id).name}: סומנו ${stats[id].done} מתוך ${stats[id].done + stats[id].missed}`),
      `(הספירה מ־${C.dateText(C.dayKey(new Date(S.since)))})`].join('\n');
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast('הסיכום הועתק'); }
    } catch (e) { if (e.name !== 'AbortError') toast('השיתוף לא הצליח'); }
  }

  /* ---------- help and settings ---------- */

  function renderMore() {
    const on = (v) => (v ? 'true' : 'false');
    $('#app').innerHTML = `<div class="page more-page">
      <h1>עזרה</h1>
      <details class="more" open><summary>פספסתי סבב</summary><p>ממשיכים מהסבב הבא. לא מכפילים טיפות. אם פספסת כמה סבבים ברצף, מתקשרים למרפאה ושואלים.</p></details>
      <details class="more"><summary>מתי מתקשרים למרפאה מיד</summary><ul><li>כאב חזק, או כאב שמתגבר</li><li>ירידה פתאומית בראייה</li><li>הפרשה, או אודם שמחמיר</li><li>מכה בעין</li></ul><p>המרפאה לא עונה? הולכים למיון עיניים.</p></details>
      <details class="more"><summary>לפני כל טיפה</summary><ul><li>שוטפים ידיים</li><li>קצה הבקבוק לא נוגע בעין</li><li>לא משפשפים את העיניים</li><li>בודקים בעלון אם צריך לנער את הבקבוק</li></ul></details>
      <details class="more"><summary>ההמתנה בין הטיפות</summary><p>5 דקות בין ${no('vigamox')} ויגמוקס ל${no('lotemax')} לוטמקס. שעה בין ${no('lotemax')} לוטמקס ל${no('tears')} דמעות.</p></details>
      <p class="small">האפליקציה מזכירה מה כתוב בדף ולא מחליפה אותו. אם במרפאה אמרו לך משהו אחר, הולכים לפי המרפאה. הכדורים שבדף לא נמצאים כאן. ${RX.daily.name} לא כתוב בדף, והתזכורת עליו נוספה בנפרד.</p>
      <h1>הגדרות</h1>
      <label class="field">הסבב הראשון בבוקר<select id="first">${RX.firstTimes.map((x) => `<option ${x === S.first ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label class="field">השם שלך<input id="name" maxlength="30" value="${esc(S.name)}"></label>
      <button class="switch" role="switch" aria-checked="${on(S.voice)}" data-act="voice"><span>הקראה בקול בזמן הטפטוף<small>כשקשה להסתכל על המסך</small></span><i></i></button>
      ${pushSettings()}
      <div class="field">צבעי המסך<div class="chips three">${[['auto', 'כמו הטלפון'], ['light', 'בהיר'], ['dark', 'כהה']].map(([v, l]) => `<button data-act="set-theme" data-to="${v}" aria-pressed="${on(S.theme === v)}">${l}</button>`).join('')}</div></div>
    </div>${tabs()}`;
  }

  function pushSettings() {
    if (!Push.can) return `<p class="small">אין כאן התראות. ${noPush()}</p>`;
    const on = !!(S.push && S.push.on);
    const how = !on ? 'כבויות. הטלפון לא יזכיר לטפטף.' : S.push.failed ? 'העדכון האחרון לא הגיע לשרת' : 'פועלות. בשבת אין התראות.';
    return `<button class="switch" role="switch" aria-checked="${on}" data-act="${on ? 'push-off' : 'push-on'}"><span>התראות<small>${how}</small></span><i></i></button>${on ? button('push-test', 'לשלוח התראת ניסיון', 'second') + '<p></p>' : ''}`;
  }

  /* ---------- a round, step by step ---------- */

  const sessionSlot = () => C.dayView(RX, S, session.day, now()).find((s) => s.id === session.id);

  function openSession(slot) {
    session = { id: slot.id, day: slot.day };
    lastStep = '';
    unlockSound(); keepScreenOn(true);
    $('#session').hidden = false; $('#app').inert = true;
    renderSession();
  }
  function closeSession() {
    session = null;
    keepScreenOn(false);
    if (self.speechSynthesis) speechSynthesis.cancel();
    $('#session').hidden = true; $('#session').innerHTML = ''; $('#app').inert = false;
    render();
  }

  function renderSession() {
    const t = now(), slot = sessionSlot(), st = C.step(RX, slot, S, t), el = $('#session');
    const key = st.kind + (st.dose ? st.dose.med : '');
    if (key !== lastStep) {
      const waited = lastStep.startsWith('wait');
      lastStep = key;
      const m = st.dose && med(st.dose.med);
      const top = `<div class="bar"><button class="round" data-act="close" aria-label="סגירה"><svg viewBox="0 0 24 24" class="ico"><path d="M5 5l14 14M19 5 5 19"/></svg></button>
        <button class="round wide" data-act="voice" aria-pressed="${S.voice}">${S.voice ? 'הקראה פועלת' : 'להקריא לי'}</button></div>`;
      if (st.kind === 'drop') {
        el.className = `drop s${m.no}`;
        el.innerHTML = `${top}<div class="body"><p class="num">${m.no}</p><h1 tabindex="-1">${m.name}</h1><p class="latin" dir="ltr">${m.latin}</p><p>בכל עין שנותחה</p></div><button class="tap" data-act="dropped">טפטפתי</button>`;
        if (waited) chime();
        speak(`${waited ? 'הזמן עבר. ' : ''}${m.name}, בכל עין שנותחה.`);
      } else if (st.kind === 'wait') {
        el.className = 'wait';
        el.innerHTML = `${top}<div class="body"><div class="dial"><svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="88"/><circle id="arc" cx="100" cy="100" r="88" pathLength="1"/></svg><p id="clock"></p></div><h1 tabindex="-1">ואז ${m.name}</h1><p>${S.push && S.push.on && !S.push.failed ? 'אפשר לעצום עיניים, וגם לנעול את הטלפון: כשהזמן עובר תגיע תזכורת.' : 'אפשר לעצום עיניים. יישמע צליל כשהזמן עובר, אם המסך נשאר פתוח.'}</p></div>`;
        speak(`עכשיו מחכים ${RX.gap} דקות, ואז ${m.name}.`);
      } else {
        const next = C.focus(RX, S, t);
        const text = next ? `${names(next)} ${next.day === todayKey() ? '' : 'מחר '}ב־${C.clock(Math.max(next.opensAt || 0, next.ts))}` : '';
        el.className = 'fin';
        el.innerHTML = `${top}<div class="body"><h1 tabindex="-1">זהו, הסבב נגמר</h1>${text ? `<p>הטיפות הבאות: ${text}</p>` : ''}</div><button class="tap" data-act="close">לראות את הפרח</button>`;
        speak('זהו, הסבב נגמר.');
      }
      $('h1', el).focus({ preventScroll: true });
    }
    if (st.kind === 'wait') {
      const s = Math.max(0, Math.ceil((st.until - t) / 1000));
      $('#clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      $('#arc').style.strokeDashoffset = String(1 - Math.min(1, Math.max(0, (st.until - t) / (st.until - st.from))));
    }
  }

  /* ---------- marking ---------- */

  function change(fn, text) {
    const before = { ...S.log };
    fn();
    save(); render();
    if (text) toast(text, () => { S.log = before; save(); render(); });
  }

  function openSheet(petal) {
    const el = $('#sheet');
    const t = now(), view = C.dayView(RX, S, todayKey(), t).filter((s) => s.petal === petal);
    el.innerHTML = `<h2>הסבב של ${C.hhmm(view[0].min)}</h2>${view.map((s) => s.doses.map((d, i) => {
      const early = s.ts - t > C.EARLY * C.MIN;
      return `<button class="tick" role="checkbox" aria-checked="${!!S.log[d.key]}" data-act="toggle" data-slot="${s.id}" data-key="${d.key}" data-petal="${petal}" ${early && !S.log[d.key] ? 'disabled' : ''}>${no(d.med)}<span>${med(d.med).name}<small>${C.hhmm(s.min + i * RX.gap)}</small></span><i></i></button>`;
    }).join('')).join('')}<button class="btn second" data-act="sheet-close">סגירה</button>`;
    if (!el.open) el.showModal();
  }

  /* ---------- routing ---------- */

  function tabs() {
    const item = (id, label, d) => `<button data-act="tab" data-tab="${id}" aria-current="${tab === id ? 'page' : 'false'}"><svg viewBox="0 0 24 24" class="ico">${d}</svg>${label}</button>`;
    return `<nav>${item('today', 'היום', '<path d="M12 3c3.6 4.6 6 7.7 6 11a6 6 0 0 1-12 0c0-3.3 2.4-6.4 6-11Z"/>')}${item('branch', 'הענף', '<path d="M12 21V11M12 15c4 0 7-2 7-6-4 0-7 2-7 6ZM12 12c0-4-2-7-6-8 0 5 2 8 6 8Z"/>')}${item('more', 'עזרה והגדרות', '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1 .9-1 1.7M12 16.6v.1"/>')}</nav>`;
  }

  function render() {
    const setup = !installed && !S.browser ? installView : !S.checked ? checkView : !S.first ? timeView : !S.push ? pushView : null;
    document.body.classList.toggle('setup', !!setup);
    if (setup) { $('#app').innerHTML = setup(); return; }
    if (tab === 'today') renderToday(); else if (tab === 'branch') renderBranch(); else renderMore();
  }

  const acts = {
    browser() { S.browser = true; save(); render(); },
    'dates-ok'() { const n = $('#name'); if (n) S.name = n.value.trim().slice(0, 30); S.checked = true; save(); render(); scrollTo(0, 0); },
    'dates-bad'() { $('#bad').hidden = false; $('#bad').scrollIntoView({ behavior: 'smooth' }); },
    pick(b) { picked = b.dataset.time; render(); $(`[data-time="${picked}"]`).focus(); },
    'time-ok'() { S.first = picked || '08:00'; S.since = S.since || now(); save(); render(); scrollTo(0, 0); },
    'heard-yes'() { S.heard = 'yes'; save(); render(); toast('מעולה. מכאן אני מזכיר בזמן.'); },
    'heard-no'() { S.heard = 'no'; save(); render(); },
    'push-on'() { startPush(); },
    'push-later'() { S.push = { on: false }; store(); render(); scrollTo(0, 0); },
    'push-retry'() { syncPush().then(render); },
    'push-off'() { stopPush(); },
    'push-test'() { S.heard = ''; store(); render(); testPush(); },
    'calendar-gone'() { delete S.alarms; store(); render(); },
    theme() { S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; save(); theme(); },
    'set-theme'(b) { S.theme = b.dataset.to; save(); theme(); render(); },
    voice() { S.voice = !S.voice; save(); if (session) { lastStep = ''; renderSession(); } else render(); },
    tab(b) { tab = b.dataset.tab; $('#app').innerHTML = ''; render(); scrollTo(0, 0); },
    start() { const s = C.focus(RX, S, now()); if (s) openSession(s); },
    did() {
      const s = C.focus(RX, S, now()), t = now();
      change(() => s.doses.forEach((d) => { S.log[d.key] = S.log[d.key] || t; }), `סומן: ${names(s)}`);
    },
    dropped() {
      const st = C.step(RX, sessionSlot(), S, now());
      if (st.kind !== 'drop') return;
      S.log[st.dose.key] = now(); save(); renderSession();
    },
    close() { closeSession(); },
    petal(b) { openSheet(+b.dataset.petal); },
    toggle(b) {
      const slot = C.dayView(RX, S, b.dataset.slot.split('|')[0], now()).find((s) => s.id === b.dataset.slot);
      if (S.log[b.dataset.key]) delete S.log[b.dataset.key];
      else S.log[b.dataset.key] = slot.status === 'missed' || slot.status === 'before' ? slot.ts : now();      // an old dose must not delay the next one
      save(); render(); openSheet(+b.dataset.petal);
    },
    daily() {
      const x = C.daily(RX, S, todayKey(), now());
      change(() => { if (S.log[x.key]) delete S.log[x.key]; else S.log[x.key] = now(); }, `${x.status === 'done' ? 'הסימון ירד' : 'סומן'}: ${x.name}`);
    },
    'sheet-close'() { $('#sheet').close(); },
    share,
  };

  document.addEventListener('click', (e) => {
    if (e.target.id === 'sheet') { e.target.close(); return; }
    const day = e.target.closest('.day');
    if (day) { tellDay(day.dataset.day); return; }
    const b = e.target.closest('[data-act]');
    if (b && acts[b.dataset.act] && !b.disabled) acts[b.dataset.act](b);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.petal')) { e.preventDefault(); acts.petal(e.target); }
    if (e.key === 'Escape' && session) closeSession();
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'first') { S.first = e.target.value; store();
      syncPush().then(() => { render(); toast(!S.push.on ? 'השעות השתנו.' : S.push.failed ? 'השעות השתנו, אבל העדכון לא הגיע לשרת.' : 'השעות השתנו, וגם ההתראות.'); });
    }
    if (e.target.id === 'name' && S.checked) { S.name = e.target.value.trim().slice(0, 30); save(); }
  });

  /* ---------- time goes on ---------- */

  setInterval(() => { if (session) renderSession(); }, 500);
  setInterval(() => { if (!session && tab === 'today' && !document.body.classList.contains('setup')) renderToday(); }, 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    syncPush();
    if (session) { keepScreenOn(true); renderSession(); } else if (tab !== 'more') render();
  });

  addEventListener('online', syncPush);

  theme(); render(); syncPush();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
