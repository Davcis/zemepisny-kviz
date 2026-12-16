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
// Stahujeme z něj seznam všech zemí: kód a oblast světa.
//
// Vlajky se tady nestahují: jsou to obyčejné obrázky <img> z webu flagcdn.com,
// prohlížeč si je načte sám (viz funkce obrazekVlajky v app.js).

// "import" = vezmeme si funkci z jiného souboru (kviz.js).
// Funguje to, protože soubory jsou tzv. ES moduly
// (v index.html je <script type="module">).
import { sestavZeme } from './kviz.js';

// Adresa API. Parametry za otazníkem:
//   format=json  = chceme JSON (jinak by API vrátilo XML)
//   per_page=400 = kolik řádků najednou (zemí je kolem 300 i se souhrny, chceme všechny)
const ADRESA_API = 'https://api.worldbank.org/v2/country?format=json&per_page=400';

// ---------------------------------------------------------------------
// stahniZeme() – stáhne seznam zemí. Volá ji app.js.
// ---------------------------------------------------------------------
//
// "export" = funkci mohou používat i jiné soubory (přes import).
//
// "async" znamená, že funkce dělá něco, co trvá (čeká na internet).
// Uvnitř pak můžeme psát "await" = "počkej, až tohle doběhne, a pak pokračuj".
// Kdo funkci volá, musí také použít await: const seznamZemi = await stahniZeme()
export async function stahniZeme() {
  // AbortController = "dálkové ovládání", kterým jde probíhající stahování zrušit.
  const ovladac = new AbortController();
  // setTimeout(funkce, čas) spustí funkci za daný čas (v milisekundách).
  // Za 30 s tedy stahování zrušíme, pokud mezitím neskončilo.
  const casovac = setTimeout(() => ovladac.abort(), 30000);

  // try { ... } catch { ... } = "zkus tohle, a když nastane chyba, udělej tamto".
  // Bez toho by chyba (např. vypadlý internet) shodila celý program.
  try {
    // fetch(adresa) = pošle požadavek na server a vrátí odpověď.
    // signal propojí fetch s naším "dálkovým ovládáním" výše.
    const odpoved = await fetch(ADRESA_API, { signal: ovladac.signal });

    // odpoved.ok je true, když server odpověděl "v pořádku" (kód 200–299).
    // Jinak (např. 404 = nenalezeno, 500 = chyba serveru) vyhodíme vlastní chybu.
    // "throw new Error(...)" = vytvoř chybu se zprávou; skočí se do nejbližšího catch.
    // Zápis `...${odpoved.status}...` (zpětné uvozovky) vloží hodnotu do textu.
    if (!odpoved.ok) throw new Error(`Server odpověděl chybou ${odpoved.status}.`);

    // odpoved.json() přečte odpověď a převede ji z textu JSON na JS objekt.
    const data = await odpoved.json();

    // Světová banka vrací pole o dvou prvcích:
    //   [ {informace o stránkování}, [řádek, řádek, řádek, ...] ]
    // My potřebujeme to druhé (pořadí 1, protože pole se čísluje od 0).
    // Array.isArray(x) = je x pole?  "!" = negace ("není").  "||" = "nebo".
    if (!Array.isArray(data) || !Array.isArray(data[1])) throw new Error('Server vrátil chybná data.');

    // Z řádků poskládáme seznam zemí (funkce sestavZeme v kviz.js)
    return sestavZeme(data[1]);
  } catch (chyba) {
    // Sem se dostaneme při jakékoli chybě výše. Převedeme ji na českou větu,
    // kterou pak aplikace ukáže uživateli.
    // AbortError = stahování jsme zrušili my (vypršel čas).
    if (chyba.name === 'AbortError') throw new Error('Server neodpověděl včas.');
    // TypeError u fetch = vůbec se nepodařilo spojit (např. jsme offline).
    if (chyba instanceof TypeError) throw new Error('Nepodařilo se připojit k serveru.');
    // SyntaxError = odpověď nebyla platný JSON (odpoved.json() selhal).
    if (chyba instanceof SyntaxError) throw new Error('Server vrátil chybná data.');
    // Jiné chyby (např. ty naše vlastní výše) pošleme dál beze změny.
    throw chyba;
  } finally {
    // finally se provede vždycky – po úspěchu i po chybě.
    // Zrušíme časovač, aby později zbytečně nespustil abort.
    clearTimeout(casovac);
  }
}
