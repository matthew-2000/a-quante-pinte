# A quante pinte?

Quanto è lontana la prossima Guinness, misurato in pinte. Una spillatura fatta bene dura 119,5 secondi: a 5 km/h sono circa 166 metri.

- **La più vicina**: distanza a piedi in pinte, con isocrone a 1, 3 e 5 pinte.
- **Il deserto**: il punto d'Italia più lontano da una spina, isole minori escluse.
- **Dati onesti**: i locali confermati su OpenStreetMap sono distinti da quelli solo probabili.

- **Ricerca** per comune o indirizzo, percorso con una tacca per pinta, link condivisibile.
- **Come funziona**: l'algoritmo del deserto passo per passo, sui dati del giorno.

Un link con `#lat,lng` riapre un punto; `#deserto` e `#deserto-tutti` aprono il deserto; `?lang=en` forza l'inglese.

## Avvio

```sh
npm install
npm run data   # facoltativo: scarica i locali da OpenStreetMap
npm run dev
```

## Test

```sh
npm test           # calcoli e regole sui dati
npm run build && npm run test:e2e   # il sito in Chrome, con servizi simulati
```

I test nel browser girano a ogni push e bloccano la pubblicazione se falliscono.

Senza `npm run data` il sito interroga Overpass dal browser e tiene i dati in cache per un giorno.

## Pubblicazione

In GitHub: Settings, Pages, Source: **GitHub Actions**. Il workflow pubblica a ogni push su `main` e aggiorna i dati ogni notte. GitHub sospende i workflow programmati nelle repo pubbliche dopo 60 giorni senza attività: si riattivano dalla scheda Actions.

## Come funziona il deserto

È un problema di cerchio vuoto massimo, vincolato ai confini. La distanza dal locale più vicino è 1-lipschitziana, quindi in una cella non può superare `d(centro) + semidiagonale`. Un branch and bound scarta le celle che non possono vincere (`src/geo.ts`). Un test confronta il risultato con una griglia fitta.

## Fonti

Dati © OpenStreetMap contributors (ODbL). Tile [OpenFreeMap](https://openfreemap.org), schema © OpenMapTiles. Percorsi [Valhalla](https://valhalla1.openstreetmap.de) di FOSSGIS. Confini da [openpolis/geojson-italy](https://github.com/openpolis/geojson-italy), semplificati. Coordinate dei comuni da [opendatasicilia/comuni-italiani](https://github.com/opendatasicilia/comuni-italiani), con 11 valori corretti. Indirizzi: Nominatim. Orari interpretati con [opening_hours.js](https://github.com/opening-hours/opening_hours.js).

## Licenza

Il codice è sotto licenza [MIT](LICENSE). I dati no: quelli di OpenStreetMap, compreso `data/pubs.json`, sono sotto [ODbL](https://opendatacommons.org/licenses/odbl/), mentre confini e coordinate dei comuni restano soggetti alle condizioni delle rispettive fonti.

Le scelte di progetto sono in [docs/design.md](docs/design.md). Progetto personale, non collegato a Guinness o Diageo.
