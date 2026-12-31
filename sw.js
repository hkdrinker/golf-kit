// Keeps the whole app on the phone. Change VERSION whenever a file changes, and APP in swing.js to the same number.
const VERSION = 'golf-kit-20';
const KEEP = 'golf-kit-pose-1';   // body tracking, 24 MB: downloaded once by pose.js and kept across versions
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'trackman.js', 'coach.js', 'tracer.js', 'guide.js', 'putt.js', 'puttlive.js', 'launch.js', 'voice.js', 'fastread.js', 'vault.js', 'metronome.js', 'swing.js', 'club.js', 'figure.js', 'pose.js', 'check.html', 'check.js', 'manifest.webmanifest',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(async ks => {
    const old = ks.filter(k => k.startsWith('golf-kit-') && k !== VERSION && k !== KEEP); await Promise.all(old.map(k => caches.delete(k))); await self.clients.claim();
    // From version 10 the app reloads itself when it is not busy. Older versions can't, so do it for them.
    if (old.some(k => +k.slice(9) < 10)) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
  })));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async c =>
    await c.match(e.request, { ignoreSearch: true }) || await caches.match(e.request, { cacheName: KEEP }) || (e.request.mode === 'navigate' && await c.match('index.html')) || fetch(e.request)));
});
