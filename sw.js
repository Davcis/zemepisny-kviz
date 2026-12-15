// Service worker: uloží soubory aplikace do cache, aby se spustila i bez internetu.
// Data z API (země a ukazatele) sem nepatří – ta si aplikace ukládá sama do localStorage.
// Navíc ukládá písmo a zobrazené vlajky, aby byly vidět i offline.

const CACHE = 'zk-v5'; // při změně seznamu souborů zvýšit verzi, staré cache se smažou
const FLAGS_CACHE = 'zk-flags'; // vlajky se nemění, cache se při nové verzi nemaže
const FONTS_CACHE = 'zk-fonts'; // písmo z Google Fonts

// Relativní cesty – fungují na localhostu i na GitHub Pages v podsložce repozitáře
const APP_FILES = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/api.js',
  './js/storage.js',
  './js/quiz.js',
];
const ICONS_URL = 'https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js';

// Instalace: stáhne a uloží soubory aplikace
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(APP_FILES);
    // Ikony jsou z cizího serveru; když se nestáhnou, aplikace funguje dál bez nich
    await cache.add(ICONS_URL).catch(() => {});
  })());
  self.skipWaiting(); // nová verze se aktivuje hned
});

// Aktivace: smaže cache starších verzí
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const keep = [CACHE, FLAGS_CACHE, FONTS_CACHE];
    await Promise.all(keys.filter((key) => !keep.includes(key)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.href === ICONS_URL) {
    // Ikony mají pevnou verzi, nemění se: nejdřív cache, pak síť
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    // Písmo: nejdřív cache, aby se offline nezobrazilo jiné
    event.respondWith(cacheFirst(request, FONTS_CACHE));
  } else if (url.hostname === 'flagcdn.com') {
    // Vlajky: nejdřív cache, jinak stáhnout a uložit
    event.respondWith(cacheFirst(request, FLAGS_CACHE));
  } else if (url.origin === self.location.origin) {
    // Soubory aplikace: nejdřív síť (vždy nejnovější verze), offline z cache
    event.respondWith(networkFirst(request));
  }
  // Ostatní požadavky (REST API) service worker nechává být
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    // "no-cache": vždy se zeptat serveru na novou verzi (jinak by prohlížeč
    // mohl až 10 minut použít starý soubor ze své HTTP mezipaměti).
    // Předáváme jen adresu – navigační požadavek nejde s dalšími volbami kopírovat.
    const response = await fetch(request.url, { cache: 'no-cache' });
    if (response.ok) cache.put(request, response.clone()); // průběžně aktualizujeme cache
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    // Při otevření stránky offline vrátíme aspoň index.html
    if (request.mode === 'navigate') return cache.match('./index.html');
    return Response.error();
  }
}
