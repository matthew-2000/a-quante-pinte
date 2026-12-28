# A quante pinte?

Mappa statica (Vite, TypeScript, MapLibre) su GitHub Pages. Segnalazioni dei visitatori su Supabase. Codice, commenti e commit in italiano; interfaccia in italiano e inglese.

## Comandi

```sh
npm run dev
npm test                # unità e database (PGlite, senza Docker)
npm run test:e2e        # browser, computer e telefono; compila da sé in dist-e2e
npm run build           # include il controllo dei tipi
npm run data            # locali OSM in public/data/pubs.json
npm run data:reports    # segnalazioni aggregate in public/data/reports.json
```

In locale i pulsanti per segnalare compaiono solo con `VITE_TURNSTILE_SITE_KEY` in `.env.local`. Attenzione: `npm run dev` legge il database vero.

## Struttura

- `src/`: un modulo per compito, tabella in `docs/design.md`. Stato in `state.ts`, poi `changed()` ridisegna.
- `src/osm.js` è condiviso con `scripts/`, quindi resta JavaScript.
- `supabase/migrations/`: lo schema. `docs/segnalazioni.md`: regole e motivi.
- `*.html`: ogni pagina esiste in italiano e in inglese, da aggiornare insieme.

## Regole

- Soglia e stati delle segnalazioni si decidono solo in SQL (`private.confirm_at`, `private.summary`). Il sito non li ricalcola.
- Una migrazione già applicata non si modifica: se ne aggiunge una. Poi si controllano gli avvisi di sicurezza e prestazioni di Supabase.
- Ogni tabella ha RLS e sta nello schema `private`. In `public` solo funzioni `security invoker`.
- Mai nel codice `service_role` o la chiave segreta di Turnstile. `.env` contiene solo valori pubblici.
- Il pubblico vede solo dati aggregati: mai ID utente, orari o singole segnalazioni.
- Se cambia ciò che si salva o un servizio esterno, si aggiornano `privacy.html` e `privacy-policy.html`.
- I testi scritti da altri (OSM, visitatori) entrano nel DOM solo come testo, con `el()`.
- Nessun servizio esterno deve bloccare la mappa. Se manca, l'interfaccia lo dice.
- Per i locali OSM il servizio è "non indicato": non scrivere "spina" se il dato non lo dice.
- I test non toccano la rete.
