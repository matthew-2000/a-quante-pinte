import type { FeatureCollection, Point } from 'geojson';
import { DETOUR, PINT_SECONDS, WALK_KMH, estimatedIsochrones, metersToPints, nearest, secondsToPints, type LngLat } from './geo';
import { OVERPASS_QUERY, OVERPASS_URLS, toGeoJSON } from './osm.js';

export interface Pub { lng: number; lat: number; osm: string; name: string; confirmed: boolean; address: string; hours: string }
export interface Dataset { pubs: Pub[]; updated: Date }

const VALHALLA = 'https://valhalla1.openstreetmap.de';
const CACHE_KEY = 'aqp-pubs-v1';
const DAY = 864e5;

const parse = (g: FeatureCollection<Point> & { updated: string }): Dataset => ({
  updated: new Date(g.updated),
  pubs: g.features.map((f) => ({ lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], ...(f.properties as Omit<Pub, 'lng' | 'lat'>) })),
});

/** Prima lo snapshot notturno, poi la copia locale, infine Overpass dal vivo. */
export async function loadPubs(): Promise<Dataset> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/pubs.json`);
    if (res.ok) return parse(await res.json());
  } catch { /* niente snapshot: si prosegue */ }
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
    if (saved && Date.now() - Date.parse(saved.updated) < DAY) return parse(saved);
  } catch { /* storage non disponibile */ }
  const live = { updated: new Date().toISOString(), ...(await queryOverpass()) };
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(live)); } catch { /* idem */ }
  return parse(live);
}

async function queryOverpass() {
  let last: unknown;
  for (const url of OVERPASS_URLS) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: OVERPASS_QUERY }), signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      return toGeoJSON(await res.json());
    } catch (err) { last = err; }
  }
  throw last;
}

async function valhalla(path: string, body: unknown, signal: AbortSignal) {
  const res = await fetch(`${VALHALLA}/${path}?json=${encodeURIComponent(JSON.stringify(body))}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  if (!res.ok) throw new Error(`Valhalla ${res.status}`);
  return res.json();
}

const round = (v: number) => Math.round(v * 1e4) / 1e4; // circa 10 m: basta e protegge un po' la posizione
const costing = { costing: 'pedestrian', costing_options: { pedestrian: { walking_speed: WALK_KMH } } };

export interface Walk { pub: Pub; meters: number; pints: number; estimated: boolean }

export async function walkToNearest(pubs: Pub[], at: LngLat, signal: AbortSignal): Promise<Walk | null> {
  const near = nearest(pubs, at, 6);
  if (!near.length) return null;
  const guess: Walk = { pub: near[0].item, meters: near[0].meters * DETOUR, pints: metersToPints(near[0].meters * DETOUR), estimated: true };
  if (near[0].meters > 20_000) return guess;
  try {
    const targets = near.filter((n) => n.meters < 25_000);
    const out = await valhalla('sources_to_targets', {
      sources: [{ lat: round(at[1]), lon: round(at[0]) }],
      targets: targets.map(({ item }) => ({ lat: item.lat, lon: item.lng })), ...costing,
    }, signal);
    const row = (out.sources_to_targets[0] as { time: number | null; distance: number | null }[])
      .map((r, i) => ({ ...r, pub: targets[i].item }))
      .filter((r) => r.time != null && r.distance != null)
      .sort((a, b) => a.time! - b.time!);
    if (!row.length) return guess;
    return { pub: row[0].pub, meters: row[0].distance! * 1000, pints: secondsToPints(row[0].time!), estimated: false };
  } catch (err) {
    if (signal.aborted) throw err;
    return guess;
  }
}

export async function isochrones(at: LngLat, pints: number[], signal: AbortSignal): Promise<{ data: FeatureCollection; estimated: boolean }> {
  try {
    const minutes = pints.map((p) => (p * PINT_SECONDS) / 60);
    const data: FeatureCollection = await valhalla('isochrone', {
      locations: [{ lat: round(at[1]), lon: round(at[0]) }], ...costing,
      contours: minutes.map((time) => ({ time })), polygons: true, denoise: 0.3,
    }, signal);
    for (const f of data.features) {
      const m = Number(f.properties?.contour);
      const i = minutes.reduce((b, v, k) => (Math.abs(v - m) < Math.abs(minutes[b] - m) ? k : b), 0);
      f.properties = { pints: pints[i] };
    }
    return { data, estimated: false };
  } catch (err) {
    if (signal.aborted) throw err;
    return { data: estimatedIsochrones(at, pints), estimated: true };
  }
}
