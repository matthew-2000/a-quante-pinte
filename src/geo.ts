import type { FeatureCollection, MultiPolygon, Position } from 'geojson';

/** Una spillatura in due tempi dura 119,5 secondi: è la nostra unità di misura. */
export const PINT_SECONDS = 119.5;
export const WALK_KMH = 5;
export const METERS_PER_PINT = (WALK_KMH * 1000 * PINT_SECONDS) / 3600;
/** Quanto si allunga, in media, un percorso a piedi rispetto alla linea d'aria. */
export const DETOUR = 1.3;

export type LngLat = [number, number];
export interface Located { lng: number; lat: number }

const R = 6371008.8;
const rad = Math.PI / 180;

export function haversine(aLng: number, aLat: number, bLng: number, bLat: number): number {
  const s1 = Math.sin(((bLat - aLat) * rad) / 2);
  const s2 = Math.sin(((bLng - aLng) * rad) / 2);
  const h = s1 * s1 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const metersToPints = (m: number) => m / METERS_PER_PINT;
export const secondsToPints = (s: number) => s / PINT_SECONDS;

export function nearest<T extends Located>(items: T[], [lng, lat]: LngLat, n = 1) {
  return items
    .map((item) => ({ item, meters: haversine(lng, lat, item.lng, item.lat) }))
    .sort((a, b) => a.meters - b.meters)
    .slice(0, n);
}

export function distanceToNearest(items: Located[], lng: number, lat: number): number {
  let best = Infinity;
  for (const p of items) {
    const d = haversine(lng, lat, p.lng, p.lat);
    if (d < best) best = d;
  }
  return best;
}

/** Punto nel poligono con la regola pari-dispari, buchi compresi. */
export function contains(area: MultiPolygon, lng: number, lat: number): boolean {
  let inside = false;
  for (const poly of area.coordinates) for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

export function bounds(area: MultiPolygon): [number, number, number, number] {
  let w = 180, s = 90, e = -180, n = -90;
  for (const poly of area.coordinates) for (const [x, y] of poly[0]) {
    w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
  }
  return [w, s, e, n];
}

function boundaryWithin(area: MultiPolygon, w: number, s: number, e: number, n: number): boolean {
  for (const poly of area.coordinates) for (const ring of poly) {
    for (let i = 1; i < ring.length; i++) if (segmentHitsBox(ring[i - 1], ring[i], w, s, e, n)) return true;
  }
  return false;
}

/** Ritaglio di Liang-Barsky, ridotto alla sola domanda "si toccano?". */
function segmentHitsBox(a: Position, b: Position, w: number, s: number, e: number, n: number): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, a[0] - w], [dx, e - a[0]], [-dy, a[1] - s], [dy, n - a[1]]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * Il punto dell'area più lontano da ogni locale (cerchio vuoto massimo).
 * Branch and bound: la distanza dal più vicino è 1-lipschitziana, quindi in una
 * cella non può superare d(centro) + semidiagonale. Il risultato è l'ottimo
 * globale a meno di `tolerance` metri.
 */
export function findDesert(area: MultiPolygon, items: Located[], tolerance = 250) {
  if (!items.length) return null;
  const [w, s, e, n] = bounds(area);
  const step = 1;
  type Cell = { x: number; y: number; h: number; max: number };
  let best = { lng: 0, lat: 0, meters: -1 };

  const make = (x: number, y: number, h: number): Cell | null => {
    const inside = contains(area, x, y);
    if (!inside && !boundaryWithin(area, x - h, y - h, x + h, y + h)) return null;
    const d = distanceToNearest(items, x, y);
    if (inside && d > best.meters) best = { lng: x, lat: y, meters: d };
    const reach = Math.max(haversine(x, y, x + h, y + h), haversine(x, y, x + h, y - h));
    return { x, y, h, max: reach < tolerance / 4 ? 0 : d + reach };
  };

  let level: Cell[] = [];
  for (let x = w + step / 2; x - step / 2 < e; x += step)
    for (let y = s + step / 2; y - step / 2 < n; y += step) {
      const c = make(x, y, step / 2);
      if (c) level.push(c);
    }
  while (level.length) {
    const next: Cell[] = [];
    for (const c of level.sort((a, b) => b.max - a.max)) {
      if (c.max <= best.meters + tolerance) continue;
      const h = c.h / 2;
      for (const dx of [-h, h]) for (const dy of [-h, h]) {
        const child = make(c.x + dx, c.y + dy, h);
        if (child && child.max > best.meters + tolerance) next.push(child);
      }
    }
    level = next;
  }
  return best.meters < 0 ? null : best;
}

export function circle([lng, lat]: LngLat, meters: number, points = 72): Position[] {
  const dLat = meters / R / rad;
  const dLng = dLat / Math.cos(lat * rad);
  return Array.from({ length: points + 1 }, (_, i) => {
    const t = (2 * Math.PI * (i % points)) / points;
    return [lng + dLng * Math.cos(t), lat + dLat * Math.sin(t)];
  });
}

/** Isocrone di riserva, quando il servizio di routing non risponde. */
export function estimatedIsochrones(at: LngLat, pints: number[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: pints.map((p) => ({
      type: 'Feature', properties: { pints: p },
      geometry: { type: 'Polygon', coordinates: [circle(at, (p * METERS_PER_PINT) / DETOUR)] },
    })),
  };
}
