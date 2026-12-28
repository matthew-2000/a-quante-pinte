# A quante pinte?

Quanto è lontana la prossima Guinness, misurato in pinte. Una spillatura fatta bene dura 119,5 secondi: a 5 km/h sono circa 166 metri.

- **La più vicina**: distanza a piedi in pinte, con isocrone a 1, 3 e 5 pinte.
- **Il deserto**: il punto d'Italia più lontano da una Guinness, isole minori escluse.
- **Dati onesti**: i locali confermati sono distinti da quelli solo probabili, e OpenStreetMap dalle segnalazioni.
- **Segnalazioni**: chiunque può aggiungere una Guinness alla spina, in lattina o in bottiglia, senza account.
- **Ricerca** per comune o indirizzo, percorso con una tacca per pinta, link condivisibile.
- **Come funziona**: l'algoritmo del deserto passo per passo, sui dati del giorno.

Un link con `#lat,lng` riapre un punto; `#deserto` e `#deserto-tutti` aprono il deserto; `?lang=en` forza l'inglese.

## Avvio

```sh
npm install
npm run data   # facoltativo: scarica i locali da OpenStreetMap
npm run dev
```

Senza `npm run data` il sito interroga Overpass dal browser e tiene i dati in cache per un giorno.

## Test

```sh
npm test           # calcoli, regole sui dati e regole del database
npm run test:e2e   # il sito in Chrome, con servizi simulati
```

I test del database eseguono le migrazioni vere su un Postgres in memoria (PGlite con PostGIS): non serve Docker. I test nel browser usano una build a parte con indirizzi finti, quindi non scrivono mai nel database vero. Girano a ogni push e bloccano la pubblicazione se falliscono.

## Pubblicazione

In GitHub: Settings, Pages, Source: **GitHub Actions**. Il workflow pubblica a ogni push su `main` e aggiorna i dati ogni notte. GitHub sospende i workflow programmati nelle repo pubbliche dopo 60 giorni senza attività: si riattivano dalla scheda Actions.

## Segnalazioni

Stanno in un progetto Supabase gratuito, a Francoforte. Regole e motivi: [docs/segnalazioni.md](docs/segnalazioni.md). Schema: `supabase/migrations`.

Per attivarle servono tre passaggi, una volta sola:

1. **Cloudflare**: crea un widget [Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) di tipo Managed, con hostname `matthew-2000.github.io`.
2. **Supabase**, Authentication: in Attack Protection attiva il CAPTCHA, scegli Turnstile e incolla lì la chiave segreta. Solo dopo, in Sign In / Providers, attiva gli accessi anonimi e disattiva l'email.
3. **GitHub**, Settings, Secrets and variables, Actions, Variables: crea `TURNSTILE_SITE_KEY` con la chiave pubblica e rilancia il workflow. Finché manca, i pulsanti restano nascosti.

Nel codice c'è solo la chiave pubblica di Supabase (`.env`). `service_role` e la chiave segreta di Turnstile non servono mai qui.

**Pausa per inattività.** Supabase sospende i progetti gratuiti con poca attività in 7 giorni. Dice che di solito bastano alcune richieste al giorno, senza garantirlo. La action ne fa una ogni notte, a cui si sommano quelle dei visitatori: probabilmente basta, ma non è certo. Supabase avvisa per email circa una settimana prima. Se il progetto va in pausa, la mappa usa la copia notturna e si riattiva dalla dashboard.

## Come funziona il deserto

È un problema di cerchio vuoto massimo, vincolato ai confini. La distanza dal locale più vicino è 1-lipschitziana, quindi in una cella non può superare `d(centro) + semidiagonale`. Un branch and bound scarta le celle che non possono vincere (`src/geo.ts`). Un test confronta il risultato con una griglia fitta.

## Fonti

Dati © OpenStreetMap contributors (ODbL), con le segnalazioni dei visitatori sotto la stessa licenza. Tile [OpenFreeMap](https://openfreemap.org), schema © OpenMapTiles. Percorsi [Valhalla](https://valhalla1.openstreetmap.de) di FOSSGIS. Confini da [openpolis/geojson-italy](https://github.com/openpolis/geojson-italy), semplificati. Coordinate dei comuni da [opendatasicilia/comuni-italiani](https://github.com/opendatasicilia/comuni-italiani), con 11 valori corretti. Indirizzi: Nominatim. Locali vicini a una segnalazione: Overpass, con [Photon](https://photon.komoot.io) di riserva. Orari interpretati con [opening_hours.js](https://github.com/opening-hours/opening_hours.js).

## Licenza

Il codice è sotto licenza [MIT](LICENSE). I dati no: quelli di OpenStreetMap e le segnalazioni, compresi `data/pubs.json` e `data/reports.json`, sono sotto [ODbL](https://opendatacommons.org/licenses/odbl/), mentre confini e coordinate dei comuni restano soggetti alle condizioni delle rispettive fonti.

Le scelte di progetto sono in [docs/design.md](docs/design.md). Progetto personale, non collegato a Guinness o Diageo.
