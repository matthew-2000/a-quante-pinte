import type { FeatureCollection, Point } from 'geojson';
import { DETOUR, PINT_SECONDS, WALK_KMH, decodePolyline, estimatedIsochrones, metersToPints, nearest, secondsToPints, type LngLat } from './geo';
import { OVERPASS_QUERY, OVERPASS_URLS, nearbyQuery, photonCountryUrl, photonPlaces, photonUrl, toGeoJSON, toPlaces } from './osm.js';
import { NEARBY_METERS, plain, type Candidate, type Report, type Reports } from './reports';

export interface Pub {
  lng: number; lat: number; name: string; address: string; hours: string; open?: [number, number][];
  /** Identifica il locale nel sito: l'ID OSM oppure place/ID per quelli scritti a mano. */
  key: string;
  /** node/123, oppure vuoto se il locale non è su OSM. */
  osm: string;
  /** È tra i locali che OSM collega alla Guinness, e se il tag brewery la cita. */
  listed: boolean; tagged: boolean;
  /** Il verdetto per i calcoli, da entrambe le fonti. */
  confirmed: boolean; gone: boolean;
  report?: Report;
}
export interface Dataset {
  /** I locali OSM e le segnalazioni, separati; pubs li contiene uniti. */
  osm: Pub[]; reports: Reports | null; pubs: Pub[];
  updated: Date;
  /** null finché Supabase non ha risposto, false se non risponde. */
  live: boolean | null;
}

const VALHALLA = 'https://valhalla1.openstreetmap.de';
const CACHE_KEY = 'aqp-pubs-v1';
const DAY = 864e5;

type Osm = Pick<Pub, 'osm' | 'name' | 'confirmed' | 'address' | 'hours' | 'open'>;
const parse = (g: FeatureCollection<Point> & { updated: string }) => ({
  updated: new Date(g.updated),
  pubs: g.features.map((f): Pub => {
    const p = f.properties as Osm;
    return { ...p, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], key: p.osm, listed: true, tagged: p.confirmed, gone: false };
  }),
});

/** Prima lo snapshot notturno, poi la copia locale, infine Overpass dal vivo. */
export async function loadPubs(): Promise<{ pubs: Pub[]; updated: Date }> {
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

async function overpass<T>(data: string, read: (json: any) => T, wait: number, urls = OVERPASS_URLS): Promise<T> {
  let last: unknown;
  for (const url of urls) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data }), signal: AbortSignal.timeout(wait) });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      return read(await res.json());
    } catch (err) { last = err; }
  }
  throw last;
}
const queryOverpass = () => overpass(OVERPASS_QUERY, toGeoJSON, 60_000);

/** Bar, pub e ristoranti OSM intorno a un punto, e se il punto è in Italia. */
export async function nearbyPlaces(at: LngLat): Promise<{ inItaly: boolean; places: Candidate[] }> {
  const [lng, lat] = at.map(round);
  try { return await overpass(nearbyQuery(lat, lng, NEARBY_METERS), toPlaces, 7000, OVERPASS_URLS.slice(0, 1)); } catch { /* occupato: si prova Photon */ }
  const photon = async (url: string) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Photon ${res.status}`);
    return photonPlaces(await res.json());
  };
  const found = await photon(photonUrl(lat, lng, NEARBY_METERS));
  return found.inItaly ? found : { inItaly: (await photon(photonCountryUrl(lat, lng))).inItaly, places: [] };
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

export interface Walk { pub: Pub; meters: number; pints: number; estimated: boolean; path: LngLat[] }

export async function walkToNearest(pubs: Pub[], at: LngLat, signal: AbortSignal): Promise<Walk | null> {
  const near = nearest(pubs, at, 6);
  if (!near.length) return null;
  const guess: Walk = { pub: near[0].item, meters: near[0].meters * DETOUR, pints: metersToPints(near[0].meters * DETOUR), estimated: true, path: [at, [near[0].item.lng, near[0].item.lat]] };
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
    const { pub } = row[0];
    const route = await valhalla('route', {
      locations: [{ lat: round(at[1]), lon: round(at[0]) }, { lat: pub.lat, lon: pub.lng }], ...costing, directions_type: 'none',
    }, signal);
    const { length, time } = route.trip.summary as { length: number; time: number };
    return { pub, meters: length * 1000, pints: secondsToPints(time), estimated: false, path: decodePolyline(route.trip.legs[0].shape) };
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

export interface Place { name: string; note: string; at: LngLat }
let comuni: Promise<Place[]> | null = null;
/** I comuni italiani, dal più popoloso. Si scaricano solo quando servono. */
export const loadComuni = () => (comuni ??= import('./comuni.json').then((m) =>
  (m.default as unknown as [string, string, number, number][]).map(([name, note, lat, lng]) => ({ name, note, at: [lng, lat] as LngLat }))));

export function matchPlaces(all: Place[], query: string, n = 5): Place[] {
  const q = plain(query);
  if (q.length < 2) return [];
  const rank = (p: Place) => { const s = plain(p.name); return s === q ? 0 : s.startsWith(q) ? 1 : q.split(' ').every((w) => ` ${s}`.includes(` ${w}`)) ? 2 : 3; };
  return all.map((p) => ({ p, r: rank(p) })).filter((x) => x.r < 3).sort((a, b) => a.r - b.r).slice(0, n).map((x) => x.p);
}
export const samePlace = (a: string, b: string) => plain(a) === plain(b);

/** Indirizzi con Nominatim: una richiesta per invio, mai mentre si scrive (regole del servizio). */
export async function findAddress(query: string, lang: string): Promise<Place[]> {
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: query, format: 'jsonv2', countrycodes: 'it', limit: '4', addressdetails: '1', 'accept-language': lang })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  type Hit = { name: string; display_name: string; lat: string; lon: string; address: Record<string, string | undefined> };
  return ((await res.json()) as Hit[]).map(({ name, display_name, lat, lon, address: a }) => {
    const street = [a.road, a.house_number].filter(Boolean).join(' ');
    const town = a.city ?? a.town ?? a.village ?? a.municipality ?? '';
    const title = street || name || town || display_name.split(', ')[0];
    return { name: title, note: [title === town ? '' : town, a.county ?? a.state].filter(Boolean).join(', '), at: [+lon, +lat] as LngLat };
  });
}
