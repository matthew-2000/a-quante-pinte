// Salva in public/data/reports.json le segnalazioni aggregate, come copia di riserva.
// Non fallisce mai: se Supabase non risponde riusa la copia già online, e l'aggiornamento OSM prosegue.
import { mkdir, writeFile } from 'node:fs/promises';

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_KEY: apikey, SITE_URL = 'https://matthew-2000.github.io/a-quante-pinte/' } = process.env;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function read(address, headers = {}) {
  const res = await fetch(address, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.places)) throw new Error('risposta inattesa');
  return data;
}

let data = null;
for (let round = 1; round <= 3 && !data; round++) {
  try { data = await read(`${url}/rest/v1/rpc/places_summary`, { apikey }); }
  catch (err) { console.warn(`Supabase, giro ${round}: ${err.message}`); if (round < 3) await wait(round * 5000); }
}
if (data) console.log(`::notice::${data.places.length} locali con segnalazioni`);
else {
  console.log('::warning::Supabase non risponde: riuso la copia già pubblicata. Se il progetto è in pausa, riattivalo dalla dashboard.');
  data = await read(new URL('data/reports.json', SITE_URL)).catch(() => null);
}
if (data) {
  await mkdir('public/data', { recursive: true });
  await writeFile('public/data/reports.json', JSON.stringify(data));
}
