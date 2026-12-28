// Scarica i locali da OpenStreetMap in public/data/pubs.json.
// Se Overpass non risponde, o risponde con dati sospetti, riusa quelli già online: hanno la loro data.
process.env.TZ = 'Europe/Rome'; // gli orari OSM sono in ora locale
import { mkdir, writeFile } from 'node:fs/promises';
import OpeningHours from 'opening_hours';
import { OVERPASS_QUERY, OVERPASS_URLS, toGeoJSON, whyImplausible } from '../src/osm.js';

const SITE = process.env.SITE_URL ?? 'https://matthew-2000.github.io/a-quante-pinte/';
const headers = { 'User-Agent': 'a-quante-pinte/1.0 (+https://github.com/matthew-2000/a-quante-pinte)', Accept: 'application/json' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function fromOverpass(previous) {
  for (let round = 1; round <= 3; round++) {
    for (const url of OVERPASS_URLS) {
      try {
        const res = await fetch(url, { method: 'POST', headers, body: new URLSearchParams({ data: OVERPASS_QUERY }), signal: AbortSignal.timeout(100_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = toGeoJSON(await res.json());
        const problem = whyImplausible(data, previous);
        if (problem) throw new Error(`dati sospetti, ${problem}`);
        return { updated: new Date().toISOString(), ...withOpenings(data) };
      } catch (err) { console.warn(`${new URL(url).host}, giro ${round}: ${err.message}`); }
    }
    if (round < 3) await wait(round * 15_000);
  }
  return null;
}

/** Aperture dei prossimi 8 giorni in minuti Unix, festivi e stagioni compresi. */
function withOpenings(data) {
  const from = new Date(), to = new Date(+from + 8 * 864e5);
  for (const { properties: p, geometry: { coordinates: [lon, lat] } } of data.features) {
    if (!p.hours) continue;
    try {
      const oh = new OpeningHours(p.hours, { lat, lon, address: { country_code: 'it', state: '' } }, { locale: 'it' });
      const list = oh.getOpenIntervals(from, to);
      if (list.some(([, , unknown]) => unknown)) continue;
      p.open = list.map(([a, b]) => [Math.floor(a / 6e4), Math.ceil(b / 6e4)]);
    } catch { /* orario non valido su OSM: resta il testo originale */ }
  }
  return data;
}

async function fromSite() {
  try {
    const res = await fetch(new URL('data/pubs.json', SITE), { headers });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

const previous = await fromSite();
let data = await fromOverpass(previous);
if (!data) {
  console.log('::warning::Nessuna risposta affidabile da Overpass: riuso i dati già pubblicati.');
  data = previous;
}
if (!data) { console.error('::error::Nessun dato disponibile.'); process.exit(1); }
await mkdir('public/data', { recursive: true });
await writeFile('public/data/pubs.json', JSON.stringify(data));
const ok = data.features.filter((f) => f.properties.confirmed).length;
console.log(`::notice::${data.features.length} locali: ${ok} confermati, ${data.features.length - ok} probabili (${data.updated})`);
