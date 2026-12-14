# Grand Slam kvíz

Webová aplikace pro fanoušky tenisu. Testuje, jak dobře znáš vítěze dvouher na čtyřech
grandslamech: Australian Open, Roland Garros, Wimbledonu a US Open. Otázky vznikají
z aktuálních dat Wikidat. Po každé odpovědi aplikace ukáže fotku a krátký profil hráče
nebo hráčky z Wikipedie.

Školní projekt: klientská webová aplikace, která využívá REST API a paměť prohlížeče.
Je napsaná v čistém HTML, CSS a JavaScriptu (ES moduly). Nepoužívá frameworky,
build krok, backend ani API klíče.

**Web:** https://davcis.github.io/da-se-dneska-hrat/

> Repozitář se jmenuje `da-se-dneska-hrat`, protože původně šlo o aplikaci s počasím pro tenis.
> Veřejné API pro hledání kurtů (Overpass) ale bylo nespolehlivé, a tak se aplikace změnila
> na kvíz. Design zůstal stejný.

## Co aplikace umí

### 1. Kvíz
- **Nastavení:**
  - kategorie: muži, ženy, nebo obojí
  - období: od roku 2000, open éra (od 1968), nebo celá historie (od 1877)
  - počet otázek: 5, 10 nebo 15
- **Tři typy otázek**, každá má 4 možnosti:
  - *Kdo vyhrál Wimbledon 2019?*
  - *Ve kterém roce vyhrála Martina Navrátilová US Open?*
  - *Který grandslam vyhrál Roger Federer v roce 2004?*
- **Špatné možnosti** se vybírají přednostně z let blízkých správné odpovědi, aby otázka
  nebyla příliš snadná. Aplikace hlídá, aby žádná špatná možnost nebyla ve skutečnosti
  také správná.
- **Po odpovědi:** vyhodnocení, profil hráče z Wikipedie (fotka, popis, počet grandslamových
  titulů ve dvouhře, odkaz na článek).
- **Na konci:** skóre, procenta, případný osobní rekord a seznam chyb.

### 2. Šampioni
- Přehled všech vítězů s filtrem podle turnaje, kategorie a jména hráče. Hledání nerozlišuje
  velká a malá písmena ani diakritiku, takže „djokovic“ najde „Djoković“.
- Žebříček hráčů s nejvíce tituly (ze všech grandslamů nebo jen z vybraného).
- Tlačítko pro ruční aktualizaci dat.

### 3. Výsledky
- Počet odehraných kvízů, celková a nejlepší úspěšnost.
- Úspěšnost podle turnaje.
- Seznam odehraných kvízů a posledních chyb k zopakování.
- Smazání historie.

## Použitá API

Obě API jsou veřejná, bez klíče a povolují volání z prohlížeče (CORS).

| API | K čemu | Jak |
|---|---|---|
| [Wikidata Query Service](https://query.wikidata.org/) `https://query.wikidata.org/sparql` | seznam všech vítězů | `GET ?query=<SPARQL dotaz>&format=json` |
| [Wikipedia REST API](https://en.wikipedia.org/api/rest_v1/) `https://cs.wikipedia.org/api/rest_v1/page/summary/<článek>` | profil hráče | když český článek neexistuje, použije se `en.wikipedia.org` |

**SPARQL dotaz** (v `js/api.js`) hledá na Wikidatech tenisové soutěže, například
*Wimbledon 2019 – dvouhra mužů*:
- soutěž je částí (`P361`) ročníku jednoho ze 4 grandslamů
- má kategorii (`P2094`) dvouhra mužů nebo žen
- vrací vítěze (`P1346`), datum (`P585`) a názvy článků na české a anglické Wikipedii

Ikony: [Lucide](https://lucide.dev) (pevná verze 0.469.0 z CDN unpkg).

### Čištění dat

Data z Wikidat zpracovává funkce `cleanChampions` v `js/quiz.js`:
- **Duplicity:** stejný ročník a vítěz se může vrátit víckrát. Aplikace z nich nechá jen jeden záznam.
- **Nejednoznačné ročníky:** když má ročník dva různé vítěze (Australian Open 1977 se hrálo
  dvakrát), aplikace ho vynechá, aby otázka měla jen jednu správnou odpověď.
- **Chybějící jméno:** záznam, u kterého místo jména přijde jen identifikátor (`Q…`),
  aplikace vynechá.

Výsledkem je zhruba 950 vítězů. Chybí jen roky, kdy se turnaj nehrál
(např. Australian Open 1986, Wimbledon 2020).

## Data a offline režim

**localStorage** (klíče s předponou `dsdh:`):
- `champions`: vyčištěný seznam vítězů a čas stažení (asi 100 kB)
- `profiles`: profily hráčů z Wikipedie (max. 150, nejstarší se mažou)
- `history`: posledních 50 odehraných kvízů včetně odpovědí
- `settings`: poslední nastavení kvízu

**Jak se data obnovují:**
- Seznam vítězů se stahuje znovu nejdřív po 7 dnech. Mění se jen po skončení grandslamu
  a dotaz trvá 5–15 sekund.
- Když stažení selže nebo je zařízení offline, aplikace použije uloženou verzi a napíše to.
- Bez uložených dat a bez připojení ukáže chybu a tlačítko „Zkusit znovu“.
- Profil hráče se po prvním načtení ukládá. Offline se ukážou uložené profily, u ostatních
  aplikace napíše, že se načtou po připojení.
- Service worker (`sw.js`) uloží soubory aplikace a knihovnu ikon. Díky tomu se aplikace
  spustí i bez internetu a kvíz jde hrát z uložených dat. Soubory aplikace načítá nejdřív
  ze sítě, aby byla vždy aktuální verze, a teprve offline z cache.

## Struktura

```
index.html        kostra stránky, horní lišta a navigace
css/style.css     styly: proměnné, 12sloupcová mřížka, komponenty
js/app.js         směrování, obrazovky (kvíz, šampioni, výsledky), práce s cache
js/api.js         volání REST API (Wikidata, Wikipedie)
js/quiz.js        logika bez DOM: čištění dat, tvorba otázek, statistiky
js/storage.js     čtení a zápis do localStorage
sw.js             service worker pro spuštění bez internetu
```

**Navigace:** obrazovky se přepínají podle části adresy za `#`: `#/` (kvíz),
`#/sampioni` a `#/vysledky`. Díky tomu funguje i na GitHub Pages bez nastavení serveru.

**Bezpečnost:**
- Vstupy uživatele i data z API se vkládají jako text (`textContent`, textové uzly),
  nikdy přes `innerHTML`.
- Fotky a odkazy z Wikipedie se použijí jen tehdy, když začínají na `https://`.

**Responzivita:**
- Na mobilu je obsah v jednom sloupci se spodní navigací a možnosti odpovědí jsou pod sebou.
- Od 600 px je navigace v horní liště a možnosti odpovědí jsou ve dvou sloupcích.
- Od 960 px se obrazovky dělí na dva sloupce (např. otázka vlevo, profil hráče vpravo).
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
4. Asi za minutu poběží web na `https://<uživatel>.github.io/da-se-dneska-hrat/`.

Po změně seznamu souborů v `sw.js` zvyšte verzi v konstantě `CACHE`.
