# AGENTS.md

Uputstvo za AI agente koji rade u ovom repou. Detalji API-ja, limiti i dev mock su u [README.md](README.md).

## Šta je ovo

Potok aplikacija, nastala iz šablona: Vite, TypeScript i Tailwind. `npm run build` pravi jedan fajl, `dist/potok-build.html`, koji se otprema u opis potok grupe (Uredi grupu, Opis, **Otpremi ZIP**). potok ga pokreće u sandboxed iframe-u, bez `allow-same-origin`.

## Komande

```sh
npm install
npm run dev      # lokalno, uz dev mock API-ja (src/potok-dev.ts)
npm test         # Vitest: čiste funkcije, bez DOM-a i renderera
npm run build    # tsc + vite build → dist/potok-build.html
```

Nema lintera. Automatske provere su `npm run build` (u njemu `tsc` hvata greške u tipovima i nekorišćene promenljive) i `npm test` (protokol, svet, hall of fame, input i rang lista).

## Šta se menja

- `index.html`: u build ulazi samo sadržaj `<body>`.
- `src/main.ts`: Potok bootstrap, join/leave, UI i hall of fame tok.
- `src/game/`: scena (Three.js), ribice, svet, input, protokol, rang lista i hall of fame.
- `src/style.css`: ulaz za Tailwind i sav CSS aplikacije.

`src/potok.ts`, `src/potok-dev.ts` i `vite.config.ts` prate API potok-ide-a i wrapper. Ne menjaj ih, osim ako zadatak to izričito traži.

Ovaj repo je počeo kao šablon, a dijagram na strani pomoći `/pomoc/arhitektura-aplikacije` u potok-ide-u (prvi dijagram u `page_html/help_app_architecture.html.heex`) prikazuje baš taj šablon: `index.html`, `src/main.ts`, `src/style.css`, `potokBuildPlugin`, `npm run build` i izlaz `dist/potok-build.html`. `src/game/` je dodatak ove aplikacije i u dijagramu se ne pojavljuje. Kad se promeni nešto od šablonskog dela, promeni i taj dijagram: nijedan test u potok-ide-u to ne vidi.

Iz ovog repoa je napisan i priručnik za programere potok aplikacija (https://potok-prirucnik.pages.dev, zaseban repo `potok-prirucnik`, pored ovog). Njegove oznake izvora vode na linije `src/potok.ts`, `README.md`, `AGENTS.md` i ostalih fajlova na jednom commit-u. Kad se promeni API ili pravila, tamo pomeri zakucan commit i pokreni `node alati/napravi-indeks.js` i `node alati/proveri-primere.js`: prvi javlja nove metode i kodove grešaka koji nisu opisani, a drugi primere koji više ne prolaze `tsc` (koraci su u `ODRZAVANJE.md` tog repoa).

## Pravila

Kršenje ovih pravila obično prolazi `npm run dev`, pa i `npm run build`, a aplikacija pukne tek u potok-u.

- **Bez top-level `await`.** Wrapper ubacuje bundle u običnu funkciju. Jedini izuzetak je `if (import.meta.env.DEV)` blok na vrhu `src/main.ts`, jer ga build izbacuje.
- **Ceo JS u jednom fajlu.** Bez dinamičkog `import()` i bez chunk-ova.
- **Slike i fontovi inline** (data URL ili SVG u HTML-u) ili sa apsolutnog URL-a. `public/` i `dist/assets` se ne objavljuju.
- **`potok` se ne uvozi.** U build-u ga daje wrapper kao lokalnu promenljivu, a u dev-u ga postavlja mock. Iz `src/potok.ts` se uvoze samo tipovi (`import type`).
- **`potok` i `window.potok` su dva API-ja.** `potok` je legacy (`insertGroupValue`, `getGroupDataValues`...), a `window.potok` noviji SDK (`insertValue`, `listValues`...). U dev mock-u su isti objekat, a u potok-u nisu, pa ne zovi metodu jednog API-ja na drugom.
- **Listener-i dobijaju `potok.eventListenerOptions`** (`{signal}`), da se uklone kad se aplikacija ponovo učita.
- **`data` je uvek JSON objekat.** Niz, broj ili tekst server odbija sa `invalid_value`.
- **Vrednosti se uglavnom samo dodaju.** Legacy `potok` nema izmenu ni brisanje, pa stanje računaj iz svih vrednosti. U `window.potok` autor menja svoju vrednost (`updateValue`) samo kad pravilo kolekcije ima `edit_own`, a brišu samo urednici.
- **`updateGroupDescription` menja i ponovo pokreće samu aplikaciju.** Ne koristi ga za čuvanje stanja.
- **Stilovi su u `src/style.css`.** Tailwind je samo ulaz (`@import "tailwindcss"`); u `index.html` i `main.ts` nema utility klasa, pa se izgled menja u CSS-u, a ne u markup-u.

## Konvencije

- Komentari u kodu na engleskom, tekst u UI-ju na srpskom.
- Oblik podataka zadaj generikom: `potok.getGroupDataValues<Item>()`, `PotokValue<Item>`.
- Pozivi koji vraćaju `ok` mogu da ne uspeju: proveri `if (!reply.ok)` pre korišćenja odgovora.

## Provera

1. `npm run build` prolazi.
2. `dist/potok-build.html` nema `import(`, `<link` ni `<script src`, jer CSS i JS moraju biti inline.
3. Ako se menja ponašanje aplikacije, proveri ga u `npm run dev`.

## Aplikacija

Live-room arena: svi članovi grupe koji otvore aplikaciju plivaju istim tokom.

- **Svet** se generiše deterministički iz `group.id` (`src/game/world.ts`), pa svi vide isto kamenje, kapi i obale bez servera.
- **Kapi** (`src/game/pickups.ts`) su čista logika: uzeta kap nestaje na 6 s (zlatna 12 s), pa se vraća na slobodno sidro — nikad na ono s kog je uzeta, osim kad su sva ostala zauzeta. `'k'` poruka nosi sidro, ne identitet kapi, jer se kapi pomeraju; scena sama animira povratak (`showPickup`/`hidePickup` u `scene.ts`).
- **Mreža** je live soba: `joinLive`/`onPresence` za prisustvo, a `broadcast` nosi `{t: 's', r, x, z, h, s}` (stanje ribice, 12 puta u sekundi) i `{t: 'k', r, a}` (uzeta kap). Svaki klijent je autoritet za svoju ribu; ostali je interpoliraju 120 ms unazad i ćute o njoj posle 3 s.
- **Stanje** je sve u `PotokGame` (`src/game/game.ts`): skor raste iz sakupljenih kapi, a HUD i rang lista se računaju iz svojih i tuđih state poruka (`buildLeaderView`).
- **Hall of fame** je group data value `{v: 1, kind: "hiscore", runId, playerId, username, score, at}`. Najbolji rezultat po `playerId` računa se numerički na klijentu (`dedupeHall`) jer server `data` polje sortira kao tekst; upis ide jednom po `runId`, i to kad skor pretekne ono što je već upisano.
- **Pending** zapis u `localStorage` čuva rezultat ako upis ne stigne do izlaska; u sandbox-u bez `allow-same-origin` tog pojasa nema, pa `persistRun` upisuje i dok je stranica samo skrivena.
