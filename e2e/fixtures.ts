import { test as base, type Page, type Route } from '@playwright/test';

// Locali inventati e servizi simulati: i test non toccano mai la rete.
const cities: [number, number][] = [[12.49, 41.9], [9.19, 45.46], [14.26, 40.85], [11.25, 43.77], [7.68, 45.07], [13.36, 38.11], [9.11, 39.22], [16.87, 41.12]];
export const PUBS = {
  updated: new Date().toISOString(), type: 'FeatureCollection',
  features: cities.flatMap(([lng, lat], c) => Array.from({ length: 4 }, (_, k) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [lng + 0.01 * (k + 1), lat + 0.004 * k] },
    // A Palermo e Cagliari nessun locale è confermato: i due deserti devono differire.
    properties: { osm: `node/${c * 10 + k + 1}`, name: `Pub <i>${c}-${k}</i>`, confirmed: k === 0 && c !== 5 && c !== 6, address: '', hours: '24/7', open: [[0, 4e9 / 60]] },
  }))),
};

const encode = (points: [number, number][]) => {
  let out = '', la = 0, lo = 0;
  for (const [lng, lat] of points) for (const [value, axis] of [[Math.round(lat * 1e6), 0], [Math.round(lng * 1e6), 1]]) {
    let v = value - (axis ? lo : la);
    if (axis) lo = value; else la = value;
    v = v < 0 ? ~(v << 1) : v << 1;
    while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; }
    out += String.fromCharCode(v + 63);
  }
  return out;
};

async function valhalla(route: Route) {
  const url = new URL(route.request().url());
  const q = JSON.parse(url.searchParams.get('json')!);
  const headers = { 'Access-Control-Allow-Origin': '*' };
  if (url.pathname.endsWith('/isochrone')) {
    const { lon, lat } = q.locations[0];
    return route.fulfill({ headers, json: { type: 'FeatureCollection', features: q.contours.map(({ time }: { time: number }) => {
      const d = time * 0.0007;
      return { type: 'Feature', properties: { contour: time }, geometry: { type: 'Polygon', coordinates: [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]] } };
    }) } });
  }
  if (url.pathname.endsWith('/route')) {
    const [a, b] = q.locations;
    // 1195 secondi: esattamente 10 pinte.
    return route.fulfill({ headers, json: { trip: { summary: { length: 1.66, time: 1195 }, legs: [{ shape: encode([[a.lon, a.lat], [b.lon, a.lat], [b.lon, b.lat]]) }] } } });
  }
  return route.fulfill({ headers, json: { sources_to_targets: [q.targets.map((_: unknown, i: number) => ({ time: 1195 + i * 60, distance: 1.66 + i }))] } });
}

export async function mock(page: Page) {
  await page.route((url) => url.hostname !== 'localhost', (r) => r.abort());
  await page.route('**/data/pubs.json', (r) => r.fulfill({ json: PUBS }));
  await page.route('https://valhalla1.openstreetmap.de/**', valhalla);
}

/** Ogni test parte con i servizi simulati e fallisce se la pagina lancia un errore. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: Error[] = [];
    page.on('pageerror', (e) => errors.push(e));
    await mock(page);
    await use(page);
    if (errors.length) throw errors[0];
  },
});
export { expect } from '@playwright/test';
