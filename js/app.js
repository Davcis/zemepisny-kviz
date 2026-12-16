// =====================================================================
// app.js – hlavní soubor aplikace
// =====================================================================
//
// Co tu je:
//   - pomocné funkce pro vytváření prvků stránky (HTML elementů)
//   - načtení dat o zemích (z API nebo z uložené kopie)
//   - 3 obrazovky: Kvíz, Země, Výsledky (+ detail země)
//   - "router" = podle adresy v prohlížeči rozhodne, kterou obrazovku ukázat
//
// Jak aplikace funguje celkově (pro představu):
//   1. index.html má prázdný <main id="view">. Všechno uvnitř vytváří tenhle soubor.
//   2. Po načtení se zavolá router() (úplně dole). Ten se podívá na adresu
//      (např. .../#/zeme) a zavolá funkci pro tu obrazovku (renderCountries).
//   3. Funkce obrazovky vytvoří prvky (nadpisy, tlačítka...) a vloží je do <main>.
//   4. Když uživatel klikne na odkaz v navigaci, změní se část adresy za "#",
//      prohlížeč vyvolá událost 'hashchange' a router() vykreslí jinou obrazovku.
//
// Bezpečnost: veškerý text (co napíše uživatel i co přijde z API) se vkládá
// jako TEXT, nikdy jako HTML (žádné innerHTML). Kdyby v datech byl kus HTML
// nebo skriptu, zobrazí se jen jako obyčejná písmena a nic se nespustí.

// Načteme funkce z ostatních souborů (viz api.js, storage.js, quiz.js)
import { fetchCountries } from './api.js';
import {
  getCachedCountries, saveCountries, getSettings, saveSettings, getHistory, addResult, clearHistory,
} from './storage.js';
import {
  REGIONS, INCOME, INDICATORS, TYPES, MODES, AREAS, QUESTION_COUNTS,
  createQuestions, createResult, computeStats, percent, describeSettings, formatValue, filterCountries, shuffle,
} from './quiz.js';

// Prvek <main id="view"> z index.html – sem vykreslujeme všechny obrazovky.
// document.getElementById najde v HTML prvek podle jeho id.
const view = document.getElementById('view');

// Údaje Světové banky se mění jednou ročně, stačí je stahovat jednou týdně.
// Čas v JS počítáme v milisekundách: 7 dní × 24 h × 60 min × 60 s × 1000 ms.
const DATA_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

// Rozehraný kvíz. null = žádný kvíz neběží.
// Když běží, je to objekt { settings, countries, questions, index, answers }.
// Je jen v paměti – po zavření nebo obnovení stránky se zahodí.
// "let" (ne const), protože hodnotu budeme měnit.
let game = null;

// Funkce, která reaguje na stisk klávesy na obrazovce s otázkou.
// null = klávesy nic nedělají (na ostatních obrazovkách).
let keyHandler = null;

// Číslo aktuálního vykreslení. Proč? Stahování dat trvá. Když uživatel mezitím
// přejde na jinou obrazovku, data dorazí pozdě a nesměla by přepsat novou obrazovku.
// Router při každé změně obrazovky číslo zvýší; obrazovka si na začátku zapamatuje
// svoje číslo, a když po stažení zjistí, že už neplatí, nic nevykreslí.
let renderToken = 0;

/* =========================================================
   Formátování data a času
   ========================================================= */

// Intl.DateTimeFormat = vestavěný nástroj prohlížeče na hezký zápis data
// v daném jazyce. Výsledek pak vypadá např. "10. 12. 14:05".
const stampFormat = new Intl.DateTimeFormat('cs-CZ', {
  day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit',
});

// Čas jako číslo (Date.now()) převede na text "10. 12. 14:05"
function formatStamp(timestamp) {
  return stampFormat.format(new Date(timestamp));
}

// Řádek s ikonou hodin, např. "216 zemí ze Světové banky, staženo 10. 12. 14:05"
function stampLine(text, timestamp) {
  return el('p', { class: 'stamp' }, icon('clock'), `${text} ${formatStamp(timestamp)}`);
}

/* =========================================================
   Pomocné funkce pro práci s DOM (prvky stránky)
   ========================================================= */
//
// DOM = stránka v paměti prohlížeče jako strom prvků (<div>, <p>, <button>...).
// Z JavaScriptu do něj můžeme prvky přidávat, měnit je nebo mazat.

// ---------------------------------------------------------------------
// el(tag, props, ...children) – vytvoří HTML prvek. Používá se úplně všude.
// ---------------------------------------------------------------------
//   tag      = název prvku, např. 'p', 'button', 'div'
//   props    = vlastnosti prvku jako objekt, např. { class: 'btn', type: 'button' }
//              Klíče začínající "on" jsou události: { onclick: funkce } = po kliknutí spusť funkci
//   children = obsah prvku: text nebo další prvky (může jich být libovolně)
//
// Příklad:  el('p', { class: 'lead' }, 'Ahoj ', el('strong', {}, 'světe'))
// vytvoří:  <p class="lead">Ahoj <strong>světe</strong></p>
//
// Text se vkládá jako "textový uzel" (createTextNode) – stejně bezpečné
// jako textContent: případné HTML značky v textu se jen vypíšou jako písmena.
//
// "...children" (rest parametr) = všechny další argumenty se posbírají do pole.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag); // nový, zatím prázdný prvek
  for (const [key, value] of Object.entries(props)) {
    // Vlastnosti s hodnotou null/undefined/false vynecháme. Díky tomu jde psát
    // např. { class: podmínka ? 'x' : null } a nic se nenastaví.
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;                                  // CSS třída
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);     // 'onclick' → událost 'click'
    else node.setAttribute(key, value === true ? '' : value);                      // ostatní atributy (href, type...)
  }
  // children.flat() "zploští" vnořená pole: [a, [b, c]] → [a, b, c].
  // Díky tomu můžeme jako obsah předat i výsledek .map() (což je pole).
  for (const child of children.flat()) {
    // Prázdné hodnoty přeskočíme – umožňuje to zápis "podmínka && el(...)":
    // když podmínka neplatí, výsledek je false a nic se nevloží.
    if (child == null || child === false) continue;
    // Když je to už prvek (Node), vložíme ho; jinak z toho uděláme text.
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Ikona z knihovny Lucide. Vytvoříme <i data-lucide="název"> a funkce
// refreshIcons() ho pak nahradí za obrázek ikony (SVG).
function icon(name, className) {
  return el('i', { 'data-lucide': name, class: className });
}

function refreshIcons() {
  // window.lucide existuje, jen když se knihovna ikon načetla (v index.html).
  // Když se nenačte (offline bez cache), aplikace funguje dál, jen bez ikon.
  if (window.lucide) window.lucide.createIcons();
}

// ---------------------------------------------------------------------
// stateBox(type, text) – stavová hláška s ikonou.
// type: 'loading' (načítání), 'error' (chyba), 'empty' (nic tu není),
//       'info' (informace), 'success' (povedlo se)
// ---------------------------------------------------------------------
function stateBox(type, text) {
  // Ke každému typu název ikony
  const icons = {
    loading: 'loader-circle', error: 'circle-alert', empty: 'info', info: 'info', success: 'circle-check',
  };
  // role="alert" / "status" pomáhá čtečkám obrazovky pro nevidomé: hlášku přečtou nahlas.
  // Ikona načítání dostane třídu 'spin' (v CSS se točí).
  return el('p', { class: `state state-${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(icons[type], type === 'loading' ? 'spin' : null), el('span', {}, text));
}

// Nadpis obrazovky s krátkým popisem pod ním
function pageHeader(title, text) {
  return el('header', { class: 'stack stack-sm' }, el('h1', {}, title), el('p', { class: 'lead' }, text));
}

// fill(target, ...nodes) – vymaže obsah prvku "target" a vloží do něj nové prvky.
// Tak se "překresluje" obrazovka. Na konci převede <i data-lucide> na ikony.
// filter(Boolean) vyhodí prázdné hodnoty (false, null), aby se nevkládaly.
function fill(target, ...nodes) {
  target.replaceChildren(...nodes.flat().filter(Boolean));
  refreshIcons();
}

// ---------------------------------------------------------------------
// segmented – skupina přepínacích tlačítek (radio), ze které jde vybrat jen jedno.
// V CSS (třída "segmented") vypadají jako řada tlačítek vedle sebe.
//   name     = název skupiny (podle něj formulář pozná hodnotu)
//   legend   = nadpis skupiny
//   choices  = objekt { hodnota: 'text tlačítka' }
//   selected = která hodnota je předvybraná
// ---------------------------------------------------------------------
function segmented(name, legend, choices, selected) {
  return el('fieldset', { class: 'plain' },
    el('legend', {}, legend),
    el('div', { class: 'segmented' },
      // Pro každou dvojici [hodnota, text] vytvoříme <label><input type="radio">text</label>
      Object.entries(choices).map(([value, text]) => el('label', {},
        // String(...) – porovnáváme jako text, protože hodnota může být i číslo (5, 10, 15)
        el('input', { type: 'radio', name, value, checked: String(value) === String(selected) }),
        text))));
}

// Rozbalovací seznam (<select>) s popiskem.
// onchange = funkce, která se spustí, když uživatel vybere jinou možnost.
function selectField(name, label, choices, selected, onchange) {
  const select = el('select', { name, onchange },
    Object.entries(choices).map(([value, text]) => el('option', { value }, text)));
  select.value = selected; // předvybraná možnost
  return el('div', { class: 'field' }, el('label', {}, label, select));
}

// ---------------------------------------------------------------------
// flagImage – obrázek vlajky z webu flagcdn.com.
// ---------------------------------------------------------------------
// Adresa vypadá např. https://flagcdn.com/w80/cz.png (w80 = šířka 80 px, cz = Česko).
// Kód země je ověřený (jen 2 písmena a–z) už v buildCountries() v quiz.js,
// takže do adresy nemůže proniknout nic nebezpečného.
//   width     = jak široká má vlajka na stránce být (v CSS pixelech)
//   className = CSS třída, podle které se vlajka nastyluje (velikost, rámeček)
function flagImage(country, width, className) {
  const sizes = [20, 40, 80, 160, 320, 640]; // šířky, které flagcdn nabízí
  // find vrátí první prvek pole, který splní podmínku: nejmenší dostatečná šířka
  const size1 = sizes.find((s) => s >= width) || 640;
  // Pro ostré displeje (mobily, Retina) dvojnásobná velikost
  const size2 = sizes.find((s) => s >= width * 2) || 640;
  return el('img', {
    class: className,
    src: `https://flagcdn.com/w${size1}/${country.iso2}.png`,
    // srcset říká prohlížeči: "na displeji s dvojnásobnou hustotou pixelů (2x) použij tenhle obrázek"
    srcset: `https://flagcdn.com/w${size2}/${country.iso2}.png 2x`,
    // alt = popis obrázku pro nevidomé. U kvízové vlajky jen "Vlajka" (název by prozradil odpověď),
    // jinde prázdný, protože název země je hned vedle.
    alt: className === 'flag-big' ? 'Vlajka' : '',
    // loading: 'lazy' = obrázek se stáhne až ve chvíli, kdy k němu uživatel doscrolluje
    // (šetří data). Vlajku v otázce ale chceme hned ('eager').
    loading: className === 'flag-big' ? 'eager' : 'lazy',
    crossorigin: 'anonymous', // flagcdn povoluje CORS; service worker si pak vlajku může uložit pro offline
    // Když se obrázek nenačte (offline), přidáme třídu → v CSS se ukáže šedý obdélník
    onerror: (e) => e.target.classList.add('flag-missing'),
  });
}

/* =========================================================
   Data: země ze Světové banky s offline kopií
   ========================================================= */

// Když stahování právě probíhá, je tu jeho "příslib" (Promise), jinak null.
// Díky tomu se stahování nespustí dvakrát, když o data požádají dvě místa najednou.
let loadingCountries = null;

// ---------------------------------------------------------------------
// loadCountries(force) – získá data o zemích. Vrací Promise s objektem { entry, error }.
// ---------------------------------------------------------------------
//   entry = { fetchedAt, countries } (data) nebo null (žádná data nemáme)
//   error = text chyby, nebo null (bez chyby)
//   force = true → stáhni znovu, i když uložená data jsou čerstvá (tlačítko "Aktualizovat data")
//
// Postup:
//   1. Máme uložená data mladší než týden? → použij je (bez internetu, hned).
//   2. Jsme offline? → vrať uložená data (i starší) a hlášku "Jsi offline".
//   3. Jinak stáhni nová data z API a ulož je.
//      Když stahování selže, vrať starší uložená data a chybovou hlášku.
//
// Promise ("příslib") = hodnota, která bude k dispozici později. Na výsledek
// se čeká pomocí await. Promise.resolve(x) = příslib, který je splněný hned.
function loadCountries(force = false) {
  const cached = getCachedCountries();
  // "&&" = "a zároveň". Date.now() - cached.fetchedAt = jak stará data jsou (v ms)
  if (cached && !force && Date.now() - cached.fetchedAt < DATA_MAX_AGE) {
    return Promise.resolve({ entry: cached, error: null });
  }
  // navigator.onLine = prohlížeč ví, jestli je připojený k síti
  if (!navigator.onLine) return Promise.resolve({ entry: cached, error: 'Jsi offline.' });
  if (!loadingCountries) {
    // (async () => { ... })() = vytvoříme asynchronní funkci a hned ji spustíme.
    // Výsledkem je Promise, který si uložíme do loadingCountries.
    loadingCountries = (async () => {
      try {
        const countries = await fetchCountries(); // stažení z API (api.js)
        // Pojistka: když přijde podezřele málo zemí, něco je špatně
        if (countries.length < 100) throw new Error('Server vrátil neúplná data.');
        return { entry: saveCountries(countries), error: null }; // uložit a vrátit
      } catch (err) {
        // err.message = text chyby (např. 'Server neodpověděl včas.')
        return { entry: cached, error: err.message };
      } finally {
        loadingCountries = null; // stahování skončilo
      }
    })();
  }
  return loadingCountries;
}

// Informace o stáří dat. Když se aktualizace nepovedla, přidá i hlášku o chybě.
function dataStatus(entry, error) {
  return el('div', { class: 'stack stack-sm' },
    error && stateBox('info', `Data se nepodařilo aktualizovat (${error}). Používám uloženou verzi.`),
    stampLine(`${entry.countries.length} zemí ze Světové banky, staženo`, entry.fetchedAt));
}

// ---------------------------------------------------------------------
// countriesOrError – společné načtení dat pro všechny obrazovky, které je potřebují.
// ---------------------------------------------------------------------
//   target = prvek, kam se má ukázat "Stahuji data…" nebo chyba
//   token  = číslo vykreslení (viz renderToken nahoře)
//   retry  = funkce, kterou spustí tlačítko "Zkusit znovu"
// Vrací { entry, error }, nebo null, když data nejsou (pak už je na stránce chyba).
async function countriesOrError(target, token, retry, force = false) {
  // 1. Stav načítání
  fill(target, stateBox('loading', 'Stahuji data o zemích ze Světové banky…'));
  const result = await loadCountries(force);
  // 2. Uživatel mezitím odešel na jinou obrazovku → nic nekreslíme
  if (token !== renderToken) return null;
  // 3. Chybový stav: žádná data (ani uložená) → hláška a tlačítko "Zkusit znovu"
  if (!result.entry) {
    fill(target,
      stateBox('error', `Data o zemích se nepodařilo stáhnout: ${result.error}`),
      el('button', { class: 'btn btn-ghost self-start', type: 'button', onclick: () => retry() },
        icon('refresh-cw'), 'Zkusit znovu'));
    return null;
  }
  return result;
}

/* =========================================================
   Obrazovka 1: Kvíz – nastavení (úvodní stránka)
   ========================================================= */

async function renderQuiz() {
  // Když kvíz právě běží (uživatel se vrátil na záložku Kvíz), ukážeme rozehranou otázku
  if (game) {
    renderQuestion();
    return;
  }
  const token = renderToken;
  // Prázdné "kontejnery", které naplníme, až budou data:
  const body = el('div', {}); // sem přijde formulář s nastavením
  const wall = el('div', { class: 'flag-wall', 'aria-hidden': 'true' }); // mozaika vlajek v hlavičce
  const figures = el('div', { class: 'hero-figures' }); // čísla v hlavičce (počet zemí, rekord)

  // Nejdřív vykreslíme kostru stránky: černou hlavičku (hero) a pod ní prázdné body
  fill(view, el('div', { class: 'stack stack-lg' },
    el('section', { class: 'hero' },
      el('div', { class: 'stack' },
        el('h1', {}, 'Zeměpisný kvíz'),
        el('p', { class: 'hero-lead' },
          'Poznáš vlajky? Víš, která země je větší nebo bohatší? Otázky vznikají z aktuálních dat Světové banky.'),
        figures),
      wall),
    body));

  // Počkáme na data. Mezitím se v "body" ukazuje "Stahuji data…".
  const result = await countriesOrError(body, token, renderQuiz);
  if (!result) return; // data nejsou (chyba je už zobrazená) nebo uživatel odešel
  // Destrukturování: vytáhne z objektu result vlastnosti entry a error do proměnných
  const { entry, error } = result;

  // Mozaika z 20 náhodných vlajek (desktop 5 × 4, mobil ukáže 12) a hlavní čísla v hlavičce
  const best = computeStats(getHistory()).best;
  fill(wall, shuffle(entry.countries).slice(0, 20).map((c) => flagImage(c, 80, 'wall-flag')));
  // Malá pomocná funkce (arrow function) jen pro tuhle obrazovku: číslo + popisek
  const figure = (value, label) => el('div', { class: 'hero-figure' }, el('strong', {}, value), el('span', {}, label));
  fill(figures,
    figure(String(entry.countries.length), 'zemí a území'),
    figure(best ? `${percent(best.score, best.total)} %` : '–', 'tvůj rekord'));

  // Uložené nastavení ověříme – neplatné hodnoty nahradíme výchozími.
  // (V localStorage může být cokoli, např. ze starší verze aplikace.)
  // "x in objekt" = má objekt klíč x?
  const saved = getSettings();
  const settings = {
    mode: saved.mode in MODES ? saved.mode : 'mix',
    area: saved.area in AREAS ? saved.area : 'world',
    count: QUESTION_COUNTS.includes(saved.count) ? saved.count : 10,
  };

  // Místo pro chybovou hlášku formuláře (zatím skrytá)
  const formError = el('p', { class: 'form-error', role: 'alert', hidden: true });

  // Formulář s nastavením. Object.fromEntries(...map(...)) jen převádí číselníky
  // z quiz.js na tvar { hodnota: 'text' }, který chtějí funkce segmented a selectField.
  const form = el('form', { class: 'stack' },
    segmented('mode', 'Otázky', Object.fromEntries(Object.entries(MODES).map(([k, m]) => [k, m.name])), settings.mode),
    selectField('area', 'Oblast', Object.fromEntries(Object.entries(AREAS).map(([k, a]) => [k, a.name])), settings.area),
    segmented('count', 'Počet otázek', Object.fromEntries(QUESTION_COUNTS.map((n) => [n, String(n)])), settings.count),
    formError,
    el('button', { class: 'btn btn-block', type: 'submit' }, icon('play'), 'Začít kvíz'));

  // Událost 'submit' = uživatel odeslal formulář (kliknul na "Začít kvíz" nebo dal Enter)
  form.addEventListener('submit', (e) => {
    // Normálně by prohlížeč po odeslání formuláře načetl stránku znovu. To nechceme.
    e.preventDefault();
    // form.elements = všechna pole formuláře; f.mode.value = vybraná hodnota ve skupině "mode"
    const f = form.elements;
    const chosen = { mode: f.mode.value, area: f.area.value, count: Number(f.count.value) };
    saveSettings(chosen); // zapamatovat na příště
    if (!startGame(chosen, entry.countries)) {
      // textContent = nastaví text prvku (bezpečně, jako text)
      formError.textContent = 'Pro tohle nastavení se nepodařilo vytvořit otázky. Zkus jinou oblast.';
      formError.hidden = false;
    }
  });

  // Rozvržení: na desktopu nastavení vlevo (7 ze 12 sloupců), informace vpravo (5 z 12).
  // Na mobilu jsou obě části pod sebou. (Mřížka je v CSS: třídy grid, col-lg-7...)
  fill(body, el('div', { class: 'grid' },
    el('section', { class: 'col-lg-7 sheet stack' }, el('h2', {}, 'Nastavení'), form),
    el('section', { class: 'col-lg-5 stack' },
      el('h2', {}, 'Jak to funguje'),
      el('ul', { class: 'surface-list' },
        el('li', {}, el('span', {}, 'Vlajky: které zemi patří?')),
        el('li', {}, el('span', {}, 'Čísla: obyvatelé, rozloha, HDP na obyvatele')),
        el('li', {}, el('span', {}, 'Po odpovědi uvidíš skutečné hodnoty')),
        el('li', {}, el('span', {}, 'Data se ukládají, kvíz jde hrát i offline'))),
      dataStatus(entry, error))));
}

// Vytvoří otázky a spustí kvíz. Vrací false, když se nepodařilo vytvořit žádnou otázku.
function startGame(settings, countries) {
  const questions = createQuestions(countries, settings, settings.count); // quiz.js
  if (questions.length === 0) return false;
  // index = která otázka je na řadě (od 0), answers = odpovědi uživatele
  game = { settings, countries, questions, index: 0, answers: [] };
  renderQuestion();
  return true;
}

/* =========================================================
   Obrazovka 1: Kvíz – otázka
   ========================================================= */

function renderQuestion() {
  const q = game.questions[game.index]; // aktuální otázka
  const total = game.questions.length;
  const score = game.answers.filter((a) => a.ok).length; // kolik je zatím správně
  // Místo pro vyhodnocení ("Správně!" / "Špatně...") – zatím prázdné.
  // aria-live="polite" = čtečka obrazovky přečte, co se sem později vloží.
  const feedback = el('div', { class: 'stack results', 'aria-live': 'polite' });

  // Tlačítka s možnostmi. map projde možnosti a ke každé vytvoří tlačítko;
  // i je pořadí (0–3). 'ABCD'[i] vezme z textu i-té písmeno (popisek A, B, C, D).
  const buttons = q.options.map((option, i) => el('button', {
    class: 'option', type: 'button', onclick: () => answer(i),
  }, el('span', { class: 'option-key' }, 'ABCD'[i]), el('span', {}, option)));

  // Funkce uvnitř funkce: spustí se po kliknutí na možnost. "chosen" = index vybrané možnosti.
  // Vidí proměnné z renderQuestion (q, buttons, feedback...) – tomu se říká closure.
  function answer(chosen) {
    const ok = chosen === q.answer; // "===" = přesně se rovná
    // Zablokujeme všechna tlačítka a obarvíme správnou (zeleně) a špatně zvolenou (červeně)
    buttons.forEach((button, i) => {
      button.disabled = true;
      if (i === q.answer) button.classList.add('is-correct');
      else if (i === chosen) button.classList.add('is-wrong');
    });
    // Zapíšeme odpověď (na konci kvízu z toho vznikne výsledek do historie)
    game.answers.push({
      type: q.type,
      text: q.text,
      iso2: q.type === 'flag' ? q.subject.iso2 : null, // u chyb pak ukážeme i vlajku
      correct: q.options[q.answer],
      chosen: q.options[chosen],
      ok,
    });
    const last = game.index === total - 1; // je to poslední otázka?
    const next = el('button', { class: 'btn btn-block', type: 'button', onclick: nextQuestion },
      last ? 'Zobrazit výsledek' : 'Další otázka', icon('arrow-right'));
    const verdict = ok ? stateBox('success', 'Správně!') : stateBox('error', `Špatně. Správná odpověď: ${q.options[q.answer]}`);
    // Vyhodnocení + podrobnosti: u porovnání žebříček 4 zemí, jinak karta země
    fill(feedback, verdict, q.ranked ? rankingCard(q) : countryCard(q.subject), next);
    // Na mobilu je vyhodnocení pod možnostmi – posuneme stránku, aby bylo vidět
    verdict.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // Kurzor (focus) na tlačítko "Další otázka" → stačí zmáčknout Enter
    next.focus({ preventScroll: true });
  }

  // Vykreslení obrazovky s otázkou
  fill(view, el('div', { class: 'stack stack-lg' },
    el('div', { class: 'stack stack-sm' },
      el('div', { class: 'quiz-head' },
        el('span', {}, `Otázka ${game.index + 1} z ${total}`), // +1, protože index začíná od 0
        el('span', {}, `Skóre ${score}`)),
      // Ukazatel postupu: šířka vnitřního pruhu v procentech
      el('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Postup kvízem',
        'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': game.index },
      el('span', { style: `width: ${(game.index / total) * 100}%` }))),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-7 stack' },
        el('p', { class: 'muted' }, TYPES[q.type]), // typ otázky, např. "Vlajky"
        el('h1', { class: 'question' }, q.text),
        // Velká vlajka jen u otázky na vlajku (jinak je výsledek false a nic se nevloží)
        q.type === 'flag' && el('div', { class: 'question-flag' }, flagImage(q.subject, 280, 'flag-big')),
        el('div', { class: 'options' }, buttons),
        el('p', { class: 'key-hint' }, 'Tip: odpovídej klávesami ', el('kbd', {}, 'A'), '–', el('kbd', {}, 'D'),
          ', další otázka ', el('kbd', {}, 'Enter'), '.'),
        el('button', { class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: quitGame }, icon('x'), 'Ukončit kvíz')),
      el('section', { class: 'col-lg-5' }, feedback))));

  // Ovládání klávesnicí: klávesy A–D nebo 1–4 vyberou odpověď.
  // (Enter na "Další otázka" funguje sám, protože tlačítko má focus.)
  // Tuhle funkci volá posluchač 'keydown' úplně dole v souboru.
  keyHandler = (e) => {
    // Nereagujeme se stisknutým Ctrl/Cmd/Alt (zkratky prohlížeče) a při psaní do políčka
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, select, textarea')) return;
    const key = e.key.toLowerCase(); // e.key = stisknutá klávesa, např. 'A' → 'a'
    // indexOf vrátí pozici znaku v textu, nebo -1. Math.max vybere tu platnou:
    // 'b' → 1 (z 'abcd'), '2' → 1 (z '1234'), jiná klávesa → -1
    const index = key.length === 1 ? Math.max('abcd'.indexOf(key), '1234'.indexOf(key)) : -1;
    if (index >= 0 && buttons[index] && !buttons[index].disabled) {
      e.preventDefault();
      buttons[index].click(); // "klikneme" na tlačítko z kódu
    }
  };

  // Vlajku z další otázky stáhneme dopředu (vytvoříme obrázek, ale nikam ho nevložíme),
  // ať se po kliknutí na "Další otázka" ukáže hned. "?." = jen když další otázka existuje.
  const upcoming = game.questions[game.index + 1];
  if (upcoming?.type === 'flag') flagImage(upcoming.subject, 240, 'flag-big');
}

// Přechod na další otázku, nebo na konec kvízu
function nextQuestion() {
  game.index += 1;
  if (game.index < game.questions.length) {
    window.scrollTo(0, 0); // nahoru na začátek stránky
    renderQuestion();
  } else {
    renderFinish();
  }
}

// Tlačítko "Ukončit kvíz". confirm() ukáže dialog OK/Zrušit a vrátí true/false.
function quitGame() {
  if (game.answers.length > 0 && !confirm('Opravdu ukončit kvíz? Výsledek se neuloží.')) return;
  game = null;
  keyHandler = null;
  renderQuiz();
}

// Po porovnávací otázce: všechny 4 země seřazené podle hodnoty, vítěz zvýrazněný
function rankingCard(q) {
  const winner = q.ranked[0];
  return el('article', { class: 'panel stack stack-sm' },
    el('h2', {}, INDICATORS[q.type].name),
    // <ol> = číslovaný seznam (1., 2., 3., 4.)
    el('ol', { class: 'surface-list ranking' }, q.ranked.map((c) => el('li', { class: c === winner ? 'is-winner' : null },
      el('span', { class: 'country-name' }, flagImage(c, 24, 'flag-small'), c.name),
      el('span', {}, formatValue(q.type, c[q.type]))))),
    el('p', { class: 'muted small' }, `Údaje ${yearsOf(q.ranked, q.type)}, zdroj: Světová banka.`));
}

// Roky, za které jsou údaje (u různých zemí se mohou lišit): "za rok 2024" nebo "za roky 2023–2025"
function yearsOf(countries, type) {
  const years = countries.map((c) => c[`${type}Year`]).filter(Boolean); // jen vyplněné roky
  // Math.min(...pole) – tři tečky "rozbalí" pole na jednotlivé argumenty
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? `za rok ${min}` : `za roky ${min}–${max}`;
}

/* ---------- Karta země (po otázce na vlajku nebo část světa) ---------- */

// Seznam údajů o zemi: část světa, obyvatelé, rozloha, HDP, příjmová skupina
function countryFacts(country) {
  // Pomocná funkce pro jeden řádek: popisek vlevo, hodnota vpravo
  const row = (label, value) => el('li', {}, el('span', { class: 'muted' }, label), el('span', {}, value));
  return el('ul', { class: 'surface-list' },
    row('Část světa', REGIONS[country.region]),
    // Pro každý ukazatel (pop, area, gdp) jeden řádek; u názvu v závorce rok, ke kterému údaj platí
    Object.entries(INDICATORS).map(([key, ind]) => row(
      country[`${key}Year`] ? `${ind.name} (${country[`${key}Year`]})` : ind.name,
      formatValue(key, country[key]))),
    row('Příjmová skupina', INCOME[country.income] || 'nezařazeno'));
}

function countryCard(country) {
  return el('article', { class: 'panel stack' },
    el('div', { class: 'country-head' },
      flagImage(country, 64, 'flag-medium'),
      el('div', {},
        el('h2', {}, country.name),
        // Anglický název jen tehdy, když se liší od českého
        country.nameEn !== country.name && el('p', { class: 'card-sub' }, country.nameEn))),
    countryFacts(country),
    // Odkaz na detail země, např. #/zeme/CZE
    el('a', { class: 'link', href: `#/zeme/${country.code}` }, 'Detail země', icon('arrow-right')));
}

/* ---------- Konec kvízu ---------- */

function renderFinish() {
  keyHandler = null;
  // Nejlepší výsledek PŘED tímto kvízem (abychom poznali nový rekord)
  const previousBest = computeStats(getHistory()).best;
  const result = createResult(game.settings, game.answers);
  const saved = addResult(result); // uložit do historie (localStorage)
  const { settings, countries } = game; // pro tlačítko "Hrát znovu"
  game = null; // kvíz skončil

  const pct = percent(result.score, result.total);
  const isRecord = !previousBest || pct > percent(previousBest.score, previousBest.total);
  // Řetězený ternární operátor: postupně zkouší podmínky shora dolů
  const verdict = pct === 100 ? 'Perfektní, všechno správně!'
    : pct >= 70 ? 'Výborně, svět znáš.'
      : pct >= 40 ? 'Slušné, ještě je co objevovat.'
        : 'Tohle chce ještě cestovat.';
  const mistakes = result.answers.filter((a) => !a.ok);

  fill(view, el('div', { class: 'stack stack-lg' },
    pageHeader('Hotovo', describeSettings(settings)),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-5 stack' },
        el('div', { class: 'panel center stack' },
          // Kruh se skóre: barevná část odpovídá procentům.
          // style="--p: 80" nastaví CSS proměnnou, se kterou pak počítá CSS (conic-gradient).
          el('div', { class: 'ring', style: `--p: ${pct}`, role: 'img', 'aria-label': `${pct} % správně` },
            el('div', { class: 'ring-inner' },
              el('div', {}, el('strong', {}, `${result.score} / ${result.total}`), el('span', {}, `${pct} %`)))),
          el('p', {}, verdict)),
        isRecord && result.score > 0 && stateBox('success', 'Nový osobní rekord!'),
        !saved && stateBox('error', 'Výsledek se nepodařilo uložit – úložiště prohlížeče je plné nebo zakázané.'),
        el('div', { class: 'stack stack-sm' },
          el('button', {
            class: 'btn btn-block', type: 'button',
            // Nový kvíz se stejným nastavením (nové náhodné otázky)
            onclick: () => { if (!startGame(settings, countries)) renderQuiz(); },
          }, icon('rotate-ccw'), 'Hrát znovu'),
          el('a', { class: 'btn btn-ghost btn-block', href: '#/vysledky' }, icon('chart-column'), 'Všechny výsledky'))),
      el('section', { class: 'col-lg-7 stack' },
        el('h2', {}, 'Chyby'),
        // Prázdný stav, nebo seznam chyb
        mistakes.length === 0
          ? stateBox('empty', 'Žádná chyba.')
          : el('ul', { class: 'list' }, mistakes.map(mistakeCard))))));
}

// Jedna chyba v seznamu: (vlajka), otázka, správná odpověď a co uživatel zvolil
function mistakeCard(answer) {
  return el('li', { class: 'card' },
    // Vlajku ukážeme jen u otázek na vlajku a jen s platným kódem (2 malá písmena).
    // (answer.iso2 || '') = když iso2 je null, použij prázdný text
    /^[a-z]{2}$/.test(answer.iso2 || '') && flagImage(answer, 48, 'flag-medium'),
    el('div', { class: 'card-main' },
      el('p', { class: 'card-title' }, answer.text),
      el('p', { class: 'card-sub' }, `Správně: ${answer.correct} · Tvoje odpověď: ${answer.chosen}`)));
}

/* =========================================================
   Obrazovka 2: Země (přehled všech zemí)
   ========================================================= */

// Stav filtrů. Je mimo funkci, takže si ho aplikace pamatuje, i když uživatel
// odejde na jinou obrazovku a vrátí se (dokud nezavře stránku).
const browse = { area: 'world', sort: 'name', query: '' };
const SORTS = { name: 'Podle názvu', pop: 'Nejvíc obyvatel', area: 'Největší rozloha', gdp: 'Nejvyšší HDP na obyvatele' };

// Upraví text pro hledání: bez diakritiky a malými písmeny ("Česko" → "cesko").
// normalize('NFD') rozloží "č" na "c" + háček; replace pak háčky a čárky
// (znaky z rozsahu U+0300–U+036F) smaže.
function normalize(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

async function renderCountries(force = false) {
  const token = renderToken;
  const body = el('div', {});
  fill(view, el('div', { class: 'stack stack-lg' },
    pageHeader('Země', 'Všechny státy a území, pro které Světová banka zveřejňuje údaje.'),
    body));

  const result = await countriesOrError(body, token, () => renderCountries(force), force);
  if (!result) return;
  const { entry, error } = result;

  // Kontejner pro seznam zemí – překreslujeme jen ho (ne celou stránku),
  // aby při psaní do vyhledávání nezmizel kurzor z políčka.
  const list = el('div', { 'aria-live': 'polite' });
  // Vyhledávací políčko. Událost 'input' nastane při každém napsaném znaku.
  const search = el('input', {
    type: 'search', name: 'country', placeholder: 'Např. Česko', autocomplete: 'off', value: browse.query,
    oninput: (e) => update('query', e.target.value), // e.target = prvek, kde událost nastala
  });

  // Změní jeden filtr (query / area / sort) a překreslí seznam
  function update(key, value) {
    browse[key] = value;
    draw();
  }

  // Vykreslí seznam zemí podle aktuálních filtrů
  function draw() {
    const query = normalize(browse.query.trim()); // trim() = oříznout mezery na krajích
    // 1. jen země z vybrané oblasti, 2. jen ty, jejichž český nebo anglický název obsahuje hledaný text
    const rows = filterCountries(entry.countries, browse.area)
      .filter((c) => !query || normalize(c.name).includes(query) || normalize(c.nameEn).includes(query));
    if (browse.sort !== 'name') {
      // Řazení od největšího. "??" = když hodnota chybí (null), použij -1 → země bez údaje dáme na konec
      rows.sort((a, b) => (b[browse.sort] ?? -1) - (a[browse.sort] ?? -1));
    }
    // Jaký údaj ukázat na dlaždici: při řazení podle názvu počet obyvatel, jinak ten, podle kterého řadíme
    const valueKey = browse.sort === 'name' ? 'pop' : browse.sort;
    fill(list, rows.length === 0
      ? stateBox('empty', 'Žádná země neodpovídá hledání.') // prázdný stav
      : el('div', { class: 'stack stack-sm' },
        el('p', { class: 'muted small' }, `Počet: ${rows.length}`),
        // Mřížka dlaždic; každá dlaždice je odkaz na detail země
        el('ul', { class: 'country-grid' }, rows.map((c) => el('li', {},
          el('a', { class: 'tile', href: `#/zeme/${c.code}` },
            flagImage(c, 200, 'tile-flag'),
            el('span', { class: 'tile-body' },
              el('span', { class: 'tile-name' }, c.name),
              el('span', { class: 'tile-value' }, formatValue(valueKey, c[valueKey])))))))));
  }

  fill(body, el('div', { class: 'grid' },
    el('section', { class: 'col-lg-8 stack' },
      el('div', { class: 'field' }, el('label', {}, 'Hledat zemi', search)),
      el('div', { class: 'row' },
        selectField('area', 'Oblast', Object.fromEntries(Object.entries(AREAS).map(([k, a]) => [k, a.name])),
          browse.area, (e) => update('area', e.target.value)),
        selectField('sort', 'Řadit', SORTS, browse.sort, (e) => update('sort', e.target.value))),
      list),
    el('section', { class: 'col-lg-4 stack' },
      el('h2', {}, 'O datech'),
      el('p', { class: 'muted' },
        'Údaje o obyvatelích, rozloze a HDP na obyvatele jsou nejnovější, které Světová banka zveřejnila. České názvy zemí doplňuje prohlížeč.'),
      dataStatus(entry, error),
      el('button', {
        // force = true → stáhne data znovu, i když jsou čerstvá
        class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: () => renderCountries(true),
      }, icon('refresh-cw'), 'Aktualizovat data'))));
  draw(); // první vykreslení seznamu
}

/* ---------- Detail země (adresa #/zeme/CZE) ---------- */

// code = třípísmenný kód země z adresy (router ho předá jako parametr)
async function renderCountry(code) {
  const token = renderToken;
  const body = el('div', {});
  fill(view, el('div', { class: 'stack' }, body));
  const result = await countriesOrError(body, token, () => renderCountry(code));
  if (!result) return;
  // find = najdi první zemi, jejíž kód odpovídá
  const country = result.entry.countries.find((c) => c.code === code);
  if (!country) {
    // Neznámý kód v adrese (např. #/zeme/XYZ) → chybová hláška
    fill(body, el('div', { class: 'stack' }, backLink(), stateBox('error', 'Tuhle zemi neznáme.')));
    return;
  }

  // Jeden údaj s pořadím ve světě (např. "Obyvatelé: 10,9 mil., 87. místo ze 215").
  // Pruh ukazuje, kolik zemí je „pod ní“ (čím delší, tím výš v pořadí).
  const figure = (key) => {
    // Všechny země s tímto údajem seřazené od největšího
    const sorted = result.entry.countries.filter((c) => c[key] != null).sort((a, b) => b[key] - a[key]);
    const index = sorted.indexOf(country); // pořadí (od 0), -1 = země údaj nemá
    const year = country[`${key}Year`];
    return el('div', { class: 'figure' },
      el('div', { class: 'figure-label' }, year ? `${INDICATORS[key].name} (${year})` : INDICATORS[key].name),
      el('div', { class: 'figure-value' }, formatValue(key, country[key])),
      index >= 0 && el('div', { class: 'bar', 'aria-hidden': 'true' },
        el('span', { style: `width: ${((sorted.length - index) / sorted.length) * 100}%` })),
      el('div', { class: 'figure-rank' }, index >= 0 ? `${index + 1}. místo ze ${sorted.length}` : 'Bez údaje'));
  };
  // Odkaz na mapu OpenStreetMap se špendlíkem na hlavním městě (když známe souřadnice)
  const mapUrl = country.lat != null && country.lon != null
    ? `https://www.openstreetmap.org/?mlat=${country.lat}&mlon=${country.lon}#map=5/${country.lat}/${country.lon}`
    : null;

  fill(body, el('div', { class: 'stack stack-lg' },
    el('section', { class: 'hero' },
      el('div', { class: 'stack' },
        backLink(),
        el('div', {},
          el('h1', {}, country.name),
          country.nameEn !== country.name && el('p', { class: 'hero-lead' }, country.nameEn)),
        el('div', { class: 'row-wrap' },
          el('span', { class: 'chip' }, icon('map-pin'), REGIONS[country.region]),
          country.income && el('span', { class: 'chip' }, INCOME[country.income]))),
      flagImage(country, 320, 'flag-hero')),
    el('section', { class: 'stack' },
      el('h2', {}, 'Údaje a pořadí ve světě'),
      // Object.keys(INDICATORS) = ['pop', 'area', 'gdp'] → pro každý jeden "figure"
      el('div', { class: 'figures' }, Object.keys(INDICATORS).map(figure)),
      // target="_blank" = otevřít v nové záložce; rel="noopener" = bezpečnostní pojistka k tomu
      mapUrl && el('a', { class: 'link', href: mapUrl, target: '_blank', rel: 'noopener' },
        'Hlavní město na mapě', icon('external-link')))));
}

// Odkaz zpět na přehled zemí
function backLink() {
  return el('a', { class: 'back', href: '#/zeme' }, icon('arrow-left'), 'Všechny země');
}

/* =========================================================
   Obrazovka 3: Výsledky (historie z localStorage)
   ========================================================= */

const MISTAKES_SHOWN = 10; // kolik posledních chyb ukázat

function renderResults() {
  const history = getHistory(); // storage.js
  const header = pageHeader('Výsledky', 'Odehrané kvízy a statistiky. Ukládají se jen v tomto prohlížeči.');
  // Prázdný stav: ještě žádný kvíz
  if (history.length === 0) {
    fill(view, el('div', { class: 'stack stack-lg' }, header,
      el('div', { class: 'stack' },
        stateBox('empty', 'Zatím tu nejsou žádné výsledky. Zahraj si první kvíz.'),
        el('a', { class: 'btn self-start', href: '#/' }, icon('play'), 'Hrát kvíz'))));
    return;
  }

  const stats = computeStats(history); // quiz.js
  // Jedna "dlaždice" se statistikou: velké číslo + popisek
  const stat = (value, label) => el('div', { class: 'stat' },
    el('div', { class: 'stat-value' }, value), el('div', { class: 'stat-label' }, label));

  fill(view, el('div', { class: 'stack stack-lg' },
    header,
    el('div', { class: 'stats' },
      stat(String(stats.quizzes), 'kvízů'),
      stat(`${percent(stats.ok, stats.total)} %`, 'úspěšnost'),
      stat(`${percent(stats.best.score, stats.best.total)} %`, 'nejlepší')),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-7 stack' },
        el('h2', {}, 'Odehrané kvízy'),
        el('ul', { class: 'list' }, history.map(resultCard)),
        el('button', { class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: onClear }, icon('trash-2'), 'Smazat historii')),
      el('section', { class: 'col-lg-5 stack' },
        el('h2', {}, 'Úspěšnost podle typu otázky'),
        // Pruh ukazuje procento správných odpovědí u daného typu otázky.
        // Object.entries(stats.byType) = [['flag', {ok, total}], ['region', {...}], ...]
        el('ul', { class: 'bars' }, Object.entries(stats.byType).map(([key, s]) => el('li', {},
          el('div', { class: 'bar-head' },
            el('span', {}, TYPES[key]),
            el('span', { class: 'muted' }, s.total ? `${s.ok} / ${s.total} · ${percent(s.ok, s.total)} %` : 'zatím bez odpovědí')),
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('span', { style: `width: ${percent(s.ok, s.total)}%` }))))),
        el('h2', {}, 'Chyby k zopakování'),
        stats.mistakes.length === 0
          ? stateBox('empty', 'Zatím žádné chyby.')
          : el('ul', { class: 'list' }, stats.mistakes.slice(0, MISTAKES_SHOWN).map(mistakeCard))))));
}

// Jeden odehraný kvíz v seznamu: nastavení, datum a skóre s barevným štítkem
function resultCard(result) {
  const pct = percent(result.score, result.total);
  // Barva štítku podle úspěšnosti (třídy jsou v CSS): zelená / žlutá / červená
  const tagClass = pct >= 70 ? 'tag-win' : pct >= 40 ? 'tag-ujde' : 'tag-loss';
  return el('li', { class: 'card' },
    el('div', { class: 'card-main' },
      el('p', { class: 'card-title' }, describeSettings(result.settings)),
      el('p', { class: 'card-sub' }, formatStamp(result.playedAt))),
    el('div', { class: 'card-side' },
      el('span', { class: `tag ${tagClass}` }, `${result.score} / ${result.total}`)));
}

// Tlačítko "Smazat historii" – po potvrzení smaže a překreslí obrazovku
function onClear() {
  if (!confirm('Smazat všechny uložené výsledky?')) return;
  clearHistory();
  renderResults();
}

/* =========================================================
   Směrování (router) podle části URL za # (funguje i na GitHub Pages)
   ========================================================= */
//
// Celá aplikace je jedna stránka (index.html). Různé "obrazovky" rozlišujeme
// podle části adresy za znakem # (tzv. hash), např.:
//   .../zemepisny-kviz/#/          → Kvíz
//   .../zemepisny-kviz/#/zeme      → Země
//   .../zemepisny-kviz/#/zeme/CZE  → detail Česka
//   .../zemepisny-kviz/#/vysledky  → Výsledky
// Změna části za # nenačítá stránku znovu – jen vyvolá událost 'hashchange'.
// Díky tomu funguje i tlačítko Zpět v prohlížeči.

// Tabulka cest. pattern = regulární výraz (vzor), kterému musí adresa odpovídat.
//   ^ = začátek, $ = konec, \/ = lomítko, ? = předchozí znak může chybět
//   ([A-Z]{3}) = přesně 3 velká písmena; závorky je "zachytí" jako parametr
// tab = která položka v navigaci se zvýrazní, render = funkce, která obrazovku vykreslí
const routes = [
  { pattern: /^#?\/?$/, tab: 'quiz', render: renderQuiz },
  { pattern: /^#\/zeme$/, tab: 'countries', render: renderCountries },
  { pattern: /^#\/zeme\/([A-Z]{3})$/, tab: 'countries', render: renderCountry },
  { pattern: /^#\/vysledky$/, tab: 'results', render: renderResults },
];

function router() {
  const hash = location.hash || '#/'; // location.hash = část adresy od #; prázdná → '#/'
  const route = routes.find((r) => r.pattern.test(hash)); // test = odpovídá adresa vzoru?
  if (!route) {
    // Neznámá adresa → přesměrujeme na úvod (tím se znovu zavolá router)
    location.hash = '#/';
    return;
  }
  // Zachycené části adresy, např. ['CZE'] u #/zeme/CZE (u ostatních prázdné pole).
  // match vrací [celá shoda, 1. závorka, ...]; slice(1) vynechá celou shodu.
  const params = hash.match(route.pattern).slice(1);
  renderToken += 1; // nové vykreslení (viz vysvětlení u renderToken nahoře)
  keyHandler = null; // klávesy kvízu platí jen na obrazovce s otázkou
  // Zvýraznění aktivní záložky v navigaci. querySelectorAll najde všechny odkazy
  // v navigaci; data-tab v HTML se v JS čte jako a.dataset.tab.
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === route.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  // Zavoláme funkci obrazovky; "...params" předá parametry (např. renderCountry('CZE'))
  route.render(...params);
}

/* =========================================================
   Stav připojení a spuštění aplikace
   ========================================================= */

// Štítek "Offline" v hlavičce (id="net-status" v index.html): skrytý, když jsme online
function updateNetStatus() {
  document.getElementById('net-status').hidden = navigator.onLine;
}

// Posluchače událostí – "když se stane X, zavolej funkci Y":
window.addEventListener('hashchange', router);                   // změnila se adresa za # → jiná obrazovka
document.addEventListener('keydown', (e) => keyHandler?.(e));    // stisk klávesy → předej keyHandleru (když existuje)
window.addEventListener('online', updateNetStatus);              // připojení k internetu se obnovilo
window.addEventListener('offline', updateNetStatus);             // připojení vypadlo

// Tady aplikace opravdu startuje: nastavíme štítek a vykreslíme první obrazovku
updateNetStatus();
router();

// Service worker (sw.js) uloží soubory aplikace pro spuštění bez internetu.
// Funguje jen přes http(s) – ne při otevření index.html přímo ze souboru.
// "'serviceWorker' in navigator" = umí to tenhle prohlížeč?
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .catch((err) => console.warn('Service worker se nepodařilo zaregistrovat:', err));
}
