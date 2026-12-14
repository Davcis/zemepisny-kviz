// Komunikace s REST API Světové banky (World Bank API). Je veřejné a nepotřebuje klíč.
// Vlajky se načítají jako obrázky z flagcdn.com přímo v <img>, ne přes fetch.

import { INDICATORS, buildCountries, latestValues } from './quiz.js';

// Společná funkce pro stažení JSONu s časovým limitem a srozumitelnou chybou.
// Limit je delší: když Světová banka nemá odpověď v mezipaměti, může trvat desítky sekund.
async function getJson(url, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Server odpověděl chybou ${res.status}.`);
    // Některé servery při chybě vrátí stav 200, ale místo JSONu stránku HTML
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('Server vrátil chybnou odpověď.');
    }
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Server neodpověděl včas.');
    if (err instanceof TypeError) throw new Error('Nepodařilo se připojit k serveru.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const API_URL = 'https://api.worldbank.org/v2';

// Odpověď Světové banky je pole [informace o stránkování, řádky dat].
// Při chybě (např. neznámý ukazatel) vrátí místo toho [{ message: [...] }].
async function getRows(path) {
  const data = await getJson(`${API_URL}/${path}`);
  if (!Array.isArray(data) || !Array.isArray(data[1])) throw new Error('Server vrátil neočekávaná data.');
  return data[1];
}

// Stáhne seznam zemí a k nim 3 ukazatele. Všechny 4 požadavky běží zároveň.
// per_page = počet řádků na stránku (chceme všechno najednou),
// mrnev=1 = jen nejnovější vyplněná hodnota.
export async function fetchCountries() {
  const indicatorKeys = Object.keys(INDICATORS);
  const [countryRows, ...indicatorRows] = await Promise.all([
    getRows('country?format=json&per_page=400'),
    ...indicatorKeys.map((key) =>
      getRows(`country/all/indicator/${INDICATORS[key].code}?format=json&per_page=20000&mrnev=1`)),
  ]);
  const indicators = {};
  indicatorKeys.forEach((key, i) => { indicators[key] = latestValues(indicatorRows[i]); });
  return buildCountries(countryRows, indicators);
}
