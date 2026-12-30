process.env.TZ = 'Asia/Jerusalem';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { encrypt, identity, isPushService } from '../worker/webpush.js';
const require = createRequire(import.meta.url);
const C = require('../core.js'), RX = require('../rx.js');

const raw = (s) => Buffer.from(s, 'base64url');
const ts = (day, t) => C.at(day, C.toMin(t));
const S = (log = {}) => ({ name: 'נועה', first: '08:00', log, since: ts('2026-12-31', '07:00') });
const clocks = (st, now) => C.pushTimes(RX, st, now).filter((t) => t < ts('2027-01-02', '00:00')).map(C.clock);

test('encryption gives the exact bytes of the example in RFC 8291', async () => {
  const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const curve = { name: 'ECDH', namedCurve: 'P-256' }, b = raw(pub);
  const jwk = { kty: 'EC', crv: 'P-256', x: b.subarray(1, 33).toString('base64url'), y: b.subarray(33).toString('base64url') };
  const pair = {
    publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []),
    privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, curve, true, ['deriveBits']),
  };
  const out = await encrypt('When I grow up, I want to be a watermelon',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { pair, salt: new Uint8Array(raw('DGv6ra1nlYgDCS1FRnbzlw')) });
  assert.equal(Buffer.from(out).toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABB' + pub.slice(0, 0) + Buffer.concat([b, raw('8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ')]).toString('base64url'));
});

test('the server identity has a valid signature', async () => {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const head = await identity('https://web.push.apple.com/abc', await crypto.subtle.exportKey('jwk', k.privateKey), 'https://x.example/', 1e12);
  const [, jwt] = head.match(/^vapid t=([\w.-]+), k=[\w-]{87}$/);
  const [h, c, s] = jwt.split('.');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k.publicKey, raw(s), Buffer.from(`${h}.${c}`)));
  assert.deepEqual(JSON.parse(raw(c)), { aud: 'https://web.push.apple.com', exp: 1e9 + 43200, sub: 'https://x.example/' });
});

test('the server calls push services only', () => {
  for (const ok of ['https://web.push.apple.com/a', 'https://fcm.googleapis.com/fcm/send/a']) assert.ok(isPushService(ok), ok);
  for (const bad of ['http://web.push.apple.com/a', 'https://web.push.apple.com.evil.com/a', 'https://evilpush.apple.com.co/', 'https://xpush.apple.com/', 'https://a@localhost/', 'https://web.push.apple.com:8443/', 'x', undefined]) assert.ok(!isPushService(bad), bad);
});

test('push times: at each round, and 15 minutes later', () => {
  assert.deepEqual(clocks(S(), ts('2027-01-01', '07:00')), ['08:00', '08:15', '09:05', '09:20', '12:00', '12:15', '13:05', '13:20', '16:00', '16:15', '17:05', '17:20', '20:00', '20:15', '21:05', '21:20']);
});

test('every round of the sheet has a push at its exact time, for each first time', () => {
  const now = ts('2026-12-31', '05:00');
  for (const first of RX.firstTimes) {
    const got = new Set(C.pushTimes(RX, { ...S(), first }, now)), want = [];
    for (let d = '2026-12-31'; d <= C.endDay(RX); d = C.addDays(d, 1)) want.push(...C.daySlots(RX, first, d).map((s) => s.ts));
    assert.equal(want.length, 806);
    for (const t of want) { assert.ok(got.has(t), new Date(t).toString()); assert.ok(got.has(t + 15 * C.MIN)); }
    assert.equal(got.size, 1612);
    assert.ok(got.size < 2000);                                   // the limit of the server
  }
});

test('push times follow what she marks', () => {
  const st = S(), t = ts('2027-01-01', '08:20');
  st.log['2027-01-01|0|vigamox'] = t;
  assert.deepEqual(clocks(st, t).slice(0, 3), ['08:26', '08:40', '09:05']);      // Lotemax, one minute after the wait
  st.log['2027-01-01|0|lotemax'] = t + 6 * C.MIN;
  assert.deepEqual(clocks(st, t + 6 * C.MIN).slice(0, 3), ['09:26', '09:41', '12:00']);      // late tears
  for (const s of C.daySlots(RX, '08:00', '2027-01-01')) for (const d of s.doses) st.log[d.key] = s.ts;
  assert.deepEqual(clocks(st, t), []);
});

test('late tears after midnight still get a push with the right text', () => {
  const st = { ...S(), first: '10:00' }, t = ts('2027-01-01', '23:10');
  st.log['2027-01-01|720|vigamox'] = t - 6 * C.MIN; st.log['2027-01-01|720|lotemax'] = t;
  const open = t + 60 * C.MIN;
  assert.equal(C.clock(open), '00:10');
  assert.ok(C.pushTimes(RX, st, t).includes(open));
  assert.ok(C.pushTimes(RX, st, open + C.MIN).includes(open + 15 * C.MIN), 'and a sync after midnight keeps the second one');
  assert.equal(C.message(RX, st, open).title, 'נועה, עכשיו דמעות מלאכותיות');
});

test('the text says what is true now', () => {
  const st = S(), at = (t) => { const m = C.message(RX, st, ts('2027-01-01', t)); return `${m.title} | ${m.body}`; };
  assert.equal(at('08:00'), 'נועה, עכשיו ויגמוקס ואז לוטמקס | הסבב של 08:00.');
  assert.equal(at('07:59'), at('08:00'));                         // the clock of the phone is a little behind
  assert.equal(at('08:15'), 'נועה, הסבב של 08:00 עוד לא סומן | ויגמוקס ואז לוטמקס. כבר טפטפת? אפשר לסמן באפליקציה.');
  assert.equal(at('09:05'), 'נועה, עכשיו דמעות מלאכותיות | הסבב של 09:05. גם הסבב של 08:00 עוד לא סומן.');      // the drops of now come first
  st.log['2027-01-01|0|vigamox'] = ts('2027-01-01', '08:20');
  assert.equal(at('08:26'), 'נועה, עכשיו לוטמקס | עברו 5 דקות מאז ויגמוקס.');
  assert.equal(at('08:40'), 'נועה, הסבב של 08:00 עוד לא סומן | לוטמקס. כבר טפטפת? אפשר לסמן באפליקציה.');
  st.log['2027-01-01|0|lotemax'] = ts('2027-01-01', '08:26');
  assert.equal(at('08:40'), 'הכול מסומן | הטיפות הבאות: דמעות מלאכותיות ב־09:26.');
  assert.equal(at('09:26'), 'נועה, עכשיו דמעות מלאכותיות | עברה שעה מאז לוטמקס.');
  assert.equal(at('09:41'), 'נועה, הסבב של 09:05 עוד לא סומן | דמעות מלאכותיות. כבר טפטפת? אפשר לסמן באפליקציה.');
  st.log['2027-01-01|65|tears'] = ts('2027-01-01', '09:42');
  assert.equal(at('09:50'), 'הכול מסומן | הטיפות הבאות: ויגמוקס ואז לוטמקס ב־12:00.');
});

test('every push of the whole treatment names the drops of its own hour, also when nothing is ever marked', () => {
  const st = S();
  for (let d = '2026-12-31'; d <= C.endDay(RX); d = C.addDays(d, 1)) {
    for (const s of C.daySlots(RX, '08:00', d)) {
      const names = s.doses.map((x) => RX.meds[x.med].name).join(' ואז ');
      assert.equal(C.message(RX, st, s.ts).title, `נועה, עכשיו ${names}`, s.id);
      assert.ok(C.message(RX, st, s.ts + 15 * C.MIN).body.startsWith(`${names}. כבר`), s.id);
    }
  }
});
