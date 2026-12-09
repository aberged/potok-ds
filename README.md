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
npm run dev      # Vite + dev mock Potok API-ja
npm test         # Vitest
npm run build    # tsc + Vite → dist/potok-build.html
```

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
- Telefon/tablet: povuci virtuelni joystick.
- `Izađi` upisuje rezultat i vraća na start ekran.
- Fullscreen dugme se prikazuje samo kada ga iframe dozvoljava.

## Pravila

- Soba je grupa. Svi članovi koji otvore aplikaciju u istoj grupi su u istom toku.
- Obična kap vredi 1, zlatna 5. Kad se uzme, kap nestaje i vraća se posle 6 s (zlatna posle 12 s) na drugo slobodno mesto u toku, da se nijedno mesto ne kampuje.
- Kamenje je čvrsto; ribice se međusobno ne sudaraju.
- Skor traje dok si u areni. Izlazak upisuje najbolji rezultat te sesije u hall of fame.
- Hall of fame čuva najbolji rezultat po igraču, prikazuje top 5 na startu i deduplikuje više sesija istog profila.

## Kako radi

- **Potok API:** `joinLive`, `leaveLive`, `onPresence`, `onBroadcast`, `broadcast`, `listValues`, `insertValue`, `onNewValue`.
- **Mreža:** klijent je autoritet za svoju ribu. State poruke idu 12 puta u sekundi, a remote ribice se interpoliraju sa ~120 ms kašnjenja. Potok dozvoljava 60 poruka/s; klijent ima konzervativan bucket od 25/s, jer uz state ide i po jedna poruka za svaku uzetu kap.
- **Svet:** deterministički se generiše iz `group.id`, pa svi vide isto kamenje, kapi i obale bez servera. Kapi stoje na tim istim sidrima, a posle uzimanja se vraćaju na slobodno sidro (`src/game/pickups.ts`).
- **Hall of fame:** group data values (`v: 1`, `kind: "hiscore"`). Server `data` polje sortira kao tekst, pa se najbolji rezultat po igraču računa numerički na klijentu, iz do 3 strane po 200 vrednosti (`dedupeHall`). Upis ide jednom po sesiji i po boljem skoru — na skrivanje stranice i na izlazak; tokom igre se najviše jednom u sekundi čuva pending zapis u `localStorage`, a sledeće otvaranje ga flush-uje ako upis nije stigao.
- **Grafika:** proceduralna voda, obale, drveće, ribice i kapi; bez eksternih asseta. WebGL2 je potreban.

## Struktura

| Putanja | Šta je |
|---|---|
| `index.html` | HTML školjka, start ekran, HUD i joystick |
| `src/main.ts` | Potok bootstrap, join/leave, UI i hall of fame tok |
| `src/game/` | Scena, ribice, svet, kapi, input, protokol, rang lista i hall of fame logika |
| `src/potok.ts` | Tipovi Potok API-ja (iz šablona, ne menjati) |
| `src/potok-dev.ts` | Dev mock Potok API-ja |
| `vite.config.ts` | Single-file `potok-build.html` wrapper |

## Ograničenja

- Nema sopstvenog servera, naloga, chat-a ni anti-cheat zaštite; skor je klijentski i namenjen društvenoj igri u grupi.
- Kap je lokalna za svakog klijenta: dve ribice mogu uzeti istu kap, a kap koja se vrati izabere slobodno sidro nezavisno na svakom klijentu, pa ista kap vremenom može stajati na različitim mestima kod dve ribice. Skorovi se zato mogu razlikovati od onoga što drugi vide.
- Jedna aktivna ribica po profilu; ako isti profil ima više tabova, poslednji state pobeđuje.
- Fullscreen može biti odbijen u iframe-u, posebno na telefonu; igra radi i bez njega.
- Pending zapis traži `localStorage`; u sandbox-u bez `allow-same-origin` ga nema, pa rezultat tog pojasa nema i sve zavisi od upisa dok je stranica još živa.
- Hall of fame se osvežava pri sledećem otvaranju ako je upis bio odložen zbog veze ili zatvaranja taba.
