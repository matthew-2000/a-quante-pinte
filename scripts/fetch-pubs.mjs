// Scarica i locali da OpenStreetMap in public/data/pubs.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { OVERPASS_QUERY, OVERPASS_URL, toGeoJSON } from '../src/osm.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let lastError;
for (let attempt = 1; attempt <= 4; attempt++) {
  try {
    const res = await fetch(OVERPASS_URL, {
      method: 'POST',
      headers: { 'User-Agent': 'a-quante-pinte (github.com/matthew-2000)' },
      body: new URLSearchParams({ data: OVERPASS_QUERY }),
    });
    if (!res.ok) throw new Error(`Overpass ha risposto ${res.status}`);
    const data = toGeoJSON(await res.json());
    if (!data.features.length) throw new Error('Overpass non ha restituito locali');
    await mkdir('public/data', { recursive: true });
    await writeFile('public/data/pubs.json', JSON.stringify({ updated: new Date().toISOString(), ...data }));
    const ok = data.features.filter((f) => f.properties.confirmed).length;
    console.log(`${data.features.length} locali: ${ok} confermati, ${data.features.length - ok} probabili`);
    process.exit(0);
  } catch (err) {
    lastError = err;
    console.warn(`Tentativo ${attempt} fallito: ${err.message}`);
    if (attempt < 4) await wait(attempt * 20000);
  }
}
console.error(lastError);
process.exit(1);
