/* Reminders. The server gets only the push address of this phone and a list of times. */
(function () {
  'use strict';
  const SERVER = 'https://lilac-push.lilac-drops.workers.dev/';
  const KEY = 'BBZ1ZvwoP45qq0QJ0_gkUmEwjrM3xw4Y-GZ8DlPIp47pmgrRsNTzC0WlHH33VWI34Jsn_40ZcnvtJfUXh9SIpjU';
  const can = 'serviceWorker' in navigator && 'PushManager' in self && 'Notification' in self;
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  async function post(action, data) {
    // Plain text avoids an extra request. "keepalive" lets it finish when she closes the app right after a tap.
    const res = await fetch(SERVER + action, { method: 'POST', body: JSON.stringify(data), keepalive: true });
    if (!res.ok) throw Object.assign(new Error(`push server: ${res.status}`), { status: res.status });
    return res.json();
  }

  async function subscription() {
    const { pushManager } = await navigator.serviceWorker.ready;
    let sub = await pushManager.getSubscription();
    if (sub && b64(sub.options.applicationServerKey) !== KEY) { await sub.unsubscribe(); sub = null; }
    return sub || pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: KEY });
  }

  self.Push = {
    can,
    newId: () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''),
    async sync({ id, rev }, times) {
      const send = async () => {
        const sub = await subscription();
        return post('sync', { id, rev, times, sub: { endpoint: sub.endpoint, p256dh: b64(sub.getKey('p256dh')), auth: b64(sub.getKey('auth')) } });
      };
      try { return await send(); } catch (e) {
        if (e.status !== 410) throw e;                  // 410: this push address is dead, so take a new one
        await (await (await navigator.serviceWorker.ready).pushManager.getSubscription()).unsubscribe();
        return send();
      }
    },
    test: (id) => post('test', { id }),
    async stop(id) {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) await sub.unsubscribe();                 // from here no push can arrive, also when the server is away
      await post('stop', { id });
    },
  };
})();
