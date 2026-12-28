import { AttributionControl, Map as GLMap, Marker, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource, type IControl, type PointLike } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { FeatureCollection, MultiPolygon } from 'geojson';
import { el, html, link } from './dom';
import { editUrl, hoursText, num, t } from './format';
import { bounds, haversine, metersToPints, type LngLat } from './geo';
import italiaJson from './italia.json';
import type { Pub } from './services';
import { activePubs, state } from './state';
import { C, stout } from './style';

setWorkerUrl(workerUrl);
export const italia = (italiaJson as any).geometries[0] as MultiPolygon;
export const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };
const [w, s, e, n] = bounds(italia);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export let map: GLMap;

/** Scala della mappa, in pinte. */
class PintScale implements IControl {
  private box = el('div', { class: 'maplibregl-ctrl scale' });
  onAdd() { map.on('move', this.draw); this.draw(); return this.box; }
  onRemove() { map.off('move', this.draw); this.box.remove(); }
  draw = () => {
    const y = map.getContainer().clientHeight / 2;
    const a = map.unproject([0, y]), b = map.unproject([110, y]);
    const max = metersToPints(haversine(a.lng, a.lat, b.lng, b.lat));
    const base = 10 ** Math.floor(Math.log10(max));
    const nice = [5, 2, 1].map((k) => k * base).find((v) => v <= max)!;
    this.box.style.width = `${(110 * nice) / max}px`;
    this.box.textContent = `${num(nice, 3)} ${nice === 1 ? t().pint : t().pints}`;
  };
}
export const scale = new PintScale();

/** Crea la mappa. Si risolve quando sorgenti e livelli sono pronti. */
export function startMap(): Promise<void> {
  map = new GLMap({
    container: 'map', style: stout, bounds: [[w, s], [e, n]], fitBoundsOptions: { padding: 24 },
    maxBounds: [[-4, 30], [30, 52]], dragRotate: false, attributionControl: false, pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
  map.addControl(scale, 'top-left');

  return new Promise<void>((done) => map.once('style.load', () => {
    const before = 'street-name';
    map.addSource('iso', { type: 'geojson', data: empty });
    map.addSource('pubs', { type: 'geojson', data: empty });
    map.addLayer({ id: 'iso', type: 'fill', source: 'iso', paint: {
      'fill-color': ['match', ['get', 'pints'], 1, C.foam, 3, C.gold, '#050201'], 'fill-opacity': ['match', ['get', 'pints'], 1, 0.6, 3, 0.45, 0.6] } }, before);
    map.addLayer({ id: 'iso-line', type: 'line', source: 'iso', paint: { 'line-color': C.gold, 'line-width': 1.5 } }, before);
    map.addSource('route', { type: 'geojson', data: empty });
    map.addSource('ticks', { type: 'geojson', data: empty });
    map.addLayer({ id: 'route-case', type: 'line', source: 'route', filter: ['!', ['get', 'straight']], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.well, 'line-width': 8 } });
    map.addLayer({ id: 'route', type: 'line', source: 'route', filter: ['!', ['get', 'straight']], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.foam, 'line-width': 4 } });
    map.addLayer({ id: 'route-air', type: 'line', source: 'route', filter: ['get', 'straight'], paint: { 'line-color': C.foam, 'line-width': 2, 'line-dasharray': [2, 2] } });
    map.addLayer({ id: 'ticks', type: 'circle', source: 'ticks', paint: { 'circle-radius': ['case', ['>=', ['get', 'pint'], 100], 12, 9], 'circle-color': '#050201', 'circle-stroke-color': C.foam, 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'tick-n', type: 'symbol', source: 'ticks', layout: { 'text-field': ['to-string', ['get', 'pint']], 'text-font': ['Noto Sans Bold'], 'text-size': 10, 'text-allow-overlap': true }, paint: { 'text-color': C.foam } });
    map.addLayer({ id: 'pubs', type: 'circle', source: 'pubs', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 10, 5, 15, 9],
      'circle-color': ['case', ['get', 'confirmed'], C.foam, C.well],
      'circle-stroke-color': C.gold, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 1.2, 15, 2.5] } });
    map.on('mouseenter', 'pubs', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'pubs', () => (map.getCanvas().style.cursor = ''));
    done();
  }));
}

export function fit(box: [LngLat, LngLat], padding: number, duration: number) {
  map.fitBounds(box, { padding, animate: !calm.matches, duration });
}
export function fitItaly(animate = true) {
  map.fitBounds([[w, s], [e, n]], { padding: { top: 24, left: 24, right: 24, bottom: 48 }, animate: animate && !calm.matches, duration: 900 });
}

export function marker(cls: string, markup: string, label: string, at: LngLat, anchor: 'center' | 'bottom' = 'center') {
  const element = el('div', { class: cls, role: 'img', 'aria-label': label });
  element.append(html(markup));
  return new Marker({ element, anchor }).setLngLat(at).addTo(map);
}

export const setData = (id: string, g: FeatureCollection) => (map.getSource(id) as GeoJSONSource).setData(g);
export function drawPubs() {
  setData('pubs', { type: 'FeatureCollection', features: activePubs().map((p) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { osm: p.osm, confirmed: p.confirmed } })) });
}

/** Il locale sotto il dito, con un po' di margine. */
export function pubAt({ x, y }: { x: number; y: number }): Pub | undefined {
  const r = 8, box: [PointLike, PointLike] = [[x - r, y - r], [x + r, y + r]];
  const hit = map.queryRenderedFeatures(box, { layers: ['pubs'] })[0];
  return hit && state.data?.pubs.find((p) => p.osm === hit.properties.osm);
}

let popup: Popup | null = null;
export const closePopup = () => popup?.remove();

export function showPub(p: Pub) {
  const body = el('div', {}, el('strong', {}, p.name || t().noname), el('p', {}, p.confirmed ? t().confirmed : t().probable));
  if (p.address) body.append(el('p', {}, p.address));
  const hours = hoursText(p);
  if (hours) body.append(el('p', {}, hours));
  body.append(link(editUrl(p), t().fix));
  closePopup();
  popup = new Popup({ maxWidth: '260px' }).setLngLat([p.lng, p.lat]).setDOMContent(body).addTo(map);
}
