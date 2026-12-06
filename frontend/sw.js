// Service worker: statik fayllar keshlanadi, API hech qachon keshlanmaydi (shaxsiy ma'lumotlar xavfsizligi)
const VERSION = 'st-v2';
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
  // Statik fayllar: stale-while-revalidate
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(req);
    const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
