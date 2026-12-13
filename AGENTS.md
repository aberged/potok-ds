# AGENTS.md

Uputstvo za AI agente koji rade u ovom repou. Detalji API-ja, limiti i dev mock su u [README.md](README.md).

## Šta je ovo

Potok aplikacija, nastala iz šablona: Vite, TypeScript i Tailwind. `npm run build` pravi jedan fajl, `dist/potok-build.html`, koji se otprema u opis potok grupe (Uredi grupu, Opis, **Otpremi ZIP**). potok ga pokreće u sandboxed iframe-u, bez `allow-same-origin`.

## Komande

```sh
npm install
npm run dev      # lokalno, uz dev mock API-ja (src/potok-dev.ts)
npm test         # Vitest: čiste funkcije, bez DOM-a i renderera
npm run test:e2e # Playwright: arena u pravom browseru (dev server na :4173)
npm run build    # tsc + vite build → dist/potok-build.html
```

Nema lintera. Automatske provere su `npm run build` (u njemu `tsc` hvata greške u tipovima i nekorišćene promenljive), `npm test` (protokol, svet i struja, pecaroši i mamci, combo, emocije, poruke, zvuk, input, izgled i brojanje aksesoara, aksesoari i nalazi, pokazivač do nalaza, hall of fame i rang lista) i `npm run test:e2e` (Playwright: ulazak, canvas, HUD, izbor izgleda, paleta aksesoara u areni, dve kartice u sobi, trzaj na držanje, vraćanje aksesoara, polje za poruku i mobilni raspored).

E2E fajlovi se zovu `*.e2e.ts` da ih Vitest ne bi skupljao; `playwright.config.ts` podiže dev server na :4173 i lokalno vozi instalirani Chrome, pa browser ne mora da se skida. `npm run check:e2e` proverava tipove u `e2e/`, a `tsconfig.json` i dalje pokriva samo `src`, da E2E ne ulazi u `npm run build`.

## Šta se menja

- `index.html`: u build ulazi samo sadržaj `<body>`.
- `src/main.ts`: Potok bootstrap, join/leave, UI i hall of fame tok.
- `src/game/`: scena (Three.js), ribice, svet, struja, pecaroši i mamci, kapi, combo, izgled, aksesoari i nalazi, emocije, poruke, zvuk, input, protokol, rang lista i hall of fame.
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
3. Ako se menja ponašanje aplikacije, proveri ga u `npm run dev`; za tokove koji su pokriveni, `npm run test:e2e` (traži instaliran Chrome) i `npm run check:e2e`.

## Aplikacija

Live-room arena: svi članovi grupe koji otvore aplikaciju plivaju istim tokom.

- **Svet** se generiše deterministički iz `group.id` (`src/game/world.ts`), pa svi vide isto kamenje, kapi, virove, brzake i obale bez servera.
- **Kapi** (`src/game/pickups.ts`) su čista logika: uzeta kap nestaje na 6 s (zlatna 12 s), pa se vraća na slobodno sidro — nikad na ono s kog je uzeta, osim kad su sva ostala zauzeta. `'k'` poruka nosi sidro, ne identitet kapi, jer se kapi pomeraju; scena sama animira povratak (`showPickup`/`hidePickup` u `scene.ts`).
- **Struja** je deo istog determinističkog sveta: `channelCurrent`/`currentAt` daju tok nizvodno (najjači u sredini) plus virove i brzake, a `slowFactorAt` usporava preko lokvana. Sve su čiste funkcije u `world.ts`; `game.ts` sabira struju sa plivanjem, pa riba bez inputa polako plovi nizvodno. Kretanje ide kroz `advancePosition` (pod-koraci da se kamen ne preskoči), a `dragBlockedSwim` gasi brzinu samo na osi u koju riba vesla — struja koja gura ribu u obalu je ne prikiva.
- **Combo** (`src/game/combo.ts`) drži lanac kapi: prozor `RULES.comboWindowMs`, množitelj svake `comboStep` kapi do `comboMax`, i reset kad lanac istekne. Skor ide kroz `comboValue`, a HUD čip čita isto stanje.
- **Mreža** je live soba: `joinLive`/`onPresence` za prisustvo, a `broadcast` nosi `{t: 's', r, x, z, h, s, c, a}` (stanje ribice, 12 puta u sekundi; `c` boja i `a` aksesoar), `{t: 'k', r, a}` (uzeta kap), `{t: 'e', r, i}` (emocija), `{t: 'm', r, m}` (poruka), `{t: 'd', r, h}` (trzaj), `{t: 'a', r, s}` (uzet nalaz) i `{t: 'r', r, a, n, i}` (vraćen aksesoar: koji, na koje sidro i pod kojim imenom). Svaki klijent je autoritet za svoju ribu; ostali je interpoliraju 120 ms unazad i ćute o njoj posle 3 s. Emocija, poruka, trzaj, nalaz i vraćanje su po jedna poruka po akciji, sa klijentskim cooldownom (`EMOTE.cooldownMs`, `MESSAGE.cooldownMs`, `DASH.cooldownMs`, `RETURN.cooldownMs`), pa ne diraju bucket od 25/s. Trzaj ima cooldown 1,2 s (`DASH.cooldownMs`) i ponavlja se dok je `Space` ili dugme držano; kapija je u `tryDash`, pa držanje ne šalje više od jedne `'d'` poruke po cooldownu.
- **Stanje** je sve u `PotokGame` (`src/game/game.ts`): skor raste iz sakupljenih kapi (sa combom), a HUD, cooldown trzaja i rang lista se računaju iz svojih i tuđih state poruka (`buildLeaderView`).
- **Emocije** (`src/game/emotes.ts`, `fish.ts`): ista lista glifova gradi dugmad u HUD-u i mehurić iznad ribe; teksture se crtaju jednom i dele između svih ribica.
- **Poruke** (`src/game/messages.ts`, `fish.ts`, `main.ts`): `normalizeMessage` skida kontrolne znake, sabija razmake i seče na `MESSAGE.maxLength` (128, po kodnim tačkama), a `canSendMessage` drži cooldown od 1,5 s. Isti tekst ide u polje u HUD-u, u `{t: 'm', r, m}` i u balon iznad ribe, koji se crta u teksturu po poruci i stoji 5 s (`MESSAGE.showMs`); balon i emocija dele isto mesto, pa se međusobno sakriju. Poruka se nigde ne čuva. `isTypingTarget` u `input.ts` i ista provera u `main.ts` čuvaju da kucanje ne pokrene ribu, trzaj ni prečice `1`–`6`; `T` otvara polje, `Enter` šalje, `Esc` odustaje i vraća tastaturu areni.
- **Izgled** (`src/game/looks.ts`, `accessories.ts`): paleta boja i garderoba od šest aksesoara; `fish.ts` menja samo materijale i okači 3D aksesoar, a state poruka nosi `c`/`a` da ga svi vide. Aksesoar se bira na start ekranu i u areni: `#btn-look` ili `C` otvara `#look-bar`, a `renderAccessoryChips` gradi čipove za oba mesta iz istog stanja, pa se palete ne mogu razići. Zapis `{v:1, kind:"look", playerId, color, owned, found, spent, worn, at}` se čita kao najnoviji po `at` i upisuje uz debounce; `localStorage` je samo brža kopija. `found` i `spent` su brojači po vrsti aksesoara i oba samo rastu — broj koji ribica ima je `found - spent`, pa dekrement (vraćanje) preživi spajanje sa starijim zapisom, a `owned` je izvedena lista za starije čitaoce. Zapis bez `found`/`spent` (stariji) čita se kao po jedan komad svake vrste iz `owned`, a `mergeWardrobe` uzima veći broj po vrsti.
- **Nalazi** (`src/game/finds.ts`): dvominutni bucketi iz seed-a grupe odlučuju da li, kada, koji aksesoar i na kom sidru se pojavi — u 90 % bucketa, na 60 s. Pošto nalaz može da iskoči bilo gde u areni, HUD čip ga imenuje i pokazuje strelicu i razdaljinu do njega (`find` u `HudState`, a smer računa `src/game/compass.ts` iz fiksne ortografske kamere). Skuplja se kao kap i puni garderobu (`'a'` poruka samo sakrije isti nalaz drugima); sam nalaz ne nosi poene. Scena drži dva slota nalaza (`schedule` i `returned`, `scene.ts`), a HUD pokazuje bliži od dva aktivna.
- **Pecaroši i mamci** (`src/game/baits.ts`, `world.ts`, `scene.ts`): šest pecaroša stoji na obalama iz seed-a, a svaki u prozoru od 11 s baca mamac sa šansom 0,6; plutača leti 0,9 s i pluta 6 s (`BAIT` u `config.ts`). Zabačaj ide 4–18 jedinica od pecaroša, pa mamac može da padne i dublje ka sredini, ne samo uz obalu. Raspored se računa iz seed-a i zidnog sata, pa svi vide iste letove bez ijedne poruke. Ko uđe u domet plutače biva upecan: `RULES.baitPenalty` (−3, skor ne ide ispod nule), reset comba, 1,4 s bez veslanja dok najlon vuče ribu ka obali i 2 s imuniteta; plovak prati ribu dok je na udici, pa se izvuče do štapa. Jedan mamac upeca ribu najviše jednom. `fish.ts` crta crveni puls, a `audio.ts` ima zvuke `bait` i `hook`.
- **Vraćanje aksesoara** (`game.ts`, `looks.ts`): `F` ili dugme `#btn-drop` vraća jedan komad nosivog aksesoara u potok. `spendAccessory` skida komad (dok ih je više, ribica nosi istu vrstu; kad padne na 0, vrsta izlazi iz garderobe i ribica je bez aksesoara), `game.returnAccessory` dodaje `RULES.returnScore` (15, ravno i bez comba) i preko `onScore` ulazi u hall of fame tok, a vraćeni nalaz pada na sidro najbliže ribici (`nearestAnchor` u `world.ts`), traje `FINDS.lifetimeMs` i ide celoj sobi kao `{t: 'r', r, a, n, i}`. Ko ga je vratio ne može da ga uzme (inače bi +15 bio loop), a ostali mogu.
- **Zvuk** (`src/game/audio.ts`): Web Audio oscilatori i šum, bez asseta. `AudioContext` se otvara samo iz gesta (`unlock()` u `main.ts`), mute se pamti kroz `safeLocalStorage`, a `game.ts` samo javlja `onSound` događaje.
- **Hall of fame** je group data value `{v: 1, kind: "hiscore", runId, playerId, username, score, at}`. Najbolji rezultat po `playerId` računa se numerički na klijentu (`dedupeHall`) jer server `data` polje sortira kao tekst; upis ide jednom po `runId`, i to kad skor pretekne ono što je već upisano.
- **Pending** zapis u `localStorage` čuva rezultat ako upis ne stigne do izlaska; u sandbox-u bez `allow-same-origin` tog pojasa nema, pa `persistRun` upisuje i dok je stranica samo skrivena.
