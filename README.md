# Potok — živi tok

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/potok-logo-horizontal.svg">
    <img src="brand/potok-logo-horizontal-on-light.svg" alt="Potok — živi tok" width="560">
  </picture>
</p>

Live-room multiplayer arena za Potok. Članovi grupe dele isti tok, plivaju low-poly ribicom, sakupljaju kapi i takmiče se na živoj rang listi. Grafika koristi Three.js `OrthographicCamera` sa fiksiranim izometrijskim uglom.

Logo i pravila korišćenja su u [brand/README.md](brand/README.md); pregled svih verzija je u [brand/preview.html](brand/preview.html).


## Pokretanje

```sh
npm install
npm run dev        # Vite + dev mock Potok API-ja
npm test           # Vitest: čiste funkcije, bez browsera
npm run test:e2e   # Playwright: arena u pravom browseru, dev server na :4173
npm run check:e2e  # tsc za e2e fajlove
npm run build      # tsc + Vite → dist/potok-build.html
```

Playwright lokalno vozi instalirani Chrome (`channel`), pa ne skida svoj browser; na CI-ju bi trebalo `npx playwright install chromium`. E2E proverava DOM posledice igre (ulazak, canvas postoji, HUD, izbor boje i čuvanje, brojanje aksesoara i vraćanje uz cooldown, dve kartice u istoj sobi, ponavljanje trzaja dok je Space ili dugme držano, polje za poruku, mobilni raspored), dok vremenski zavisne stvari (nalazi, mamci, interpolacija) ostaju u Vitest-u.

Za dve osobe u dev-u otvori dve kartice:

```text
http://localhost:5173/                    # podrazumevani viewer (editor)
http://localhost:5173/?viewer=member      # drugi član
http://localhost:5173/?viewer=guest       # gost, prijava
http://localhost:5173/?viewer=outsider    # prijavljen, ali nije član
```

Dev mock čuva vrednosti i uživo sobu u `localStorage`/`BroadcastChannel`-u, pa se hall of fame i prisustvo ponašaju kao u Potoku.

## Objavljivanje u Potoku

1. Pokreni `npm run build`.
2. U Potoku otvori grupu → **Uredi grupu** → kartica **Opis** → uključi **Opis je aplikacija (API)**.
3. Klikni **Otpremi ZIP** i izaberi `dist/potok-build.html` (ili ZIP u kome je samo on).
4. Klikni **Sačuvaj izmene**.

Build je jedan samostalan HTML fajl. Three.js, CSS i aplikacioni kod su ugnježdeni; nema spoljnih slika, fontova ni skripti.

## Kontrole

- Desktop: `WASD` ili strelice.
- `Space` ili `Shift` je trzaj (dash); držanje ponavlja trzaj čim cooldown istekne. Na telefonu je to dugme sa munjom, koje radi isto dok je prst dole.
- `F` ili dugme ispod munje vraća jedan aksesoar iz garderobe u potok (15 poena). Badge na dugmetu pokazuje koliko komada te vrste još imaš, a prsten cooldown od 1 s.
- Aksesoar se menja i u toku igre: dugme sa vešalicom u gornjoj traci ili `C` otvara paletu čipova, izbor važi odmah, a `Esc` je zatvara bez izlaska iz arene.
- Emocije: `1`–`6` ili dugme sa licem u gornjoj traci.
- Poruka: dugme sa oblačićem u gornjoj traci ili `T`; `Enter` šalje, `Esc` odustaje. Do 128 karaktera, balon stoji iznad ribice 5 s.
- Telefon/tablet: povuci virtuelni joystick.
- `Izađi` upisuje rezultat i vraća na start ekran.
- Na start ekranu birate boju ribice i koji aksesoar nosite.
- Zvuk se uključuje i isključuje dugmetom u gornjoj traci; izbor se pamti kada `localStorage` postoji.
- Fullscreen dugme se prikazuje samo kada ga iframe dozvoljava.

## Pravila

- Soba je grupa. Svi članovi koji otvore aplikaciju u istoj grupi su u istom toku.
- Obična kap vredi 1, zlatna 5. Kad se uzme, kap nestaje i vraća se posle 6 s (zlatna posle 12 s) na drugo slobodno mesto u toku, da se nijedno mesto ne kampuje.
- Kapi uzete u nizu (do 2,6 s između njih) grade combo: svake tri kapi množitelj raste za jedan, do ×5; pauza ga vraća na ×1. Isto važi i za zlatne kapi.
- Tok teče nizvodno i najjači je u sredini kanala. Tri vira vrte ribu u krug, dva brzaka je nose nizvodno, a lokvani uz obalu usporavaju.
- Šest pecaroša stoji na obalama i u svakom prozoru od 11 s neko od njih baca mamac. Plutača leti 0,9 s i stoji na vodi 6 s; pecaroš zabacuje 4–18 jedinica od sebe, pa mamac može da padne i dublje ka sredini, ne samo uz obalu. Ko je dotakne, gubi 3 poena (nikad ispod nule), combo se resetuje, a najlon ga 1,4 s vuče ka obali — plovak prati ribu — i onda se izvuče do štapa. Posle toga riba ima 2 s da se skloni; jedan mamac vata ribu samo jednom, a raspored je isti za sve u grupi.
- Kamenje je čvrsto; ribice se međusobno ne sudaraju.
- Obala i kamenje zaustavljaju ribu, ali se uz njih klizi — brzina se gubi samo na osi u koju riba vesla, pa je struja ne može prikovati uz obalu.
- Trzaj traje 170 ms, ima cooldown 1,2 s i sabira se sa strujom, pa nizvodno nosi dalje nego uzvodno. Držanje `Space`-a ili dugmeta ponavlja trzaj na svakih 1,2 s.
- Jedna emocija po cooldownu od 1,2 s; mehurić stoji iznad ribe 2,4 s.
- Jedna poruka po cooldownu od 1,5 s; tekst do 128 karaktera stoji u balonu iznad ribe 5 s i nigde se ne čuva.
- S vremena na vreme se u potoku pojavi aksesoar i stoji 60 s. Ko ga uzme, dobija ga u svoju garderobu i odmah ga nosi; sam nalaz ne donosi poene. Raspored nalaza je isti za sve u grupi.
- Garderoba broji komade po vrsti: drugi cilindar je drugi komad, a ne ista stvar. Na start ekranu čip nosi `×N` kad imaš više od jednog, a `N kom · M/6 vrsta` sabira komade i vrste.
- Vrsta koju još nemaš je u paleti zaključana, i na startu i u areni; menjanje aksesoara je besplatno i trenutno, a izbor se pamti za profil.
- Vraćanje aksesoara u potok (`F`) daje 15 poena, ravno i bez comba, i troši jedan komad nosive vrste. Dok komada ima još, ribica nosi istu vrstu; kad potrošiš poslednji, vrsta izlazi iz garderobe i ribica ostaje bez aksesoara, dok vraćeni komad čeka u potoku kao nalaz za sve (60 s). Onaj ko ga je vratio ne može da ga uzme, a ostali mogu.
- Skor traje dok si u areni. Izlazak upisuje najbolji rezultat te sesije u hall of fame.
- Hall of fame čuva najbolji rezultat po igraču, prikazuje top 5 na startu i deduplikuje više sesija istog profila.

## Kako radi

- **Potok API:** `joinLive`, `leaveLive`, `onPresence`, `onBroadcast`, `broadcast`, `listValues`, `insertValue`, `onNewValue`.
- **Mreža:** klijent je autoritet za svoju ribu. State poruke idu 12 puta u sekundi, a remote ribice se interpoliraju sa ~120 ms kašnjenja. State nosi i izgled ribe (`c` boja, `a` aksesoar), pa svi vide tuđi izbor bez dodatnih poruka. Uz njih idu `{t: 'k', r, a}` za uzetu kap, `{t: 'e', r, i}` za emociju, `{t: 'm', r, m}` za poruku, `{t: 'd', r, h}` za trzaj, `{t: 'a', r, s}` za uzet aksesoar i `{t: 'r', r, a, n, i}` za vraćen aksesoar (koji, na koje sidro i pod kojim imenom) — po jedna poruka po akciji, sa klijentskim cooldownom. Potok dozvoljava 60 poruka/s; klijent ima konzervativan bucket od 25/s.
- **Svet:** deterministički se generiše iz `group.id`, pa svi vide isto kamenje, kapi, virove, brzake i obale bez servera. Kapi stoje na tim istim sidrima, a posle uzimanja se vraćaju na slobodno sidro (`src/game/pickups.ts`). Struja i usporavanje na lokvanima su čiste funkcije istog sveta (`currentAt`, `slowFactorAt` u `src/game/world.ts`).
- **Nalazi:** `src/game/finds.ts` deli vreme na dvominutne buckete i iz seed-a grupe računa da li u bucketu ima aksesoara, kog i na kom sidru; nalaz se pojavi u 90 % bucketa i stoji 60 s. Zato svi u grupi vide isti nalaz u isto vreme, bez servera, a satni pomak od par sekundi samo pomera trenutak pojave. Pošto sidro može biti bilo gde u areni, HUD čip (`find` u `HudState`) nosi ime aksesoara, strelicu i razdaljinu do njega, a smer računa `src/game/compass.ts` iz fiksne ortografske kamere. Vraćeni nalaz ide u drugi slot iste scene (`showFind('schedule' | 'returned', ...)`) i traje koliko i raspoređeni, a HUD pokazuje bliži od dva.
- **Izgled:** `src/game/looks.ts` drži paletu, garderobu i zapis `{v:1, kind:"look", playerId, color, owned, found, spent, worn, at}`. `found` i `spent` su brojači komada po vrsti i oba samo rastu, pa je broj u garderobi `found - spent` i vraćanje preživi spajanje sa starijim zapisom; `owned` je izvedena lista vrsta sa bar jednim komadom. Stariji zapis bez brojača čita se kao po jedan komad svake vrste, a `mergeWardrobe` uzima veći broj po vrsti. Zapis se čita kao najnoviji za tog igrača (`orderBy: 'at'`, `limit: 1`), a upisuje se kad se izgled promeni (debounce 1,5 s) i pri izlasku; `localStorage` je brža kopija istog zapisa.
- **Combo:** lanac kapi drži `src/game/combo.ts` (prozor, množitelj, reset), pa se skor i HUD računaju iz istog pravila koje test pokriva.
- **Pecaroši i mamci:** `src/game/baits.ts` računa iz seed-a i zidnog sata koji pecaroš baca u kom prozoru od 11 s, gde plutača pada (4–18 jedinica od pecaroša, van kamenja) i koliko leti; isti raspored hrani i scenu i proveru pogotka. `game.ts` ga čita svakog frejma, crta prskanje na sletanju, a upecavanje skida 3 poena, resetuje combo i vuče ribu ka obali (`fish.ts` je pritom crvena); plovak prati ribu dok je na udici, a posle se izvuče do štapa. Scena iz layouta gradi štap, najlon i plovak.
- **Poruke:** `src/game/messages.ts` čisti tekst (kontrolni znaci, razmaci, 128 karaktera po kodnim tačkama) i drži cooldown; polje u HUD-u, protokol i balon iznad ribe koriste istu funkciju. Balon se crta u teksturu po poruci (`fish.ts`) i stoji 5 s, a `isTypingTarget` u `src/game/input.ts` gasi tastaturu arene dok je polje u fokusu.
- **Zvuk:** `src/game/audio.ts` pravi sve tonove Web Audio oscilatorima i šumom; nema audio asseta, a `AudioContext` se otvara tek iz gesta.
- **Hall of fame:** group data values (`v: 1`, `kind: "hiscore"`). Server `data` polje sortira kao tekst, pa se najbolji rezultat po igraču računa numerički na klijentu, iz do 3 strane po 200 vrednosti (`dedupeHall`). Upis ide jednom po sesiji i po boljem skoru — na skrivanje stranice i na izlazak; tokom igre se najviše jednom u sekundi čuva pending zapis u `localStorage`, a sledeće otvaranje ga flush-uje ako upis nije stigao.
- **Grafika:** proceduralna voda, obale, drveće, ribice, kapi, virteća voda, prskanje trzaja i aksesoari od primitiva; bez eksternih asseta. WebGL2 je potreban.

## Struktura

| Putanja | Šta je |
|---|---|
| `index.html` | HTML školjka, start ekran, HUD, paleta emocija, polje za poruku, joystick i dugmad za trzaj i vraćanje |
| `src/main.ts` | Potok bootstrap, join/leave, UI, zvuk i hall of fame tok |
| `src/game/` | Scena, ribice, svet, pecaroši i mamci, kapi, struja, combo, emocije, poruke, zvuk, izgled i brojanje aksesoara, aksesoari i nalazi, pokazivač do nalaza, input, protokol, rang lista i hall of fame logika |
| `e2e/` | Playwright testovi: smoke, izgled, soba, poruke, trzaj na držanje, vraćanje aksesoara i mobilni raspored |
| `playwright.config.ts` | E2E konfiguracija (dev server na :4173, sistemski Chrome lokalno) |
| `src/potok.ts` | Tipovi Potok API-ja (iz šablona, ne menjati) |
| `src/potok-dev.ts` | Dev mock Potok API-ja |
| `vite.config.ts` | Single-file `potok-build.html` wrapper |

## Ograničenja

- Nema sopstvenog servera, naloga ni anti-cheat zaštite; skor je klijentski i namenjen društvenoj igri u grupi. Poruka nije chat: klijent je pošalje kao broadcast, svi je vide 5 s iznad ribe i nigde se ne čuva, pa nema istorije, pretrage ni moderacije.
- Kap je lokalna za svakog klijenta: dve ribice mogu uzeti istu kap, a kap koja se vrati izabere slobodno sidro nezavisno na svakom klijentu, pa ista kap vremenom može stajati na različitim mestima kod dve ribice. Skorovi se zato mogu razlikovati od onoga što drugi vide.
- Trzaj druge ribice stiže kao jedna poruka sa smerom, pa se prskanje crta na zadnjoj poznatoj poziciji te ribe, a ne tačno tamo gde je u tom trenutku.
- Nalazi se računaju iz sata uređaja: satni pomak između igrača pomera trenutak pojave za par sekundi, a dve ribe mogu uzeti isti nalaz (kao i kap) — svako dobija svoj, bez poena. Isti raspored hrani i HUD pokazivač, pa pogrešan sat pomera i njega; strelica nikad ne pokaže nalaz kog nema. Vraćeni nalaz se isto računa iz lokalnog sata, pa njegov ring može da se razlikuje za par sekundi od onoga što drugi vide.
- Pecaroši se, kao i nalazi, računaju iz sata uređaja: satni pomak pomera trenutak bacanja za par sekundi. Upecavanje je lokalno kao i uzimanje kapi — svi vide istu plutaču, ali tuđu kaznu ne vide.
- Garderoba je klijentska kao i skor: vraćanje daje 15 poena bez potvrde servera, a ko je vratio nalaz ne može da ga uzme u istoj sesiji — u drugoj sesiji (drugi tab, posle izlaska) ništa ne pamti ko je šta vratio.
- Zapis izgleda je group data value i vidljiv je članovima grupe; pošto se vrednosti samo dodaju, svaka promena ostavlja zapis, pa se upisuje uz debounce i samo kad se izgled stvarno promeni.
- Zvuk traži gest: bez klika ili pritiska na tastaturu `AudioContext` ostaje zatvoren i igra je tiha. Mute se pamti samo kada `localStorage` postoji.
- Jedna aktivna ribica po profilu; ako isti profil ima više tabova, poslednji state pobeđuje.
- Fullscreen može biti odbijen u iframe-u, posebno na telefonu; igra radi i bez njega.
- Pending zapis traži `localStorage`; u sandbox-u bez `allow-same-origin` ga nema, pa rezultat tog pojasa nema i sve zavisi od upisa dok je stranica još živa.
- Hall of fame se osvežava pri sledećem otvaranju ako je upis bio odložen zbog veze ili zatvaranja taba.
