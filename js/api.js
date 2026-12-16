// =====================================================================
// api.js – stahování dat z internetu (REST API Světové banky)
// =====================================================================
//
// Co je REST API?
//   Je to adresa na internetu (URL), na kterou se náš program "zeptá"
//   a server mu odpoví daty. Nedostaneme webovou stránku pro lidi,
//   ale data ve formátu JSON (text, který vypadá jako objekty a pole v JS).
//
//   Příklad: když otevřeš v prohlížeči
//   https://api.worldbank.org/v2/country/cze?format=json
//   uvidíš údaje o Česku. Přesně tohle dělá náš kód, jen automaticky.
//
// Světová banka (World Bank) má API zdarma a bez registrace (bez "klíče").
//
// Vlajky se tady nestahují: jsou to obyčejné obrázky <img> z webu flagcdn.com,
// prohlížeč si je načte sám (viz funkce flagImage v app.js).

// "import" = vezmeme si funkce a hodnoty z jiného souboru (quiz.js).
// Funguje to, protože soubory jsou tzv. ES moduly
// (v index.html je <script type="module">).
import { INDICATORS, buildCountries, latestValues } from './quiz.js';

// ---------------------------------------------------------------------
// getJson(url) – stáhne data z dané adresy a vrátí je jako JS objekt.
// ---------------------------------------------------------------------
//
// "async" znamená, že funkce dělá něco, co trvá (čeká na internet).
// Uvnitř pak můžeme psát "await" = "počkej, až tohle doběhne, a pak pokračuj".
// Kdo funkci volá, musí také použít await: const data = await getJson(...)
//
// timeoutMs = 45000 je výchozí hodnota parametru: když ho nikdo nezadá,
// použije se 45 000 milisekund = 45 sekund. Tak dlouho nejvýš čekáme na odpověď.
// Limit je delší schválně: Světová banka občas odpovídá i desítky sekund.
async function getJson(url, timeoutMs = 45000) {
  // AbortController = "dálkové ovládání", kterým jde probíhající stahování zrušit.
  const controller = new AbortController();
  // setTimeout(funkce, čas) spustí funkci za daný čas.
  // Za 45 s tedy stahování zrušíme, pokud mezitím neskončilo.
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  // try { ... } catch { ... } = "zkus tohle, a když nastane chyba, udělej tamto".
  // Bez toho by chyba (např. vypadlý internet) shodila celý program.
  try {
    // fetch(url) = pošle požadavek na server a vrátí odpověď (Response).
    // signal propojí fetch s naším "dálkovým ovládáním" výše.
    // Hlavička Accept říká serveru, že chceme JSON.
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });

    // res.ok je true, když server odpověděl "v pořádku" (kód 200–299).
    // Jinak (např. 404 = nenalezeno, 500 = chyba serveru) vyhodíme vlastní chybu.
    // "throw new Error(...)" = vytvoř chybu se zprávou; skočí se do nejbližšího catch.
    // Zápis `...${res.status}...` (zpětné uvozovky) vloží hodnotu proměnné do textu.
    if (!res.ok) throw new Error(`Server odpověděl chybou ${res.status}.`);

    // Odpověď si nejdřív přečteme jako obyčejný text...
    // (Některé servery při chybě vrátí stav 200, ale místo JSONu stránku HTML.)
    const text = await res.text();
    try {
      // ...a pak ji převedeme z textu na JS objekt. Když to není platný JSON,
      // JSON.parse vyhodí chybu a my ji nahradíme srozumitelnou zprávou.
      return JSON.parse(text);
    } catch {
      throw new Error('Server vrátil chybnou odpověď.');
    }
  } catch (err) {
    // Sem se dostaneme při jakékoli chybě výše. Převedeme ji na českou větu,
    // kterou pak aplikace ukáže uživateli.
    // AbortError = stahování jsme zrušili my (vypršel čas).
    if (err.name === 'AbortError') throw new Error('Server neodpověděl včas.');
    // TypeError u fetch = vůbec se nepodařilo spojit (např. jsme offline).
    if (err instanceof TypeError) throw new Error('Nepodařilo se připojit k serveru.');
    // Jiné chyby (např. ty naše vlastní výše) pošleme dál beze změny.
    throw err;
  } finally {
    // finally se provede vždycky – po úspěchu i po chybě.
    // Zrušíme časovač, aby za 45 s zbytečně nespustil abort.
    clearTimeout(timer);
  }
}

// Začátek všech adres API Světové banky. "const" = hodnota, která se nemění.
const API_URL = 'https://api.worldbank.org/v2';

// ---------------------------------------------------------------------
// getRows(path) – stáhne data a vrátí z nich jen řádky s daty.
// ---------------------------------------------------------------------
// Světová banka vrací pole o dvou prvcích:
//   [ {informace o stránkování}, [řádek, řádek, řádek, ...] ]
// My potřebujeme jen to druhé (index 1, protože pole se čísluje od 0).
// Při chybě (např. neznámý ukazatel) vrátí místo toho [{ message: [...] }],
// tehdy data[1] neexistuje a my vyhodíme chybu.
async function getRows(path) {
  const data = await getJson(`${API_URL}/${path}`);
  // Array.isArray(x) = je x pole?  "!" = negace ("není").  "||" = "nebo".
  if (!Array.isArray(data) || !Array.isArray(data[1])) throw new Error('Server vrátil neočekávaná data.');
  return data[1];
}

// ---------------------------------------------------------------------
// fetchCountries() – hlavní funkce tohoto souboru. Volá ji app.js.
// ---------------------------------------------------------------------
// Stáhne seznam zemí a k nim 3 číselné údaje (ukazatele):
// počet obyvatel, rozlohu a HDP na obyvatele. Celkem tedy 4 požadavky.
//
// "export" = funkci mohou používat i jiné soubory (přes import).
//
// Parametry v adrese (za otazníkem):
//   format=json  = chceme JSON (jinak by API vrátilo XML)
//   per_page=... = kolik řádků najednou (chceme všechno, ne po stránkách)
//   mrnev=1      = "most recent non-empty value" – jen nejnovější vyplněná hodnota
export async function fetchCountries() {
  // INDICATORS je objekt z quiz.js: { pop: {...}, area: {...}, gdp: {...} }.
  // Object.keys vrátí pole jeho klíčů: ['pop', 'area', 'gdp'].
  const indicatorKeys = Object.keys(INDICATORS);

  // Promise.all([...]) spustí všechny požadavky NAJEDNOU a počká, až doběhnou všechny.
  // Je to rychlejší, než stahovat jeden po druhém.
  //
  // "...indicatorKeys.map(...)" – map z pole klíčů udělá pole požadavků
  // (pro každý ukazatel jeden), tři tečky (spread) je "vysypou" do vnějšího pole.
  //
  // Výsledek je pole odpovědí ve stejném pořadí. Zápis
  //   const [countryRows, ...indicatorRows] = ...
  // (destrukturování) vezme první prvek do countryRows a zbytek do pole indicatorRows.
  const [countryRows, ...indicatorRows] = await Promise.all([
    getRows('country?format=json&per_page=400'),
    ...indicatorKeys.map((key) =>
      getRows(`country/all/indicator/${INDICATORS[key].code}?format=json&per_page=20000&mrnev=1`)),
  ]);

  // Z řádků každého ukazatele uděláme přehlednou tabulku "kód země → hodnota"
  // (funkce latestValues v quiz.js). Výsledek: { pop: Map, area: Map, gdp: Map }.
  // forEach projde pole; i je pořadové číslo (0, 1, 2).
  const indicators = {};
  indicatorKeys.forEach((key, i) => { indicators[key] = latestValues(indicatorRows[i]); });

  // Nakonec z toho všeho poskládáme seznam zemí (funkce buildCountries v quiz.js).
  return buildCountries(countryRows, indicators);
}
