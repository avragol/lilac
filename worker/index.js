/*
 * Sends a push at the times a phone asked for.
 * It stores only the push address of the phone and a list of times. No name, no medicine, no history.
 */
import { DurableObject } from 'cloudflare:workers';
import { untilShabbat } from './shabbat.js';
import { isPushService, send } from './webpush.js';

const MAX_PHONES = 5;               // a private app: a few phones, not a public service
const MAX_TIMES = 2000;
const MAX_BODY = 64 * 1024;
const MIN = 60000, DAY = 24 * 60 * MIN;

const reply = (status, data, origin) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' },
});

export default {
  async fetch(request, env) {
    const say = (status, data) => reply(status, data, env.ORIGIN);
    if (request.headers.get('Origin') !== env.ORIGIN) return say(403, { error: 'origin' });
    if (request.method === 'OPTIONS') return say(200, {});
    const action = new URL(request.url).pathname.slice(1);
    if (request.method !== 'POST' || !['sync', 'stop', 'test'].includes(action)) return say(404, { error: 'not found' });
    const text = await request.text();
    if (text.length > MAX_BODY) return say(413, { error: 'too long' });
    let data;
    try { data = JSON.parse(text); } catch (e) { return say(400, { error: 'json' }); }
    if (!data || !/^[0-9a-f]{32}$/.test(data.id)) return say(400, { error: 'id' });
    const [status, body] = await env.PUSH.get(env.PUSH.idFromName('main'))[action](data);
    return say(status, body);
  },
};

export class Push extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS phones (id TEXT PRIMARY KEY, sub TEXT NOT NULL, times TEXT NOT NULL, rev INTEGER NOT NULL, seen INTEGER NOT NULL, tested INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, gone INTEGER NOT NULL DEFAULT 0, born INTEGER NOT NULL)');
  }

  phones() { return this.sql.exec('SELECT * FROM phones').toArray().map((p) => ({ ...p, sub: JSON.parse(p.sub), times: JSON.parse(p.times) })); }

  async plan() {
    const next = Math.min(...this.phones().map((p) => p.times[0] ?? Infinity));
    if (next === Infinity) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 1000));
  }

  /* The phone always sends its full list, so a repeated or a lost call does no harm. */
  async sync({ id, rev, sub, times }) {
    const now = Date.now();
    if (!Number.isSafeInteger(rev) || rev < 0) return [400, { error: 'rev' }];
    if (!sub || !isPushService(sub.endpoint) || sub.endpoint.length > 1000 || !/^[\w-]{87}$/.test(sub.p256dh) || !/^[\w-]{22}$/.test(sub.auth)) return [400, { error: 'subscription' }];
    if (!Array.isArray(times) || times.length > MAX_TIMES || !times.every((t) => Number.isSafeInteger(t) && t < now + 200 * DAY)) return [400, { error: 'times' }];
    const phones = this.phones();
    const known = phones.find((p) => p.id === id);
    if (known && known.gone && known.sub.endpoint === sub.endpoint) return [410, { error: 'gone' }];      // the app then asks for a new address
    if (known && rev <= known.rev) return [200, { ok: true, old: true }];
    if (!known) {
      const others = phones.filter((p) => p.sub.endpoint !== sub.endpoint && !p.gone);
      if (others.length >= MAX_PHONES) {
        const quiet = others.filter((p) => p.seen < now - 14 * DAY).sort((a, b) => a.seen - b.seen)[0];
        if (!quiet) return [409, { error: 'full' }];
        this.sql.exec('DELETE FROM phones WHERE id = ?', quiet.id);
      }
    }
    for (const p of phones) if (p.id !== id && p.sub.endpoint === sub.endpoint) this.sql.exec('DELETE FROM phones WHERE id = ?', p.id);
    this.sql.exec('DELETE FROM phones WHERE gone = 1 AND seen < ?', now - 14 * DAY);
    const list = [...new Set(times)].filter((t) => t > now).sort((a, b) => a - b);
    if (!list.length) return this.stop({ id });                        // the treatment is over: forget this phone
    this.sql.exec(`INSERT INTO phones (id, sub, times, rev, seen, born) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET sub = excluded.sub, times = excluded.times, rev = excluded.rev, seen = excluded.seen, tries = 0, gone = 0, born = excluded.born`,
    id, JSON.stringify({ endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }), JSON.stringify(list), rev, now, known && known.sub.endpoint === sub.endpoint ? known.born : now);
    await this.plan();
    return [200, { ok: true, count: list.length }];
  }

  async stop({ id }) {
    this.sql.exec('DELETE FROM phones WHERE id = ?', id);
    await this.plan();
    return [200, { ok: true }];
  }

  async test({ id }) {
    const phone = this.phones().find((p) => p.id === id);
    if (!phone) return [404, { error: 'unknown phone' }];
    if (phone.gone) return [410, { error: 'gone' }];
    if (phone.tested > Date.now() - 10000) return [429, { error: 'wait' }];
    this.sql.exec('UPDATE phones SET tested = ? WHERE id = ?', Date.now(), id);
    const status = await this.push(phone, true);
    return [status >= 200 && status < 300 ? 200 : status === 404 || status === 410 ? 410 : 502, { status }];
  }

  async push(phone, test) {
    // The phone writes the real text itself. This text is shown only if it cannot.
    const payload = {
      web_push: 8030, mutable: true, test,
      notification: { title: test ? 'ההתראות עובדות' : 'זמן לבדוק את הטיפות', body: test ? '' : 'באפליקציה רואים מה לטפטף עכשיו.', lang: 'he', dir: 'rtl', navigate: this.env.APP },
    };
    try {
      let status;
      // Google answers 410 for the first ten seconds or so of a new address, so a young address gets more tries
      for (let i = 0; i < 6; i++) {
        if (i) await new Promise((r) => setTimeout(r, 4000));
        const left = test ? Infinity : untilShabbat(Date.now());
        if (!left) return 204;                                        // Shabbat: nothing is sent, and nothing is tried again
        // A phone without internet gets the push up to an hour later, but never after Shabbat came in
        status = await send(phone.sub, payload, JSON.parse(this.env.VAPID_JWK), this.env.APP, Math.min(3600, Math.floor(left / 1000)));
        if ((status !== 404 && status !== 410) || phone.born < Date.now() - MIN) break;
      }
      if (status === 404 || status === 410) this.sql.exec("UPDATE phones SET gone = 1, tested = 0, times = '[]' WHERE id = ? AND rev = ?", phone.id, phone.rev);
      return status;
    } catch (e) { return 0; }
  }

  async alarm() {
    const now = Date.now();
    for (const phone of this.phones()) {
      const due = phone.times.filter((t) => t <= now);
      if (!due.length) continue;
      let later = phone.times.filter((t) => t > now), tries = 0;
      const fresh = due[due.length - 1] > now - 60 * MIN;              // after a long outage, an old reminder only confuses
      const status = fresh ? await this.push(phone, false) : 200;
      if ((status === 0 || status === 429 || status >= 500) && phone.tries < 3) { tries = phone.tries + 1; later = [Date.now() + tries * MIN, ...later].sort((a, b) => a - b); }
      // A sync may have come in while the push was on its way. Its list is newer, so it wins.
      if (status === 404 || status === 410) continue;
      if (later.length) this.sql.exec('UPDATE phones SET times = ?, tries = ? WHERE id = ? AND rev = ?', JSON.stringify(later), tries, phone.id, phone.rev);
      else this.sql.exec('DELETE FROM phones WHERE id = ? AND rev = ?', phone.id, phone.rev);
    }
    await this.plan();
  }
}
