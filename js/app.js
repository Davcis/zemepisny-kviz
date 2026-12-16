// =====================================================================
// app.js – hlavní soubor aplikace
// =====================================================================
//
// Co tu je:
//   - pomocné funkce pro vytváření prvků stránky (HTML elementů)
//   - načtení seznamu zemí (z API nebo z uložené kopie)
//   - 2 obrazovky: Kvíz (nastavení → otázky → výsledek) a Výsledky (historie)
//   - "směrovač" (router) = podle adresy v prohlížeči rozhodne, kterou obrazovku ukázat
//
// Jak aplikace funguje celkově (pro představu):
//   1. index.html má prázdný <main id="obsah">. Všechno uvnitř vytváří tenhle soubor.
//   2. Po načtení se zavolá smerovac() (úplně dole). Ten se podívá na adresu
//      (např. .../#/vysledky) a zavolá funkci pro tu obrazovku (zobrazVysledky).
//   3. Funkce obrazovky vytvoří prvky (nadpisy, tlačítka...) a vloží je do <main>.
//   4. Když uživatel klikne na odkaz v navigaci, změní se část adresy za "#",
//      prohlížeč vyvolá událost 'hashchange' a smerovac() vykreslí jinou obrazovku.
//
// Bezpečnost: veškerý text (co přijde z API i z úložiště) se vkládá jako TEXT,
// nikdy jako HTML (žádné innerHTML). Kdyby v datech byl kus HTML nebo skriptu,
// zobrazí se jen jako obyčejná písmena a nic se nespustí.

// Načteme funkce z ostatních souborů (viz api.js, uloziste.js, kviz.js)
import { stahniZeme } from './api.js';
import {
  nactiUlozeneZeme, ulozZeme, nactiNastaveni, ulozNastaveni, nactiHistorii, pridejVysledek, smazHistorii,
} from './uloziste.js';
import {
  REGIONY, OBLASTI, POCTY_OTAZEK,
  vytvorOtazky, vytvorVysledek, spocitejStatistiky, procenta, popisNastaveni, zamichej,
} from './kviz.js';

// Prvek <main id="obsah"> z index.html – sem vykreslujeme všechny obrazovky.
// document.getElementById najde v HTML prvek podle jeho id.
const obsah = document.getElementById('obsah');

// Seznam zemí se skoro nemění, stačí ho stahovat jednou týdně.
// Čas v JS počítáme v milisekundách: 7 dní × 24 h × 60 min × 60 s × 1000 ms.
const MAX_STARI_DAT = 7 * 24 * 60 * 60 * 1000;

// Rozehraný kvíz. null = žádný kvíz neběží.
// Když běží, je to objekt { nastaveni, seznamZemi, otazky, poradi, odpovedi }.
// Je jen v paměti – po zavření nebo obnovení stránky se zahodí.
// "let" (ne const), protože hodnotu budeme měnit.
let hra = null;

// Funkce, která reaguje na stisk klávesy na obrazovce s otázkou.
// null = klávesy nic nedělají (na ostatních obrazovkách).
let ovladaniKlavesami = null;

// Číslo aktuálního vykreslení. Proč? Stahování dat trvá. Když uživatel mezitím
// přejde na jinou obrazovku, data dorazí pozdě a nesměla by přepsat novou obrazovku.
// Směrovač při každé změně obrazovky číslo zvýší; obrazovka si na začátku zapamatuje
// svoje číslo, a když po stažení zjistí, že už neplatí, nic nevykreslí.
let cisloVykresleni = 0;

/* =========================================================
   Formátování data a času
   ========================================================= */

// Intl.DateTimeFormat = vestavěný nástroj prohlížeče na hezký zápis data
// v daném jazyce. Výsledek pak vypadá např. "10. 12. 14:05".
const formatCasu = new Intl.DateTimeFormat('cs-CZ', {
  day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit',
});

// Čas jako číslo (Date.now()) převede na text "10. 12. 14:05"
function zapisCas(cas) {
  return formatCasu.format(new Date(cas));
}

/* =========================================================
   Pomocné funkce pro práci s DOM (prvky stránky)
   ========================================================= */
//
// DOM = stránka v paměti prohlížeče jako strom prvků (<div>, <p>, <button>...).
// Z JavaScriptu do něj můžeme prvky přidávat, měnit je nebo mazat.

// ---------------------------------------------------------------------
// prvek(znacka, vlastnosti, ...obsah) – vytvoří HTML prvek. Používá se úplně všude.
// ---------------------------------------------------------------------
//   znacka     = název prvku, např. 'p', 'button', 'div'
//   vlastnosti = vlastnosti prvku jako objekt, např. { class: 'tlacitko', type: 'button' }
//                Klíče začínající "on" jsou události: { onclick: funkce } = po kliknutí spusť funkci
//                (názvy jako class, type nebo onclick jsou anglicky, protože tak se jmenují v HTML)
//   obsah      = obsah prvku: text nebo další prvky (může jich být libovolně)
//
// Příklad:  prvek('p', { class: 'perex' }, 'Ahoj ', prvek('strong', {}, 'světe'))
// vytvoří:  <p class="perex">Ahoj <strong>světe</strong></p>
//
// Text se vkládá jako "textový uzel" (createTextNode) – stejně bezpečné
// jako textContent: případné HTML značky v textu se jen vypíšou jako písmena.
//
// "...obsah" (rest parametr) = všechny další argumenty se posbírají do pole.
function prvek(znacka, vlastnosti = {}, ...obsah) {
  const novy = document.createElement(znacka); // nový, zatím prázdný prvek
  for (const [klic, hodnota] of Object.entries(vlastnosti)) {
    // Vlastnosti s hodnotou null/undefined/false vynecháme. Díky tomu jde psát
    // např. { class: podmínka ? 'x' : null } a nic se nenastaví.
    if (hodnota == null || hodnota === false) continue;
    if (klic === 'class') novy.className = hodnota;                                // CSS třída
    else if (klic.startsWith('on')) novy.addEventListener(klic.slice(2), hodnota); // 'onclick' → událost 'click'
    else novy.setAttribute(klic, hodnota === true ? '' : hodnota);                 // ostatní atributy (href, type...)
  }
  // obsah.flat() "zploští" vnořená pole: [a, [b, c]] → [a, b, c].
  // Díky tomu můžeme jako obsah předat i výsledek .map() (což je pole).
  for (const dite of obsah.flat()) {
    // Prázdné hodnoty přeskočíme – umožňuje to zápis "podmínka && prvek(...)":
    // když podmínka neplatí, výsledek je false a nic se nevloží.
    if (dite == null || dite === false) continue;
    // Když je to už prvek (Node), vložíme ho; jinak z toho uděláme text.
    novy.append(dite instanceof Node ? dite : document.createTextNode(String(dite)));
  }
  return novy;
}

// Ikona z knihovny Lucide. Vytvoříme <i data-lucide="název"> a funkce
// obnovIkony() ho pak nahradí za obrázek ikony (SVG).
function ikona(nazev, trida) {
  return prvek('i', { 'data-lucide': nazev, class: trida });
}

function obnovIkony() {
  // window.lucide existuje, jen když se knihovna ikon načetla (v index.html).
  // Když se nenačte (offline bez cache), aplikace funguje dál, jen bez ikon.
  if (window.lucide) window.lucide.createIcons();
}

// ---------------------------------------------------------------------
// hlaska(typ, text) – stavová hláška s ikonou.
// typ: 'nacitani', 'chyba', 'prazdne' (nic tu není), 'info', 'uspech' (povedlo se)
// ---------------------------------------------------------------------
function hlaska(typ, text) {
  // Ke každému typu název ikony
  const ikony = {
    nacitani: 'loader-circle', chyba: 'circle-alert', prazdne: 'info', info: 'info', uspech: 'circle-check',
  };
  // role="alert" / "status" pomáhá čtečkám obrazovky pro nevidomé: hlášku přečtou nahlas.
  // Ikona načítání dostane třídu 'toci-se' (v CSS se točí).
  return prvek('p', { class: `hlaska hlaska-${typ}`, role: typ === 'chyba' ? 'alert' : 'status' },
    ikona(ikony[typ], typ === 'nacitani' ? 'toci-se' : null), prvek('span', {}, text));
}

// Nadpis obrazovky, případně s krátkým popisem pod ním
function hlavickaStranky(nadpis, popis) {
  return prvek('header', { class: 'sloupek sloupek-maly' },
    prvek('h1', {}, nadpis),
    popis && prvek('p', { class: 'perex' }, popis));
}

// napln(cil, ...prvky) – vymaže obsah prvku "cil" a vloží do něj nové prvky.
// Tak se "překresluje" obrazovka. Na konci převede <i data-lucide> na ikony.
// filter(Boolean) vyhodí prázdné hodnoty (false, null), aby se nevkládaly.
function napln(cil, ...prvky) {
  cil.replaceChildren(...prvky.flat().filter(Boolean));
  obnovIkony();
}

// ---------------------------------------------------------------------
// prepinac – skupina přepínacích tlačítek (radio), ze které jde vybrat jen jedno.
// V CSS (třída "prepinac") vypadají jako řada tlačítek vedle sebe.
//   nazev   = název skupiny (podle něj formulář pozná hodnotu)
//   popisek = nadpis skupiny
//   volby   = objekt { hodnota: 'text tlačítka' }
//   vybrano = která hodnota je předvybraná
// ---------------------------------------------------------------------
function prepinac(nazev, popisek, volby, vybrano) {
  return prvek('fieldset', { class: 'bez-ramecku' },
    prvek('legend', {}, popisek),
    prvek('div', { class: 'prepinac' },
      // Pro každou dvojici [hodnota, text] vytvoříme <label><input type="radio">text</label>
      Object.entries(volby).map(([hodnota, text]) => prvek('label', {},
        // String(...) – porovnáváme jako text, protože hodnota může být i číslo (5, 10, 15)
        prvek('input', { type: 'radio', name: nazev, value: hodnota, checked: String(hodnota) === String(vybrano) }),
        text))));
}

// Rozbalovací seznam (<select>) s popiskem
function rozbalovaciSeznam(nazev, popisek, volby, vybrano) {
  const seznam = prvek('select', { name: nazev },
    Object.entries(volby).map(([hodnota, text]) => prvek('option', { value: hodnota }, text)));
  seznam.value = vybrano; // předvybraná možnost
  return prvek('div', { class: 'pole' }, prvek('label', {}, popisek, seznam));
}

// ---------------------------------------------------------------------
// obrazekVlajky – obrázek vlajky z webu flagcdn.com.
// ---------------------------------------------------------------------
// Adresa vypadá např. https://flagcdn.com/w80/cz.png (w80 = šířka 80 px, cz = Česko).
// Kód země je ověřený (jen 2 písmena a–z) už v sestavZeme() v kviz.js,
// takže do adresy nemůže proniknout nic nebezpečného.
//   iso2  = dvoupísmenný kód země, např. 'cz'
//   sirka = jak široká má vlajka na stránce být (v CSS pixelech)
//   trida = CSS třída, podle které se vlajka nastyluje (velikost, rámeček)
function obrazekVlajky(iso2, sirka, trida) {
  const sirky = [20, 40, 80, 160, 320, 640]; // šířky, které flagcdn nabízí
  // find vrátí první prvek pole, který splní podmínku: nejmenší dostatečná šířka
  const sirka1 = sirky.find((s) => s >= sirka) || 640;
  // Pro ostré displeje (mobily, Retina) dvojnásobná velikost
  const sirka2 = sirky.find((s) => s >= sirka * 2) || 640;
  const vOtazce = trida === 'vlajka-velka'; // velká vlajka = vlajka v otázce
  return prvek('img', {
    class: trida,
    src: `https://flagcdn.com/w${sirka1}/${iso2}.png`,
    // srcset říká prohlížeči: "na displeji s dvojnásobnou hustotou pixelů (2x) použij tenhle obrázek"
    srcset: `https://flagcdn.com/w${sirka2}/${iso2}.png 2x`,
    // alt = popis obrázku pro nevidomé. U kvízové vlajky jen "Vlajka" (název by prozradil odpověď),
    // jinde prázdný, protože název země je hned vedle.
    alt: vOtazce ? 'Vlajka' : '',
    // loading: 'lazy' = obrázek se stáhne až ve chvíli, kdy k němu uživatel doscrolluje
    // (šetří data). Vlajku v otázce ale chceme hned ('eager').
    loading: vOtazce ? 'eager' : 'lazy',
    crossorigin: 'anonymous', // flagcdn povoluje CORS; service worker si pak vlajku může uložit pro offline
    // Když se obrázek nenačte (offline), přidáme třídu → v CSS se ukáže šedý obdélník
    onerror: (udalost) => udalost.target.classList.add('vlajka-chybi'),
  });
}

/* =========================================================
   Data: seznam zemí ze Světové banky s offline kopií
   ========================================================= */

// ---------------------------------------------------------------------
// nactiZeme() – získá seznam zemí. Vrací objekt { data, chyba }.
// ---------------------------------------------------------------------
//   data  = { stazeno, seznamZemi } nebo null (žádná data nemáme)
//   chyba = text chyby, nebo null (bez chyby)
//
// Postup:
//   1. Máme uložená data mladší než týden? → použij je (bez internetu, hned).
//   2. Jsme offline? → vrať uložená data (i starší) a hlášku "Jsi offline".
//   3. Jinak stáhni nová data z API a ulož je.
//      Když stahování selže, vrať starší uložená data a chybovou hlášku.
async function nactiZeme() {
  const ulozene = nactiUlozeneZeme();
  // "&&" = "a zároveň". Date.now() - ulozene.stazeno = jak stará data jsou (v ms)
  if (ulozene && Date.now() - ulozene.stazeno < MAX_STARI_DAT) return { data: ulozene, chyba: null };
  // navigator.onLine = prohlížeč ví, jestli je připojený k síti
  if (!navigator.onLine) return { data: ulozene, chyba: 'Jsi offline.' };
  try {
    const seznamZemi = await stahniZeme(); // stažení z API (api.js)
    // Pojistka: když přijde podezřele málo zemí, něco je špatně
    if (seznamZemi.length < 100) throw new Error('Server vrátil chybná data.');
    return { data: ulozZeme(seznamZemi), chyba: null }; // uložit a vrátit
  } catch (chyba) {
    // chyba.message = text chyby (např. 'Server neodpověděl včas.')
    return { data: ulozene, chyba: chyba.message };
  }
}

/* =========================================================
   Obrazovka 1: Kvíz – nastavení (úvodní stránka)
   ========================================================= */

async function zobrazKviz() {
  // Když kvíz právě běží (uživatel se vrátil na záložku Kvíz), ukážeme rozehranou otázku
  if (hra) {
    zobrazOtazku();
    return;
  }
  const mojeCislo = cisloVykresleni;
  // Prázdné "kontejnery", které naplníme, až budou data:
  const telo = prvek('div', {}); // sem přijde formulář s nastavením
  const stena = prvek('div', { class: 'stena-vlajek', 'aria-hidden': 'true' }); // mozaika vlajek v hlavičce

  // Nejdřív vykreslíme kostru stránky: černou hlavičku a pod ní
  // hlášku o načítání, dokud nemáme data
  napln(telo, hlaska('nacitani', 'Načítám seznam zemí…'));
  napln(obsah, prvek('div', { class: 'sloupek sloupek-velky' },
    prvek('section', { class: 'uvod' },
      prvek('div', { class: 'sloupek' },
        prvek('h1', {}, 'Zeměpisný kvíz'),
        prvek('p', { class: 'uvod-text' }, 'Poznáš všechny vlajky světa?')),
      stena),
    telo));

  // Počkáme na data. Mezitím se v "telo" ukazuje "Načítám seznam zemí…".
  const { data, chyba } = await nactiZeme();
  if (mojeCislo !== cisloVykresleni) return; // uživatel mezitím odešel na jinou obrazovku → nic nekreslíme

  // Chybový stav: žádná data (ani uložená) → hláška a tlačítko "Zkusit znovu"
  if (!data) {
    napln(telo, prvek('div', { class: 'sloupek' },
      hlaska('chyba', `Seznam zemí se nepodařilo načíst. ${chyba}`),
      prvek('button', { class: 'tlacitko tlacitko-obrys zarovnat-vlevo', type: 'button', onclick: zobrazKviz },
        ikona('refresh-cw'), 'Zkusit znovu')));
    return;
  }

  // Mozaika z 20 náhodných vlajek (desktop 5 × 4, mobil ukáže 12)
  napln(stena, zamichej(data.seznamZemi).slice(0, 20).map((z) => obrazekVlajky(z.iso2, 80, 'vlajka-stena')));
  const nejlepsi = spocitejStatistiky(nactiHistorii()).nejlepsi;

  // Uložené nastavení ověříme – neplatné hodnoty nahradíme výchozími.
  // (V localStorage může být cokoli, např. ze starší verze aplikace.)
  // "x in objekt" = má objekt klíč x?  includes = obsahuje pole hodnotu?
  const ulozene = nactiNastaveni();
  const nastaveni = {
    oblast: ulozene.oblast in OBLASTI ? ulozene.oblast : 'svet',
    pocet: POCTY_OTAZEK.includes(ulozene.pocet) ? ulozene.pocet : 10,
  };

  // Formulář s nastavením. Object.fromEntries(...map(...)) jen převádí číselníky
  // z kviz.js na tvar { hodnota: 'text' }, který chtějí funkce rozbalovaciSeznam a prepinac.
  const formular = prvek('form', { class: 'sloupek' },
    rozbalovaciSeznam('oblast', 'Oblast',
      Object.fromEntries(Object.entries(OBLASTI).map(([klic, o]) => [klic, o.nazev])), nastaveni.oblast),
    prepinac('pocet', 'Počet otázek',
      Object.fromEntries(POCTY_OTAZEK.map((n) => [n, String(n)])), nastaveni.pocet),
    prvek('button', { class: 'tlacitko tlacitko-cele', type: 'submit' }, ikona('play'), 'Začít kvíz'));

  // Událost 'submit' = uživatel odeslal formulář (kliknul na "Začít kvíz" nebo dal Enter)
  formular.addEventListener('submit', (udalost) => {
    // Normálně by prohlížeč po odeslání formuláře načetl stránku znovu. To nechceme.
    udalost.preventDefault();
    // formular.elements = všechna pole formuláře; pole.oblast.value = vybraná hodnota v poli "oblast"
    const pole = formular.elements;
    const zvolene = { oblast: pole.oblast.value, pocet: Number(pole.pocet.value) };
    ulozNastaveni(zvolene); // zapamatovat na příště
    spustHru(zvolene, data.seznamZemi);
  });

  // Rozvržení: na desktopu nastavení vlevo (7 ze 12 sloupců), čísla vpravo (5 z 12).
  // Na mobilu jsou obě části pod sebou. (Mřížka je v CSS: třídy mrizka, sloupec-7...)
  napln(telo, prvek('div', { class: 'mrizka' },
    prvek('section', { class: 'sloupec-7 plocha sloupek' }, prvek('h2', {}, 'Nastavení'), formular),
    prvek('section', { class: 'sloupec-5 sloupek' },
      prvek('div', { class: 'statistiky' },
        statistika(String(data.seznamZemi.length), 'vlajek'),
        statistika(nejlepsi ? `${procenta(nejlepsi.skore, nejlepsi.celkem)} %` : '–', 'tvůj rekord')),
      // Když se aktualizace nepovedla, ale máme starší data, upozorníme na to
      chyba && hlaska('info', `Používám uložený seznam zemí. ${chyba}`),
      prvek('p', { class: 'zdroj' }, ikona('clock'), `Data: Světová banka, ${zapisCas(data.stazeno)}`))));
}

// Jedna "dlaždice" se statistikou: velké číslo + popisek
function statistika(cislo, popisek) {
  return prvek('div', { class: 'statistika' },
    prvek('div', { class: 'statistika-cislo' }, cislo), prvek('div', { class: 'statistika-popis' }, popisek));
}

// Vytvoří otázky a spustí kvíz
function spustHru(nastaveni, seznamZemi) {
  const otazky = vytvorOtazky(seznamZemi, nastaveni); // kviz.js
  // poradi = která otázka je na řadě (od 0), odpovedi = odpovědi uživatele
  hra = { nastaveni, seznamZemi, otazky, poradi: 0, odpovedi: [] };
  zobrazOtazku();
}

/* =========================================================
   Obrazovka 1: Kvíz – otázka
   ========================================================= */

function zobrazOtazku() {
  const otazka = hra.otazky[hra.poradi]; // aktuální otázka
  const celkem = hra.otazky.length;
  const skore = hra.odpovedi.filter((o) => o.jeSpravne).length; // kolik je zatím správně
  // Místo pro vyhodnocení ("Správně!" / "Špatně.") – zatím prázdné.
  // aria-live="polite" = čtečka obrazovky přečte, co se sem později vloží.
  const vyhodnoceni = prvek('div', { class: 'sloupek vyhodnoceni', 'aria-live': 'polite' });

  // Tlačítka s možnostmi. map projde možnosti a ke každé vytvoří tlačítko;
  // i je pořadí (0–3). 'ABCD'[i] vezme z textu i-té písmeno (popisek A, B, C, D).
  const tlacitka = otazka.moznosti.map((moznost, i) => prvek('button', {
    class: 'moznost', type: 'button', onclick: () => odpovez(i),
  }, prvek('span', { class: 'moznost-pismeno' }, 'ABCD'[i]), prvek('span', {}, moznost)));

  // Funkce uvnitř funkce: spustí se po kliknutí na možnost. "zvolena" = pořadí vybrané možnosti.
  // Vidí proměnné ze zobrazOtazku (otazka, tlacitka, vyhodnoceni...) – tomu se říká closure.
  function odpovez(zvolena) {
    const jeSpravne = zvolena === otazka.spravna; // "===" = přesně se rovná
    // Zablokujeme všechna tlačítka a obarvíme správnou (zeleně) a špatně zvolenou (červeně)
    tlacitka.forEach((tlacitko, i) => {
      tlacitko.disabled = true;
      if (i === otazka.spravna) tlacitko.classList.add('spravne');
      else if (i === zvolena) tlacitko.classList.add('spatne');
    });
    // Zapíšeme odpověď (na konci kvízu z toho vznikne výsledek do historie)
    hra.odpovedi.push({
      iso2: otazka.zeme.iso2, // u chyb pak ukážeme vlajku
      spravnaOdpoved: otazka.moznosti[otazka.spravna],
      zvolenaOdpoved: otazka.moznosti[zvolena],
      jeSpravne,
    });
    const posledni = hra.poradi === celkem - 1; // je to poslední otázka?
    const dalsi = prvek('button', { class: 'tlacitko tlacitko-cele', type: 'button', onclick: dalsiOtazka },
      posledni ? 'Zobrazit výsledek' : 'Další otázka', ikona('arrow-right'));
    const verdikt = jeSpravne ? hlaska('uspech', 'Správně!') : hlaska('chyba', 'Špatně.');
    napln(vyhodnoceni, verdikt, kartaZeme(otazka.zeme), dalsi);
    // Na mobilu je vyhodnocení pod možnostmi – posuneme stránku, aby bylo vidět
    verdikt.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // Kurzor (focus) na tlačítko "Další otázka" → stačí zmáčknout Enter
    dalsi.focus({ preventScroll: true });
  }

  // Vykreslení obrazovky s otázkou
  napln(obsah, prvek('div', { class: 'sloupek sloupek-velky' },
    prvek('div', { class: 'sloupek sloupek-maly' },
      prvek('div', { class: 'kviz-hlavicka' },
        prvek('span', {}, `Otázka ${hra.poradi + 1} z ${celkem}`), // +1, protože pořadí začíná od 0
        prvek('span', {}, `Skóre ${skore}`)),
      // Ukazatel postupu: šířka vnitřního pruhu v procentech
      prvek('div', { class: 'postup', role: 'progressbar', 'aria-label': 'Postup kvízem',
        'aria-valuemin': 0, 'aria-valuemax': celkem, 'aria-valuenow': hra.poradi },
      prvek('span', { style: `width: ${(hra.poradi / celkem) * 100}%` }))),
    prvek('div', { class: 'mrizka' },
      prvek('section', { class: 'sloupec-7 sloupek' },
        prvek('h1', { class: 'otazka' }, 'Které zemi patří tahle vlajka?'),
        prvek('div', { class: 'otazka-vlajka' }, obrazekVlajky(otazka.zeme.iso2, 280, 'vlajka-velka')),
        prvek('div', { class: 'moznosti' }, tlacitka),
        prvek('button', { class: 'tlacitko tlacitko-obrys tlacitko-male zarovnat-vlevo', type: 'button', onclick: ukonciHru },
          ikona('x'), 'Ukončit kvíz')),
      prvek('section', { class: 'sloupec-5' }, vyhodnoceni))));

  // Ovládání klávesnicí: klávesy A–D nebo 1–4 vyberou odpověď.
  // (Enter na "Další otázka" funguje sám, protože tlačítko má focus.)
  // Tuhle funkci volá posluchač 'keydown' úplně dole v souboru.
  ovladaniKlavesami = (udalost) => {
    // Nereagujeme se stisknutým Ctrl/Cmd/Alt (zkratky prohlížeče)
    if (udalost.ctrlKey || udalost.metaKey || udalost.altKey) return;
    const klavesa = udalost.key.toLowerCase(); // udalost.key = stisknutá klávesa, např. 'A' → 'a'
    // indexOf vrátí pozici znaku v textu, nebo -1. Math.max vybere tu platnou:
    // 'b' → 1 (z 'abcd'), '2' → 1 (z '1234'), jiná klávesa → -1
    const i = klavesa.length === 1 ? Math.max('abcd'.indexOf(klavesa), '1234'.indexOf(klavesa)) : -1;
    if (i >= 0 && !tlacitka[i].disabled) {
      udalost.preventDefault();
      tlacitka[i].click(); // "klikneme" na tlačítko z kódu
    }
  };

  // Vlajku z další otázky stáhneme dopředu (vytvoříme obrázek, ale nikam ho nevložíme),
  // ať se po kliknutí na "Další otázka" ukáže hned. U poslední otázky žádná další není.
  const pristi = hra.otazky[hra.poradi + 1];
  if (pristi) obrazekVlajky(pristi.zeme.iso2, 280, 'vlajka-velka');
}

// Přechod na další otázku, nebo na konec kvízu
function dalsiOtazka() {
  hra.poradi += 1;
  if (hra.poradi < hra.otazky.length) {
    window.scrollTo(0, 0); // nahoru na začátek stránky
    zobrazOtazku();
  } else {
    zobrazKonec();
  }
}

// Tlačítko "Ukončit kvíz". confirm() ukáže dialog OK/Zrušit a vrátí true/false.
function ukonciHru() {
  if (hra.odpovedi.length > 0 && !confirm('Ukončit kvíz? Výsledek se neuloží.')) return;
  hra = null;
  ovladaniKlavesami = null;
  zobrazKviz();
}

// Karta se správnou zemí po odpovědi: vlajka, název a oblast
function kartaZeme(zeme) {
  return prvek('article', { class: 'panel karta-zeme' },
    obrazekVlajky(zeme.iso2, 64, 'vlajka-mala'),
    prvek('div', {},
      prvek('h2', {}, zeme.nazev),
      prvek('p', { class: 'karta-popis' }, REGIONY[zeme.region])));
}

/* ---------- Konec kvízu ---------- */

function zobrazKonec() {
  ovladaniKlavesami = null;
  // Nejlepší výsledek PŘED tímto kvízem (abychom poznali nový rekord)
  const dosavadniNejlepsi = spocitejStatistiky(nactiHistorii()).nejlepsi;
  const vysledek = vytvorVysledek(hra.nastaveni, hra.odpovedi);
  const ulozeno = pridejVysledek(vysledek); // uložit do historie (localStorage)
  const { nastaveni, seznamZemi } = hra; // pro tlačítko "Hrát znovu"
  hra = null; // kvíz skončil

  const pct = procenta(vysledek.skore, vysledek.celkem);
  const jeRekord = !dosavadniNejlepsi || pct > procenta(dosavadniNejlepsi.skore, dosavadniNejlepsi.celkem);
  const chyby = vysledek.odpovedi.filter((o) => !o.jeSpravne);

  napln(obsah, prvek('div', { class: 'sloupek sloupek-velky' },
    hlavickaStranky('Hotovo', popisNastaveni(nastaveni)),
    prvek('div', { class: 'mrizka' },
      prvek('section', { class: 'sloupec-5 sloupek' },
        prvek('div', { class: 'panel na-stred' },
          // Kruh se skóre: barevná část odpovídá procentům.
          // style="--p: 80" nastaví CSS proměnnou, se kterou pak počítá CSS (conic-gradient).
          prvek('div', { class: 'kruh', style: `--p: ${pct}`, role: 'img', 'aria-label': `${pct} % správně` },
            prvek('div', { class: 'kruh-vnitrek' },
              prvek('div', {}, prvek('strong', {}, `${vysledek.skore} / ${vysledek.celkem}`), prvek('span', {}, `${pct} %`))))),
        jeRekord && vysledek.skore > 0 && hlaska('uspech', 'Nový osobní rekord!'),
        !ulozeno && hlaska('chyba', 'Výsledek se nepodařilo uložit.'),
        prvek('div', { class: 'sloupek sloupek-maly' },
          prvek('button', {
            class: 'tlacitko tlacitko-cele', type: 'button',
            // Nový kvíz se stejným nastavením (nové náhodné vlajky)
            onclick: () => spustHru(nastaveni, seznamZemi),
          }, ikona('rotate-ccw'), 'Hrát znovu'),
          prvek('a', { class: 'tlacitko tlacitko-obrys tlacitko-cele', href: '#/vysledky' }, ikona('chart-column'), 'Všechny výsledky'))),
      prvek('section', { class: 'sloupec-7 sloupek' },
        prvek('h2', {}, 'Chyby'),
        // Prázdný stav, nebo seznam chyb
        chyby.length === 0
          ? hlaska('prazdne', 'Žádná chyba.')
          : prvek('ul', { class: 'seznam' }, chyby.map(kartaChyby))))));
}

// Jedna chyba v seznamu: vlajka, správná odpověď a co uživatel zvolil
function kartaChyby(odpoved) {
  return prvek('li', { class: 'karta' },
    obrazekVlajky(odpoved.iso2, 48, 'vlajka-mala'),
    prvek('div', { class: 'karta-obsah' },
      prvek('p', { class: 'karta-nazev' }, odpoved.spravnaOdpoved),
      prvek('p', { class: 'karta-popis' }, `Tvoje odpověď: ${odpoved.zvolenaOdpoved}`)));
}

/* =========================================================
   Obrazovka 2: Výsledky (historie z localStorage)
   ========================================================= */

const POCET_ZOBRAZENYCH_CHYB = 10; // kolik posledních chyb ukázat

function zobrazVysledky() {
  const historie = nactiHistorii(); // uloziste.js
  const hlavicka = hlavickaStranky('Výsledky');
  // Prázdný stav: ještě žádný kvíz
  if (historie.length === 0) {
    napln(obsah, prvek('div', { class: 'sloupek sloupek-velky' }, hlavicka,
      prvek('div', { class: 'sloupek' },
        hlaska('prazdne', 'Zatím žádné výsledky.'),
        prvek('a', { class: 'tlacitko zarovnat-vlevo', href: '#/' }, ikona('play'), 'Hrát kvíz'))));
    return;
  }

  const statistiky = spocitejStatistiky(historie); // kviz.js

  napln(obsah, prvek('div', { class: 'sloupek sloupek-velky' },
    hlavicka,
    prvek('div', { class: 'statistiky' },
      statistika(String(statistiky.pocetKvizu), 'kvízů'),
      statistika(`${procenta(statistiky.spravne, statistiky.celkem)} %`, 'úspěšnost'),
      statistika(`${procenta(statistiky.nejlepsi.skore, statistiky.nejlepsi.celkem)} %`, 'nejlepší')),
    prvek('div', { class: 'mrizka' },
      prvek('section', { class: 'sloupec-7 sloupek' },
        prvek('h2', {}, 'Odehrané kvízy'),
        prvek('ul', { class: 'seznam' }, historie.map(kartaVysledku)),
        prvek('button', { class: 'tlacitko tlacitko-obrys tlacitko-male zarovnat-vlevo', type: 'button', onclick: poKliknutiSmazat },
          ikona('trash-2'), 'Smazat historii')),
      prvek('section', { class: 'sloupec-5 sloupek' },
        prvek('h2', {}, 'Chyby k zopakování'),
        statistiky.chyby.length === 0
          ? hlaska('prazdne', 'Zatím žádné chyby.')
          : prvek('ul', { class: 'seznam' }, statistiky.chyby.slice(0, POCET_ZOBRAZENYCH_CHYB).map(kartaChyby))))));
}

// Jeden odehraný kvíz v seznamu: nastavení, datum a skóre s barevným štítkem
function kartaVysledku(vysledek) {
  const pct = procenta(vysledek.skore, vysledek.celkem);
  // Barva štítku podle úspěšnosti (třídy jsou v CSS): zelená / žlutá / červená
  const trida = pct >= 70 ? 'stitek-dobre' : pct >= 40 ? 'stitek-ujde' : 'stitek-spatne';
  return prvek('li', { class: 'karta' },
    prvek('div', { class: 'karta-obsah' },
      prvek('p', { class: 'karta-nazev' }, popisNastaveni(vysledek.nastaveni)),
      prvek('p', { class: 'karta-popis' }, zapisCas(vysledek.odehrano))),
    prvek('span', { class: `stitek ${trida}` }, `${vysledek.skore} / ${vysledek.celkem}`));
}

// Tlačítko "Smazat historii" – po potvrzení smaže a překreslí obrazovku
function poKliknutiSmazat() {
  if (!confirm('Smazat historii?')) return;
  smazHistorii();
  zobrazVysledky();
}

/* =========================================================
   Směrovač (router) podle části URL za # (funguje i na GitHub Pages)
   ========================================================= */
//
// Celá aplikace je jedna stránka (index.html). Různé "obrazovky" rozlišujeme
// podle části adresy za znakem # (tzv. hash):
//   .../zemepisny-kviz/#/          → Kvíz
//   .../zemepisny-kviz/#/vysledky  → Výsledky
// Změna části za # nenačítá stránku znovu – jen vyvolá událost 'hashchange'.
// Díky tomu funguje i tlačítko Zpět v prohlížeči.

// Tabulka obrazovek: adresa → { záložka v navigaci, funkce, která obrazovku vykreslí }
const obrazovky = {
  '#/': { zalozka: 'kviz', zobraz: zobrazKviz },
  '#/vysledky': { zalozka: 'vysledky', zobraz: zobrazVysledky },
};

function smerovac() {
  // location.hash = část adresy od #. Prázdná (úplně první návštěva) → '#/'
  const obrazovka = obrazovky[location.hash || '#/'];
  if (!obrazovka) {
    // Neznámá adresa → přesměrujeme na úvod (tím se znovu zavolá smerovac)
    location.hash = '#/';
    return;
  }
  cisloVykresleni += 1; // nové vykreslení (viz vysvětlení u cisloVykresleni nahoře)
  ovladaniKlavesami = null; // klávesy kvízu platí jen na obrazovce s otázkou
  // Zvýraznění aktivní záložky v navigaci. querySelectorAll najde všechny odkazy
  // v navigaci; data-zalozka v HTML se v JS čte jako odkaz.dataset.zalozka.
  document.querySelectorAll('.navigace a').forEach((odkaz) => {
    if (odkaz.dataset.zalozka === obrazovka.zalozka) odkaz.setAttribute('aria-current', 'page');
    else odkaz.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  obrazovka.zobraz(); // zavoláme funkci obrazovky
}

/* =========================================================
   Stav připojení a spuštění aplikace
   ========================================================= */

// Štítek "Offline" v hlavičce (id="offline" v index.html): skrytý, když jsme online
function aktualizujStavSite() {
  document.getElementById('offline').hidden = navigator.onLine;
}

// Posluchače událostí – "když se stane X, zavolej funkci Y":
window.addEventListener('hashchange', smerovac);                           // změnila se adresa za # → jiná obrazovka
document.addEventListener('keydown', (udalost) => ovladaniKlavesami?.(udalost)); // stisk klávesy → předej dál (když je komu)
window.addEventListener('online', aktualizujStavSite);                     // připojení k internetu se obnovilo
window.addEventListener('offline', aktualizujStavSite);                    // připojení vypadlo

// Tady aplikace opravdu startuje: nastavíme štítek a vykreslíme první obrazovku
aktualizujStavSite();
smerovac();

// Service worker (sw.js) uloží soubory aplikace pro spuštění bez internetu.
// Funguje jen přes http(s) – ne při otevření index.html přímo ze souboru.
// "'serviceWorker' in navigator" = umí to tenhle prohlížeč?
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .catch((chyba) => console.warn('Service worker se nepodařilo zaregistrovat:', chyba));
}
