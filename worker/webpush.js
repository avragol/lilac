/* Web Push from a Worker: message encryption (RFC 8291) and server identity (RFC 8292). */
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const raw = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/* `fixed` exists only so that a test can use the example of the RFC. */
export async function encrypt(text, p256dh, auth, fixed) {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = (fixed && fixed.pair) || await crypto.subtle.generateKey(curve, true, ['deriveBits']);
  const salt = (fixed && fixed.salt) || crypto.getRandomValues(new Uint8Array(16));
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const theirs = raw(p256dh);
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) }, pair.privateKey, 256));
  const ikm = await hkdf(raw(auth), shared, join(enc.encode('WebPush: info\0'), theirs, mine), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, body);
}

export async function identity(endpoint, jwk, subject, now) {
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o) => b64(enc.encode(JSON.stringify(o)));
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(claim));
  const pub = b64(join(new Uint8Array([4]), raw(jwk.x), raw(jwk.y)));
  return `vapid t=${claim}.${b64(sig)}, k=${pub}`;
}

/* Only the real push services, so nobody can make this server call another address. */
export function isPushService(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username
      && (/(^|\.)push\.apple\.com$/.test(u.hostname) || u.hostname === 'fcm.googleapis.com'
        || u.hostname === 'updates.push.services.mozilla.com' || /\.notify\.windows\.com$/.test(u.hostname));
  } catch (e) { return false; }
}

export async function send(sub, payload, jwk, subject, seconds) {
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      Authorization: await identity(sub.endpoint, jwk, subject, Date.now()),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      TTL: String(seconds), Urgency: 'high',      // no Topic header: Google then delays messages and drops some of them
    },
    body: await encrypt(JSON.stringify(payload), sub.p256dh, sub.auth),
  });
  await res.body?.cancel();
  return res.status;
}
