import type { Marker } from 'maplibre-gl';
import { t } from './format';
import { METERS_PER_PINT, nearest, pintTicks, type LngLat } from './geo';
import { closePopup, empty, fit, map, marker, setData } from './map';
import { isochrones, walkToNearest, type Walk } from './services';
import { activePubs, changed, state, writeHash } from './state';

/** Isocrone in pinte, dalla più larga: così le piccole restano sopra. */
export const RINGS = [5, 3, 1];
let job = new AbortController();
let originMark: Marker | null = null;
/** I locali in gara per il punto scelto: se non cambiano, non serve rifare il percorso. */
let rivals = '';
const rivalsAt = (at: LngLat) => nearest(activePubs(), at, 6).map((x) => x.item.key).join();
const current = (walk: Walk) => ({ ...walk, pub: state.data?.pubs.find((p) => p.key === walk.pub.key) ?? walk.pub });

function drawRoute() {
  if (!state.walk) { setData('route', empty); setData('ticks', empty); return; }
  setData('route', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { straight: state.walk.estimated }, geometry: { type: 'LineString', coordinates: state.walk.path } }] });
  setData('ticks', { type: 'FeatureCollection', features: pintTicks(state.walk.path, state.walk.pints).map(({ at, pint }) => ({
    type: 'Feature', properties: { pint }, geometry: { type: 'Point', coordinates: at } })) });
  thinTicks();
}

/** Mostra solo le tacche che ci stanno: almeno 24 pixel l'una dall'altra. */
export function thinTicks() {
  if (!state.walk) return;
  const px = state.walk.path.map((p) => map.project(p));
  const length = px.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - px[i].x, p.y - px[i].y), 0);
  const every = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((k) => (length / state.walk!.pints) * k >= 24) ?? 1000;
  for (const id of ['ticks', 'tick-n']) map.setFilter(id, ['==', ['%', ['get', 'pint'], every], 0]);
}

/** Sceglie il punto di partenza e cerca il locale più vicino a piedi. */
export async function setOrigin(at: LngLat, name = '') {
  job.abort(); job = new AbortController();
  const { signal } = job;
  state.origin = at; state.originName = name; state.walk = null; state.busy = true; state.geoFailed = false;
  closePopup();
  drawRoute();
  writeHash(`#${at[1].toFixed(4)},${at[0].toFixed(4)}`);
  originMark?.remove();
  originMark = marker('you', '<i></i>', t().you, at);
  setData('iso', empty);
  changed();
  const pubs = activePubs();
  rivals = rivalsAt(at);
  const lat = 6 * METERS_PER_PINT / 111_000, lng = lat / Math.cos(at[1] * Math.PI / 180);
  fit([[at[0] - lng, at[1] - lat], [at[0] + lng, at[1] + lat]], 16, 1200);
  try {
    const [route, areas] = await Promise.all([walkToNearest(pubs, at, signal), isochrones(at, RINGS, signal)]);
    if (signal.aborted) return;
    state.walk = route && current(route); state.isoEstimated = areas.estimated; state.busy = false;
    areas.data.features.sort((a, b) => b.properties!.pints - a.properties!.pints);
    setData('iso', areas.data);
    drawRoute();
    changed();
    if (state.walk) {
      const xs = state.walk.path.map((p) => p[0]), ys = state.walk.path.map((p) => p[1]);
      fit([
        [Math.min(at[0] - lng, ...xs), Math.min(at[1] - lat, ...ys)],
        [Math.max(at[0] + lng, ...xs), Math.max(at[1] + lat, ...ys)],
      ], 36, 900);
    }
  } catch (err) { if (!signal.aborted) throw err; }
}

/** I dati dei locali sono cambiati: rifà il percorso solo se può cambiare la risposta. */
export function refreshNear() {
  if (state.origin && rivals !== rivalsAt(state.origin)) return void setOrigin(state.origin, state.originName);
  if (state.walk) state.walk = current(state.walk);
  changed();
}

/** Toglie dalla mappa partenza, percorso e isocrone, senza dimenticare il punto scelto. */
export function hideNear() {
  job.abort(); state.busy = false;
  originMark?.remove();
  for (const id of ['iso', 'route', 'ticks']) setData(id, empty);
}
