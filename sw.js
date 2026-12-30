/* Offline copy of the app (online, the newest version always wins) and the text of each push. */
importScripts('core.js', 'rx.js');
const CACHE = 'lilac-1';
const STATE = 'lilac-state';      // written by app.js, so a push can tell what is already marked
const FILES = ['./', 'styles.css', 'core.js', 'rx.js', 'flower.js', 'push.js', 'app.js', 'manifest.webmanifest', 'icons/180.png', 'icons/192.png', 'icons/512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== STATE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = e.request.mode === 'navigate' ? './' : e.request;
    const saved = await cache.match(key, { ignoreSearch: true });
    const net = fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) cache.put(key, r.clone()); return r; });
    if (!saved) return net;
    net.catch(() => {});
    const slow = new Promise((done) => setTimeout(done, 2500, saved));      // weak network: do not make her wait
    return Promise.race([net.then((r) => (r.ok ? r : saved)).catch(() => saved), slow]);
  })());
});

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let text = { title: 'זמן לבדוק את הטיפות', body: 'באפליקציה רואים מה לטפטף עכשיו.' };
    try {
      const data = e.data ? e.data.json() : {};
      const saved = await (await caches.open(STATE)).match('state');
      if (data.test) text = { title: 'ההתראות עובדות', body: 'כך תגיע תזכורת בזמן הטיפות.' };
      else if (saved) text = Core.message(RX, await saved.json(), Date.now());
    } catch (err) { /* the general text is good enough */ }
    // iPhone cancels push for an app that receives one and shows nothing, so something is always shown
    await self.registration.showNotification(text.title, { body: text.body, tag: 'round', renotify: true, icon: 'icons/192.png', lang: 'he', dir: 'rtl' });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    return open ? open.focus() : self.clients.openWindow('./');
  })());
});
