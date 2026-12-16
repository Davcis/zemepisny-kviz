// =====================================================================
// kviz.js – "mozek" kvízu
// =====================================================================
//
// Tady je všechna logika, která NESAHÁ na stránku (DOM):
//   - číselníky (oblasti světa, počty otázek)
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
// Např. REGIONY.ECS nebo REGIONY['ECS'] vrátí 'Evropa a Střední Asie'.

// Oblasti světa podle Světové banky (kód z API → český název)
export const REGIONY = {
  ECS: 'Evropa a Střední Asie',
  EAS: 'Východní Asie a Tichomoří',
  SAS: 'Jižní Asie',
  MEA: 'Blízký východ a severní Afrika',
  SSF: 'Subsaharská Afrika',
  LCN: 'Latinská Amerika a Karibik',
  NAC: 'Severní Amerika',
};

// Volba "Oblast" v nastavení. regiony = které oblasti Světové banky do ní patří,
// null u celého světa znamená "bez omezení".
export const OBLASTI = {
  svet: { nazev: 'Celý svět', regiony: null },
  evropa: { nazev: 'Evropa a Střední Asie', regiony: ['ECS'] },
  asie: { nazev: 'Asie a Tichomoří', regiony: ['EAS', 'SAS'] },
  afrika: { nazev: 'Afrika a Blízký východ', regiony: ['SSF', 'MEA'] },
  amerika: { nazev: 'Amerika', regiony: ['LCN', 'NAC'] },
};

// Volba "Počet otázek" v nastavení
export const POCTY_OTAZEK = [5, 10, 15];

const POCET_MOZNOSTI = 4; // počet možností u otázky

/* =========================================================
   Zpracování dat ze Světové banky
   ========================================================= */

// České názvy zemí umí přímo prohlížeč! Intl.DisplayNames je vestavěný
// "překladač" názvů. Podle dvoupísmenného kódu země vrátí název v češtině:
//   ceskeNazvy.of('CZ') → 'Česko',  ceskeNazvy.of('DE') → 'Německo'
// Díky tomu nemusíme mít vlastní seznam českých názvů.
const ceskeNazvy = new Intl.DisplayNames(['cs'], { type: 'region' });

// ---------------------------------------------------------------------
// sestavZeme – z odpovědi API sestaví seznam zemí pro naši aplikaci.
// ---------------------------------------------------------------------
// radky = řádky ze seznamu zemí, jeden řádek vypadá zhruba takto:
//   { id: 'CZE', iso2Code: 'CZ', name: 'Czechia', region: { id: 'ECS', value: '...' }, ... }
// (názvy jako iso2Code nebo region jsou anglicky, protože tak je posílá API)
//
// Výsledek je pole objektů, jeden objekt = jedna země:
//   { iso2: 'cz', nazev: 'Česko', region: 'ECS' }
export function sestavZeme(radky) {
  const seznamZemi = [];
  // for (const radek of pole) = projdi pole prvek po prvku, aktuální prvek je "radek"
  for (const radek of radky) {
    // Mezi zeměmi jsou i souhrny (např. "Evropská unie", "Svět"). Ty mají jako
    // oblast "Aggregates", která v našem REGIONY není → přeskočíme je.
    // Přeskočíme i řádky bez platného dvoupísmenného kódu (kontrola regulárním
    // výrazem /^[A-Z]{2}$/ = "přesně dvě velká písmena"). Kód pak použijeme
    // v adrese obrázku vlajky, takže musí být opravdu jen 2 písmena.
    // "?." = bezpečný přístup: když radek.region neexistuje, nevyhodí chybu, vrátí undefined.
    // "continue" = přeskoč zbytek cyklu a jdi na další řádek.
    if (!REGIONY[radek.region?.id] || !/^[A-Z]{2}$/.test(radek.iso2Code)) continue;

    const nazev = ceskeNazvy.of(radek.iso2Code);
    // Když prohlížeč český název nezná, vrátí jen kód (např. 'JG') → zemi vynecháme
    if (!nazev || nazev === radek.iso2Code) continue; // např. Normanské ostrovy

    // Vytvoříme objekt země jen s tím, co potřebujeme. push = přidej na konec pole.
    seznamZemi.push({
      iso2: radek.iso2Code.toLowerCase(), // dvoupísmenný kód malými, např. 'cz' (pro adresu vlajky)
      nazev,                              // český název (zkratka pro nazev: nazev)
      region: radek.region.id,            // kód oblasti, např. 'ECS'
    });
  }
  // Seřadíme podle českého názvu. localeCompare s 'cs' řadí správně česky
  // (např. "Čad" za "Cejlon", ne na konec).
  return seznamZemi.sort((a, b) => a.nazev.localeCompare(b.nazev, 'cs'));
}

/* =========================================================
   Tvorba otázek
   ========================================================= */

// Vrátí jen země ze zvolené oblasti.
// filter(funkce) = nové pole jen s prvky, pro které funkce vrátí true.
// includes(x) = obsahuje pole x?
export function zemeVOblasti(seznamZemi, oblast) {
  const regiony = OBLASTI[oblast]?.regiony;
  return regiony ? seznamZemi.filter((z) => regiony.includes(z.region)) : seznamZemi;
}

// ---------------------------------------------------------------------
// vytvorOtazky – vytvoří otázky pro jeden kvíz.
// ---------------------------------------------------------------------
// Každá otázka je objekt:
//   { zeme: { ...země, jejíž vlajka se ukáže },
//     moznosti: ['Česko', 'Polsko', 'Rakousko', 'Slovensko'],  ← 4 možnosti
//     spravna: 0 }                                              ← pořadí správné možnosti
//
// nahoda = funkce, která vrací náhodné číslo 0 až 1 (výchozí Math.random).
// Je to parametr proto, aby šlo při testování podstrčit "předvídatelnou náhodu".
export function vytvorOtazky(seznamZemi, nastaveni, nahoda = Math.random) {
  // Země ze zvolené oblasti zamícháme a vezmeme prvních "pocet".
  // Díky tomu se žádná vlajka v jednom kvízu neopakuje.
  // (Když je v oblasti méně zemí, než je otázek, bude otázek míň.)
  const vybraneZeme = zamichej(zemeVOblasti(seznamZemi, nastaveni.oblast), nahoda).slice(0, nastaveni.pocet);

  // map = z každé země udělá jednu otázku
  return vybraneZeme.map((zeme) => {
    // Špatné možnosti hlavně ze stejné oblasti – sousední země mívají podobné vlajky,
    // takže otázka je zajímavější. Za ně dáme pro jistotu i země z jiných oblastí.
    const zeStejneOblasti = zamichej(seznamZemi.filter((z) => z.region === zeme.region && z !== zeme), nahoda);
    const ostatni = zamichej(seznamZemi.filter((z) => z.region !== zeme.region), nahoda);
    // [...a, ...b] spojí dvě pole do jednoho; map z objektů zemí vytáhne jen názvy;
    // slice(0, 3) vezme první 3 (POCET_MOZNOSTI - 1 = 3 špatné možnosti)
    const spatne = [...zeStejneOblasti, ...ostatni].map((z) => z.nazev).slice(0, POCET_MOZNOSTI - 1);
    // Správná odpověď + 3 špatné, celé zamíchané (aby správná nebyla vždy první)
    const moznosti = zamichej([zeme.nazev, ...spatne], nahoda);
    // indexOf(x) = na kterém místě v poli je x
    return { zeme, moznosti, spravna: moznosti.indexOf(zeme.nazev) };
  });
}

// Zamíchá KOPII pole (původní pole nezmění). Postup se jmenuje Fisher–Yates:
// jdeme od konce a každý prvek prohodíme s náhodným prvkem před ním (nebo sám se sebou).
export function zamichej(pole, nahoda = Math.random) {
  const kopie = [...pole];
  for (let i = kopie.length - 1; i > 0; i--) {
    // nahoda() * (i + 1) → číslo 0 až i+1; Math.floor ho zaokrouhlí dolů na pořadí
    const j = Math.floor(nahoda() * (i + 1));
    [kopie[i], kopie[j]] = [kopie[j], kopie[i]]; // prohození dvou prvků
  }
  return kopie;
}

/* =========================================================
   Výsledky a statistiky
   ========================================================= */

// Záznam o odehraném kvízu, který se uloží do historie (localStorage).
// odpovedi = pole odpovědí, každá: { iso2, spravnaOdpoved, zvolenaOdpoved, jeSpravne }
export function vytvorVysledek(nastaveni, odpovedi) {
  return {
    // Jedinečné ID: čas + pár náhodných znaků (toString(36) = číslo zapsané písmeny a číslicemi)
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    odehrano: Date.now(),
    nastaveni,
    skore: odpovedi.filter((o) => o.jeSpravne).length, // počet správných odpovědí
    celkem: odpovedi.length,                           // počet všech odpovědí
    odpovedi,
  };
}

// Procenta zaokrouhlená na celé číslo. Když je celkem 0, vrátí 0 (dělit nulou nejde).
export function procenta(cast, celkem) {
  return celkem ? Math.round((cast / celkem) * 100) : 0;
}

// ---------------------------------------------------------------------
// spocitejStatistiky – spočítá statistiky z historie pro obrazovku Výsledky.
// ---------------------------------------------------------------------
// Vrací: počet kvízů, kolik odpovědí bylo správně a celkem, nejlepší kvíz
// a seznam chyb (od nejnovější).
export function spocitejStatistiky(historie) {
  let spravne = 0;
  let celkem = 0;
  let nejlepsi = null;
  const chyby = [];

  for (const vysledek of historie) {
    spravne += vysledek.skore; // "+=" = přičti k dosavadní hodnotě
    celkem += vysledek.celkem;
    // Je tenhle kvíz procentuálně lepší než dosud nejlepší? Pak je nový nejlepší.
    if (!nejlepsi || procenta(vysledek.skore, vysledek.celkem) > procenta(nejlepsi.skore, nejlepsi.celkem)) {
      nejlepsi = vysledek;
    }
    for (const odpoved of vysledek.odpovedi) {
      // Špatné odpovědi si poznamenáme i s časem kvízu ({ ...odpoved } = kopie objektu)
      if (!odpoved.jeSpravne) chyby.push({ ...odpoved, odehrano: vysledek.odehrano });
    }
  }
  // Nejnovější chyby první
  chyby.sort((a, b) => b.odehrano - a.odehrano);
  return { pocetKvizu: historie.length, spravne, celkem, nejlepsi, chyby };
}

// Krátký popis nastavení, např. "Evropa a Střední Asie · 10 otázek"
export function popisNastaveni(nastaveni) {
  return `${OBLASTI[nastaveni.oblast]?.nazev || ''} · ${nastaveni.pocet} otázek`;
}
