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
// Stahujeme z něj seznam všech zemí: kód, anglický název a oblast světa.
//
// Vlajky se tady nestahují: jsou to obyčejné obrázky <img> z webu flagcdn.com,
// prohlížeč si je načte sám (viz funkce flagImage v app.js).

// "import" = vezmeme si funkci z jiného souboru (quiz.js).
// Funguje to, protože soubory jsou tzv. ES moduly
// (v index.html je <script type="module">).
import { buildCountries } from './quiz.js';

// Adresa API. Parametry za otazníkem:
//   format=json  = chceme JSON (jinak by API vrátilo XML)
//   per_page=400 = kolik řádků najednou (zemí je kolem 300 i se souhrny, chceme všechny)
const COUNTRIES_URL = 'https://api.worldbank.org/v2/country?format=json&per_page=400';

// ---------------------------------------------------------------------
// fetchCountries() – stáhne seznam zemí. Volá ji app.js.
// ---------------------------------------------------------------------
//
// "export" = funkci mohou používat i jiné soubory (přes import).
//
// "async" znamená, že funkce dělá něco, co trvá (čeká na internet).
// Uvnitř pak můžeme psát "await" = "počkej, až tohle doběhne, a pak pokračuj".
// Kdo funkci volá, musí také použít await: const countries = await fetchCountries()
export async function fetchCountries() {
  // AbortController = "dálkové ovládání", kterým jde probíhající stahování zrušit.
  const controller = new AbortController();
  // setTimeout(funkce, čas) spustí funkci za daný čas (v milisekundách).
  // Za 30 s tedy stahování zrušíme, pokud mezitím neskončilo.
  const timer = setTimeout(() => controller.abort(), 30000);

  // try { ... } catch { ... } = "zkus tohle, a když nastane chyba, udělej tamto".
  // Bez toho by chyba (např. vypadlý internet) shodila celý program.
  try {
    // fetch(url) = pošle požadavek na server a vrátí odpověď (Response).
    // signal propojí fetch s naším "dálkovým ovládáním" výše.
    const res = await fetch(COUNTRIES_URL, { signal: controller.signal });

    // res.ok je true, když server odpověděl "v pořádku" (kód 200–299).
    // Jinak (např. 404 = nenalezeno, 500 = chyba serveru) vyhodíme vlastní chybu.
    // "throw new Error(...)" = vytvoř chybu se zprávou; skočí se do nejbližšího catch.
    // Zápis `...${res.status}...` (zpětné uvozovky) vloží hodnotu proměnné do textu.
    if (!res.ok) throw new Error(`Server odpověděl chybou ${res.status}.`);

    // res.json() přečte odpověď a převede ji z textu JSON na JS objekt.
    const data = await res.json();

    // Světová banka vrací pole o dvou prvcích:
    //   [ {informace o stránkování}, [řádek, řádek, řádek, ...] ]
    // My potřebujeme to druhé (index 1, protože pole se čísluje od 0).
    // Array.isArray(x) = je x pole?  "!" = negace ("není").  "||" = "nebo".
    if (!Array.isArray(data) || !Array.isArray(data[1])) throw new Error('Server vrátil neočekávaná data.');

    // Z řádků poskládáme seznam zemí (funkce buildCountries v quiz.js)
    return buildCountries(data[1]);
  } catch (err) {
    // Sem se dostaneme při jakékoli chybě výše. Převedeme ji na českou větu,
    // kterou pak aplikace ukáže uživateli.
    // AbortError = stahování jsme zrušili my (vypršel čas).
    if (err.name === 'AbortError') throw new Error('Server neodpověděl včas.');
    // TypeError u fetch = vůbec se nepodařilo spojit (např. jsme offline).
    if (err instanceof TypeError) throw new Error('Nepodařilo se připojit k serveru.');
    // SyntaxError = odpověď nebyla platný JSON (res.json() selhal).
    if (err instanceof SyntaxError) throw new Error('Server vrátil chybnou odpověď.');
    // Jiné chyby (např. ty naše vlastní výše) pošleme dál beze změny.
    throw err;
  } finally {
    // finally se provede vždycky – po úspěchu i po chybě.
    // Zrušíme časovač, aby později zbytečně nespustil abort.
    clearTimeout(timer);
  }
}
