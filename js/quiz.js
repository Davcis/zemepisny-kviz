// =====================================================================
// quiz.js – "mozek" kvízu
// =====================================================================
//
// Tady je všechna logika, která NESAHÁ na stránku (DOM):
//   - číselníky (oblasti světa, nastavení)
//   - zpracování dat ze Světové banky na seznam zemí
//   - tvorba otázek "Které zemi patří tahle vlajka?"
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

const CHOICES = 4; // počet možností u otázky

/* =========================================================
   Zpracování dat ze Světové banky
   ========================================================= */

// České názvy zemí umí přímo prohlížeč! Intl.DisplayNames je vestavěný
// "překladač" názvů. Podle dvoupísmenného kódu země vrátí název v češtině:
//   czechNames.of('CZ') → 'Česko',  czechNames.of('DE') → 'Německo'
// Díky tomu nemusíme mít vlastní seznam českých názvů.
const czechNames = new Intl.DisplayNames(['cs'], { type: 'region' });

// ---------------------------------------------------------------------
// buildCountries – z odpovědi API sestaví seznam zemí pro naši aplikaci.
// ---------------------------------------------------------------------
// rows = řádky ze seznamu zemí, jeden řádek vypadá zhruba takto:
//   { id: 'CZE', iso2Code: 'CZ', name: 'Czechia', region: { id: 'ECS', value: '...' }, ... }
//
// Výsledek je pole objektů, jeden objekt = jedna země:
//   { code: 'CZE', iso2: 'cz', name: 'Česko', nameEn: 'Czechia', region: 'ECS' }
export function buildCountries(rows) {
  const countries = [];
  // for (const row of pole) = projdi pole prvek po prvku, aktuální prvek je "row"
  for (const row of rows) {
    // Mezi zeměmi jsou i souhrny (např. "Evropská unie", "Svět"). Ty mají jako
    // oblast "Aggregates", která v našem REGIONS není → přeskočíme je.
    // Přeskočíme i řádky bez platného dvoupísmenného kódu (kontrola regulárním
    // výrazem /^[A-Z]{2}$/ = "přesně dvě velká písmena"). Kód pak použijeme
    // v adrese obrázku vlajky, takže musí být opravdu jen 2 písmena.
    // "?." = bezpečný přístup: když row.region neexistuje, nevyhodí chybu, vrátí undefined.
    // "continue" = přeskoč zbytek cyklu a jdi na další řádek.
    if (!REGIONS[row.region?.id] || !/^[A-Z]{2}$/.test(row.iso2Code)) continue;

    const name = czechNames.of(row.iso2Code);
    // Když prohlížeč český název nezná, vrátí jen kód (např. 'JG') → zemi vynecháme
    if (!name || name === row.iso2Code) continue; // např. Normanské ostrovy

    // Vytvoříme objekt země jen s tím, co potřebujeme. push = přidej na konec pole.
    countries.push({
      code: row.id,                       // třípísmenný kód, např. 'CZE'
      iso2: row.iso2Code.toLowerCase(),   // dvoupísmenný malými, např. 'cz' (pro adresu vlajky)
      name,                               // český název (zkratka pro name: name)
      nameEn: row.name,                   // anglický název z API
      region: row.region.id,              // kód oblasti, např. 'ECS'
    });
  }
  // Seřadíme podle českého názvu. localeCompare s 'cs' řadí správně česky
  // (např. "Čad" za "Cejlon", ne na konec).
  return countries.sort((a, b) => a.name.localeCompare(b.name, 'cs'));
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

// ---------------------------------------------------------------------
// createQuestions – vytvoří otázky pro jeden kvíz.
// ---------------------------------------------------------------------
// Každá otázka je objekt:
//   { country: { ...země, jejíž vlajka se ukáže },
//     options: ['Česko', 'Polsko', 'Rakousko', 'Slovensko'],  ← 4 možnosti
//     answer: 0 }                                              ← index správné možnosti
//
// random = funkce, která vrací náhodné číslo 0 až 1 (výchozí Math.random).
// Je to parametr proto, aby šlo při testování podstrčit "předvídatelnou náhodu".
export function createQuestions(countries, settings, random = Math.random) {
  // Země ze zvolené oblasti zamícháme a vezmeme prvních "count".
  // Díky tomu se žádná vlajka v jednom kvízu neopakuje.
  // (Když je v oblasti méně zemí, než je otázek, bude otázek míň.)
  const subjects = shuffle(filterCountries(countries, settings.area), random).slice(0, settings.count);

  // map = z každé země udělá jednu otázku
  return subjects.map((country) => {
    // Špatné možnosti hlavně ze stejné oblasti – sousední země mívají podobné vlajky,
    // takže otázka je zajímavější. Za ně dáme pro jistotu i země z jiných oblastí.
    const sameRegion = shuffle(countries.filter((c) => c.region === country.region && c !== country), random);
    const others = shuffle(countries.filter((c) => c.region !== country.region), random);
    // [...a, ...b] spojí dvě pole do jednoho; map z objektů zemí vytáhne jen názvy;
    // slice(0, 3) vezme první 3 (CHOICES - 1 = 3 špatné možnosti)
    const wrong = [...sameRegion, ...others].map((c) => c.name).slice(0, CHOICES - 1);
    // Správná odpověď + 3 špatné, celé zamíchané (aby správná nebyla vždy první)
    const options = shuffle([country.name, ...wrong], random);
    // indexOf(x) = na kterém místě v poli je x
    return { country, options, answer: options.indexOf(country.name) };
  });
}

// Zamíchá KOPII pole (původní pole nezmění). Postup se jmenuje Fisher–Yates:
// jdeme od konce a každý prvek prohodíme s náhodným prvkem před ním (nebo sám se sebou).
export function shuffle(list, random = Math.random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    // random() * (i + 1) → číslo 0 až i+1; Math.floor ho zaokrouhlí dolů na index
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]]; // prohození dvou prvků
  }
  return copy;
}

/* =========================================================
   Výsledky a statistiky
   ========================================================= */

// Záznam o odehraném kvízu, který se uloží do historie (localStorage).
// answers = pole odpovědí, každá: { iso2, correct, chosen, ok }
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
// Vrací: počet kvízů, kolik odpovědí bylo správně a celkem, nejlepší kvíz
// a seznam chyb (od nejnovější).
export function computeStats(history) {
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
      // Špatné odpovědi si poznamenáme i s časem kvízu ({ ...answer } = kopie objektu).
      // Jen ty s vlajkou (iso2) – starší verze aplikace měla i jiné typy otázek.
      if (!answer.ok && answer.iso2) mistakes.push({ ...answer, playedAt: result.playedAt });
    }
  }
  // Nejnovější chyby první
  mistakes.sort((a, b) => b.playedAt - a.playedAt);
  return { quizzes: history.length, ok, total, best, mistakes };
}

// Krátký popis nastavení, např. "Evropa a Střední Asie · 10 otázek"
export function describeSettings(settings) {
  return `${AREAS[settings.area]?.name || ''} · ${settings.count} otázek`;
}
