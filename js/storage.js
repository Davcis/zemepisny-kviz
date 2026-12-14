// Ukládání dat do paměti prohlížeče (localStorage).
// Všechny klíče mají předponu "zk:", aby se nepletly s jinými weby na stejné doméně.

const PREFIX = 'zk:';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback; // poškozená data nebo zakázané úložiště
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false; // např. plné úložiště
  }
}

/* ---------- Data o zemích (offline kopie dat ze Světové banky) ---------- */

export function getCachedCountries() {
  return read('countries', null); // { fetchedAt, countries }
}

export function saveCountries(countries) {
  const entry = { fetchedAt: Date.now(), countries };
  write('countries', entry);
  return entry;
}

/* ---------- Nastavení a historie kvízů ---------- */

export function getSettings() {
  return read('settings', { game: 'classic', mode: 'mix', area: 'world', count: 10 });
}

export function saveSettings(settings) {
  write('settings', settings);
}

const MAX_HISTORY = 50;

export function getHistory() {
  return read('history', []); // nejnovější první
}

// Vrací false, když se výsledek nepodařilo uložit (např. plné úložiště).
export function addResult(result) {
  return write('history', [result, ...getHistory()].slice(0, MAX_HISTORY));
}

export function clearHistory() {
  write('history', []);
}
