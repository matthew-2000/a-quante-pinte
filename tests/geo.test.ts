import { describe, expect, it } from 'vitest';
import type { MultiPolygon } from 'geojson';
import italiaJson from '../src/italia.json';
import { METERS_PER_PINT, contains, decodePolyline, distanceToNearest, findDesert, haversine, nearest, pintTicks } from '../src/geo';
import comuni from '../src/comuni.json';
import { openStatus } from '../src/hours';
import { matchPlaces, type Place } from '../src/services';
import { toGeoJSON, whyImplausible } from '../src/osm.js';

const italia = (italiaJson as any).geometries[0] as MultiPolygon;
const square: MultiPolygon = { type: 'MultiPolygon', coordinates: [[[[10, 44], [11, 44], [11, 45], [10, 45], [10, 44]]]] };

describe('pinte', () => {
  it('una pinta vale circa 166 metri', () => expect(METERS_PER_PINT).toBeCloseTo(165.97, 1));
  it('Roma-Milano è circa 477 km', () => expect(haversine(12.4964, 41.9028, 9.19, 45.4642) / 1000).toBeCloseTo(477, -1));
  it('ordina per distanza', () => {
    const r = nearest([{ lng: 12, lat: 42 }, { lng: 14.8, lat: 40.9 }], [14.7, 40.9]);
    expect(r[0].item.lng).toBe(14.8);
  });
});

describe('Italia', () => {
  it.each([['Avellino', 14.79, 40.914], ['Cagliari', 9.11, 39.25], ['Palermo', 13.35, 38.11]])('contiene %s', (_, x, y) => expect(contains(italia, x as number, y as number)).toBe(true));
  it('non contiene il Tirreno', () => expect(contains(italia, 12, 40)).toBe(false));
});

describe('deserto', () => {
  it('con un pub in un angolo trova l’angolo opposto', () => {
    const d = findDesert(square, [{ lng: 10, lat: 44 }])!;
    expect(d.lng).toBeGreaterThan(10.98); expect(d.lat).toBeGreaterThan(44.98);
  });
  it('batte una griglia fitta sull’Italia', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 4; k++) {
      const pubs = Array.from({ length: 60 }, () => ({ lng: 7 + rnd() * 11, lat: 37 + rnd() * 9.5 }));
      const t0 = performance.now();
      const d = findDesert(italia, pubs, 250)!;
      expect(performance.now() - t0).toBeLessThan(500);
      expect(contains(italia, d.lng, d.lat)).toBe(true);
      let grid = 0;
      for (let x = 6.6; x < 18.6; x += 0.05) for (let y = 36; y < 47.2; y += 0.05)
        if (contains(italia, x, y)) grid = Math.max(grid, distanceToNearest(pubs, x, y));
      expect(d.meters).toBeGreaterThanOrEqual(grid - 250);
    }
  }, 30_000);
  it('senza pub non inventa', () => expect(findDesert(italia, [])).toBeNull());
});

describe('dati OSM', () => {
  const at = { type: 'node', id: 1, lat: 41, lon: 14 };
  it('conferma solo con il tag brewery', () => {
    const g = toGeoJSON({ elements: [
      { ...at, tags: { amenity: 'pub', name: 'A', brewery: 'Kilkenny;Guinness' } },
      { ...at, id: 2, tags: { amenity: 'pub', name: 'The Guinness Irish Pub' } },
      { ...at, id: 3, tags: { 'disused:amenity': 'pub', brewery: 'Guinness' } },
      { type: 'way', id: 4, center: { lat: 41, lon: 14 }, tags: { amenity: 'bar', cuisine: 'irish' } },
    ] });
    expect(g.features.map((f) => f.properties!.confirmed)).toEqual([true, false, false]);
  });
  it('segnala il timeout di Overpass', () => expect(() => toGeoJSON({ elements: [], remark: 'runtime error: Query timed out' })).toThrow());
});

describe('percorso', () => {
  it('decodifica la polyline a 6 decimali', () => expect(decodePolyline('_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI')).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]));
  it('mette una tacca per pinta, a distanza uguale', () => {
    const t = pintTicks([[14, 41], [14.01, 41], [14.03, 41]], 6);
    expect(t.map((x) => x.pint)).toEqual([1, 2, 3, 4, 5]);
    t.forEach((x, i) => expect(x.at[0]).toBeCloseTo(14 + 0.005 * (i + 1), 5));
  });
  it('dirada le tacche sui percorsi lunghi', () => expect(pintTicks([[9, 41], [12, 41]], 375).length).toBe(7));
});

describe('ricerca', () => {
  const all: Place[] = (comuni as unknown as [string, string, number, number][]).map(([name, note, lat, lng]) => ({ name, note, at: [lng, lat] }));
  it('tutti i comuni sono in Italia', () => expect(all.filter((p) => p.at[0] < 6.5 || p.at[0] > 18.6 || p.at[1] < 35 || p.at[1] > 47.2)).toEqual([]));
  it.each([['avellino', 'Avellino'], ['forli', 'Forlì'], ['reggio calabria', 'Reggio di Calabria'], ['monteforte irp', 'Monteforte Irpino']])('%s', (q, name) => expect(matchPlaces(all, q)[0]?.name).toBe(name));
});

describe('orari', () => {
  const upd = new Date('2026-12-28T18:00Z'), m = (s: string) => +new Date(s) / 6e4;
  const list: [number, number][] = [[m('2026-12-29T18:30Z'), m('2026-12-30T00:30Z')]];
  it('aperto', () => expect(openStatus(list, upd, new Date('2026-12-29T23:00Z'))).toEqual({ open: true, until: new Date('2026-12-30T00:30Z') }));
  it('chiuso', () => expect(openStatus(list, upd, new Date('2026-12-29T12:00Z'))?.open).toBe(false));
  it('dati vecchi: nessuna risposta', () => expect(openStatus(list, upd, new Date('2027-02-01T12:00Z'))).toBeNull());
});

describe('dati sospetti', () => {
  const now = Date.parse('2026-12-28T03:17Z');
  const set = (ok: number, maybe: number, updated = '2026-12-27T03:17Z') => ({ updated, features: Array.from({ length: ok + maybe }, (_, i) => ({ properties: { confirmed: i < ok } })) });
  it('accetta variazioni normali', () => expect(whyImplausible(set(40, 120), set(42, 126), now)).toBeNull());
  it('rifiuta un crollo dei locali', () => expect(whyImplausible(set(42, 40), set(42, 126), now)).toMatch(/82 locali/));
  it('rifiuta un crollo dei confermati', () => expect(whyImplausible(set(5, 160), set(42, 126), now)).toMatch(/5 confermati/));
  it('rifiuta una risposta minuscola anche senza storico', () => expect(whyImplausible(set(5, 5), null, now)).toMatch(/solo 10/));
  it('dopo una settimana accetta il nuovo livello', () => expect(whyImplausible(set(20, 60), set(42, 126, '2026-12-15T03:17Z'), now)).toBeNull());
});
