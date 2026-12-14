// Hlavní soubor aplikace: směrování mezi obrazovkami a vykreslování.
// Veškerý text (vstupy uživatele i data z API) se vkládá jako text, nikdy jako HTML.

import { fetchChampionRows, fetchPlayerSummary } from './api.js';
import {
  getCachedChampions, saveChampions, getCachedProfile, saveProfile,
  getSettings, saveSettings, getHistory, addResult, clearHistory,
} from './storage.js';
import {
  TOURNAMENTS, CATEGORIES, PERIODS, CATEGORY_CHOICES, QUESTION_COUNTS,
  cleanChampions, createQuestions, createResult, computeStats, percent, describeSettings, topPlayers,
} from './quiz.js';

const view = document.getElementById('view');

// Seznam vítězů se mění jen po grandslamu, stačí ho stahovat jednou týdně
const DATA_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

// Rozehraný kvíz (jen v paměti – po zavření stránky se zahodí)
let game = null;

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

// "1 titul", "3 tituly", "7 titulů"
function titlesText(n) {
  if (n === 1) return '1 titul';
  if (n >= 2 && n <= 4) return `${n} tituly`;
  return `${n} titulů`;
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

/* =========================================================
   Data: vítězové grandslamů z Wikidat s offline kopií
   ========================================================= */

let loadingChampions = null; // probíhající stahování (ať se nespustí dvakrát)

// Vrátí { entry, error }. entry = { fetchedAt, champions } nebo null.
// Čerstvá uložená data se použijí hned; jinak se stáhnou a při chybě
// (nebo offline) se použije starší uložená kopie, pokud existuje.
function loadChampions(force = false) {
  const cached = getCachedChampions();
  if (cached && !force && Date.now() - cached.fetchedAt < DATA_MAX_AGE) {
    return Promise.resolve({ entry: cached, error: null });
  }
  if (!navigator.onLine) return Promise.resolve({ entry: cached, error: 'Jsi offline.' });
  if (!loadingChampions) {
    loadingChampions = (async () => {
      try {
        const champions = cleanChampions(await fetchChampionRows());
        if (champions.length < 100) throw new Error('Wikidata vrátila neúplná data.');
        return { entry: saveChampions(champions), error: null };
      } catch (err) {
        return { entry: cached, error: err.message };
      } finally {
        loadingChampions = null;
      }
    })();
  }
  return loadingChampions;
}

// Informace o stáří dat a případné chybě při aktualizaci
function dataStatus(entry, error) {
  return el('div', { class: 'stack stack-sm' },
    error && stateBox('info', `Data se nepodařilo aktualizovat (${error}). Používám uloženou verzi.`),
    stampLine(`${entry.champions.length} vítězů z Wikidat, staženo`, entry.fetchedAt));
}

// Společné načtení dat pro obrazovky Kvíz a Šampioni. Vrací null, když data nejsou.
async function championsOrError(target, token, retry) {
  fill(target, stateBox('loading', 'Stahuji seznam vítězů z Wikidat… může to trvat až 15 sekund.'));
  const result = await loadChampions();
  if (token !== renderToken) return null; // uživatel mezitím odešel na jinou obrazovku
  if (!result.entry) {
    fill(target,
      stateBox('error', `Seznam vítězů se nepodařilo stáhnout: ${result.error}`),
      el('button', { class: 'btn btn-ghost', type: 'button', onclick: retry }, icon('refresh-cw'), 'Zkusit znovu'));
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
  fill(view, el('div', { class: 'stack stack-lg' },
    pageHeader('Grand Slam kvíz',
      'Hádej vítěze dvouher na Australian Open, Roland Garros, Wimbledonu a US Open. Otázky vznikají z dat Wikidat.'),
    body));

  const result = await championsOrError(body, token, renderQuiz);
  if (!result) return;
  const { entry, error } = result;

  // Uložené nastavení ověříme – neplatné hodnoty nahradíme výchozími
  const saved = getSettings();
  const settings = {
    category: saved.category in CATEGORY_CHOICES ? saved.category : 'both',
    period: saved.period in PERIODS ? saved.period : 'modern',
    count: QUESTION_COUNTS.includes(saved.count) ? saved.count : 10,
  };
  const formError = el('p', { class: 'form-error', role: 'alert', hidden: true });
  const form = el('form', { class: 'stack' },
    segmented('category', 'Kategorie', CATEGORY_CHOICES, settings.category),
    segmented('period', 'Období', Object.fromEntries(Object.entries(PERIODS).map(([k, p]) => [k, p.name])), settings.period),
    segmented('count', 'Počet otázek', Object.fromEntries(QUESTION_COUNTS.map((n) => [n, String(n)])), settings.count),
    formError,
    el('button', { class: 'btn btn-block', type: 'submit' }, icon('play'), 'Začít kvíz'));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = form.elements;
    const chosen = { category: f.category.value, period: f.period.value, count: Number(f.count.value) };
    saveSettings(chosen);
    if (!startGame(chosen, entry.champions)) {
      formError.textContent = 'Pro tohle nastavení není dost dat. Zkus delší období.';
      formError.hidden = false;
    }
  });

  // Na desktopu nastavení vlevo (7/12) a informace vpravo (5/12)
  const history = getHistory();
  const best = computeStats(history).best;
  fill(body, el('div', { class: 'grid' },
    el('section', { class: 'col-lg-7 stack' }, el('h2', {}, 'Nastavení'), form),
    el('section', { class: 'col-lg-5 stack' },
      el('h2', {}, 'Jak to funguje'),
      el('ul', { class: 'surface-list' },
        el('li', {}, el('span', {}, 'Otázky: kdo vyhrál, ve kterém roce, který turnaj')),
        el('li', {}, el('span', {}, 'Po odpovědi uvidíš profil hráče z Wikipedie')),
        el('li', {}, el('span', {}, 'Data se ukládají, kvíz jde hrát i offline'))),
      best && el('p', { class: 'muted' },
        `Tvůj nejlepší výsledek: ${best.score} / ${best.total} (${percent(best.score, best.total)} %)`),
      dataStatus(entry, error))));
}

// Vytvoří otázky a spustí kvíz. Vrací false, když se nepodařilo vytvořit žádnou otázku.
function startGame(settings, champions) {
  const questions = createQuestions(champions, settings, settings.count);
  if (questions.length === 0) return false;
  game = { settings, champions, questions, index: 0, answers: [] };
  renderQuestion();
  return true;
}

/* =========================================================
   Obrazovka 1: Kvíz – otázka
   ========================================================= */

function renderQuestion() {
  const q = game.questions[game.index];
  const total = game.questions.length;
  const score = game.answers.filter((a) => a.ok).length;
  const feedback = el('div', { class: 'stack results', 'aria-live': 'polite' });

  const buttons = q.options.map((option, i) => el('button', {
    class: 'option', type: 'button', onclick: () => answer(i),
  }, el('span', { class: 'option-key' }, 'ABCD'[i]), el('span', {}, option)));

  function answer(chosen) {
    const ok = chosen === q.answer;
    buttons.forEach((button, i) => {
      button.disabled = true;
      if (i === q.answer) button.classList.add('is-correct');
      else if (i === chosen) button.classList.add('is-wrong');
    });
    game.answers.push({
      text: q.text, note: q.note, t: q.record.t, correct: q.options[q.answer], chosen: q.options[chosen], ok,
    });
    const last = game.index === total - 1;
    const next = el('button', { class: 'btn btn-block', type: 'button', onclick: nextQuestion },
      last ? 'Zobrazit výsledek' : 'Další otázka', icon('arrow-right'));
    const profile = el('div', {});
    const verdict = ok ? stateBox('success', 'Správně!') : stateBox('error', `Špatně. Správná odpověď: ${q.options[q.answer]}`);
    fill(feedback, verdict, profile, next);
    renderProfile(q.record, profile);
    // Na mobilu je vyhodnocení pod možnostmi – posuneme ho do zorného pole
    verdict.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    next.focus({ preventScroll: true });
  }

  fill(view, el('div', { class: 'stack stack-lg' },
    el('div', { class: 'stack stack-sm' },
      el('div', { class: 'quiz-head' },
        el('span', {}, `Otázka ${game.index + 1} z ${total}`),
        el('span', {}, `Skóre ${score}`)),
      el('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Postup kvízem',
        'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': game.index },
      el('span', { style: `width: ${(game.index / total) * 100}%` }))),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-7 stack' },
        el('p', { class: 'muted' }, q.note),
        el('h1', { class: 'question' }, q.text),
        el('div', { class: 'options' }, buttons),
        el('button', { class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: quitGame }, icon('x'), 'Ukončit kvíz')),
      el('section', { class: 'col-lg-5' }, feedback))));
}

function nextQuestion() {
  game.index += 1;
  if (game.index < game.questions.length) {
    window.scrollTo(0, 0);
    renderQuestion();
  } else {
    renderFinish();
  }
}

function quitGame() {
  if (game.answers.length > 0 && !confirm('Opravdu ukončit kvíz? Výsledek se neuloží.')) return;
  game = null;
  renderQuiz();
}

/* ---------- Profil hráče z Wikipedie ---------- */

async function renderProfile(record, target) {
  const titles = game.champions.filter((r) => r.id === record.id).length;
  const cached = getCachedProfile(record.id);
  if (cached) {
    fill(target, profileCard(record, cached, titles));
    return;
  }
  if (!navigator.onLine) {
    fill(target, stateBox('info', 'Profil hráče se načte po připojení k internetu.'));
    return;
  }
  fill(target, stateBox('loading', 'Načítám profil z Wikipedie…'));
  try {
    const profile = await fetchPlayerSummary(record.cs, record.en);
    saveProfile(record.id, profile);
    fill(target, profileCard(record, profile, titles));
  } catch (err) {
    fill(target, el('div', { class: 'stack stack-sm' },
      stateBox('error', `Profil se nepodařilo načíst: ${err.message}`),
      el('button', {
        class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: () => renderProfile(record, target),
      }, icon('refresh-cw'), 'Zkusit znovu')));
  }
}

function profileCard(record, profile, titles) {
  return el('article', { class: 'profile' },
    profile.image && el('img', {
      class: 'profile-photo', src: profile.image, alt: record.name, loading: 'lazy',
      onerror: (e) => e.target.remove(), // offline nebo chyba obrázku – karta zůstane bez fotky
    }),
    el('div', { class: 'stack stack-sm' },
      el('div', {},
        el('h2', {}, record.name),
        profile.description && el('p', { class: 'card-sub' }, profile.description)),
      el('p', { class: 'tag tag-none profile-titles' }, icon('trophy'), `Grandslamy ve dvouhře: ${titlesText(titles)}`),
      profile.extract && el('p', { class: 'profile-text' }, profile.extract),
      profile.url && el('a', { class: 'link', href: profile.url, target: '_blank', rel: 'noopener' },
        profile.lang === 'cs' ? 'Celý článek na Wikipedii' : 'Celý článek na anglické Wikipedii',
        icon('external-link'))));
}

/* ---------- Konec kvízu ---------- */

function renderFinish() {
  const previousBest = computeStats(getHistory()).best;
  const result = createResult(game.settings, game.answers);
  const saved = addResult(result);
  const { settings, champions } = game;
  game = null;

  const pct = percent(result.score, result.total);
  const isRecord = !previousBest || pct > percent(previousBest.score, previousBest.total);
  const verdict = pct === 100 ? 'Perfektní, všechno správně!'
    : pct >= 70 ? 'Výborně, grandslamy znáš.'
      : pct >= 40 ? 'Slušné, ještě je co dohánět.'
        : 'Tohle chce ještě trénink.';
  const mistakes = result.answers.filter((a) => !a.ok);

  fill(view, el('div', { class: 'stack stack-lg' },
    pageHeader('Hotovo', describeSettings(settings)),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-5 stack' },
        el('div', { class: 'panel stack stack-sm' },
          el('p', { class: 'big-score' }, `${result.score} / ${result.total}`),
          el('p', {}, `${pct} % – ${verdict}`)),
        isRecord && result.score > 0 && stateBox('success', 'Nový osobní rekord!'),
        !saved && stateBox('error', 'Výsledek se nepodařilo uložit – úložiště prohlížeče je plné nebo zakázané.'),
        el('div', { class: 'stack stack-sm' },
          el('button', {
            class: 'btn btn-block', type: 'button',
            onclick: () => { if (!startGame(settings, champions)) renderQuiz(); },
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
    el('div', { class: 'card-main' },
      el('p', { class: 'card-title' }, answer.text),
      el('p', { class: 'card-sub' }, `Správně: ${answer.correct} · Tvoje odpověď: ${answer.chosen}`)));
}

/* =========================================================
   Obrazovka 2: Šampioni
   ========================================================= */

// Filtry si pamatujeme, dokud je stránka otevřená
const browse = { tournament: 'all', category: 'M', query: '' };

// Porovnání bez ohledu na velikost písmen a diakritiku ("djokovic" najde "Djoković")
function normalize(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

async function renderChampions(force = false) {
  const token = renderToken;
  const body = el('div', {});
  fill(view, el('div', { class: 'stack stack-lg' },
    pageHeader('Šampioni', 'Vítězové dvouher na grandslamech od prvního Wimbledonu v roce 1877.'),
    body));

  if (force === true) {
    const forced = await loadChampions(true); // tlačítko "Aktualizovat data"
    if (token !== renderToken) return;
    if (forced.error && !forced.entry) {
      fill(body, stateBox('error', `Seznam vítězů se nepodařilo stáhnout: ${forced.error}`));
      return;
    }
  }
  const result = await championsOrError(body, token, () => renderChampions());
  if (!result) return;
  const { entry, error } = result;

  const list = el('div', { 'aria-live': 'polite' });
  const top = el('div', {});
  const tournamentSelect = el('select', { name: 'tournament', onchange: (e) => update('tournament', e.target.value) },
    el('option', { value: 'all' }, 'Všechny turnaje'),
    Object.entries(TOURNAMENTS).map(([key, t]) => el('option', { value: key }, t.name)));
  tournamentSelect.value = browse.tournament;
  const categorySwitch = segmented('browse-category', 'Kategorie',
    Object.fromEntries(Object.entries(CATEGORIES).map(([k, c]) => [k, c.name])), browse.category);
  categorySwitch.addEventListener('change', (e) => update('category', e.target.value));
  const search = el('input', {
    type: 'search', name: 'player', placeholder: 'Např. Navrátilová', autocomplete: 'off', value: browse.query,
    oninput: (e) => update('query', e.target.value),
  });

  function update(key, value) {
    browse[key] = value;
    draw();
  }

  function draw() {
    const inCategory = entry.champions.filter((r) => r.c === browse.category);
    const query = normalize(browse.query.trim());
    const rows = inCategory.filter((r) => (browse.tournament === 'all' || r.t === browse.tournament)
      && (!query || normalize(r.name).includes(query)));
    fill(list, rows.length === 0
      ? stateBox('empty', 'Žádný vítěz neodpovídá filtru.')
      : el('div', { class: 'stack stack-sm' },
        el('p', { class: 'muted small' }, `Počet: ${rows.length}`),
        el('ul', { class: 'surface-list champions' }, rows.map((r) => el('li', {},
          el('span', { class: 'year' }, String(r.y)),
          el('span', { class: 'champion' }, r.name),
          el('span', { class: 'muted small' }, TOURNAMENTS[r.t].name))))));
    // Žebříček počítá tituly ze všech turnajů (nebo jen z vybraného)
    const forTop = inCategory.filter((r) => browse.tournament === 'all' || r.t === browse.tournament);
    fill(top, el('ol', { class: 'surface-list ranking' }, topPlayers(forTop).map((p) => el('li', {},
      el('span', {}, p.name), el('span', { class: 'muted' }, titlesText(p.titles))))));
  }

  fill(body, el('div', { class: 'grid' },
    el('section', { class: 'col-lg-7 stack' },
      el('div', { class: 'row' },
        el('div', { class: 'field' }, el('label', {}, 'Turnaj', tournamentSelect)),
        el('div', { class: 'field' }, el('label', {}, 'Hráč', search))),
      categorySwitch,
      list),
    el('section', { class: 'col-lg-5 stack' },
      el('h2', {}, 'Nejvíc titulů'),
      top,
      dataStatus(entry, error),
      el('button', {
        class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: () => renderChampions(true),
      }, icon('refresh-cw'), 'Aktualizovat data'))));
  draw();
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
      stat(`${percent(stats.best.score, stats.best.total)} %`, 'nejlepší')),
    el('div', { class: 'grid' },
      el('section', { class: 'col-lg-7 stack' },
        el('h2', {}, 'Odehrané kvízy'),
        el('ul', { class: 'list' }, history.map(resultCard)),
        el('button', { class: 'btn btn-ghost btn-small self-start', type: 'button', onclick: onClear }, icon('trash-2'), 'Smazat historii')),
      el('section', { class: 'col-lg-5 stack' },
        el('h2', {}, 'Úspěšnost podle turnaje'),
        el('ul', { class: 'surface-list' }, Object.entries(stats.byTournament).map(([key, s]) => el('li', {},
          el('span', {}, TOURNAMENTS[key].name),
          el('span', {}, s.total ? `${s.ok} / ${s.total} · ${percent(s.ok, s.total)} %` : '–')))),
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
  { pattern: /^#\/sampioni$/, tab: 'champions', render: renderChampions },
  { pattern: /^#\/vysledky$/, tab: 'results', render: renderResults },
];

function router() {
  const hash = location.hash || '#/';
  const route = routes.find((r) => r.pattern.test(hash));
  if (!route) {
    location.hash = '#/';
    return;
  }
  renderToken += 1;
  // Zvýraznění aktivní záložky v navigaci
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === route.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  route.render();
}

/* =========================================================
   Stav připojení
   ========================================================= */

function updateNetStatus() {
  document.getElementById('net-status').hidden = navigator.onLine;
}

window.addEventListener('hashchange', router);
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
