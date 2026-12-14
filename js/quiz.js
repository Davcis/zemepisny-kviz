// Logika kvízu bez práce s DOM: číselníky, zpracování dat ze Světové banky,
// tvorba otázek a statistiky. Funkce jsou "čisté" (jen vstup → výstup), dají se snadno otestovat.

// Oblasti světa podle Světové banky (kód z API → český název)
export const REGIONS = {
  ECS: 'Evropa a Střední Asie',
  EAS: 'Východní Asie a Tichomoří',
  SAS: 'Jižní Asie',
  MEA: 'Blízký východ a severní Afrika',
  SSF: 'Subsaharská Afrika',
  LCN: 'Latinská Amerika a Karibik',
  NAC: 'Severní Amerika',
};

// Příjmové skupiny podle Světové banky
export const INCOME = {
  HIC: 'Vysoké příjmy',
  UMC: 'Vyšší střední příjmy',
  LMC: 'Nižší střední příjmy',
  LIC: 'Nízké příjmy',
};

// Číselné údaje, které aplikace stahuje (kód ukazatele Světové banky)
export const INDICATORS = {
  pop: { code: 'SP.POP.TOTL', name: 'Obyvatelé' },
  area: { code: 'AG.SRF.TOTL.K2', name: 'Rozloha' },
  gdp: { code: 'NY.GDP.PCAP.CD', name: 'HDP na obyvatele' },
};

// Typy otázek
export const TYPES = {
  flag: 'Vlajky',
  region: 'Části světa',
  pop: 'Obyvatelé',
  area: 'Rozloha',
  gdp: 'HDP na obyvatele',
};

// Volby v nastavení kvízu
export const MODES = {
  mix: { name: 'Vše', types: ['flag', 'region', 'pop', 'area', 'gdp'] },
  flags: { name: 'Vlajky', types: ['flag'] },
  numbers: { name: 'Čísla', types: ['pop', 'area', 'gdp'] },
  duel: { name: 'Souboj', types: ['pop', 'area', 'gdp'], duel: true }, // vždy 2 země: která je „větší“?
};
// Klasická hra má pevný počet otázek, hra na čas trvá TIME_LIMIT sekund
export const GAMES = { classic: 'Klasická', timed: 'Na čas (60 s)' };
export const TIME_LIMIT = 60;
export const AREAS = {
  world: { name: 'Celý svět', regions: null },
  europe: { name: 'Evropa a Střední Asie', regions: ['ECS'] },
  asia: { name: 'Asie a Tichomoří', regions: ['EAS', 'SAS'] },
  africa: { name: 'Afrika a Blízký východ', regions: ['SSF', 'MEA'] },
  americas: { name: 'Amerika', regions: ['LCN', 'NAC'] },
};
export const QUESTION_COUNTS = [5, 10, 15];

const CHOICES = 4;     // počet možností u otázky
const MIN_GAP = 1.15;  // u porovnání musí být vítěz aspoň o 15 % před druhým (ať to není loterie)

/* =========================================================
   Zpracování dat ze Světové banky
   ========================================================= */

// České názvy zemí umí přímo prohlížeč (podle dvoupísmenného kódu ISO)
const czechNames = new Intl.DisplayNames(['cs'], { type: 'region' });

// Z odpovědí API sestaví seznam zemí. "indicators" = { pop: Map, area: Map, gdp: Map },
// kde Map převádí kód země (CZE) na { value, year }.
export function buildCountries(countryRows, indicators) {
  const countries = [];
  for (const row of countryRows) {
    // Mezi zeměmi jsou i souhrny (např. "Evropská unie") – ty mají oblast "Aggregates"
    if (!REGIONS[row.region?.id] || !/^[A-Z]{2}$/.test(row.iso2Code)) continue;
    const name = czechNames.of(row.iso2Code);
    if (!name || name === row.iso2Code) continue; // bez českého názvu (např. Normanské ostrovy)
    const country = {
      code: row.id,
      iso2: row.iso2Code.toLowerCase(),
      name,
      nameEn: row.name,
      region: row.region.id,
      income: INCOME[row.incomeLevel?.id] ? row.incomeLevel.id : null,
      lat: toNumber(row.latitude),
      lon: toNumber(row.longitude),
    };
    for (const [key, map] of Object.entries(indicators)) {
      const entry = map.get(row.id);
      country[key] = entry ? entry.value : null;
      country[`${key}Year`] = entry ? entry.year : null;
    }
    countries.push(country);
  }
  return countries.sort((a, b) => a.name.localeCompare(b.name, 'cs'));
}

// Řádky ukazatele převede na Map: kód země → nejnovější známá hodnota.
// API vrací řádky od nejnovějšího roku, proto bereme první vyplněnou hodnotu.
export function latestValues(rows) {
  const map = new Map();
  for (const row of rows) {
    if (row.value == null || map.has(row.countryiso3code)) continue;
    map.set(row.countryiso3code, { value: row.value, year: Number(row.date) });
  }
  return map;
}

function toNumber(text) {
  const number = Number.parseFloat(text);
  return Number.isFinite(number) ? number : null;
}

/* =========================================================
   Tvorba otázek
   ========================================================= */

// Země, ze kterých se budou tvořit otázky podle zvolené oblasti
export function filterCountries(countries, area) {
  const regions = AREAS[area]?.regions;
  return regions ? countries.filter((c) => regions.includes(c.region)) : countries;
}

// Typy otázek pro nastavení. Otázka "ve které části světa" nedává smysl,
// když už je oblast vybraná, proto ji pak vynecháme.
export function typesFor(settings) {
  const types = MODES[settings.mode]?.types || MODES.mix.types;
  return settings.area === 'world' ? types : types.filter((t) => t !== 'region');
}

// Vytvoří "count" otázek. Každá má text, 4 možnosti a index správné odpovědi.
// random = generátor náhodných čísel (v testech lze podstrčit předvídatelný).
export function createQuestions(countries, settings, count, random = Math.random) {
  const pool = filterCountries(countries, settings.area);
  const types = typesFor(settings);
  const duel = Boolean(MODES[settings.mode]?.duel);
  const used = new Set(); // země, na které už byla otázka (vlajka, část světa)
  const seen = new Set();  // už použité otázky, ať se žádná neopakuje
  const questions = [];
  // Některé pokusy se nepovedou (např. moc vyrovnané hodnoty), proto víc pokusů než otázek
  for (let attempt = 0; attempt < count * 30 && questions.length < count; attempt++) {
    const type = types[Math.floor(random() * types.length)];
    const question = type === 'flag' || type === 'region'
      ? subjectQuestion(type, pool, countries, used, random)
      : compareQuestion(type, pool, random, duel);
    if (!question) continue;
    const key = `${question.text}|${[...question.options].sort().join('|')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (question.subject) used.add(question.subject.code);
    questions.push(question);
  }
  return questions;
}

// Otázka na jednu zemi: čí je vlajka, nebo ve které části světa leží
function subjectQuestion(type, pool, countries, used, random) {
  const subject = pick(pool.filter((c) => !used.has(c.code)), random);
  if (!subject) return null;
  let text;
  let correct;
  let wrong;
  if (type === 'flag') {
    text = 'Které zemi patří tahle vlajka?';
    correct = subject.name;
    // Špatné možnosti hlavně ze stejné oblasti – sousední vlajky bývají podobné
    const sameRegion = shuffle(countries.filter((c) => c.region === subject.region && c !== subject), random);
    const others = shuffle(countries.filter((c) => c.region !== subject.region), random);
    wrong = [...sameRegion, ...others].map((c) => c.name);
  } else {
    text = `Ve které části světa leží ${subject.name}?`;
    correct = REGIONS[subject.region];
    wrong = shuffle(Object.values(REGIONS).filter((name) => name !== correct), random);
  }
  const options = shuffle([correct, ...wrong.slice(0, CHOICES - 1)], random);
  return { type, text, options, answer: options.indexOf(correct), subject, countries: [subject] };
}

// Porovnání zemí: buď 4 země (která má nejvíc / nejméně obyvatel, největší rozlohu…),
// nebo souboj 2 zemí (která má víc obyvatel, je větší…)
function compareQuestion(type, pool, random, duel = false) {
  const size = duel ? 2 : CHOICES;
  const candidates = shuffle(pool.filter((c) => c[type] != null), random).slice(0, size);
  if (candidates.length < size) return null;
  const most = duel || random() < 0.6; // u souboje vždy "víc", jinak častěji "nejvíc", občas "nejméně"
  // Seřadíme od vítěze: u "nejvíc" sestupně, u "nejméně" vzestupně
  const ranked = [...candidates].sort((a, b) => (most ? b[type] - a[type] : a[type] - b[type]));
  const [first, second] = ranked;
  const gap = most ? first[type] / second[type] : second[type] / first[type];
  if (gap < MIN_GAP) return null;
  const texts = duel ? {
    pop: 'Která země má víc obyvatel?',
    area: 'Která země je větší rozlohou?',
    gdp: 'Kde je vyšší HDP na obyvatele?',
  } : {
    pop: most ? 'Která země má nejvíc obyvatel?' : 'Která země má nejméně obyvatel?',
    area: most ? 'Která země je největší rozlohou?' : 'Která země je nejmenší rozlohou?',
    gdp: most ? 'Kde je nejvyšší HDP na obyvatele?' : 'Kde je nejnižší HDP na obyvatele?',
  };
  const options = candidates.map((c) => c.name);
  return {
    type, duel, text: texts[type], options, answer: options.indexOf(first.name), ranked, countries: candidates,
  };
}

function pick(list, random) {
  return list.length ? list[Math.floor(random() * list.length)] : null;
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
   Formátování hodnot
   ========================================================= */

function number(value, digits = 0) {
  return value.toLocaleString('cs-CZ', { maximumFractionDigits: digits });
}

// "10,9 mil.", "78 871 km²", "31 250 USD"
export function formatValue(type, value) {
  if (value == null) return '–';
  if (type === 'pop') {
    if (value >= 1e9) return `${number(value / 1e9, 2)} mld.`;
    if (value >= 1e6) return `${number(value / 1e6, 1)} mil.`;
    return number(value);
  }
  if (type === 'area') return `${number(value)} km²`;
  return `${number(value)} USD`;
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
    answers, // [{ type, text, iso2, correct, chosen, ok }]
  };
}

export function percent(part, total) {
  return total ? Math.round((part / total) * 100) : 0;
}

// Souhrn historie: počet kvízů, celková úspěšnost, rekordy, úspěšnost podle typu otázky, chyby.
// best = nejlepší klasický kvíz (podle procent), bestTimed = nejvíc správných odpovědí ve hře na čas.
export function computeStats(history) {
  const byType = Object.fromEntries(Object.keys(TYPES).map((t) => [t, { ok: 0, total: 0 }]));
  let ok = 0;
  let total = 0;
  let best = null;
  let bestTimed = null;
  const mistakes = [];

  for (const result of history) {
    ok += result.score;
    total += result.total;
    if (result.settings?.game === 'timed') {
      if (!bestTimed || result.score > bestTimed.score) bestTimed = result;
    } else if (!best || percent(result.score, result.total) > percent(best.score, best.total)) {
      best = result;
    }
    for (const answer of result.answers) {
      const bucket = byType[answer.type];
      if (bucket) {
        bucket.total += 1;
        if (answer.ok) bucket.ok += 1;
      }
      if (!answer.ok) mistakes.push({ ...answer, playedAt: result.playedAt });
    }
  }
  mistakes.sort((a, b) => b.playedAt - a.playedAt);
  return { quizzes: history.length, ok, total, best, bestTimed, byType, mistakes };
}

// Krátký popis nastavení, např. "Vlajky · Evropa a Střední Asie" nebo "Na čas · Souboj · Celý svět"
export function describeSettings(settings) {
  const parts = [MODES[settings.mode]?.name, AREAS[settings.area]?.name];
  if (settings.game === 'timed') parts.unshift('Na čas');
  return parts.filter(Boolean).join(' · ');
}
