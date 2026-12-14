// Komunikace s REST API. Obě API jsou veřejná a nepotřebují klíč:
// - Wikidata (SPARQL endpoint) – seznam vítězů grandslamů
// - Wikipedie (REST API, shrnutí stránky) – fotka a krátký popis hráče

import { TOURNAMENTS, CATEGORIES } from './quiz.js';

// Společná funkce pro stažení JSONu s časovým limitem a srozumitelnou chybou.
async function getJson(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (res.status === 404) {
      const error = new Error('Nenalezeno.');
      error.notFound = true;
      throw error;
    }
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

/* ---------- Wikidata: vítězové dvouher na grandslamech ---------- */

const SPARQL_URL = 'https://query.wikidata.org/sparql';

// Dotaz najde všechny "tenisové soutěže" (např. Wimbledon 2019 – dvouhra mužů),
// které jsou součástí ročníku jednoho ze 4 grandslamů, a vrátí jejich vítěze.
// Názvy článků na české a anglické Wikipedii slouží pro načtení profilu hráče.
function championsQuery() {
  const tournaments = Object.values(TOURNAMENTS).map((t) => `wd:${t.qid}`).join(' ');
  const classes = Object.values(CATEGORIES).map((c) => `wd:${c.qid}`).join(' ');
  return `
SELECT DISTINCT ?tournament ?class ?date ?winner ?winnerLabel ?csTitle ?enTitle WHERE {
  VALUES ?tournament { ${tournaments} }
  VALUES ?class { ${classes} }
  ?edition wdt:P31|wdt:P3450 ?tournament .
  ?event wdt:P361 ?edition ; wdt:P2094 ?class ; wdt:P1346 ?winner ; wdt:P585 ?date .
  OPTIONAL { ?cs schema:about ?winner ; schema:isPartOf <https://cs.wikipedia.org/> ; schema:name ?csTitle . }
  OPTIONAL { ?en schema:about ?winner ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?enTitle . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "cs,mul,en". }
}`;
}

// Vrátí surové řádky odpovědi; vyčištění dělá cleanChampions() v quiz.js.
// Dotaz je náročnější (5–15 s), proto delší časový limit.
export async function fetchChampionRows() {
  const params = new URLSearchParams({ query: championsQuery(), format: 'json' });
  const data = await getJson(`${SPARQL_URL}?${params}`, 60000);
  // Z každé hodnoty potřebujeme jen text (Wikidata vrací { type, value })
  return data.results.bindings.map((row) => {
    const plain = {};
    for (const [key, cell] of Object.entries(row)) plain[key] = cell.value;
    return plain;
  });
}

/* ---------- Wikipedie: krátký profil hráče ---------- */

// Zkusí českou Wikipedii, a když tam článek není, použije anglickou.
export async function fetchPlayerSummary(csTitle, enTitle) {
  const sources = [['cs', csTitle], ['en', enTitle]].filter(([, title]) => title);
  if (sources.length === 0) throw new Error('Hráč nemá článek na Wikipedii.');
  let lastError;
  for (const [lang, title] of sources) {
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
    try {
      const data = await getJson(url);
      const page = data.content_urls?.desktop?.page;
      return {
        lang,
        title: data.title,
        description: data.description || '',
        extract: data.extract || '',
        // Do aplikace pustíme jen adresy přes https
        image: isHttps(data.thumbnail?.source) ? data.thumbnail.source : null,
        url: isHttps(page) ? page : null,
      };
    } catch (err) {
      lastError = err;
      if (!err.notFound) break; // jiná chyba než „článek neexistuje“ – další jazyk nezkoušíme
    }
  }
  throw lastError;
}

function isHttps(url) {
  return typeof url === 'string' && url.startsWith('https://');
}
