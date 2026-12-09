# Potok — logo i brend

Logo sistem za `potok-ds`: live-room igra u kojoj ribice plivaju kroz isti tok, sakupljaju kapi i takmiče se na rang listi.

**Ideja znaka:** ribica (igrač) gleda desno, u smeru toka; zlatna kap iznad nje je poen — obična kap vredi 1, zlatna 5. Tirkizni talasi su Potok, a tamna ploča je „live room“ u kojem se sve dešava.

## Fajlovi

| Fajl | Šta je | Kada se koristi |
|---|---|---|
| `potok-mark.svg` | primarni znak, 512 × 512, sa pozadinom | avatar, ikona, društvene mreže |
| `potok-mark-mono-on-dark.svg` | jednobojni znak, krem | na tamnoj podlozi, jednoobojna štampa |
| `potok-mark-mono-on-light.svg` | jednobojni znak, tamno tirkizni | na svetloj podlozi |
| `potok-mark-symbol.svg` | `<symbol>` za inline upotrebu | aplikacija, HTML |
| `potok-logo-horizontal.svg` | znak + wordmark, 1200 × 360 | README, sajt, prezentacije |
| `potok-logo-horizontal-on-light.svg` | isto, sa tamnim slovima | svetla podloga (README na GitHubu) |
| `potok-logo-horizontal-mono-on-dark.svg` | isto, jednobojno, krem | tamna podloga |
| `potok-logo-horizontal-mono-on-light.svg` | isto, jednobojno, tamno tirkizni | svetla podloga |
| `potok-logo-stacked.svg` | znak iznad wordmarka, 800 × 720 | kvadratni formati, naslovne |
| `potok-wordmark.svg` | samo „POTOK / živi tok“ | kada znak već postoji u kontekstu |
| `potok-app-icon.svg` | ikona aplikacije, 1024 × 1024, bez providnosti | app store, PWA, instalacija |
| `potok-favicon.svg` | pojednostavljeni znak, 64 × 64 | favicon |
| `potok-social-card.svg` | social preview, 1200 × 630 | GitHub/social preview |
| `potok-mark-alt-p.svg` | alternativni znak „P“ sa kapi | eksperiment, ne primarni |
| `preview.html` | pregled svih verzija, paleta i pravila | otvori u pregledaču |

## Paleta

| Uloga | Hex |
|---|---|
| duboka voda (pozadina) | `#042A2C` |
| tamni tirkiz | `#073437` |
| tirkiz | `#0D5051` |
| mint (akcent) | `#8FF6E4` |
| svetli mint | `#7FF6C9` |
| krem (tekst) | `#F7F3E7` |
| zlato (skor) | `#FFD77A` |

## Pravila

- **Zaštitni prostor:** najmanje 1/4 visine znaka sa svih strana. U horizontalnom lockupu to je visina badge-a.
- **Minimalne veličine:** znak 24 px, horizontalni lockup 160 px širine, favicon 16 px.
- **Znak gleda desno.** Ne rotirati, ne preslikavati.
- **Ne menjati boje** van palete; ne dodavati senke, obrise ni gradijente preko znaka.
- **Ne rastezati** — uvek proporcionalno.
- **Ne stavljati znak na šarene ili fotografske podloge** bez tamnog ili svetlog poklopca.
- **Wordmark** je u SVG-u kao tekst (sistemski font: Segoe UI / system-ui). Ako treba wordmark u krivama za štampu, pretvori ga u putanje ili zatraži izvorni `.ai`/`.fig`.

## Kako u aplikaciju

Build `potok-ds` je jedan HTML fajl i ne objavljuje `public/` ni `dist/assets`. Zato se logo u aplikaciju ubacuje **inline SVG-om**, a ne kao spoljni fajl.

1. Jednom ubaci sadržaj `potok-mark-symbol.svg` na vrh `<body>` (definiše `<symbol id="potok-mark">` i gradijente).
2. Gde god treba znak: `<svg viewBox="0 0 512 512" aria-hidden="true"><use href="#potok-mark"/></svg>`.
3. Veličinu zadaj CSS-om (`width`, `height`); znak se skalira bez gubitka.

Ako ne koristiš `<symbol>`, može i ceo `potok-mark.svg` bez `<svg>` omotača — ali tada preimenuj ID-jeve gradijenata (`badge`, `glow`, `fishGrad`, `dropGrad`) da se ne ponavljaju ako se znak pojavljuje više puta.

## Napomena

Ovo je prva verzija. Ako se menja koncept (npr. znak bez ribice, monogram „P“, druga paleta), menjaju se svi fajlovi zajedno — `preview.html` je mesto gde se vidi da li su verzije usklađene.
