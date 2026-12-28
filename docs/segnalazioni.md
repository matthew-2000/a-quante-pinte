# Segnalazioni dei visitatori — specifica

Molti locali servono Guinness, magari solo in lattina, ma su OpenStreetMap non risulta. Chiunque può segnalarlo in pochi secondi, senza account e senza approvazione.

## Regole

| Caso | Cosa si vede | Nei calcoli |
| --- | --- | --- |
| 1 segnalazione positiva | "Non verificata" | probabile |
| Da 2 in su | "Confermata da N segnalazioni" | confermato |
| "Non c'è più": almeno 2 in 12 mesi e più delle positive degli stessi 12 mesi | "Forse non c'è più" | escluso |
| Ultima conferma oltre 12 mesi fa | "Da riverificare" | come prima |

- Le regole stanno tutte nel database, in `private.summary`. La soglia è solo in `private.confirm_at()`. Il sito riceve lo stato già calcolato.
- Il confronto di "Non c'è più" usa i 12 mesi anche per le positive: altrimenti cinque conferme vecchie bloccherebbero per sempre la correzione.
- Un locale fuori da OpenStreetMap che resta senza segnalazioni positive appare come "Forse non c'è più": nessuna fonte dice il contrario.
- Una segnalazione non toglie mai la conferma di OpenStreetMap, tranne con "Non c'è più". Le due fonti si leggono separate.
- Tipo di servizio: spina, lattina, bottiglia. Per OpenStreetMap è "non indicato", perché `brewery` vale per la spina e per la bottiglia.
- "Escludi lattina e bottiglia" toglie solo i locali con segnalazioni positive e nessuna spina tra queste.

## Limiti, imposti dal database

- Una segnalazione per locale e per dispositivo: chiave primaria `(place_id, user_id)`. Reinviarla la modifica.
- 10 invii in 24 ore per dispositivo, modifiche comprese.
- Nome scritto a mano: da 2 a 80 caratteri, niente link.
- Doppioni: un nuovo locale entro 100 metri da un altro richiede una conferma esplicita. Con lo stesso nome viene rifiutato sempre.

"Dispositivo" vuol dire utente anonimo di Supabase. Chi cancella i dati del browser ne ottiene un altro: lo frenano Turnstile e il limite di 30 accessi anonimi all'ora per IP.

## Come passano i dati

1. Il sito carica `data/pubs.json` e `data/reports.json`, la copia notturna, e mostra la mappa.
2. Chiede a Supabase i dati aggiornati (`places_summary`). Se non risponde entro 8 secondi, resta la copia e il pannello lo dice.
3. Solo all'invio: libreria di Supabase, Turnstile, accesso anonimo, `report_place`. La risposta contiene il locale aggiornato, che va subito sulla mappa.

Le tabelle sono nello schema `private`, che l'API non espone, con RLS attiva e nessun accesso. Le due funzioni pubbliche sono semplici passaggi verso quelle private.

I locali vicini arrivano da Overpass; se non risponde in 7 secondi, da Photon, che conosce solo quelli con un nome. Il nome libero si può scrivere solo quando uno dei due ha risposto: altrimenti si può solo riprovare. Sono inclusi anche i `cafe`, perché in Italia molti bar sono registrati così.

## Privacy

Supabase Auth salva da sé IP e browser in `auth.sessions`. `report_place` li cancella nello stesso momento dell'invio; `private.cleanup`, ogni ora, ripete la pulizia e toglie gli utenti anonimi senza segnalazioni dopo 30 giorni.

## Abusi

Dashboard, Table Editor, schema `private`:

- tabella `places`, colonna `hidden` a `true`: nasconde le segnalazioni di un locale e ne blocca di nuove. Un locale presente su OpenStreetMap resta sulla mappa con i soli dati OSM;
- tabella `reports`, colonna `user_id`: eliminando quell'utente in Authentication spariscono tutte le sue segnalazioni.

## Limiti noti

- Il database non può verificare che un ID OSM corrisponda al nome inviato. Vale il primo nome ricevuto; per i locali già in `pubs.json` il sito usa sempre quello di OSM.
- I confini controllati dal database sono un rettangolo intorno all'Italia. Il sito verifica con Overpass o Photon che il punto sia in Italia.
- La pausa per inattività del piano gratuito non si può escludere: vedi il README.
