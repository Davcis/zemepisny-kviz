// Ukládání dat do paměti prohlížeče (localStorage).
// Všechny klíče mají předponu "dsdh:", aby se nepletly s jinými weby na stejné doméně.

const PREFIX = 'dsdh:';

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

/* ---------- Vítězové grandslamů (offline kopie dat z Wikidat) ---------- */

export function getCachedChampions() {
  return read('champions', null); // { fetchedAt, champions }
}

export function saveChampions(champions) {
  const entry = { fetchedAt: Date.now(), champions };
  write('champions', entry);
  return entry;
}

/* ---------- Profily hráčů z Wikipedie ---------- */

const MAX_PROFILES = 150; // ať úložiště neroste donekonečna

export function getCachedProfile(playerId) {
  return read('profiles', {})[playerId] || null;
}

export function saveProfile(playerId, profile) {
  const profiles = read('profiles', {});
  profiles[playerId] = { ...profile, savedAt: Date.now() };
  // Když je profilů moc, smažeme nejstarší
  const ids = Object.keys(profiles).sort((a, b) => profiles[b].savedAt - profiles[a].savedAt);
  for (const id of ids.slice(MAX_PROFILES)) delete profiles[id];
  write('profiles', profiles);
}

/* ---------- Nastavení a historie kvízů ---------- */

export function getSettings() {
  return read('settings', { category: 'both', period: 'modern', count: 10 });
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
