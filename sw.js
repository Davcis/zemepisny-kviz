// =====================================================================
// sw.js – service worker: aby se aplikace spustila i bez internetu
// =====================================================================
//
// Co je service worker?
//   Malý skript, který prohlížeč spouští "na pozadí", odděleně od stránky.
//   Stojí jako prostředník mezi stránkou a internetem: KAŽDÝ požadavek
//   stránky (na HTML, CSS, JS, obrázky...) jde přes něj a on rozhodne,
//   jestli ho pošle na internet, nebo vrátí uloženou kopii.
//
//   Uložené kopie drží v tzv. cache (mezipaměť). Díky tomu, když je uživatel
//   offline, service worker vrátí soubory z cache a aplikace se normálně spustí.
//
// Registruje se na konci app.js: navigator.serviceWorker.register('./sw.js')
//
// Pozor: service worker nemá přístup ke stránce (DOM) ani k proměnným z app.js.
// Místo "window" se tu používá "self" (= samotný service worker).
//
// Data z API (země a ukazatele) sem nepatří – ta si aplikace ukládá sama
// do localStorage (viz storage.js). Tady ukládáme soubory aplikace, ikony,
// písmo a vlajky, které už se zobrazily.

// Názvy jednotlivých cache. Číslo verze (v5) zvýšíme, když se změní seznam
// souborů – stará cache se pak smaže (viz událost 'activate' níže).
const CACHE = 'zk-v5'; // soubory aplikace
const FLAGS_CACHE = 'zk-flags'; // vlajky se nemění, cache se při nové verzi nemaže
const FONTS_CACHE = 'zk-fonts'; // písmo z Google Fonts

// Soubory aplikace, které uložíme hned při instalaci.
// Relativní cesty ('./...') fungují na localhostu i na GitHub Pages,
// kde aplikace leží v podsložce /zemepisny-kviz/.
const APP_FILES = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/api.js',
  './js/storage.js',
  './js/quiz.js',
];
// Knihovna ikon Lucide (je z cizího serveru, proto celá adresa)
const ICONS_URL = 'https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js';

// ---------------------------------------------------------------------
// Service worker reaguje na UDÁLOSTI (podobně jako stránka na kliknutí).
// self.addEventListener('název', funkce) = "když nastane událost, spusť funkci".
// ---------------------------------------------------------------------

// Událost 'install' = prohlížeč service worker poprvé (nebo v nové verzi) instaluje.
// Stáhneme a uložíme soubory aplikace.
self.addEventListener('install', (event) => {
  // event.waitUntil(...) = "neukončuj instalaci, dokud tohle nedoběhne".
  // (async () => { ... })() je funkce, kterou hned spustíme – jen abychom
  // uvnitř mohli používat await.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE); // otevři (nebo vytvoř) cache
    await cache.addAll(APP_FILES);          // stáhni a ulož všechny soubory
    // Ikony jsou z cizího serveru; když se nestáhnou, aplikace funguje dál bez nich.
    // .catch(() => {}) = chybu tiše ignoruj.
    await cache.add(ICONS_URL).catch(() => {});
  })());
  self.skipWaiting(); // nová verze se aktivuje hned (nečeká na zavření všech záložek)
});

// Událost 'activate' = nová verze service workeru převzala řízení.
// Smažeme cache starších verzí (např. 'zk-v4'), aby nezabíraly místo.
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys(); // názvy všech našich cache
    const keep = [CACHE, FLAGS_CACHE, FONTS_CACHE]; // tyhle si necháme
    // Pro každou cache, která není v "keep", zavolej caches.delete a počkej na všechny
    await Promise.all(keys.filter((key) => !keep.includes(key)).map((key) => caches.delete(key)));
    await self.clients.claim(); // převezmi řízení i už otevřených stránek
  })());
});

// Událost 'fetch' = stránka něco stahuje (soubor, obrázek, data...).
// Tady rozhodujeme, odkud odpověď vezmeme.
self.addEventListener('fetch', (event) => {
  const { request } = event; // = const request = event.request;
  if (request.method !== 'GET') return; // ukládáme jen obyčejné stahování (GET)
  const url = new URL(request.url);     // rozloží adresu na části (hostname, origin...)

  // event.respondWith(odpověď) = "tuhle odpověď dej stránce místo běžného stahování"
  if (url.href === ICONS_URL) {
    // Ikony mají pevnou verzi, nemění se: nejdřív cache, když tam nejsou, tak síť.
    // caches.match najde uloženou odpověď; "cached || fetch(request)" = buď ta, nebo stáhni.
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    // Písmo: nejdřív cache, aby se offline nezobrazilo jiné
    event.respondWith(cacheFirst(request, FONTS_CACHE));
  } else if (url.hostname === 'flagcdn.com') {
    // Vlajky: nejdřív cache, jinak stáhnout a uložit
    event.respondWith(cacheFirst(request, FLAGS_CACHE));
  } else if (url.origin === self.location.origin) {
    // Soubory naší aplikace: nejdřív síť (ať má uživatel vždy nejnovější verzi),
    // a jen když síť nejde (offline), vezmeme kopii z cache.
    event.respondWith(networkFirst(request));
  }
  // Ostatní požadavky (REST API Světové banky) service worker nechává být –
  // když nezavoláme respondWith, prohlížeč je stáhne normálně.
});

// ---------------------------------------------------------------------
// Strategie "nejdřív cache": když soubor máme uložený, vrátíme ho hned
// (rychlé, funguje offline). Jinak ho stáhneme a uložíme na příště.
// ---------------------------------------------------------------------
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  // response.clone() = kopie odpovědi. Odpověď jde přečíst jen jednou,
  // a my ji potřebujeme dvakrát: jednou uložit, jednou vrátit stránce.
  if (response.ok) cache.put(request, response.clone());
  return response;
}

// ---------------------------------------------------------------------
// Strategie "nejdřív síť": zkusíme stáhnout novou verzi. Když to nejde
// (offline), vrátíme uloženou kopii.
// ---------------------------------------------------------------------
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
    // Sem se dostaneme, když fetch selže (typicky jsme offline).
    // ignoreSearch: true = nevadí, když se adresa liší částí za "?"
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    // Při otevření stránky offline vrátíme aspoň index.html
    if (request.mode === 'navigate') return cache.match('./index.html');
    return Response.error(); // nic nemáme → chyba
  }
}
