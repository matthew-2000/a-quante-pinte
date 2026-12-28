# A quante pinte? — note di progetto

**Perché.** Un progetto da portfolio che faccia sorridere e mostri ragionamento spaziale. Funziona anche con dati incompleti, perché dichiara quanto sono incompleti.

## Regole sui dati

- "Confermato" solo se il tag `brewery` cita Guinness. Gli Irish pub senza tag sono "probabili".
- Il deserto mostra sempre entrambi i risultati, perché cambiano molto.
- Stime, servizi non raggiungibili e data dei dati sono sempre visibili.
- Di notte, un calo oltre il 30% dei locali è sospetto: restano online i dati di prima (`whyImplausible` in `src/osm.js`). Dopo una settimana il nuovo livello viene accettato.

## Com'è diviso il codice

| File | Cosa fa |
| --- | --- |
| `geo.ts` | Calcoli puri: distanze, deserto, tacche del percorso |
| `osm.js` | Query Overpass e regole sui dati, condivise con lo script notturno |
| `services.ts` | Locali, percorsi Valhalla, comuni, indirizzi Nominatim |
| `state.ts` | Lo stato dell'interfaccia; `changed()` ridisegna il pannello |
| `map.ts`, `style.ts`, `heat.ts` | Mappa MapLibre, stile "stout", superficie delle distanze |
| `near.ts`, `desert.ts` | Le due viste |
| `panel.ts`, `search.ts`, `share.ts` | Pannello, ricerca, condivisione |
| `how.ts` | La dimostrazione della pagina "Come funziona" |
| `main.ts` | Avvio, link diretti, eventi |

## Scelte

- **Niente server.** I dati sono un file rigenerato ogni notte. Gli orari di apertura si calcolano lì, così il browser non scarica la libreria che li interpreta.
- **Comuni in locale, indirizzi in rete.** Nominatim non ammette il completamento automatico: si interroga solo all'invio.
- **Coordinate arrotondate** a circa 10 metri prima di mandarle al servizio di percorsi.

## Fuori dal progetto

Recensioni, prezzi, account, logo o arpa della Guinness.
