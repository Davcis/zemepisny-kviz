// =====================================================================
// app.js – hlavní soubor aplikace
// =====================================================================
//
// Co tu je:
//   - pomocné funkce pro vytváření prvků stránky (HTML elementů)
//   - načtení seznamu zemí (z API nebo z uložené kopie)
//   - 2 obrazovky: Kvíz (nastavení → otázky → výsledek) a Výsledky (historie)
//   - "router" = podle adresy v prohlížeči rozhodne, kterou obrazovku ukázat
//
// Jak aplikace funguje celkově (pro představu):
//   1. index.html má prázdný <main id="view">. Všechno uvnitř vytváří tenhle soubor.
//   2. Po načtení se zavolá router() (úplně dole). Ten se podívá na adresu
//      (např. .../#/vysledky) a zavolá funkci pro tu obrazovku (renderResults).
//   3. Funkce obrazovky vytvoří prvky (nadpisy, tlačítka...) a vloží je do <main>.
//   4. Když uživatel klikne na odkaz v navigaci, změní se část adresy za "#",
//      prohlížeč vyvolá událost 'hashchange' a router() vykreslí jinou obrazovku.
//
// Bezpečnost: veškerý text (co přijde z API i z úložiště) se vkládá jako TEXT,
// nikdy jako HTML (žádné innerHTML). Kdyby v datech byl kus HTML nebo skriptu,
// zobrazí se jen jako obyčejná písmena a nic se nespustí.

// Načteme funkce z ostatních souborů (viz api.js, storage.js, quiz.js)
import { fetchCountries } from './api.js';
import {
  getCachedCountries, saveCountries, getSettings, saveSettings, getHistory, addResult, clearHistory,
} from './storage.js';
import {
  REGIONS, AREAS, QUESTION_COUNTS,
  createQuestions, createResult, computeStats, percent, describeSettings, shuffle,
} from './quiz.js';

// Prvek <main id="view"> z index.html – sem vykreslujeme všechny obrazovky.
// document.getElementById najde v HTML prvek podle jeho id.
const view = document.getElementById('view');

// Seznam zemí se skoro nemění, stačí ho stahovat jednou týdně.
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

// Rozbalovací seznam (<select>) s popiskem
function selectField(name, label, choices, selected) {
  const select = el('select', { name },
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
//   iso2      = dvoupísmenný kód země, např. 'cz'
//   width     = jak široká má vlajka na stránce být (v CSS pixelech)
//   className = CSS třída, podle které se vlajka nastyluje (velikost, rámeček)
function flagImage(iso2, width, className) {
  const sizes = [20, 40, 80, 160, 320, 640]; // šířky, které flagcdn nabízí
  // find vrátí první prvek pole, který splní podmínku: nejmenší dostatečná šířka
  const size1 = sizes.find((s) => s >= width) || 640;
  // Pro ostré displeje (mobily, Retina) dvojnásobná velikost
  const size2 = sizes.find((s) => s >= width * 2) || 640;
  return el('img', {
    class: className,
    src: `https://flagcdn.com/w${size1}/${iso2}.png`,
    // srcset říká prohlížeči: "na displeji s dvojnásobnou hustotou pixelů (2x) použij tenhle obrázek"
    srcset: `https://flagcdn.com/w${size2}/${iso2}.png 2x`,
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
   Data: seznam zemí ze Světové banky s offline kopií
   ========================================================= */

// ---------------------------------------------------------------------
// loadCountries() – získá seznam zemí. Vrací objekt { entry, error }.
// ---------------------------------------------------------------------
//   entry = { fetchedAt, countries } (data) nebo null (žádná data nemáme)
//   error = text chyby, nebo null (bez chyby)
//
// Postup:
//   1. Máme uložená data mladší než týden? → použij je (bez internetu, hned).
//   2. Jsme offline? → vrať uložená data (i starší) a hlášku "Jsi offline".
//   3. Jinak stáhni nová data z API a ulož je.
//      Když stahování selže, vrať starší uložená data a chybovou hlášku.
async function loadCountries() {
  const cached = getCachedCountries();
  // "&&" = "a zároveň". Date.now() - cached.fetchedAt = jak stará data jsou (v ms)
  if (cached && Date.now() - cached.fetchedAt < DATA_MAX_AGE) return { entry: cached, error: null };
  // navigator.onLine = prohlížeč ví, jestli je připojený k síti
  if (!navigator.onLine) return { entry: cached, error: 'Jsi offline.' };
  try {
    const countries = await fetchCountries(); // stažení z API (api.js)
    // Pojistka: když přijde podezřele málo zemí, něco je špatně
    if (countries.length < 100) throw new Error('Server vrátil neúplná data.');
    return { entry: saveCountries(countries), error: null }; // uložit a vrátit
  } catch (err) {
    // err.message = text chyby (např. 'Server neodpověděl včas.')
    return { entry: cached, error: err.message };
  }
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

  // Nejdřív vykreslíme kostru stránky: černou hlavičku (hero) a pod ní
  // stav načítání (loading), dokud nemáme data
  fill(body, stateBox('loading', 'Stahuji seznam zemí ze Světové banky…'));
  fill(view, el('div', { class: 'stack stack-lg' },
    el('section', { class: 'hero' },
      el('div', { class: 'stack' },
        el('h1', {}, 'Zeměpisný kvíz'),
        el('p', { class: 'hero-lead' }, 'Poznáš všechny vlajky světa? Vyber oblast a vyzkoušej se.'),
        figures),
      wall),
    body));

  // Počkáme na data. Mezitím se v "body" ukazuje "Stahuji seznam zemí…".
  const { entry, error } = await loadCountries();
  if (token !== renderToken) return; // uživatel mezitím odešel na jinou obrazovku → nic nekreslíme

  // Chybový stav: žádná data (ani uložená) → hláška a tlačítko "Zkusit znovu"
  if (!entry) {
    fill(body, el('div', { class: 'stack' },
      stateBox('error', `Seznam zemí se nepodařilo stáhnout: ${error}`),
      el('button', { class: 'btn btn-ghost self-start', type: 'button', onclick: renderQuiz },
        icon('refresh-cw'), 'Zkusit znovu')));
    return;
  }

  // Mozaika z 20 náhodných vlajek (desktop 5 × 4, mobil ukáže 12) a hlavní čísla v hlavičce
  const best = computeStats(getHistory()).best;
  fill(wall, shuffle(entry.countries).slice(0, 20).map((c) => flagImage(c.iso2, 80, 'wall-flag')));
  // Malá pomocná funkce (arrow function) jen pro tuhle obrazovku: číslo + popisek
  const figure = (value, label) => el('div', { class: 'hero-figure' }, el('strong', {}, value), el('span', {}, label));
  fill(figures,
    figure(String(entry.countries.length), 'vlajek'),
    figure(best ? `${percent(best.score, best.total)} %` : '–', 'tvůj rekord'));

  // Uložené nastavení ověříme – neplatné hodnoty nahradíme výchozími.
  // (V localStorage může být cokoli, např. ze starší verze aplikace.)
  // "x in objekt" = má objekt klíč x?  includes = obsahuje pole hodnotu?
  const saved = getSettings();
  const settings = {
    area: saved.area in AREAS ? saved.area : 'world',
    count: QUESTION_COUNTS.includes(saved.count) ? saved.count : 10,
  };

  // Formulář s nastavením. Object.fromEntries(...map(...)) jen převádí číselníky
  // z quiz.js na tvar { hodnota: 'text' }, který chtějí funkce selectField a segmented.
  const form = el('form', { class: 'stack' },
    selectField('area', 'Oblast', Object.fromEntries(Object.entries(AREAS).map(([k, a]) => [k, a.name])), settings.area),
    segmented('count', 'Počet otázek', Object.fromEntries(QUESTION_COUNTS.map((n) => [n, String(n)])), settings.count),
    el('button', { class: 'btn btn-block', type: 'submit' }, icon('play'), 'Začít kvíz'));

  // Událost 'submit' = uživatel odeslal formulář (kliknul na "Začít kvíz" nebo dal Enter)
  form.addEventListener('submit', (e) => {
    // Normálně by prohlížeč po odeslání formuláře načetl stránku znovu. To nechceme.
    e.preventDefault();
    // form.elements = všechna pole formuláře; f.area.value = vybraná hodnota v poli "area"
    const f = form.elements;
    const chosen = { area: f.area.value, count: Number(f.count.value) };
    saveSettings(chosen); // zapamatovat na příště
    startGame(chosen, entry.countries);
  });

  // Rozvržení: na desktopu nastavení vlevo (7 ze 12 sloupců), informace vpravo (5 z 12).
  // Na mobilu jsou obě části pod sebou. (Mřížka je v CSS: třídy grid, col-lg-7...)
  fill(body, el('div', { class: 'grid' },
    el('section', { class: 'col-lg-7 sheet stack' }, el('h2', {}, 'Nastavení'), form),
    el('section', { class: 'col-lg-5 stack' },
      el('h2', {}, 'Jak to funguje'),
      el('ul', { class: 'surface-list' },
        el('li', {}, el('span', {}, 'Ukáže se vlajka a 4 možnosti')),
        el('li', {}, el('span', {}, 'Špatné možnosti jsou hlavně sousední země')),
        el('li', {}, el('span', {}, 'Výsledky se ukládají v prohlížeči'))),
      // Když se aktualizace nepovedla, ale máme starší data, upozorníme na to
      error && stateBox('info', `Seznam zemí se nepodařilo aktualizovat (${error}). Používám uloženou verzi.`),
      el('p', { class: 'stamp' }, icon('clock'), `Seznam zemí ze Světové banky, staženo ${formatStamp(entry.fetchedAt)}`))));
}

// Vytvoří otázky a spustí kvíz
function startGame(settings, countries) {
  const questions = createQuestions(countries, settings); // quiz.js
  // index = která otázka je na řadě (od 0), answers = odpovědi uživatele
  game = { settings, countries, questions, index: 0, answers: [] };
  renderQuestion();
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
      iso2: q.country.iso2, // u chyb pak ukážeme vlajku
      correct: q.options[q.answer],
      chosen: q.options[chosen],
      ok,
    });
    const last = game.index === total - 1; // je to poslední otázka?
    const next = el('button', { class: 'btn btn-block', type: 'button', onclick: nextQuestion },
      last ? 'Zobrazit výsledek' : 'Další otázka', icon('arrow-right'));
    const verdict = ok ? stateBox('success', 'Správně!') : stateBox('error', `Špatně. Správná odpověď: ${q.country.name}`);
    fill(feedback, verdict, countryCard(q.country), next);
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
        el('h1', { class: 'question' }, 'Které zemi patří tahle vlajka?'),
        el('div', { class: 'question-flag' }, flagImage(q.country.iso2, 280, 'flag-big')),
        el('div', { class: 'options' }, buttons),
        el('p', { class: 'key-hint' }, 'Tip: odpovídej klávesami ', el('kbd', {}, 'A'), '–', el('kbd', {}, 'D'),
          ', další otázka ', el('kbd', {}, 'Enter'), '.'),
        el('button', { class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: quitGame }, icon('x'), 'Ukončit kvíz')),
      el('section', { class: 'col-lg-5' }, feedback))));

  // Ovládání klávesnicí: klávesy A–D nebo 1–4 vyberou odpověď.
  // (Enter na "Další otázka" funguje sám, protože tlačítko má focus.)
  // Tuhle funkci volá posluchač 'keydown' úplně dole v souboru.
  keyHandler = (e) => {
    // Nereagujeme se stisknutým Ctrl/Cmd/Alt (zkratky prohlížeče)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase(); // e.key = stisknutá klávesa, např. 'A' → 'a'
    // indexOf vrátí pozici znaku v textu, nebo -1. Math.max vybere tu platnou:
    // 'b' → 1 (z 'abcd'), '2' → 1 (z '1234'), jiná klávesa → -1
    const index = key.length === 1 ? Math.max('abcd'.indexOf(key), '1234'.indexOf(key)) : -1;
    if (index >= 0 && !buttons[index].disabled) {
      e.preventDefault();
      buttons[index].click(); // "klikneme" na tlačítko z kódu
    }
  };

  // Vlajku z další otázky stáhneme dopředu (vytvoříme obrázek, ale nikam ho nevložíme),
  // ať se po kliknutí na "Další otázka" ukáže hned. U poslední otázky žádná další není.
  const upcoming = game.questions[game.index + 1];
  if (upcoming) flagImage(upcoming.country.iso2, 280, 'flag-big');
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

// Karta se správnou zemí po odpovědi: vlajka, český a anglický název, oblast
function countryCard(country) {
  return el('article', { class: 'panel country-head' },
    flagImage(country.iso2, 64, 'flag-medium'),
    el('div', {},
      el('h2', {}, country.name),
      // Anglický název jen tehdy, když se liší od českého
      country.nameEn !== country.name && el('p', { class: 'card-sub' }, country.nameEn),
      el('p', { class: 'card-sub' }, REGIONS[country.region])));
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
    : pct >= 70 ? 'Výborně, vlajky znáš.'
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
            // Nový kvíz se stejným nastavením (nové náhodné vlajky)
            onclick: () => startGame(settings, countries),
          }, icon('rotate-ccw'), 'Hrát znovu'),
          el('a', { class: 'btn btn-ghost btn-block', href: '#/vysledky' }, icon('chart-column'), 'Všechny výsledky'))),
      el('section', { class: 'col-lg-7 stack' },
        el('h2', {}, 'Chyby'),
        // Prázdný stav, nebo seznam chyb
        mistakes.length === 0
          ? stateBox('empty', 'Žádná chyba.')
          : el('ul', { class: 'list' }, mistakes.map(mistakeCard))))));
}

// Jedna chyba v seznamu: vlajka, správná odpověď a co uživatel zvolil
function mistakeCard(answer) {
  return el('li', { class: 'card' },
    flagImage(answer.iso2, 48, 'flag-medium'),
    el('div', { class: 'card-main' },
      el('p', { class: 'card-title' }, answer.correct),
      el('p', { class: 'card-sub' }, `Tvoje odpověď: ${answer.chosen}`)));
}

/* =========================================================
   Obrazovka 2: Výsledky (historie z localStorage)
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
// podle části adresy za znakem # (tzv. hash):
//   .../zemepisny-kviz/#/          → Kvíz
//   .../zemepisny-kviz/#/vysledky  → Výsledky
// Změna části za # nenačítá stránku znovu – jen vyvolá událost 'hashchange'.
// Díky tomu funguje i tlačítko Zpět v prohlížeči.

// Tabulka obrazovek: adresa → { záložka v navigaci, funkce, která obrazovku vykreslí }
const routes = {
  '#/': { tab: 'quiz', render: renderQuiz },
  '#/vysledky': { tab: 'results', render: renderResults },
};

function router() {
  // location.hash = část adresy od #. Prázdná (úplně první návštěva) → '#/'
  const route = routes[location.hash || '#/'];
  if (!route) {
    // Neznámá adresa → přesměrujeme na úvod (tím se znovu zavolá router)
    location.hash = '#/';
    return;
  }
  renderToken += 1; // nové vykreslení (viz vysvětlení u renderToken nahoře)
  keyHandler = null; // klávesy kvízu platí jen na obrazovce s otázkou
  // Zvýraznění aktivní záložky v navigaci. querySelectorAll najde všechny odkazy
  // v navigaci; data-tab v HTML se v JS čte jako a.dataset.tab.
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === route.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  route.render(); // zavoláme funkci obrazovky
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
