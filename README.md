# Zeměpisný kvíz

Webová aplikace, která testuje, jak dobře znáš svět:
- Poznáš vlajky?
- Víš, ve které části světa země leží?
- Víš, která země má víc obyvatel, větší rozlohu nebo vyšší HDP na obyvatele?

Otázky vznikají z aktuálních dat Světové banky. Po každé odpovědi aplikace ukáže skutečné hodnoty.

Školní projekt: klientská webová aplikace, která využívá REST API a paměť prohlížeče.
Je napsaná v čistém HTML, CSS a JavaScriptu (ES moduly). Nepoužívá frameworky,
build krok, backend ani API klíče.

**Web:** https://davcis.github.io/zemepisny-kviz/

## Co aplikace umí

### 1. Kvíz
- **Nastavení:**
  - hra: klasická (5, 10 nebo 15 otázek), nebo na čas (60 sekund, co nejvíc správných odpovědí)
  - otázky: všechny typy, jen vlajky, jen čísla, nebo souboj dvou zemí
  - oblast: celý svět, Evropa a Střední Asie, Asie a Tichomoří, Afrika a Blízký východ, nebo Amerika
  - počet otázek: 5, 10 nebo 15 (jen u klasické hry)
- **Typy otázek**, každá má 4 možnosti:
  - **Vlajky:** *Které zemi patří tahle vlajka?* Špatné možnosti jsou hlavně ze stejné části
    světa, protože sousední země mívají podobné vlajky.
  - **Části světa:** *Ve které části světa leží Kambodža?* (jen při oblasti „Celý svět“)
  - **Obyvatelé, rozloha, HDP na obyvatele:** *Která země má nejvíc obyvatel?*, nebo naopak
    *nejméně*. Aby otázka nebyla loterie, vítěz musí být aspoň o 15 % před druhou zemí.
  - **Souboj:** vedle sebe jsou 2 země s vlajkou a názvem a hráč vybírá, která je „větší“:
    má víc obyvatel, větší rozlohu, nebo vyšší HDP na obyvatele. Po odpovědi se u obou
    zemí ukážou skutečné hodnoty.
- **Po odpovědi:**
  - u vlajky a části světa karta země se všemi údaji
  - u porovnání všechny 4 země seřazené podle hodnoty
- **Hra na čas:** odpočet nahoře se v posledních 10 sekundách zbarví červeně. Po odpovědi
  se hned ukáže další otázka a otázky se doplňují, dokud neuběhne minuta. Hra se ukončí
  i odchodem na jinou obrazovku.
- **Na konci:** skóre, procenta, případný osobní rekord a seznam chyb. Rekord se počítá zvlášť:
  u klasické hry nejvyšší procenta, u hry na čas nejvíc správných odpovědí.

### 2. Země
- Přehled všech 216 států a území.
- Hledání podle českého i anglického názvu. Nerozlišuje velká a malá písmena ani diakritiku,
  takže „cesko“ najde „Česko“.
- Filtr podle oblasti a řazení podle názvu, počtu obyvatel, rozlohy nebo HDP na obyvatele.
- **Detail země:**
  - údaje s rokem, ke kterému platí
  - pořadí ve světě
  - odkaz na hlavní město na mapě OpenStreetMap
- Tlačítko pro ruční aktualizaci dat.

### 3. Výsledky
- Počet odehraných kvízů, celková a nejlepší úspěšnost, rekord ve hře na čas.
- Úspěšnost podle typu otázky.
- Seznam odehraných kvízů a posledních chyb k zopakování (u vlajek i s vlajkou).
- Smazání historie.

## Použitá API a zdroje

| Zdroj | K čemu | Adresa |
|---|---|---|
| [World Bank API](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392) | seznam zemí (kód, oblast, příjmová skupina, souřadnice hlavního města) | `https://api.worldbank.org/v2/country?format=json&per_page=400` |
| World Bank API | počet obyvatel (`SP.POP.TOTL`), rozloha v km² (`AG.SRF.TOTL.K2`), HDP na obyvatele v USD (`NY.GDP.PCAP.CD`) | `https://api.worldbank.org/v2/country/all/indicator/<kód>?format=json&per_page=20000&mrnev=1` |
| [flagcdn.com](https://flagcdn.com) | obrázky vlajek podle dvoupísmenného kódu země | `https://flagcdn.com/w320/cz.png` |
| `Intl.DisplayNames` (vestavěné v prohlížeči) | české názvy zemí | `new Intl.DisplayNames(['cs'], { type: 'region' }).of('CZ')` → „Česko“ |

API Světové banky je veřejné, bez klíče a povoluje volání z prohlížeče (CORS).
Všechny 4 požadavky běží najednou (`Promise.all`). Parametr `mrnev=1` vrací jen nejnovější
vyplněnou hodnotu ukazatele.

**Zpracování dat** dělají funkce `buildCountries` a `latestValues` v `js/quiz.js`:
- Vyřadí souhrny, které API vrací mezi zeměmi (např. „Evropská unie“, „Svět“). Poznají se
  tak, že mají místo oblasti „Aggregates“.
- Vyřadí území, ke kterému prohlížeč nezná český název (Normanské ostrovy).
- U každého ukazatele vezmou nejnovější rok, pro který existuje hodnota, a rok si uloží.

Ikony: [Lucide](https://lucide.dev) (pevná verze 0.469.0 z CDN unpkg).

## Data a offline režim

**localStorage** (klíče s předponou `zk:`):
- `countries`: zpracovaná data o zemích a čas stažení (asi 50 kB)
- `history`: posledních 50 odehraných kvízů včetně odpovědí
- `settings`: poslední nastavení kvízu

**Jak se data obnovují:**
- Data o zemích se stahují znovu nejdřív po 7 dnech. Světová banka je aktualizuje jen několikrát
  do roka.
- Když stažení selže nebo je zařízení offline, aplikace použije uloženou verzi a napíše to.
- Bez uložených dat a bez připojení ukáže chybu a tlačítko „Zkusit znovu“.
- Když Světová banka nemá odpověď v mezipaměti, první stažení může trvat i desítky sekund.
  Proto má požadavek limit 45 s.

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
js/app.js         směrování, obrazovky (kvíz, země, detail, výsledky), práce s cache
js/api.js         volání REST API Světové banky
js/quiz.js        logika bez DOM: zpracování dat, tvorba otázek, formátování, statistiky
js/storage.js     čtení a zápis do localStorage
sw.js             service worker pro spuštění bez internetu
```

**Navigace:** obrazovky se přepínají podle části adresy za `#`: `#/` (kvíz), `#/zeme`,
`#/zeme/CZE` (detail země) a `#/vysledky`. Díky tomu funguje i na GitHub Pages bez nastavení serveru.

**Bezpečnost:**
- Vstupy uživatele i data z API se vkládají jako text (`textContent`, textové uzly),
  nikdy přes `innerHTML`.
- Adresy vlajek se skládají jen z ověřeného dvoupísmenného kódu země (`a–z`).

**Vzhled:**
- Bílý podklad, černá pro tlačítka a výběr, hlavička s přechodem z tmavě šedé do černé.
- Ostré hrany bez zaoblení. Kulatý je jen graf se skóre.
- Písmo [Figtree](https://fonts.google.com/specimen/Figtree) z Google Fonts. Bez internetu se použije systémové písmo.
- Úvodní hlavička má mozaiku 20 náhodných vlajek. Přehled zemí je mřížka karet s vlajkami.
- Konec kvízu ukazuje skóre v kruhovém grafu (`conic-gradient`). Úspěšnost podle typu otázky
  a pořadí země ve světě jsou vodorovné pruhy.
- Tmavý režim se zapne podle nastavení systému (`prefers-color-scheme`). Barvy se v něm obrátí:
  tlačítka jsou bílá na černém. Všechny barvy jsou v CSS proměnných, takže tmavý režim jen mění
  jejich hodnoty.
- V kvízu jde odpovídat klávesami A–D nebo 1–4 (v souboji šipkami ← a →) a Enter přejde
  na další otázku.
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
