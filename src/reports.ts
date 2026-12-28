import { haversine, type LngLat } from './geo';
import type { Pub } from './services';

// Le segnalazioni dei visitatori e come si uniscono ai locali di OpenStreetMap.
// Soglia e stati li decide il database: vedi docs/segnalazioni.md.

export type Service = 'draft' | 'can' | 'bottle';
export const SERVICES: Service[] = ['draft', 'can', 'bottle'];

/** Un locale con le sue segnalazioni, già sommate dal database. */
export interface Report {
  id: number; osm: string | null; name: string; lng: number; lat: number;
  /** Segnalazioni positive in tutto, e quante per tipo. */
  n: number; draft: number; can: number; bottle: number;
  /** "Non c'è più" negli ultimi 12 mesi. */
  gone: number;
  status: 'unverified' | 'confirmed' | 'gone' | 'none';
  /** Giorno dell'ultima conferma. */
  last: string | null;
  /** Nessuna conferma da oltre 12 mesi. */
  stale: boolean;
}
export interface Reports { updated: string; places: Report[] }

export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();

export const NAME_MAX = 80;
/** Stessa regola di private.has_link nel database: un test controlla che restino uguali. */
export const hasLink = (name: string) => /:\/\/|www\.|@|[a-z0-9-]+\.[a-z]{2,}\/|[a-z0-9-]{2,}\.(com|it|net|org|eu|info|biz|io|co|me|shop|store|online|site|xyz|app|link|ru|de|fr|uk|ly|gl|cc|tv)(?![a-z0-9_])/i.test(name);

const GENERIC = new Set(['the', 'bar', 'pub', 'caffe', 'cafe', 'ristorante', 'pizzeria', 'trattoria', 'osteria', 'birreria', 'irish', 'del', 'della', 'dei', 'and']);
/** Nomi che potrebbero indicare lo stesso locale: hanno in comune una parola che non sia generica. */
export function similarName(a: string, b: string): boolean {
  const [x, y] = [plain(a), plain(b)];
  if (!x || !y) return false;
  if (x === y) return true;
  const words = new Set(x.split(' ').filter((w) => w.length > 2 && !GENERIC.has(w)));
  return y.split(' ').some((w) => words.has(w));
}

const attach = (pub: Pub, report: Report): Pub => ({
  ...pub, report,
  confirmed: pub.tagged || report.status === 'confirmed',
  // Senza OpenStreetMap né segnalazioni positive, nessuno sostiene più che ci sia.
  gone: report.status === 'gone' || (!pub.listed && report.status === 'none'),
});

/** Unisce le segnalazioni ai locali OSM. Un locale scritto a mano e poi arrivato su OSM non viene ripetuto. */
export function mergeReports(base: Pub[], reports: Report[]): Pub[] {
  const byKey = new Map(base.map((p) => [p.key, p]));
  const own = reports.filter((r) => !r.osm);
  for (const r of reports) {
    if (!r.osm) continue;
    byKey.set(r.osm, attach(byKey.get(r.osm) ?? fresh(r), r));
  }
  for (const r of own) {
    const same = base.find((p) => !byKey.get(p.key)!.report && plain(p.name) === plain(r.name) && haversine(p.lng, p.lat, r.lng, r.lat) < 100);
    const pub = same ?? fresh(r);
    byKey.set(pub.key, attach(pub, r));
  }
  return [...byKey.values()];
}
const fresh = (r: Report): Pub => ({ key: r.osm ?? `place/${r.id}`, osm: r.osm ?? '', name: r.name, lng: r.lng, lat: r.lat, listed: false, tagged: false, confirmed: false, gone: false, address: '', hours: '' });

/** Si sa che la spina non c'è: qualcuno ha segnalato il locale, nessuno la spina. */
export const noDraft = (p: Pub) => !!p.report && p.report.n > 0 && p.report.draft === 0;

/** I locali che entrano nei calcoli. */
export const countable = (pubs: Pub[], withProbable: boolean, skipNoDraft: boolean) =>
  pubs.filter((p) => !p.gone && (p.confirmed || withProbable) && !(skipNoDraft && noDraft(p)));

/** Un locale che si può segnalare, sulla mappa o trovato vicino al punto scelto. */
export interface Candidate { osm: string; name: string; note: string; lng: number; lat: number; pub?: Pub; id?: number }
export const fromPub = (p: Pub): Candidate => ({ osm: p.osm, name: p.name, note: p.address, lng: p.lng, lat: p.lat, pub: p, id: p.report?.id });
export const fromReport = (r: Report): Candidate => ({ osm: r.osm ?? '', name: r.name, note: '', lng: r.lng, lat: r.lat, id: r.id });

const metersTo = ([lng, lat]: LngLat) => (c: Candidate) => haversine(lng, lat, c.lng, c.lat);
export const NEARBY_METERS = 300;

/** I locali già sulla mappa e quelli di OSM vicini al punto, senza ripetizioni, dal più vicino. */
export function candidatesNear(pubs: Pub[], osm: Candidate[], at: LngLat): Candidate[] {
  const meters = metersTo(at);
  const known = pubs.map(fromPub).filter((c) => meters(c) <= NEARBY_METERS);
  const seen = new Set(known.map((c) => c.osm).filter(Boolean));
  return [...known, ...osm.filter((c) => !seen.has(c.osm))].sort((a, b) => meters(a) - meters(b));
}

/** Possibili doppioni di un locale scritto a mano: prima i nomi simili, poi i vicinissimi. */
export function twinsOf(name: string, candidates: Candidate[], at: LngLat, max = 5): Candidate[] {
  const meters = metersTo(at);
  const alike = candidates.filter((c) => similarName(c.name, name));
  return [...alike, ...candidates.filter((c) => !alike.includes(c) && meters(c) <= 100)].slice(0, max);
}
