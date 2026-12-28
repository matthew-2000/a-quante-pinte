# A quante pinte? — note di progetto

**Perché.** Un progetto da portfolio che faccia sorridere e mostri ragionamento spaziale. Funziona anche con dati incompleti, perché dichiara quanto sono incompleti.

## Regole sui dati

- "Confermato" se il tag `brewery` cita Guinness o se ci sono almeno due segnalazioni. Gli Irish pub senza tag e i locali con una sola segnalazione sono "probabili".
- Le due fonti, OpenStreetMap e segnalazioni, restano sempre distinte. Regole in [segnalazioni.md](segnalazioni.md).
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
| `reports.ts` | Segnalazioni: unione con i locali OSM, filtri, doppioni. Solo calcoli |
| `supabase.ts`, `turnstile.ts` | Lettura e invio delle segnalazioni, controllo antibot |
| `live.ts` | Carica i dati, li aggiorna e ricalcola ciò che ne dipende |
| `form.ts`, `card.ts` | Il modulo per segnalare, la scheda di un locale |
| `map.ts`, `style.ts`, `heat.ts` | Mappa MapLibre, stile "stout", superficie delle distanze |
| `near.ts`, `desert.ts` | Le due viste |
| `panel.ts`, `search.ts`, `share.ts` | Pannello, ricerca, condivisione |
| `how.ts` | La dimostrazione della pagina "Come funziona" |
| `main.ts` | Avvio, link diretti, eventi |

## Scelte

- **Un server solo per le segnalazioni.** La mappa si apre con file statici rigenerati ogni notte; Supabase aggiunge le novità e, se non risponde, non blocca nulla. Gli orari di apertura si calcolano lì, così il browser non scarica la libreria che li interpreta.
- **Comuni in locale, indirizzi in rete.** Nominatim non ammette il completamento automatico: si interroga solo all'invio.
- **Coordinate arrotondate** a circa 10 metri prima di mandarle al servizio di percorsi.

## Fuori dal progetto

Recensioni, foto, prezzi, classifiche, account, scritture automatiche su OpenStreetMap, logo o arpa della Guinness.
