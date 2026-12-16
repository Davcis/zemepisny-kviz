// =====================================================================
// quiz.js – "mozek" kvízu
// =====================================================================
//
// Tady je všechna logika, která NESAHÁ na stránku (DOM):
//   - číselníky (seznamy oblastí, typů otázek, nastavení)
//   - zpracování dat ze Světové banky na seznam zemí
//   - tvorba otázek
//   - formátování čísel ("10,9 mil.")
//   - statistiky z odehraných kvízů
//
// Funkce jsou "čisté": dostanou vstup, vrátí výstup a nic jiného nemění.
// Díky tomu se dají snadno vyzkoušet zvlášť, bez prohlížeče.
// Zobrazení na stránce řeší až app.js.
//
// "export" před proměnnou nebo funkcí = mohou ji používat i jiné soubory.

// ---------------------------------------------------------------------
// Číselníky
// ---------------------------------------------------------------------
// Objekt { klíč: hodnota } tu používáme jako "slovník" pro převod.
// Např. REGIONS.ECS nebo REGIONS['ECS'] vrátí 'Evropa a Střední Asie'.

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

// Příjmové skupiny podle Světové banky (ukazují se v detailu země)
export const INCOME = {
  HIC: 'Vysoké příjmy',
  UMC: 'Vyšší střední příjmy',
  LMC: 'Nižší střední příjmy',
  LIC: 'Nízké příjmy',
};

// Číselné údaje (ukazatele), které aplikace stahuje.
// code = jak se ukazatel jmenuje v API Světové banky, name = český název.
export const INDICATORS = {
  pop: { code: 'SP.POP.TOTL', name: 'Obyvatelé' },
  area: { code: 'AG.SRF.TOTL.K2', name: 'Rozloha' },
  gdp: { code: 'NY.GDP.PCAP.CD', name: 'HDP na obyvatele' },
};

// Typy otázek (klíč se používá v kódu, text se ukazuje uživateli)
export const TYPES = {
  flag: 'Vlajky',
  region: 'Části světa',
  pop: 'Obyvatelé',
  area: 'Rozloha',
  gdp: 'HDP na obyvatele',
};

// Volba "Otázky" v nastavení: které typy otázek patří do kterého režimu
export const MODES = {
  mix: { name: 'Vše', types: ['flag', 'region', 'pop', 'area', 'gdp'] },
  flags: { name: 'Vlajky', types: ['flag'] },
  numbers: { name: 'Čísla', types: ['pop', 'area', 'gdp'] },
};

// Volba "Oblast" v nastavení. regions = které oblasti Světové banky do ní patří,
// null u celého světa znamená "bez omezení".
export const AREAS = {
  world: { name: 'Celý svět', regions: null },
  europe: { name: 'Evropa a Střední Asie', regions: ['ECS'] },
  asia: { name: 'Asie a Tichomoří', regions: ['EAS', 'SAS'] },
  africa: { name: 'Afrika a Blízký východ', regions: ['SSF', 'MEA'] },
  americas: { name: 'Amerika', regions: ['LCN', 'NAC'] },
};

// Volba "Počet otázek" v nastavení
export const QUESTION_COUNTS = [5, 10, 15];

const CHOICES = 4;     // počet možností u otázky
const MIN_GAP = 1.15;  // u porovnání musí být vítěz aspoň o 15 % před druhým (ať to není loterie)

/* =========================================================
   Zpracování dat ze Světové banky
   ========================================================= */

// České názvy zemí umí přímo prohlížeč! Intl.DisplayNames je vestavěný
// "překladač" názvů. Podle dvoupísmenného kódu země vrátí název v češtině:
//   czechNames.of('CZ') → 'Česko',  czechNames.of('DE') → 'Německo'
// Díky tomu nemusíme mít vlastní seznam českých názvů.
const czechNames = new Intl.DisplayNames(['cs'], { type: 'region' });

// ---------------------------------------------------------------------
// buildCountries – z odpovědí API sestaví seznam zemí pro naši aplikaci.
// ---------------------------------------------------------------------
// countryRows = řádky ze seznamu zemí (název, kód, oblast, souřadnice...)
// indicators  = { pop: Map, area: Map, gdp: Map }, kde každá Map převádí
//               kód země (např. 'CZE') na { value: hodnota, year: rok }.
//
// Výsledek je pole objektů, jeden objekt = jedna země, např.:
//   { code: 'CZE', iso2: 'cz', name: 'Česko', nameEn: 'Czechia', region: 'ECS',
//     pop: 10900000, popYear: 2024, area: 78870, areaYear: 2022, ... }
export function buildCountries(countryRows, indicators) {
  const countries = [];
  // for (const row of pole) = projdi pole prvek po prvku, aktuální prvek je "row"
  for (const row of countryRows) {
    // Mezi zeměmi jsou i souhrny (např. "Evropská unie", "Svět"). Ty mají jako
    // oblast "Aggregates", která v našem REGIONS není → přeskočíme je.
    // Přeskočíme i řádky bez platného dvoupísmenného kódu (kontrola regulárním
    // výrazem /^[A-Z]{2}$/ = "přesně dvě velká písmena").
    // "?." = bezpečný přístup: když row.region neexistuje, nevyhodí chybu, vrátí undefined.
    // "continue" = přeskoč zbytek cyklu a jdi na další řádek.
    if (!REGIONS[row.region?.id] || !/^[A-Z]{2}$/.test(row.iso2Code)) continue;

    const name = czechNames.of(row.iso2Code);
    // Když prohlížeč český název nezná, vrátí jen kód (např. 'JG') → zemi vynecháme
    if (!name || name === row.iso2Code) continue; // např. Normanské ostrovy

    // Vytvoříme objekt země jen s tím, co potřebujeme
    const country = {
      code: row.id,                         // třípísmenný kód, např. 'CZE'
      iso2: row.iso2Code.toLowerCase(),     // dvoupísmenný malými, např. 'cz' (pro adresu vlajky)
      name,                                 // český název (zkratka pro name: name)
      nameEn: row.name,                     // anglický název z API
      region: row.region.id,
      income: INCOME[row.incomeLevel?.id] ? row.incomeLevel.id : null,
      lat: toNumber(row.latitude),          // zeměpisná šířka hlavního města
      lon: toNumber(row.longitude),         // zeměpisná délka hlavního města
    };

    // Doplníme číselné údaje. Object.entries(objekt) vrátí pole dvojic [klíč, hodnota],
    // např. [['pop', Map], ['area', Map], ['gdp', Map]].
    for (const [key, map] of Object.entries(indicators)) {
      const entry = map.get(row.id); // najdi hodnotu pro tuto zemi
      // country[key] = nastav vlastnost, jejíž jméno je v proměnné key (např. country.pop)
      country[key] = entry ? entry.value : null;
      // `${key}Year` složí jméno vlastnosti, např. 'popYear'
      country[`${key}Year`] = entry ? entry.year : null;
    }
    countries.push(country); // push = přidej na konec pole
  }
  // Seřadíme podle českého názvu. localeCompare s 'cs' řadí správně česky
  // (např. "Čad" za "Cejlon", ne na konec).
  return countries.sort((a, b) => a.name.localeCompare(b.name, 'cs'));
}

// ---------------------------------------------------------------------
// latestValues – řádky jednoho ukazatele převede na Map: kód země → hodnota.
// ---------------------------------------------------------------------
// Map je jako objekt-slovník, jen s pohodlnějšími metodami:
//   map.set(klíč, hodnota), map.get(klíč), map.has(klíč)
// API vrací řádky od nejnovějšího roku, proto u každé země bereme
// první vyplněnou hodnotu a další už ignorujeme.
export function latestValues(rows) {
  const map = new Map();
  for (const row of rows) {
    // "== null" platí pro null i undefined (hodnota chybí).
    // Když hodnota chybí nebo zemi už máme, přeskočíme řádek.
    if (row.value == null || map.has(row.countryiso3code)) continue;
    // row.date je rok jako text ('2024'), Number() z něj udělá číslo 2024
    map.set(row.countryiso3code, { value: row.value, year: Number(row.date) });
  }
  return map;
}

// Převede text na číslo. Když to nejde (prázdný text apod.), vrátí null.
function toNumber(text) {
  const number = Number.parseFloat(text);
  return Number.isFinite(number) ? number : null;
}

/* =========================================================
   Tvorba otázek
   ========================================================= */

// Vrátí jen země ze zvolené oblasti.
// filter(funkce) = nové pole jen s prvky, pro které funkce vrátí true.
// includes(x) = obsahuje pole x?
export function filterCountries(countries, area) {
  const regions = AREAS[area]?.regions;
  return regions ? countries.filter((c) => regions.includes(c.region)) : countries;
}

// Typy otázek pro dané nastavení. Otázka "ve které části světa leží"
// nedává smysl, když už je oblast vybraná (odpověď by byla vždy stejná),
// proto ji v tom případě vynecháme.
export function typesFor(settings) {
  // "||" tu znamená: když vlevo nic není, vezmi to vpravo (záloha)
  const types = MODES[settings.mode]?.types || MODES.mix.types;
  return settings.area === 'world' ? types : types.filter((t) => t !== 'region');
}

// ---------------------------------------------------------------------
// createQuestions – vytvoří "count" otázek pro jeden kvíz.
// ---------------------------------------------------------------------
// Každá otázka je objekt:
//   { type: 'flag', text: 'Které zemi patří tahle vlajka?',
//     options: ['Česko', 'Polsko', 'Rakousko', 'Slovensko'],  ← 4 možnosti
//     answer: 0,                                               ← index správné možnosti
//     countries: [...] }                                       ← země, kterých se týká
//
// random = funkce, která vrací náhodné číslo 0 až 1 (výchozí Math.random).
// Je to parametr proto, aby šlo při testování podstrčit "předvídatelnou náhodu".
export function createQuestions(countries, settings, count, random = Math.random) {
  const pool = filterCountries(countries, settings.area); // země, ze kterých vybíráme
  const types = typesFor(settings);
  // Set = množina, každá hodnota v ní může být jen jednou. Metody add / has.
  const used = new Set(); // země, na které už byla otázka (vlajka, část světa)
  const seen = new Set();  // už použité otázky, ať se žádná neopakuje
  const questions = [];

  // Některé pokusy se nepovedou (např. moc vyrovnané hodnoty → otázku zahodíme),
  // proto zkoušíme víckrát, než je otázek (nejvýš 30× víc).
  // Cyklus skončí, až máme dost otázek, nebo došly pokusy.
  for (let attempt = 0; attempt < count * 30 && questions.length < count; attempt++) {
    // Náhodně vybereme typ otázky.
    // random() * délka → číslo 0 až délka; Math.floor ho zaokrouhlí dolů na index.
    const type = types[Math.floor(random() * types.length)];

    // Vlajka a část světa se ptají na JEDNU zemi, čísla POROVNÁVAJÍ 4 země
    const question = type === 'flag' || type === 'region'
      ? subjectQuestion(type, pool, countries, used, random)
      : compareQuestion(type, pool, random);
    if (!question) continue; // pokus se nepovedl, zkusíme znovu

    // "Otisk" otázky: text + seřazené možnosti. Když stejný otisk už máme,
    // byla by to stejná otázka podruhé → přeskočíme.
    const key = `${question.text}|${[...question.options].sort().join('|')}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (question.subject) used.add(question.subject.code);
    questions.push(question);
  }
  return questions;
}

// ---------------------------------------------------------------------
// subjectQuestion – otázka na jednu zemi: čí je vlajka / ve které části světa leží
// ---------------------------------------------------------------------
function subjectQuestion(type, pool, countries, used, random) {
  // Vybereme náhodnou zemi, na kterou jsme se ještě neptali
  const subject = pick(pool.filter((c) => !used.has(c.code)), random);
  if (!subject) return null; // žádná země nezbyla

  // "let" = proměnná, jejíž hodnotu nastavíme později (na rozdíl od const)
  let text;
  let correct; // správná odpověď (text)
  let wrong;   // seznam špatných odpovědí (vybereme z něj 3)
  if (type === 'flag') {
    text = 'Které zemi patří tahle vlajka?';
    correct = subject.name;
    // Špatné možnosti hlavně ze stejné oblasti – sousední země mívají podobné vlajky,
    // takže otázka je zajímavější. Za ně dáme pro jistotu i země z jiných oblastí.
    const sameRegion = shuffle(countries.filter((c) => c.region === subject.region && c !== subject), random);
    const others = shuffle(countries.filter((c) => c.region !== subject.region), random);
    // [...a, ...b] spojí dvě pole do jednoho; map z objektů zemí vytáhne jen názvy
    wrong = [...sameRegion, ...others].map((c) => c.name);
  } else {
    text = `Ve které části světa leží ${subject.name}?`;
    correct = REGIONS[subject.region];
    // Object.values(REGIONS) = pole všech českých názvů oblastí; vyřadíme tu správnou
    wrong = shuffle(Object.values(REGIONS).filter((name) => name !== correct), random);
  }
  // Správná odpověď + první 3 špatné, celé zamíchané (aby správná nebyla vždy první)
  const options = shuffle([correct, ...wrong.slice(0, CHOICES - 1)], random);
  // indexOf(x) = na kterém místě v poli je x
  return { type, text, options, answer: options.indexOf(correct), subject, countries: [subject] };
}

// ---------------------------------------------------------------------
// compareQuestion – porovnání 4 zemí: která má nejvíc / nejméně obyvatel atd.
// ---------------------------------------------------------------------
// type je 'pop', 'area' nebo 'gdp' – zároveň je to název vlastnosti země,
// takže c[type] je např. c.pop (počet obyvatel země c).
function compareQuestion(type, pool, random) {
  // Vezmeme jen země, které daný údaj mají, zamícháme a vezmeme první 4
  const candidates = shuffle(pool.filter((c) => c[type] != null), random).slice(0, CHOICES);
  if (candidates.length < CHOICES) return null; // málo zemí

  const most = random() < 0.6; // v 60 % případů "nejvíc", jinak "nejméně"

  // Seřadíme od vítěze. sort(funkce) porovnává dvojice a, b:
  // b - a řadí od největšího, a - b od nejmenšího.
  // [...candidates] = kopie pole, aby se původní pořadí (= pořadí možností) nezměnilo.
  const ranked = [...candidates].sort((a, b) => (most ? b[type] - a[type] : a[type] - b[type]));
  const [first, second] = ranked; // vítěz a druhý v pořadí

  // Jak moc je vítěz napřed? Např. 1,5 = o 50 %. Když jsou moc blízko
  // (méně než 15 %), otázka by byla jen hádání → zahodíme ji.
  const gap = most ? first[type] / second[type] : second[type] / first[type];
  if (gap < MIN_GAP) return null;

  const texts = {
    pop: most ? 'Která země má nejvíc obyvatel?' : 'Která země má nejméně obyvatel?',
    area: most ? 'Která země je největší rozlohou?' : 'Která země je nejmenší rozlohou?',
    gdp: most ? 'Kde je nejvyšší HDP na obyvatele?' : 'Kde je nejnižší HDP na obyvatele?',
  };
  const options = candidates.map((c) => c.name);
  return {
    type, text: texts[type], options, answer: options.indexOf(first.name), ranked, countries: candidates,
  };
}

// Vybere náhodný prvek pole (nebo null, když je pole prázdné)
function pick(list, random) {
  return list.length ? list[Math.floor(random() * list.length)] : null;
}

// Zamíchá KOPII pole (původní pole nezmění). Postup se jmenuje Fisher–Yates:
// jdeme od konce a každý prvek prohodíme s náhodným prvkem před ním (nebo sám se sebou).
export function shuffle(list, random = Math.random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]]; // prohození dvou prvků
  }
  return copy;
}

/* =========================================================
   Formátování hodnot
   ========================================================= */

// Číslo jako text v českém formátu: 1234567.8 → "1 234 568" (mezery mezi tisíci).
// digits = kolik nejvýš desetinných míst.
function number(value, digits = 0) {
  return value.toLocaleString('cs-CZ', { maximumFractionDigits: digits });
}

// Hodnota ukazatele jako hezký text: "10,9 mil.", "78 871 km²", "31 250 USD"
export function formatValue(type, value) {
  if (value == null) return '–'; // údaj chybí
  if (type === 'pop') {
    // 1e9 = 1 000 000 000 (miliarda), 1e6 = 1 000 000 (milion)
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

// Záznam o odehraném kvízu, který se uloží do historie (localStorage).
// answers = pole odpovědí, každá: { type, text, iso2, correct, chosen, ok }
export function createResult(settings, answers) {
  return {
    // Jedinečné ID: čas + pár náhodných znaků (toString(36) = číslo zapsané písmeny a číslicemi)
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    playedAt: Date.now(),
    settings,
    score: answers.filter((a) => a.ok).length, // počet správných odpovědí
    total: answers.length,                     // počet všech odpovědí
    answers,
  };
}

// Procenta zaokrouhlená na celé číslo. Když je total 0, vrátí 0 (dělit nulou nejde).
export function percent(part, total) {
  return total ? Math.round((part / total) * 100) : 0;
}

// ---------------------------------------------------------------------
// computeStats – spočítá statistiky z historie pro obrazovku Výsledky.
// ---------------------------------------------------------------------
// Vrací: počet kvízů, kolik odpovědí bylo správně a celkem, nejlepší kvíz,
// úspěšnost podle typu otázky a seznam chyb (od nejnovější).
export function computeStats(history) {
  // Pro každý typ otázky připravíme počítadlo { ok: 0, total: 0 }.
  // Výsledek: { flag: {ok:0,total:0}, region: {...}, pop: {...}, ... }
  // (Object.fromEntries udělá z pole dvojic [klíč, hodnota] objekt.)
  const byType = Object.fromEntries(Object.keys(TYPES).map((t) => [t, { ok: 0, total: 0 }]));
  let ok = 0;
  let total = 0;
  let best = null;
  const mistakes = [];

  for (const result of history) {
    ok += result.score;    // "+=" = přičti k dosavadní hodnotě
    total += result.total;
    // Je tenhle kvíz procentuálně lepší než dosud nejlepší? Pak je nový nejlepší.
    if (!best || percent(result.score, result.total) > percent(best.score, best.total)) best = result;
    for (const answer of result.answers) {
      const bucket = byType[answer.type];
      if (bucket) {
        bucket.total += 1;
        if (answer.ok) bucket.ok += 1;
      }
      // Špatné odpovědi si poznamenáme i s časem kvízu ({ ...answer } = kopie objektu)
      if (!answer.ok) mistakes.push({ ...answer, playedAt: result.playedAt });
    }
  }
  // Nejnovější chyby první
  mistakes.sort((a, b) => b.playedAt - a.playedAt);
  return { quizzes: history.length, ok, total, best, byType, mistakes };
}

// Krátký popis nastavení, např. "Vlajky · Evropa a Střední Asie"
export function describeSettings(settings) {
  return `${MODES[settings.mode]?.name || ''} · ${AREAS[settings.area]?.name || ''}`;
}
