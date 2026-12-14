// Logika kvízu bez práce s DOM: číselníky, čištění dat z Wikidat, tvorba otázek a statistiky.
// Funkce jsou "čisté" (jen vstup → výstup), proto se dají snadno otestovat.

// Grandslamy v pořadí, v jakém se hrají během roku. qid = položka na Wikidatech.
export const TOURNAMENTS = {
  AO: { name: 'Australian Open', qid: 'Q60874' },
  RG: { name: 'Roland Garros', qid: 'Q43605' },
  WIM: { name: 'Wimbledon', qid: 'Q41520' },
  USO: { name: 'US Open', qid: 'Q123577' },
};

export const CATEGORIES = {
  M: { name: 'Muži', label: 'dvouhra mužů', who: 'Kdo vyhrál', verb: 'vyhrál', qid: 'Q16893072' },
  W: { name: 'Ženy', label: 'dvouhra žen', who: 'Která hráčka vyhrála', verb: 'vyhrála', qid: 'Q16893403' },
};

// Volby v nastavení kvízu
export const PERIODS = {
  modern: { name: 'Od 2000', from: 2000 },
  open: { name: 'Open éra', from: 1968 },
  all: { name: 'Celá historie', from: 0 },
};
export const CATEGORY_CHOICES = { both: 'Obojí', M: 'Muži', W: 'Ženy' };
export const QUESTION_COUNTS = [5, 10, 15];

const CHOICES = 4; // počet možností u otázky

/* =========================================================
   Čištění dat z Wikidat
   ========================================================= */

// Z řádků SPARQL odpovědi udělá seznam { t, c, y, id, name, cs, en }:
// t = turnaj (AO…), c = kategorie (M/W), y = rok, id = položka hráče, cs/en = názvy článků.
export function cleanChampions(rows) {
  const tournamentByQid = byQid(TOURNAMENTS);
  const categoryByQid = byQid(CATEGORIES);
  const groups = new Map(); // klíč "WIM-M-2019" → záznamy

  for (const row of rows) {
    const t = tournamentByQid[qidOf(row.tournament)];
    const c = categoryByQid[qidOf(row.class)];
    const y = Number(String(row.date).slice(0, 4));
    const name = (row.winnerLabel || '').trim();
    // Bez jména Wikidata vrací jen identifikátor "Q123" – takový záznam vynecháme
    if (!t || !c || !y || !name || /^Q\d+$/.test(name)) continue;
    const key = `${t}-${c}-${y}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ t, c, y, id: qidOf(row.winner), name, cs: row.csTitle || null, en: row.enTitle || null });
  }

  const champions = [];
  for (const list of groups.values()) {
    // Stejný vítěz může přijít víckrát (duplicitní údaje). Když má ročník
    // dva různé vítěze (např. AO 1977 se hrálo dvakrát), otázka by nebyla jednoznačná.
    const ids = new Set(list.map((r) => r.id));
    if (ids.size === 1) champions.push(list[0]);
  }
  return sortChampions(champions);
}

// Nejnovější nahoře, v rámci roku podle pořadí turnajů
export function sortChampions(list) {
  const order = Object.keys(TOURNAMENTS);
  return [...list].sort((a, b) => b.y - a.y || order.indexOf(a.t) - order.indexOf(b.t) || a.c.localeCompare(b.c));
}

function qidOf(uri) {
  return String(uri || '').split('/').pop();
}

function byQid(table) {
  return Object.fromEntries(Object.entries(table).map(([key, item]) => [item.qid, key]));
}

/* =========================================================
   Tvorba otázek
   ========================================================= */

// Záznamy, ze kterých se budou tvořit otázky podle nastavení
export function filterChampions(champions, { category, period }) {
  const from = PERIODS[period]?.from ?? 0;
  return champions.filter((r) => r.y >= from && (category === 'both' || r.c === category));
}

// Vytvoří "count" otázek. Každá má text, 4 možnosti a index správné odpovědi.
// random = generátor náhodných čísel (v testech lze podstrčit předvídatelný).
export function createQuestions(champions, settings, count, random = Math.random) {
  const pool = shuffle(filterChampions(champions, settings), random);
  const questions = [];
  const types = ['winner', 'year', 'slam'];
  for (const record of pool) {
    if (questions.length >= count) break;
    // Typ otázky vybereme náhodně; když se pro záznam nedá sestavit, zkusíme jiný
    for (const type of shuffle(types, random)) {
      const question = buildQuestion(type, record, champions, settings, random);
      if (question) {
        questions.push(question);
        break;
      }
    }
  }
  return questions;
}

function buildQuestion(type, record, champions, settings, random) {
  const tournament = TOURNAMENTS[record.t].name;
  const category = CATEGORIES[record.c];
  let text;
  let correct;
  let wrong;

  if (type === 'winner') {
    // Kdo vyhrál Wimbledon 2019? – ostatní možnosti: jiní vítězové ze stejné doby
    text = `${category.who} ${tournament} ${record.y}?`;
    correct = record.name;
    const others = champions.filter((r) => r.c === record.c && r.id !== record.id);
    wrong = pickNearby(others, record.y, (r) => r.name, random);
  } else if (type === 'year') {
    // Ve kterém roce vyhrál Federer US Open? – ostatní možnosti: roky, kdy ho nevyhrál
    text = `Ve kterém roce ${category.verb} ${record.name} ${tournament}?`;
    correct = String(record.y);
    const sameEvent = champions.filter((r) => r.t === record.t && r.c === record.c);
    const playerYears = new Set(sameEvent.filter((r) => r.id === record.id).map((r) => r.y));
    const from = PERIODS[settings.period]?.from ?? 0;
    const others = sameEvent.filter((r) => !playerYears.has(r.y) && r.y >= from);
    wrong = pickNearby(others, record.y, (r) => String(r.y), random);
  } else {
    // Který grandslam vyhrál Federer v roce 2004? – jen když v tom roce vyhrál právě jeden
    const wins = champions.filter((r) => r.id === record.id && r.y === record.y);
    if (wins.length !== 1) return null;
    text = `Který grandslam ${category.verb} ${record.name} v roce ${record.y}?`;
    correct = tournament;
    wrong = Object.values(TOURNAMENTS).map((t) => t.name).filter((name) => name !== correct);
  }

  if (wrong.length < CHOICES - 1) return null; // málo možností – otázku nepoužijeme
  const options = shuffle([correct, ...wrong.slice(0, CHOICES - 1)], random);
  return {
    type,
    text,
    note: `${tournament} · ${category.label}`,
    options,
    answer: options.indexOf(correct),
    record, // vítěz, ke kterému se po odpovědi ukáže profil
  };
}

// Vybere 3 různé špatné odpovědi, přednostně z let blízkých správné odpovědi,
// aby otázka nebyla příliš snadná (např. vítěz z roku 1920 u otázky na rok 2020).
function pickNearby(records, year, toLabel, random) {
  const labels = [];
  for (const range of [8, 20, Infinity]) {
    const near = shuffle(records.filter((r) => Math.abs(r.y - year) <= range), random);
    for (const r of near) {
      const label = toLabel(r);
      if (!labels.includes(label)) labels.push(label);
      if (labels.length === CHOICES - 1) return labels;
    }
  }
  return labels;
}

// Zamíchá kopii pole (Fisher–Yates)
export function shuffle(list, random = Math.random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/* =========================================================
   Výsledky a statistiky
   ========================================================= */

// Záznam o odehraném kvízu pro historii
export function createResult(settings, answers) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    playedAt: Date.now(),
    settings,
    score: answers.filter((a) => a.ok).length,
    total: answers.length,
    answers, // [{ text, note, t, correct, chosen, ok }]
  };
}

export function percent(part, total) {
  return total ? Math.round((part / total) * 100) : 0;
}

// Souhrn historie: počet kvízů, celková a nejlepší úspěšnost, úspěšnost po turnajích, chyby
export function computeStats(history) {
  const byTournament = Object.fromEntries(Object.keys(TOURNAMENTS).map((t) => [t, { ok: 0, total: 0 }]));
  let ok = 0;
  let total = 0;
  let best = null;
  const mistakes = [];

  for (const result of history) {
    ok += result.score;
    total += result.total;
    if (!best || percent(result.score, result.total) > percent(best.score, best.total)) best = result;
    for (const answer of result.answers) {
      const bucket = byTournament[answer.t];
      if (bucket) {
        bucket.total += 1;
        if (answer.ok) bucket.ok += 1;
      }
      if (!answer.ok) mistakes.push({ ...answer, playedAt: result.playedAt });
    }
  }
  mistakes.sort((a, b) => b.playedAt - a.playedAt);
  return { quizzes: history.length, ok, total, best, byTournament, mistakes };
}

// Krátký popis nastavení, např. "Muži · Od 2000"
export function describeSettings(settings) {
  return `${CATEGORY_CHOICES[settings.category] || ''} · ${PERIODS[settings.period]?.name || ''}`;
}

// Hráči s nejvíce tituly (z dat pro zvolenou kategorii)
export function topPlayers(champions, limit = 10) {
  const counts = new Map();
  for (const r of champions) {
    const entry = counts.get(r.id) || { name: r.name, titles: 0 };
    entry.titles += 1;
    counts.set(r.id, entry);
  }
  return [...counts.values()].sort((a, b) => b.titles - a.titles || a.name.localeCompare(b.name, 'cs')).slice(0, limit);
}
