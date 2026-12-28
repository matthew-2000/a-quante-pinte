import { describe, expect, it } from 'vitest';
import { nearbyQuery, photonPlaces, photonUrl, toPlaces } from '../src/osm.js';
import { candidatesNear, countable, mergeReports, noDraft, similarName, twinsOf, type Candidate, type Report } from '../src/reports';
import type { Pub } from '../src/services';

const pub = (n: number, tagged: boolean, more: Partial<Pub> = {}): Pub => ({ key: `node/${n}`, osm: `node/${n}`, name: `Pub ${n}`, lng: 12 + n / 100, lat: 42, listed: true, tagged, confirmed: tagged, gone: false, address: '', hours: '', ...more });
const row = (id: number, more: Partial<Report> = {}): Report => ({ id, osm: `node/${id}`, name: `Bar ${id}`, lng: 12, lat: 42, n: 1, draft: 0, can: 1, bottle: 0, gone: 0, status: 'unverified', last: '2026-12-01', stale: false, ...more });
const one = (base: Pub[], reports: Report[], key: string) => mergeReports(base, reports).find((p) => p.key === key)!;

describe('unione delle fonti', () => {
  it('una segnalazione vale come probabile, due come confermato', () => {
    expect(one([], [row(9)], 'node/9')).toMatchObject({ confirmed: false, gone: false, listed: false });
    expect(one([], [row(9, { n: 2, status: 'confirmed' })], 'node/9')).toMatchObject({ confirmed: true });
    expect(one([pub(1, false)], [row(1, { n: 2, status: 'confirmed' })], 'node/1')).toMatchObject({ confirmed: true, tagged: false, name: 'Pub 1' });
  });
  it('una sola segnalazione non toglie la conferma di OSM', () => expect(one([pub(1, true)], [row(1)], 'node/1').confirmed).toBe(true));
  it('“non c’è più” esclude anche un locale confermato da OSM', () => {
    const pubs = mergeReports([pub(1, true), pub(2, true)], [row(1, { n: 0, can: 0, gone: 2, status: 'gone', last: null })]);
    expect(countable(pubs, true, false).map((p) => p.key)).toEqual(['node/2']);
    expect(pubs).toHaveLength(2);
  });
  it('un “non c’è più” isolato pesa solo se nessuna fonte sostiene il locale', () => {
    const none = { n: 0, can: 0, gone: 1, status: 'none', last: null } as const;
    expect(one([pub(1, false)], [row(1, none)], 'node/1').gone).toBe(false);
    expect(one([], [row(9, none)], 'node/9').gone).toBe(true);
  });
  it('un locale scritto a mano e poi arrivato su OSM non si ripete', () => {
    const base = [pub(1, false, { name: 'Caffè Roma' })];
    const typed = row(5, { osm: null, name: 'caffe roma', lng: 12.01, lat: 42.0002 });
    expect(mergeReports(base, [typed])).toHaveLength(1);
    expect(mergeReports(base, [{ ...typed, lat: 42.01 }]).map((p) => p.key)).toEqual(['node/1', 'place/5']);
  });
  it('non modifica i locali di partenza', () => {
    const base = [pub(1, false)];
    mergeReports(base, [row(1, { n: 2, status: 'confirmed' })]);
    expect(base[0]).toEqual(pub(1, false));
  });
});

describe('Escludi lattina e bottiglia', () => {
  it('toglie solo chi si sa che non ha la spina', () => {
    const pubs = mergeReports([pub(1, true), pub(2, true), pub(3, false), pub(4, true)], [row(2), row(3, { n: 3, draft: 1, can: 2 }), row(4, { n: 0, can: 0, gone: 1, status: 'none' })]);
    expect(pubs.map(noDraft)).toEqual([false, true, false, false]);
    expect(countable(pubs, true, true).map((p) => p.key)).toEqual(['node/1', 'node/3', 'node/4']);
    expect(countable(pubs, false, false).map((p) => p.key)).toEqual(['node/1', 'node/2', 'node/4']);
  });
});

describe('locali vicini', () => {
  const near = (osm: string, name: string, lat = 42): Candidate => ({ osm, name, note: '', lng: 12, lat });
  it('unisce mappa e OSM senza ripetizioni, dal più vicino', () => {
    const list = candidatesNear([pub(1, true, { lng: 12, lat: 42.001 }), pub(2, true, { lat: 43 })], [near('node/1', 'Pub 1', 42.001), near('way/7', 'Bar Vicino')], [12, 42]);
    expect(list.map((c) => c.osm)).toEqual(['way/7', 'node/1']);
    expect(list[1].pub?.key).toBe('node/1');
  });
  it('propone i doppioni per nome e per distanza', () => {
    const list = [near('node/1', 'Bar Centrale', 42.0003), near('node/2', 'The Dubliner Pub', 42.002), near('node/3', 'Pizzeria Vesuvio', 42.002)];
    expect(twinsOf('Dubliner', list, [12, 42]).map((c) => c.osm)).toEqual(['node/2', 'node/1']);
  });
  it.each([['Caffè Roma', 'caffe  ROMA', true], ['Bar Sport', 'Bar Italia', false], ['Irish Pub', 'The Irish', false], ['O’Malley', 'Pub O’Malley', true], ['', 'Bar', false]])('%s / %s', (a, b, same) => expect(similarName(a as string, b as string)).toBe(same));
  it('legge la risposta di Photon e tiene solo l’Italia', () => {
    expect(photonUrl(41.9, 12.49, 300)).toMatch(/radius=0\.3&limit=50&osm_tag=amenity%3Abar&/);
    const f = (countrycode: string, osm_type: string) => ({ properties: { countrycode, osm_type, osm_id: 5, name: 'X', street: 'Via Roma', city: 'Roma' }, geometry: { coordinates: [12, 42] } });
    expect(photonPlaces({ features: [f('IT', 'W'), f('FR', 'N')] })).toEqual({ inItaly: true, places: [{ osm: 'way/5', name: 'X', note: 'Via Roma, Roma', lng: 12, lat: 42 }] });
    expect(photonPlaces({ features: [f('FR', 'N')] })).toEqual({ inItaly: false, places: [] });
  });
  it('legge la risposta di Overpass', () => {
    expect(nearbyQuery(41.9, 12.49, 300)).toContain('(around:300,41.9,12.49)');
    expect(toPlaces({ elements: [{ type: 'area', id: 3600365331 }, { type: 'node', id: 1, lat: 42, lon: 12, tags: { amenity: 'bar', name: 'X', 'addr:street': 'Via Roma' } }, { type: 'way', id: 2, center: { lat: 42, lon: 12 } }] }))
      .toEqual({ inItaly: true, places: [{ osm: 'node/1', name: 'X', note: 'Via Roma', lng: 12, lat: 42 }, { osm: 'way/2', name: '', note: '', lng: 12, lat: 42 }] });
    expect(toPlaces({ elements: [] }).inItaly).toBe(false);
    expect(() => toPlaces({ elements: [], remark: 'runtime error: Query timed out' })).toThrow();
  });
});
