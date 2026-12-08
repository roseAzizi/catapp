/* Offline support. Bump VERSION whenever any app file or plan.json changes,
   so phones pick up the new version (python3 tools/plan_tool.py bump does it). */
const VERSION = 'catapp-4';
const CORE = ['./', 'index.html', 'styles.css', 'app.js', 'plan.json', 'manifest.webmanifest',
  'img/cat.svg', 'img/icon-192.png', 'img/icon-512.png', 'img/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(CORE.map(u => new Request(u, { cache: 'reload' })));
    // also cache every picture the plan uses
    const plan = await (await cache.match('plan.json')).json();
    const media = new Set();
    const add = m => m && (m.frames || []).forEach(f => media.add(f));
    for (const ex of Object.values(plan.exercises)) {
      add(ex.media); (ex.rungs || []).forEach(r => add(r.media)); (ex.alternatives || []).forEach(r => add(r.media));
    }
    await Promise.all([...media].map(u => cache.add(new Request(u, { cache: 'reload' })).catch(() => {}))); // a missing picture must not block install
    self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('catapp-') && k !== VERSION) await caches.delete(k); // only our own old caches
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try { const res = await fetch(e.request); if (res.ok && new URL(e.request.url).origin === location.origin) cache.put(e.request, res.clone()); return res; }
    catch { return (await cache.match('index.html')) || Response.error(); }
  })());
});
