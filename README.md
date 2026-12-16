# Zeměpisný kvíz

Webová aplikace, která testuje, jestli poznáš vlajky zemí světa. Ukáže vlajku a 4 možnosti,
hráč vybere, které zemi patří. Seznam zemí se stahuje z REST API Světové banky.

Školní projekt: klientská webová aplikace, která využívá REST API a paměť prohlížeče.
Je napsaná v čistém HTML, CSS a JavaScriptu (ES moduly). Nepoužívá frameworky,
build krok, backend ani API klíče.

**Web:** https://davcis.github.io/zemepisny-kviz/

## Co aplikace umí

### 1. Kvíz
- **Nastavení:**
  - oblast: celý svět, Evropa a Střední Asie, Asie a Tichomoří, Afrika a Blízký východ, nebo Amerika
  - počet otázek: 5, 10 nebo 15
- **Otázka:** *Které zemi patří tahle vlajka?* se 4 možnostmi.
  - V jednom kvízu se žádná vlajka neopakuje.
  - Špatné možnosti jsou hlavně ze stejné části světa, protože sousední země mívají podobné vlajky.
- **Po odpovědi:** správná odpověď zezelená, špatná zčervená a ukáže se karta správné země
  (vlajka, český a anglický název, část světa).
- **Na konci:** skóre, procenta, případný osobní rekord a seznam chyb s vlajkami.

### 2. Výsledky
- Počet odehraných kvízů, celková a nejlepší úspěšnost.
- Seznam odehraných kvízů s datem a skóre.
- Posledních 10 chyb k zopakování (vlajka, správná odpověď, tvoje odpověď).
- Smazání historie.

## Použitá API a zdroje

| Zdroj | K čemu | Adresa |
|---|---|---|
| [World Bank API](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392) | seznam zemí (kód, anglický název, oblast) | `https://api.worldbank.org/v2/country?format=json&per_page=400` |
| [flagcdn.com](https://flagcdn.com) | obrázky vlajek podle dvoupísmenného kódu země | `https://flagcdn.com/w320/cz.png` |
| `Intl.DisplayNames` (vestavěné v prohlížeči) | české názvy zemí | `new Intl.DisplayNames(['cs'], { type: 'region' }).of('CZ')` → „Česko“ |

API Světové banky je veřejné, bez klíče a povoluje volání z prohlížeče (CORS).
Odpověď je pole `[informace o stránkování, řádky]`, aplikace používá řádky.

**Zpracování dat** dělá funkce `buildCountries` v `js/quiz.js`:
- Vyřadí souhrny, které API vrací mezi zeměmi (např. „Evropská unie“, „Svět“). Poznají se
  tak, že mají místo oblasti „Aggregates“.
- Vyřadí území, ke kterému prohlížeč nezná český název (Normanské ostrovy).
- Zbude 216 států a území, seřazených podle českého názvu.

Ikony: [Lucide](https://lucide.dev) (pevná verze 0.469.0 z CDN unpkg).

## Data a offline režim

**localStorage** (klíče s předponou `zk:`):
- `countries`: zpracovaný seznam zemí a čas stažení
- `history`: posledních 50 odehraných kvízů včetně odpovědí
- `settings`: poslední nastavení kvízu

**Jak se data obnovují:**
- Seznam zemí se stahuje znovu nejdřív po 7 dnech, mění se jen výjimečně.
- Když stažení selže nebo je zařízení offline, aplikace použije uloženou verzi a napíše to.
- Bez uložených dat a bez připojení ukáže chybu a tlačítko „Zkusit znovu“.
- Když server do 30 sekund neodpoví, stahování se zruší a ukáže se chyba.

**Service worker** (`sw.js`):
- Uloží soubory aplikace, knihovnu ikon a písmo. Díky tomu se aplikace spustí i bez internetu
  a kvíz jde hrát z uložených dat.
- Soubory aplikace načítá nejdřív ze sítě, aby byla vždy aktuální verze, a teprve offline z cache.
- Ukládá vlajky, které už se zobrazily (cache `zk-flags`). Vlajky se načítají s CORS
  (`crossorigin="anonymous"`), takže je jde uložit. Vlajka, která se ještě nezobrazila,
  se offline ukáže jako šedý obdélník.

## Struktura

```
index.html        kostra stránky, horní lišta a navigace
css/style.css     styly: proměnné, 12sloupcová mřížka, komponenty
js/app.js         směrování, obrazovky (kvíz, výsledky), načtení dat s offline kopií
js/api.js         volání REST API Světové banky
js/quiz.js        logika bez DOM: zpracování dat, tvorba otázek, statistiky
js/storage.js     čtení a zápis do localStorage
sw.js             service worker pro spuštění bez internetu
```

**Jak číst kód:** každý soubor má na začátku vysvětlení, co dělá, a komentáře jsou psané
pro začátečníky. Doporučené pořadí:
1. `js/storage.js`: nejkratší, ukládání do localStorage
2. `js/api.js`: jak se stahují data z REST API (`fetch`, `async`/`await`)
3. `js/quiz.js`: z dat vzniknou země a otázky
4. `js/app.js`: všechno se vykreslí na stránku (začni funkcí `el()` a pak `router()` na konci)
5. `sw.js`: offline režim

**Navigace:** obrazovky se přepínají podle části adresy za `#`: `#/` (kvíz) a `#/vysledky`. Díky tomu funguje i na GitHub Pages bez nastavení serveru.

**Bezpečnost:**
- Data z API i z úložiště se vkládají jako text (`textContent`, textové uzly),
  nikdy přes `innerHTML`.
- Adresy vlajek se skládají jen z ověřeného dvoupísmenného kódu země (`a–z`).

**Vzhled:**
- Bílý podklad, černá pro tlačítka a výběr, hlavička s přechodem z tmavě šedé do černé.
- Ostré hrany bez zaoblení. Kulatý je jen graf se skóre.
- Písmo [Figtree](https://fonts.google.com/specimen/Figtree) z Google Fonts. Bez internetu se použije systémové písmo.
- Úvodní hlavička má mozaiku 20 náhodných vlajek.
- Konec kvízu ukazuje skóre v kruhovém grafu (`conic-gradient`).
- Tmavý režim se zapne podle nastavení systému (`prefers-color-scheme`). Barvy se v něm obrátí:
  tlačítka jsou bílá na černém. Všechny barvy jsou v CSS proměnných, takže tmavý režim jen mění
  jejich hodnoty.
- V kvízu jde odpovídat klávesami A–D nebo 1–4 a Enter přejde na další otázku.
- Při zapnutém „omezit pohyb“ (`prefers-reduced-motion`) se vypnou animace.

**Responzivita:**
- Na mobilu je obsah v jednom sloupci se spodní navigací a možnosti odpovědí jsou pod sebou.
- Od 600 px je navigace v horní liště a možnosti odpovědí jsou ve dvou sloupcích.
- Od 960 px se obrazovky dělí na dva sloupce (např. otázka vlevo, vyhodnocení vpravo).
- Odsazení používá jen proměnné `--space-1` až `--space-7`.

## Spuštění

ES moduly a service worker potřebují HTTP server, otevření `index.html` přímo ze souboru
nefunguje. Ve složce projektu spusťte například:

```bash
python3 -m http.server 8080
```

a otevřete http://localhost:8080/. Případně použijte `npx serve` nebo rozšíření Live Server ve VS Code.

## Nasazení na GitHub Pages

1. Nahrajte soubory do větve `main` (všechny cesty jsou relativní).
2. V repozitáři otevřete **Settings → Pages**.
3. V části **Build and deployment** zvolte **Source: Deploy from a branch**,
   větev `main` a složku `/ (root)`, a uložte.
4. Asi za minutu poběží web na `https://<uživatel>.github.io/zemepisny-kviz/`.

Po změně seznamu souborů v `sw.js` zvyšte verzi v konstantě `CACHE`.
