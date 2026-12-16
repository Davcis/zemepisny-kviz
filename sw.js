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
// Názvy jako install, fetch, caches nebo respondWith jsou anglicky,
// protože tak se jmenují v prohlížeči.
//
// Data z API (seznam zemí) sem nepatří – ta si aplikace ukládá sama
// do localStorage (viz uloziste.js). Tady ukládáme soubory aplikace, ikony,
// písmo a vlajky, které už se zobrazily.

// Názvy jednotlivých cache. Číslo verze (v7) zvýšíme, když se změní seznam
// souborů – stará cache se pak smaže (viz událost 'activate' níže).
const CACHE_APLIKACE = 'zk-v7'; // soubory aplikace
const CACHE_VLAJEK = 'zk-flags'; // vlajky se nemění, cache se při nové verzi nemaže
const CACHE_PISMA = 'zk-fonts'; // písmo z Google Fonts

// Soubory aplikace, které uložíme hned při instalaci.
// Relativní cesty ('./...') fungují na localhostu i na GitHub Pages,
// kde aplikace leží v podsložce /zemepisny-kviz/.
const SOUBORY_APLIKACE = [
  './',
  './index.html',
  './css/styly.css',
  './js/app.js',
  './js/api.js',
  './js/uloziste.js',
  './js/kviz.js',
];
// Knihovna ikon Lucide (je z cizího serveru, proto celá adresa)
const ADRESA_IKON = 'https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js';

// ---------------------------------------------------------------------
// Service worker reaguje na UDÁLOSTI (podobně jako stránka na kliknutí).
// self.addEventListener('název', funkce) = "když nastane událost, spusť funkci".
// ---------------------------------------------------------------------

// Událost 'install' = prohlížeč service worker poprvé (nebo v nové verzi) instaluje.
// Stáhneme a uložíme soubory aplikace.
self.addEventListener('install', (udalost) => {
  // udalost.waitUntil(...) = "neukončuj instalaci, dokud tohle nedoběhne".
  // (async () => { ... })() je funkce, kterou hned spustíme – jen abychom
  // uvnitř mohli používat await.
  udalost.waitUntil((async () => {
    const cache = await caches.open(CACHE_APLIKACE); // otevři (nebo vytvoř) cache
    await cache.addAll(SOUBORY_APLIKACE);            // stáhni a ulož všechny soubory
    // Ikony jsou z cizího serveru; když se nestáhnou, aplikace funguje dál bez nich.
    // .catch(() => {}) = chybu tiše ignoruj.
    await cache.add(ADRESA_IKON).catch(() => {});
  })());
  self.skipWaiting(); // nová verze se aktivuje hned (nečeká na zavření všech záložek)
});

// Událost 'activate' = nová verze service workeru převzala řízení.
// Smažeme cache starších verzí (např. 'zk-v6'), aby nezabíraly místo.
self.addEventListener('activate', (udalost) => {
  udalost.waitUntil((async () => {
    const nazvy = await caches.keys(); // názvy všech našich cache
    const ponechat = [CACHE_APLIKACE, CACHE_VLAJEK, CACHE_PISMA]; // tyhle si necháme
    // Pro každou cache, která není v "ponechat", zavolej caches.delete a počkej na všechny
    await Promise.all(nazvy.filter((nazev) => !ponechat.includes(nazev)).map((nazev) => caches.delete(nazev)));
    await self.clients.claim(); // převezmi řízení i už otevřených stránek
  })());
});

// Událost 'fetch' = stránka něco stahuje (soubor, obrázek, data...).
// Tady rozhodujeme, odkud odpověď vezmeme.
self.addEventListener('fetch', (udalost) => {
  const pozadavek = udalost.request;
  if (pozadavek.method !== 'GET') return; // ukládáme jen obyčejné stahování (GET)
  const adresa = new URL(pozadavek.url);  // rozloží adresu na části (hostname, origin...)

  // udalost.respondWith(odpověď) = "tuhle odpověď dej stránce místo běžného stahování"
  if (adresa.href === ADRESA_IKON) {
    // Ikony mají pevnou verzi, nemění se: nejdřív cache, když tam nejsou, tak síť.
    // caches.match najde uloženou odpověď; "ulozena || fetch(...)" = buď ta, nebo stáhni.
    udalost.respondWith(caches.match(pozadavek).then((ulozena) => ulozena || fetch(pozadavek)));
  } else if (adresa.hostname === 'fonts.googleapis.com' || adresa.hostname === 'fonts.gstatic.com') {
    // Písmo: nejdřív cache, aby se offline nezobrazilo jiné
    udalost.respondWith(nejdrivCache(pozadavek, CACHE_PISMA));
  } else if (adresa.hostname === 'flagcdn.com') {
    // Vlajky: nejdřív cache, jinak stáhnout a uložit
    udalost.respondWith(nejdrivCache(pozadavek, CACHE_VLAJEK));
  } else if (adresa.origin === self.location.origin) {
    // Soubory naší aplikace: nejdřív síť (ať má uživatel vždy nejnovější verzi),
    // a jen když síť nejde (offline), vezmeme kopii z cache.
    udalost.respondWith(nejdrivSit(pozadavek));
  }
  // Ostatní požadavky (REST API Světové banky) service worker nechává být –
  // když nezavoláme respondWith, prohlížeč je stáhne normálně.
});

// ---------------------------------------------------------------------
// Strategie "nejdřív cache": když soubor máme uložený, vrátíme ho hned
// (rychlé, funguje offline). Jinak ho stáhneme a uložíme na příště.
// ---------------------------------------------------------------------
async function nejdrivCache(pozadavek, nazevCache) {
  const cache = await caches.open(nazevCache);
  const ulozena = await cache.match(pozadavek);
  if (ulozena) return ulozena;
  const odpoved = await fetch(pozadavek);
  // odpoved.clone() = kopie odpovědi. Odpověď jde přečíst jen jednou,
  // a my ji potřebujeme dvakrát: jednou uložit, jednou vrátit stránce.
  if (odpoved.ok) cache.put(pozadavek, odpoved.clone());
  return odpoved;
}

// ---------------------------------------------------------------------
// Strategie "nejdřív síť": zkusíme stáhnout novou verzi. Když to nejde
// (offline), vrátíme uloženou kopii.
// ---------------------------------------------------------------------
async function nejdrivSit(pozadavek) {
  const cache = await caches.open(CACHE_APLIKACE);
  try {
    // "no-cache": vždy se zeptat serveru na novou verzi (jinak by prohlížeč
    // mohl až 10 minut použít starý soubor ze své HTTP mezipaměti).
    // Předáváme jen adresu – navigační požadavek nejde s dalšími volbami kopírovat.
    const odpoved = await fetch(pozadavek.url, { cache: 'no-cache' });
    if (odpoved.ok) cache.put(pozadavek, odpoved.clone()); // průběžně aktualizujeme cache
    return odpoved;
  } catch {
    // Sem se dostaneme, když fetch selže (typicky jsme offline).
    // ignoreSearch: true = nevadí, když se adresa liší částí za "?"
    const ulozena = await cache.match(pozadavek, { ignoreSearch: true });
    if (ulozena) return ulozena;
    // Při otevření stránky offline vrátíme aspoň index.html
    if (pozadavek.mode === 'navigate') return cache.match('./index.html');
    return Response.error(); // nic nemáme → chyba
  }
}
