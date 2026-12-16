// =====================================================================
// storage.js – ukládání dat do paměti prohlížeče (localStorage)
// =====================================================================
//
// Co je localStorage?
//   Malé úložiště přímo v prohlížeči. Co tam uložíme, zůstane tam i po zavření
//   stránky nebo restartu počítače (dokud uživatel nesmaže data prohlížeče).
//   Každý web má svoje vlastní úložiště, jiné weby do něj nevidí.
//
//   Ukládá se tam jen TEXT, ve dvojicích "klíč → hodnota":
//     localStorage.setItem('jmeno', 'Petr');   // uložit
//     localStorage.getItem('jmeno');           // přečíst → 'Petr'
//
//   Objekty a pole proto převádíme na text a zpět:
//     JSON.stringify({ a: 1 })  → '{"a":1}'   (objekt → text)
//     JSON.parse('{"a":1}')     → { a: 1 }    (text → objekt)
//
// Co tu ukládáme:
//   zk:countries – stažená data o zemích (aby šel kvíz hrát i bez internetu)
//   zk:settings  – poslední nastavení kvízu (aby si ho aplikace pamatovala)
//   zk:history   – odehrané kvízy (pro obrazovku Výsledky)
//
// Všechny klíče mají předponu "zk:" (Zeměpisný Kvíz), aby se nepletly
// s jinými aplikacemi na stejné doméně (např. davcis.github.io).

const PREFIX = 'zk:';

// ---------------------------------------------------------------------
// read(key, fallback) – přečte hodnotu z úložiště.
// fallback = co vrátit, když tam nic není nebo se čtení nepovede.
// ---------------------------------------------------------------------
function read(key, fallback) {
  try {
    // PREFIX + key spojí texty: 'zk:' + 'history' = 'zk:history'
    const raw = localStorage.getItem(PREFIX + key);
    // Ternární operátor: podmínka ? hodnota_když_ano : hodnota_když_ne
    // getItem vrací null, když klíč neexistuje – pak vrátíme fallback.
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback; // poškozená data (neplatný JSON) nebo prohlížeč úložiště zakázal
  }
}

// ---------------------------------------------------------------------
// write(key, value) – uloží hodnotu. Vrací true (povedlo se) / false (nepovedlo).
// ---------------------------------------------------------------------
function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false; // např. plné úložiště (bývá kolem 5 MB) nebo anonymní režim
  }
}

/* ---------- Data o zemích (offline kopie dat ze Světové banky) ---------- */

// Vrátí uložená data o zemích, nebo null, když ještě nic uloženého není.
// Uložený objekt vypadá takto: { fetchedAt: čas stažení, countries: [ ...země ] }
export function getCachedCountries() {
  return read('countries', null);
}

// Uloží nově stažené země spolu s časem stažení.
// Date.now() = aktuální čas jako číslo (milisekundy od 1. 1. 1970).
// Podle fetchedAt pak app.js pozná, jestli jsou data stará a mají se stáhnout znovu.
export function saveCountries(countries) {
  // { fetchedAt: Date.now(), countries } je zkratka pro { ..., countries: countries }
  const entry = { fetchedAt: Date.now(), countries };
  write('countries', entry);
  return entry;
}

/* ---------- Nastavení a historie kvízů ---------- */

// Poslední nastavení kvízu. Když ještě žádné není, použije se výchozí:
// mode 'mix' = všechny typy otázek, area 'world' = celý svět, count 10 = 10 otázek.
export function getSettings() {
  return read('settings', { mode: 'mix', area: 'world', count: 10 });
}

export function saveSettings(settings) {
  write('settings', settings);
}

// Kolik nejvýš odehraných kvízů si pamatujeme (aby úložiště nepřeteklo).
const MAX_HISTORY = 50;

// Vrátí pole odehraných kvízů (nejnovější první), nebo prázdné pole [].
export function getHistory() {
  return read('history', []);
}

// Přidá výsledek nového kvízu na začátek historie.
// [result, ...getHistory()] = nové pole: nový výsledek a za ním všechny staré.
// .slice(0, MAX_HISTORY) = nech jen prvních 50 (nejstarší se tím zahodí).
// Vrací false, když se výsledek nepodařilo uložit (např. plné úložiště).
export function addResult(result) {
  return write('history', [result, ...getHistory()].slice(0, MAX_HISTORY));
}

// Smaže historii (uloží místo ní prázdné pole).
export function clearHistory() {
  write('history', []);
}
