// Service worker: statik fayllar keshlanadi, API hech qachon keshlanmaydi (shaxsiy ma'lumotlar xavfsizligi)
const VERSION = 'st-v3';
const SHELL = ['/img/hero-trophy.jpg', '/', '/css/app.css', '/js/app.js', '/icons/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).catch(() => {})); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // tarmoqdan, keshsiz
  // Sahifa navigatsiyasi: tarmoq birinchi, oflayn bo'lsa kesh (SPA qobig'i)
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/') || new Response('Offline', { status: 503 })));
    return;
  }
  // Kod fayllari (js/css/json): tarmoq birinchi — yangi versiya darhol olinadi; oflayn bo'lsa keshdan
  if (/\.(js|css|json)$/.test(url.pathname) && url.pathname !== '/js/version.js') {
    e.respondWith(fetch(req).then((r) => { if (r.ok) caches.open(VERSION).then((c) => c.put(req, r.clone())); return r; }).catch(() => caches.match(req)));
    return;
  }
  if (url.pathname === '/js/version.js') return;
  // Rasmlar: stale-while-revalidate
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(req);
    const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});

// ---- Push xabarnomalar (Telegram kabi) ----
async function pushText(msg) {
  try {
    const d = await (await fetch(`/i18n/${msg.lang || 'uz'}.json`)).json();
    const tpl = d['n.' + msg.type] || d['n.system.test'] || 'SportTurnir';
    return tpl.replace(/\{(\w+)\}/g, (_, k) => (msg.data && msg.data[k] != null ? msg.data[k] : ''));
  } catch { return 'SportTurnir'; }
}
self.addEventListener('push', (e) => {
  let msg = {}; try { msg = e.data ? e.data.json() : {}; } catch { /* matn */ }
  e.waitUntil(pushText(msg).then((body) => self.registration.showNotification('SportTurnir', { body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: msg.type || 'st', data: { url: msg.url || '/app/notifications' }, renotify: true })));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const url = e.notification.data?.url || '/app/notifications';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => new URL(x.url).origin === location.origin);
    if (c) { c.focus(); return c.navigate ? c.navigate(url) : undefined; }
    return self.clients.openWindow(url);
  }));
});
