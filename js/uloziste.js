// =====================================================================
// uloziste.js – ukládání dat do paměti prohlížeče (localStorage)
// =====================================================================
//
// Co je localStorage?
//   Malé úložiště přímo v prohlížeči. Co tam uložíme, zůstane tam i po zavření
//   stránky nebo restartu počítače (dokud uživatel nesmaže data prohlížeče).
//   Každý web má svoje vlastní úložiště, jiné weby do něj nevidí.
//
//   Ukládá se tam jen TEXT, ve dvojicích "klíč → hodnota":
//     localStorage.setItem('jmeno', 'Petr');   // uložit
//     localStorage.getItem('jmeno');           // přečíst → 'Petr'
//
//   Objekty a pole proto převádíme na text a zpět:
//     JSON.stringify({ a: 1 })  → '{"a":1}'   (objekt → text)
//     JSON.parse('{"a":1}')     → { a: 1 }    (text → objekt)
//
// Co tu ukládáme:
//   zk:zeme      – stažená data o zemích (aby šel kvíz hrát i bez internetu)
//   zk:nastaveni – poslední nastavení kvízu (aby si ho aplikace pamatovala)
//   zk:historie  – odehrané kvízy (pro obrazovku Výsledky)
//
// Všechny klíče mají předponu "zk:" (Zeměpisný Kvíz), aby se nepletly
// s jinými aplikacemi na stejné doméně (např. davcis.github.io).

const PREDPONA = 'zk:';

// ---------------------------------------------------------------------
// nacti(klic, vychozi) – přečte hodnotu z úložiště.
// vychozi = co vrátit, když tam nic není nebo se čtení nepovede.
// ---------------------------------------------------------------------
function nacti(klic, vychozi) {
  try {
    // PREDPONA + klic spojí texty: 'zk:' + 'historie' = 'zk:historie'
    const text = localStorage.getItem(PREDPONA + klic);
    // Ternární operátor: podmínka ? hodnota_když_ano : hodnota_když_ne
    // getItem vrací null, když klíč neexistuje – pak vrátíme výchozí hodnotu.
    return text ? JSON.parse(text) : vychozi;
  } catch {
    return vychozi; // poškozená data (neplatný JSON) nebo prohlížeč úložiště zakázal
  }
}

// ---------------------------------------------------------------------
// uloz(klic, hodnota) – uloží hodnotu. Vrací true (povedlo se) / false (nepovedlo).
// ---------------------------------------------------------------------
function uloz(klic, hodnota) {
  try {
    localStorage.setItem(PREDPONA + klic, JSON.stringify(hodnota));
    return true;
  } catch {
    return false; // např. plné úložiště (bývá kolem 5 MB) nebo anonymní režim
  }
}

/* ---------- Data o zemích (offline kopie dat ze Světové banky) ---------- */

// Vrátí uložená data o zemích, nebo null, když ještě nic uloženého není.
// Uložený objekt vypadá takto: { stazeno: čas stažení, seznamZemi: [ ...země ] }
export function nactiUlozeneZeme() {
  return nacti('zeme', null);
}

// Uloží nově stažené země spolu s časem stažení.
// Date.now() = aktuální čas jako číslo (milisekundy od 1. 1. 1970).
// Podle "stazeno" pak app.js pozná, jestli jsou data stará a mají se stáhnout znovu.
export function ulozZeme(seznamZemi) {
  // { stazeno: Date.now(), seznamZemi } je zkratka pro { ..., seznamZemi: seznamZemi }
  const data = { stazeno: Date.now(), seznamZemi };
  uloz('zeme', data);
  return data;
}

/* ---------- Nastavení a historie kvízů ---------- */

// Poslední nastavení kvízu. Když ještě žádné není, použije se výchozí:
// oblast 'svet' = celý svět, pocet 10 = 10 otázek.
export function nactiNastaveni() {
  return nacti('nastaveni', { oblast: 'svet', pocet: 10 });
}

export function ulozNastaveni(nastaveni) {
  uloz('nastaveni', nastaveni);
}

// Kolik nejvýš odehraných kvízů si pamatujeme (aby úložiště nepřeteklo).
const MAX_HISTORIE = 50;

// Vrátí pole odehraných kvízů (nejnovější první), nebo prázdné pole [].
export function nactiHistorii() {
  return nacti('historie', []);
}

// Přidá výsledek nového kvízu na začátek historie.
// [vysledek, ...nactiHistorii()] = nové pole: nový výsledek a za ním všechny staré.
// .slice(0, MAX_HISTORIE) = nech jen prvních 50 (nejstarší se tím zahodí).
// Vrací false, když se výsledek nepodařilo uložit (např. plné úložiště).
export function pridejVysledek(vysledek) {
  return uloz('historie', [vysledek, ...nactiHistorii()].slice(0, MAX_HISTORIE));
}

// Smaže historii (uloží místo ní prázdné pole).
export function smazHistorii() {
  uloz('historie', []);
}
