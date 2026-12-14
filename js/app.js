// Hlavní soubor aplikace: směrování mezi obrazovkami a vykreslování.
// Veškerý text (vstupy uživatele i data z API) se vkládá jako text, nikdy jako HTML.

import { fetchCountries } from './api.js';
import {
  getCachedCountries, saveCountries, getSettings, saveSettings, getHistory, addResult, clearHistory,
} from './storage.js';
import {
  REGIONS, INCOME, INDICATORS, TYPES, MODES, AREAS, QUESTION_COUNTS, GAMES, TIME_LIMIT,
  createQuestions, createResult, computeStats, percent, describeSettings, formatValue, filterCountries, shuffle,
} from './quiz.js';

const view = document.getElementById('view');

// Údaje Světové banky se mění jednou ročně, stačí je stahovat jednou týdně
const DATA_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

// Rozehraný kvíz (jen v paměti – po zavření stránky se zahodí)
let game = null;

// Ovládání klávesnicí pro právě zobrazenou otázku (null = klávesy nic nedělají)
let keyHandler = null;

// Číslo aktuálního vykreslení. Když uživatel mezitím přejde jinam,
// pozdě dorazivší data z API už obrazovku nepřepíšou.
let renderToken = 0;

/* =========================================================
   Formátování
   ========================================================= */

const stampFormat = new Intl.DateTimeFormat('cs-CZ', {
  day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit',
});

function formatStamp(timestamp) {
  return stampFormat.format(new Date(timestamp));
}

// Řádek "Staženo 10. 12. 14:05" pod nadpisem
function stampLine(text, timestamp) {
  return el('p', { class: 'stamp' }, icon('clock'), `${text} ${formatStamp(timestamp)}`);
}

/* =========================================================
   Pomocné funkce pro práci s DOM
   ========================================================= */

// Vytvoří element. Řetězce v "children" se vloží jako textové uzly (bezpečné jako textContent).
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Ikona Lucide – <i data-lucide> se po vykreslení nahradí za SVG.
function icon(name, className) {
  return el('i', { 'data-lucide': name, class: className });
}

function refreshIcons() {
  // Když se knihovna ikon nenačte (offline bez cache), aplikace funguje dál bez ikon.
  if (window.lucide) window.lucide.createIcons();
}

// Stavová hláška: načítání, chyba, prázdný seznam, informace nebo úspěch.
function stateBox(type, text) {
  const icons = {
    loading: 'loader-circle', error: 'circle-alert', empty: 'info', info: 'info', success: 'circle-check',
  };
  return el('p', { class: `state state-${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(icons[type], type === 'loading' ? 'spin' : null), el('span', {}, text));
}

// Nadpis obrazovky s krátkým popisem
function pageHeader(title, text) {
  return el('header', { class: 'stack stack-sm' }, el('h1', {}, title), el('p', { class: 'lead' }, text));
}

// Nahradí obsah prvku a převede ikony.
function fill(target, ...nodes) {
  target.replaceChildren(...nodes.flat().filter(Boolean));
  refreshIcons();
}

// Přepínač z přepínacích tlačítek (radio) – vzhled "segmented" z CSS
function segmented(name, legend, choices, selected) {
  return el('fieldset', { class: 'plain' },
    el('legend', {}, legend),
    el('div', { class: 'segmented' },
      Object.entries(choices).map(([value, text]) => el('label', {},
        el('input', { type: 'radio', name, value, checked: String(value) === String(selected) }),
        text))));
}

// Výběr ze seznamu (<select>) s popiskem
function selectField(name, label, choices, selected, onchange) {
  const select = el('select', { name, onchange },
    Object.entries(choices).map(([value, text]) => el('option', { value }, text)));
  select.value = selected;
  return el('div', { class: 'field' }, el('label', {}, label, select));
}

// Obrázek vlajky z flagcdn.com. Kód země je ověřený (2 písmena a–z) v buildCountries().
// width = šířka v CSS pixelech; pro ostré displeje se nabídne i dvojnásobná velikost.
function flagImage(country, width, className) {
  const sizes = [20, 40, 80, 160, 320, 640]; // šířky, které flagcdn nabízí
  const size1 = sizes.find((s) => s >= width) || 640;
  const size2 = sizes.find((s) => s >= width * 2) || 640;
  return el('img', {
    class: className,
    src: `https://flagcdn.com/w${size1}/${country.iso2}.png`,
    srcset: `https://flagcdn.com/w${size2}/${country.iso2}.png 2x`,
    alt: className === 'flag-big' ? 'Vlajka' : '', // název země je hned vedle, u kvízu ho prozradit nesmíme
    loading: className === 'flag-big' ? 'eager' : 'lazy', // vlajka v otázce hned, ostatní až při posunu
    crossorigin: 'anonymous', // flagcdn povoluje CORS; service worker si pak vlajku může uložit pro offline
    onerror: (e) => e.target.classList.add('flag-missing'), // offline – místo vlajky šedý obdélník
  });
}

/* =========================================================
   Data: země ze Světové banky s offline kopií
   ========================================================= */

let loadingCountries = null; // probíhající stahování (ať se nespustí dvakrát)

// Vrátí { entry, error }. entry = { fetchedAt, countries } nebo null.
// Čerstvá uložená data se použijí hned; jinak se stáhnou a při chybě
// (nebo offline) se použije starší uložená kopie, pokud existuje.
function loadCountries(force = false) {
  const cached = getCachedCountries();
  if (cached && !force && Date.now() - cached.fetchedAt < DATA_MAX_AGE) {
    return Promise.resolve({ entry: cached, error: null });
  }
  if (!navigator.onLine) return Promise.resolve({ entry: cached, error: 'Jsi offline.' });
  if (!loadingCountries) {
    loadingCountries = (async () => {
      try {
        const countries = await fetchCountries();
        if (countries.length < 100) throw new Error('Server vrátil neúplná data.');
        return { entry: saveCountries(countries), error: null };
      } catch (err) {
        return { entry: cached, error: err.message };
      } finally {
        loadingCountries = null;
      }
    })();
  }
  return loadingCountries;
}

// Informace o stáří dat a případné chybě při aktualizaci
function dataStatus(entry, error) {
  return el('div', { class: 'stack stack-sm' },
    error && stateBox('info', `Data se nepodařilo aktualizovat (${error}). Používám uloženou verzi.`),
    stampLine(`${entry.countries.length} zemí ze Světové banky, staženo`, entry.fetchedAt));
}

// Společné načtení dat pro všechny obrazovky, které je potřebují.
// Ukáže načítání, při chybě hlášku s tlačítkem "Zkusit znovu". Vrací null, když data nejsou.
async function countriesOrError(target, token, retry, force = false) {
  fill(target, stateBox('loading', 'Stahuji data o zemích ze Světové banky…'));
  const result = await loadCountries(force);
  if (token !== renderToken) return null; // uživatel mezitím odešel na jinou obrazovku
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
   Obrazovka 1: Kvíz – nastavení
   ========================================================= */

async function renderQuiz() {
  if (game) {
    renderQuestion();
    return;
  }
  const token = renderToken;
  const body = el('div', {});
  const wall = el('div', { class: 'flag-wall', 'aria-hidden': 'true' }); // vlajky doplníme po načtení dat
  const figures = el('div', { class: 'hero-figures' });
  fill(view, el('div', { class: 'stack stack-lg' },
    el('section', { class: 'hero' },
      el('div', { class: 'stack' },
        el('h1', {}, 'Zeměpisný kvíz'),
        el('p', { class: 'hero-lead' },
          'Poznáš vlajky? Víš, která země je větší nebo bohatší? Otázky vznikají z aktuálních dat Světové banky.'),
        figures),
      wall),
    body));

  const result = await countriesOrError(body, token, renderQuiz);
  if (!result) return;
  const { entry, error } = result;

  // Mozaika z 20 náhodných vlajek (desktop 5 × 4, mobil ukáže 12) a hlavní čísla v hlavičce
  const { best, bestTimed } = computeStats(getHistory());
  fill(wall, shuffle(entry.countries).slice(0, 20).map((c) => flagImage(c, 80, 'wall-flag')));
  const figure = (value, label) => el('div', { class: 'hero-figure' }, el('strong', {}, value), el('span', {}, label));
  fill(figures,
    figure(String(entry.countries.length), 'zemí a území'),
    figure(best ? `${percent(best.score, best.total)} %` : '–', 'tvůj rekord'),
    bestTimed && figure(String(bestTimed.score), `správně za ${TIME_LIMIT} s`));

  // Uložené nastavení ověříme – neplatné hodnoty nahradíme výchozími
  const saved = getSettings();
  const settings = {
    game: saved.game in GAMES ? saved.game : 'classic',
    mode: saved.mode in MODES ? saved.mode : 'mix',
    area: saved.area in AREAS ? saved.area : 'world',
    count: QUESTION_COUNTS.includes(saved.count) ? saved.count : 10,
  };
  const formError = el('p', { class: 'form-error', role: 'alert', hidden: true });
  // Počet otázek má smysl jen v klasické hře
  const countField = segmented('count', 'Počet otázek', Object.fromEntries(QUESTION_COUNTS.map((n) => [n, String(n)])), settings.count);
  countField.hidden = settings.game === 'timed';
  const form = el('form', { class: 'stack' },
    segmented('game', 'Hra', GAMES, settings.game),
    segmented('mode', 'Otázky', Object.fromEntries(Object.entries(MODES).map(([k, m]) => [k, m.name])), settings.mode),
    el('p', { class: 'muted small', id: 'mode-note' }),
    selectField('area', 'Oblast', Object.fromEntries(Object.entries(AREAS).map(([k, a]) => [k, a.name])), settings.area),
    countField,
    formError,
    el('button', { class: 'btn btn-block', type: 'submit' }, icon('play'), 'Začít kvíz'));

  // Krátký popis vybraného typu otázek; při změně hry skryjeme/ukážeme počet otázek
  const MODE_NOTES = {
    mix: 'Vlajky, části světa i čísla – 4 možnosti.',
    flags: 'Které zemi patří vlajka – 4 možnosti.',
    numbers: 'Která ze 4 zemí má nejvíc nebo nejméně obyvatel, rozlohy či HDP.',
    duel: 'Vždy 2 země vedle sebe: která je „větší“?',
  };
  const updateForm = () => {
    countField.hidden = form.elements.game.value === 'timed';
    form.querySelector('#mode-note').textContent = MODE_NOTES[form.elements.mode.value];
  };
  form.addEventListener('change', updateForm);
  updateForm();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = form.elements;
    const chosen = { game: f.game.value, mode: f.mode.value, area: f.area.value, count: Number(f.count.value) };
    saveSettings(chosen);
    if (!startGame(chosen, entry.countries)) {
      formError.textContent = 'Pro tohle nastavení se nepodařilo vytvořit otázky. Zkus jinou oblast.';
      formError.hidden = false;
    }
  });

  // Na desktopu nastavení vlevo (7/12) a informace vpravo (5/12)
  fill(body, el('div', { class: 'grid' },
    el('section', { class: 'col-lg-7 sheet stack' }, el('h2', {}, 'Nastavení'), form),
    el('section', { class: 'col-lg-5 stack' },
      el('h2', {}, 'Jak to funguje'),
      el('ul', { class: 'surface-list' },
        el('li', {}, el('span', {}, 'Vlajky: které zemi patří?')),
        el('li', {}, el('span', {}, 'Čísla: obyvatelé, rozloha, HDP na obyvatele')),
        el('li', {}, el('span', {}, 'Souboj: ze dvou zemí vyber tu „větší“')),
        el('li', {}, el('span', {}, `Na čas: co nejvíc správně za ${TIME_LIMIT} s`)),
        el('li', {}, el('span', {}, 'Po odpovědi uvidíš skutečné hodnoty')),
        el('li', {}, el('span', {}, 'Data se ukládají, kvíz jde hrát i offline'))),
      dataStatus(entry, error))));
}

// Vytvoří otázky a spustí kvíz. Vrací false, když se nepodařilo vytvořit žádnou otázku.
function startGame(settings, countries) {
  const timed = settings.game === 'timed';
  // Ve hře na čas nevíme, kolik otázek hráč stihne – připravíme jich víc a případně doplníme
  const questions = createQuestions(countries, settings, timed ? TIMED_BATCH : settings.count);
  if (questions.length === 0) return false;
  stopTimer();
  game = {
    settings, countries, questions, index: 0, answers: [], timed,
    endsAt: timed ? Date.now() + TIME_LIMIT * 1000 : null, // kdy vyprší čas
  };
  if (timed) timer = setInterval(tick, 200);
  renderQuestion();
  return true;
}

/* ---------- Hra na čas ---------- */

const TIMED_BATCH = 60;     // kolik otázek připravit najednou
let timer = null;           // setInterval s odpočtem
let advanceTimeout = null;  // automatický přechod na další otázku ve hře na čas

function secondsLeft() {
  return Math.max(0, Math.ceil((game.endsAt - Date.now()) / 1000));
}

// "0:42"
function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// Každých 200 ms aktualizuje odpočet a ukazatel; po vypršení času ukončí hru
function tick() {
  if (!game?.timed) return stopTimer();
  const left = secondsLeft();
  const clock = document.getElementById('time-left');
  const bar = document.getElementById('time-bar');
  if (clock) {
    clock.textContent = formatTime(left);
    clock.classList.toggle('is-low', left <= 10);
  }
  if (bar) bar.style.width = `${(left / TIME_LIMIT) * 100}%`;
  if (left === 0) renderFinish();
}

function stopTimer() {
  clearInterval(timer);
  clearTimeout(advanceTimeout);
  timer = null;
  advanceTimeout = null;
}

/* =========================================================
   Obrazovka 1: Kvíz – otázka
   ========================================================= */

function renderQuestion() {
  const q = game.questions[game.index];
  const total = game.questions.length;
  const score = game.answers.filter((a) => a.ok).length;
  const feedback = el('div', { class: 'stack results', 'aria-live': 'polite' });

  // Souboj: 2 velké karty s vlajkou a názvem; jinak 4 možnosti pod sebou
  const values = [];
  const buttons = q.duel
    ? q.countries.map((country, i) => {
      values[i] = el('span', { class: 'duel-value' });
      return el('button', { class: 'duel-card', type: 'button', onclick: () => answer(i) },
        flagImage(country, 320, 'duel-flag'),
        el('span', { class: 'duel-name' }, country.name),
        values[i]);
    })
    : q.options.map((option, i) => el('button', {
      class: 'option', type: 'button', onclick: () => answer(i),
    }, el('span', { class: 'option-key' }, 'ABCD'[i]), el('span', {}, option)));

  function answer(chosen) {
    const ok = chosen === q.answer;
    buttons.forEach((button, i) => {
      button.disabled = true;
      if (i === q.answer) button.classList.add('is-correct');
      else if (i === chosen) button.classList.add('is-wrong');
    });
    // U souboje ukážeme skutečné hodnoty přímo v kartách
    if (q.duel) q.countries.forEach((c, i) => { values[i].textContent = formatValue(q.type, c[q.type]); });
    game.answers.push({
      type: q.type,
      text: q.duel ? `${q.text} ${q.options[0]}, nebo ${q.options[1]}?` : q.text,
      iso2: q.type === 'flag' ? q.subject.iso2 : null, // u chyb pak ukážeme i vlajku
      correct: q.options[q.answer],
      chosen: q.options[chosen],
      ok,
    });
    const verdict = ok ? stateBox('success', 'Správně!') : stateBox('error', `Špatně. Správná odpověď: ${q.options[q.answer]}`);

    // Hra na čas: jen krátké vyhodnocení a sama pokračuje (po chybě o chvíli později, ať je vidět správná odpověď)
    if (game.timed) {
      fill(feedback, verdict);
      advanceTimeout = setTimeout(nextQuestion, ok ? 600 : 1300);
      return;
    }
    const last = game.index === total - 1;
    const next = el('button', { class: 'btn btn-block', type: 'button', onclick: nextQuestion },
      last ? 'Zobrazit výsledek' : 'Další otázka', icon('arrow-right'));
    const detail = q.duel ? null : q.ranked ? rankingCard(q) : countryCard(q.subject);
    fill(feedback, verdict, detail, next);
    // Na mobilu je vyhodnocení pod možnostmi – posuneme ho do zorného pole
    verdict.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    next.focus({ preventScroll: true });
  }

  // Záhlaví: v klasické hře číslo otázky a postup, ve hře na čas odpočet a ubývající pruh
  const head = game.timed
    ? [el('div', { class: 'quiz-head' },
      el('span', { id: 'time-left', class: 'timer', role: 'timer' }, formatTime(secondsLeft())),
      el('span', {}, `Správně ${score}`)),
    el('div', { class: 'progress', 'aria-hidden': 'true' },
      el('span', { id: 'time-bar', style: `width: ${(secondsLeft() / TIME_LIMIT) * 100}%` }))]
    : [el('div', { class: 'quiz-head' },
      el('span', {}, `Otázka ${game.index + 1} z ${total}`),
      el('span', {}, `Skóre ${score}`)),
    el('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Postup kvízem',
      'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': game.index },
    el('span', { style: `width: ${(game.index / total) * 100}%` }))];

  const keys = q.duel
    ? [el('kbd', {}, '←'), ' a ', el('kbd', {}, '→')]
    : [el('kbd', {}, 'A'), '–', el('kbd', {}, 'D')];

  fill(view, el('div', { class: 'stack stack-lg' },
    el('div', { class: 'stack stack-sm' }, head),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-7 stack' },
        el('p', { class: 'muted' }, q.duel ? `Souboj · ${TYPES[q.type]}` : TYPES[q.type]),
        el('h1', { class: 'question' }, q.text),
        q.type === 'flag' && el('div', { class: 'question-flag' }, flagImage(q.subject, 280, 'flag-big')),
        el('div', { class: q.duel ? 'duel' : 'options' }, buttons),
        el('p', { class: 'key-hint' }, 'Tip: odpovídej klávesami ', keys,
          game.timed ? '.' : [', další otázka ', el('kbd', {}, 'Enter'), '.']),
        el('button', { class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: quitGame }, icon('x'),
          game.timed ? 'Ukončit hru' : 'Ukončit kvíz')),
      el('section', { class: 'col-lg-5' }, feedback))));

  // Klávesy A–D nebo 1–4 vyberou odpověď (u souboje i šipky), Enter přejde dál
  keyHandler = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    let index = key.length === 1 ? Math.max('abcd'.indexOf(key), '1234'.indexOf(key)) : -1;
    if (q.duel && key === 'arrowleft') index = 0;
    if (q.duel && key === 'arrowright') index = 1;
    if (index >= 0 && buttons[index] && !buttons[index].disabled) {
      e.preventDefault();
      buttons[index].click();
    }
  };

  // Vlajky z další otázky stáhneme dopředu, ať se po přechodu ukážou hned
  const upcoming = game.questions[game.index + 1];
  if (upcoming?.type === 'flag') flagImage(upcoming.subject, 280, 'flag-big');
  if (upcoming?.duel) upcoming.countries.forEach((c) => flagImage(c, 320, 'duel-flag'));
}

function nextQuestion() {
  if (!game) return;
  game.index += 1;
  // Ve hře na čas otázky nedojdou: když se blíží konec zásoby, přidáme další
  if (game.timed && game.index >= game.questions.length - 2) {
    game.questions.push(...createQuestions(game.countries, game.settings, TIMED_BATCH));
  }
  if (game.index < game.questions.length) {
    window.scrollTo(0, 0);
    renderQuestion();
  } else {
    renderFinish();
  }
}

function quitGame() {
  const question = game.timed ? 'Opravdu ukončit hru? Výsledek se neuloží.' : 'Opravdu ukončit kvíz? Výsledek se neuloží.';
  if (game.answers.length > 0 && !confirm(question)) return;
  stopTimer();
  game = null;
  keyHandler = null;
  renderQuiz();
}

// Po porovnávací otázce: všechny 4 země seřazené podle hodnoty
function rankingCard(q) {
  const winner = q.ranked[0];
  return el('article', { class: 'panel stack stack-sm' },
    el('h2', {}, INDICATORS[q.type].name),
    el('ol', { class: 'surface-list ranking' }, q.ranked.map((c) => el('li', { class: c === winner ? 'is-winner' : null },
      el('span', { class: 'country-name' }, flagImage(c, 24, 'flag-small'), c.name),
      el('span', {}, formatValue(q.type, c[q.type]))))),
    el('p', { class: 'muted small' }, `Údaje ${yearsOf(q.ranked, q.type)}, zdroj: Světová banka.`));
}

// Roky, za které jsou údaje (u různých zemí se mohou lišit): "za rok 2024" nebo "za roky 2023–2025"
function yearsOf(countries, type) {
  const years = countries.map((c) => c[`${type}Year`]).filter(Boolean);
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? `za rok ${min}` : `za roky ${min}–${max}`;
}

/* ---------- Karta země ---------- */

function countryFacts(country) {
  const row = (label, value) => el('li', {}, el('span', { class: 'muted' }, label), el('span', {}, value));
  return el('ul', { class: 'surface-list' },
    row('Část světa', REGIONS[country.region]),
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
        country.nameEn !== country.name && el('p', { class: 'card-sub' }, country.nameEn))),
    countryFacts(country),
    el('a', { class: 'link', href: `#/zeme/${country.code}` }, 'Detail země', icon('arrow-right')));
}

/* ---------- Konec kvízu ---------- */

function renderFinish() {
  if (!game) return;
  stopTimer();
  keyHandler = null;
  const previous = computeStats(getHistory());
  const result = createResult(game.settings, game.answers);
  const saved = addResult(result);
  const { settings, countries, timed } = game;
  game = null;

  const pct = percent(result.score, result.total);
  // Rekord: v klasické hře nejvyšší procenta, ve hře na čas nejvíc správných odpovědí
  const isRecord = timed
    ? !previous.bestTimed || result.score > previous.bestTimed.score
    : !previous.best || pct > percent(previous.best.score, previous.best.total);
  const verdict = timed
    ? `${result.total} odpovědí za ${TIME_LIMIT} s, z toho ${pct} % správně.`
    : pct === 100 ? 'Perfektní, všechno správně!'
      : pct >= 70 ? 'Výborně, svět znáš.'
        : pct >= 40 ? 'Slušné, ještě je co objevovat.'
          : 'Tohle chce ještě cestovat.';
  const mistakes = result.answers.filter((a) => !a.ok);

  fill(view, el('div', { class: 'stack stack-lg' },
    pageHeader(timed ? 'Čas vypršel' : 'Hotovo', describeSettings(settings)),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-5 stack' },
        el('div', { class: 'panel center stack' },
          // Kruh se skóre: barevná část odpovídá procentům (CSS proměnná --p)
          el('div', { class: 'ring', style: `--p: ${pct}`, role: 'img', 'aria-label': `${pct} % správně` },
            el('div', { class: 'ring-inner' },
              timed
                ? el('div', {}, el('strong', {}, String(result.score)), el('span', {}, 'správně'))
                : el('div', {}, el('strong', {}, `${result.score} / ${result.total}`), el('span', {}, `${pct} %`)))),
          el('p', {}, verdict)),
        isRecord && result.score > 0 && stateBox('success', 'Nový osobní rekord!'),
        !saved && stateBox('error', 'Výsledek se nepodařilo uložit – úložiště prohlížeče je plné nebo zakázané.'),
        el('div', { class: 'stack stack-sm' },
          el('button', {
            class: 'btn btn-block', type: 'button',
            onclick: () => { if (!startGame(settings, countries)) renderQuiz(); },
          }, icon('rotate-ccw'), 'Hrát znovu'),
          el('a', { class: 'btn btn-ghost btn-block', href: '#/vysledky' }, icon('chart-column'), 'Všechny výsledky'))),
      el('section', { class: 'col-lg-7 stack' },
        el('h2', {}, 'Chyby'),
        mistakes.length === 0
          ? stateBox('empty', 'Žádná chyba.')
          : el('ul', { class: 'list' }, mistakes.map(mistakeCard))))));
}

function mistakeCard(answer) {
  return el('li', { class: 'card' },
    /^[a-z]{2}$/.test(answer.iso2 || '') && flagImage(answer, 48, 'flag-medium'),
    el('div', { class: 'card-main' },
      el('p', { class: 'card-title' }, answer.text),
      el('p', { class: 'card-sub' }, `Správně: ${answer.correct} · Tvoje odpověď: ${answer.chosen}`)));
}

/* =========================================================
   Obrazovka 2: Země (přehled všech zemí)
   ========================================================= */

// Filtry si pamatujeme, dokud je stránka otevřená
const browse = { area: 'world', sort: 'name', query: '' };
const SORTS = { name: 'Podle názvu', pop: 'Nejvíc obyvatel', area: 'Největší rozloha', gdp: 'Nejvyšší HDP na obyvatele' };

// Porovnání bez ohledu na velikost písmen a diakritiku ("cesko" najde "Česko")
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

  const list = el('div', { 'aria-live': 'polite' });
  const search = el('input', {
    type: 'search', name: 'country', placeholder: 'Např. Česko', autocomplete: 'off', value: browse.query,
    oninput: (e) => update('query', e.target.value),
  });

  function update(key, value) {
    browse[key] = value;
    draw();
  }

  function draw() {
    const query = normalize(browse.query.trim());
    const rows = filterCountries(entry.countries, browse.area)
      .filter((c) => !query || normalize(c.name).includes(query) || normalize(c.nameEn).includes(query));
    if (browse.sort !== 'name') {
      // Země bez údaje dáme na konec
      rows.sort((a, b) => (b[browse.sort] ?? -1) - (a[browse.sort] ?? -1));
    }
    const valueKey = browse.sort === 'name' ? 'pop' : browse.sort;
    fill(list, rows.length === 0
      ? stateBox('empty', 'Žádná země neodpovídá hledání.')
      : el('div', { class: 'stack stack-sm' },
        el('p', { class: 'muted small' }, `Počet: ${rows.length}`),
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
        class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: () => renderCountries(true),
      }, icon('refresh-cw'), 'Aktualizovat data'))));
  draw();
}

/* ---------- Detail země ---------- */

async function renderCountry(code) {
  const token = renderToken;
  const body = el('div', {});
  fill(view, el('div', { class: 'stack' }, body));
  const result = await countriesOrError(body, token, () => renderCountry(code));
  if (!result) return;
  const country = result.entry.countries.find((c) => c.code === code);
  if (!country) {
    fill(body, el('div', { class: 'stack' }, backLink(), stateBox('error', 'Tuhle zemi neznáme.')));
    return;
  }

  // Pořadí země ve světě podle ukazatele; pruh ukazuje, kolik zemí je „pod ní“
  const figure = (key) => {
    const sorted = result.entry.countries.filter((c) => c[key] != null).sort((a, b) => b[key] - a[key]);
    const index = sorted.indexOf(country);
    const year = country[`${key}Year`];
    return el('div', { class: 'figure' },
      el('div', { class: 'figure-label' }, year ? `${INDICATORS[key].name} (${year})` : INDICATORS[key].name),
      el('div', { class: 'figure-value' }, formatValue(key, country[key])),
      index >= 0 && el('div', { class: 'bar', 'aria-hidden': 'true' },
        el('span', { style: `width: ${((sorted.length - index) / sorted.length) * 100}%` })),
      el('div', { class: 'figure-rank' }, index >= 0 ? `${index + 1}. místo ze ${sorted.length}` : 'Bez údaje'));
  };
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
      el('div', { class: 'figures' }, Object.keys(INDICATORS).map(figure)),
      mapUrl && el('a', { class: 'link', href: mapUrl, target: '_blank', rel: 'noopener' },
        'Hlavní město na mapě', icon('external-link')))));
}

function backLink() {
  return el('a', { class: 'back', href: '#/zeme' }, icon('arrow-left'), 'Všechny země');
}

/* =========================================================
   Obrazovka 3: Výsledky
   ========================================================= */

const MISTAKES_SHOWN = 10;

function renderResults() {
  const history = getHistory();
  const header = pageHeader('Výsledky', 'Odehrané kvízy a statistiky. Ukládají se jen v tomto prohlížeči.');
  if (history.length === 0) {
    fill(view, el('div', { class: 'stack stack-lg' }, header,
      el('div', { class: 'stack' },
        stateBox('empty', 'Zatím tu nejsou žádné výsledky. Zahraj si první kvíz.'),
        el('a', { class: 'btn self-start', href: '#/' }, icon('play'), 'Hrát kvíz'))));
    return;
  }

  const stats = computeStats(history);
  const stat = (value, label) => el('div', { class: 'stat' },
    el('div', { class: 'stat-value' }, value), el('div', { class: 'stat-label' }, label));

  fill(view, el('div', { class: 'stack stack-lg' },
    header,
    el('div', { class: 'stats' },
      stat(String(stats.quizzes), 'kvízů'),
      stat(`${percent(stats.ok, stats.total)} %`, 'úspěšnost'),
      stat(stats.best ? `${percent(stats.best.score, stats.best.total)} %` : '–', 'nejlepší kvíz'),
      stat(stats.bestTimed ? String(stats.bestTimed.score) : '–', `rekord za ${TIME_LIMIT} s`)),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-7 stack' },
        el('h2', {}, 'Odehrané kvízy'),
        el('ul', { class: 'list' }, history.map(resultCard)),
        el('button', { class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: onClear }, icon('trash-2'), 'Smazat historii')),
      el('section', { class: 'col-lg-5 stack' },
        el('h2', {}, 'Úspěšnost podle typu otázky'),
        // Pruh ukazuje procento správných odpovědí u daného typu otázky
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

function resultCard(result) {
  const pct = percent(result.score, result.total);
  const tagClass = pct >= 70 ? 'tag-win' : pct >= 40 ? 'tag-ujde' : 'tag-loss';
  return el('li', { class: 'card' },
    el('div', { class: 'card-main' },
      el('p', { class: 'card-title' }, describeSettings(result.settings)),
      el('p', { class: 'card-sub' }, formatStamp(result.playedAt))),
    el('div', { class: 'card-side' },
      el('span', { class: `tag ${tagClass}` }, `${result.score} / ${result.total}`)));
}

function onClear() {
  if (!confirm('Smazat všechny uložené výsledky?')) return;
  clearHistory();
  renderResults();
}

/* =========================================================
   Směrování podle části URL za # (funguje i na GitHub Pages)
   ========================================================= */

const routes = [
  { pattern: /^#?\/?$/, tab: 'quiz', render: renderQuiz },
  { pattern: /^#\/zeme$/, tab: 'countries', render: renderCountries },
  { pattern: /^#\/zeme\/([A-Z]{3})$/, tab: 'countries', render: renderCountry },
  { pattern: /^#\/vysledky$/, tab: 'results', render: renderResults },
];

function router() {
  const hash = location.hash || '#/';
  const route = routes.find((r) => r.pattern.test(hash));
  if (!route) {
    location.hash = '#/';
    return;
  }
  const params = hash.match(route.pattern).slice(1);
  renderToken += 1;
  keyHandler = null; // klávesy kvízu platí jen na obrazovce s otázkou
  // Hra na čas při odchodu z obrazovky kvízu končí (čas by jinak běžel dál)
  if (game?.timed && route.tab !== 'quiz') {
    stopTimer();
    game = null;
  }
  // Zvýraznění aktivní záložky v navigaci
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === route.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  route.render(...params);
}

/* =========================================================
   Stav připojení
   ========================================================= */

function updateNetStatus() {
  document.getElementById('net-status').hidden = navigator.onLine;
}

window.addEventListener('hashchange', router);
document.addEventListener('keydown', (e) => keyHandler?.(e));
window.addEventListener('online', updateNetStatus);
window.addEventListener('offline', updateNetStatus);

updateNetStatus();
router();

// Service worker uloží soubory aplikace pro spuštění bez internetu.
// Funguje jen přes http(s) – ne při otevření index.html přímo ze souboru.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .catch((err) => console.warn('Service worker se nepodařilo zaregistrovat:', err));
}
