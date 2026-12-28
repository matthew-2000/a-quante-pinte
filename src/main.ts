import '@fontsource-variable/bricolage-grotesque';
import 'maplibre-gl/dist/maplibre-gl.css';
import './app.css';
import { AttributionControl, Map as GLMap, Marker, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource, type IControl, type ImageSource, type MapGeoJSONFeature } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { FeatureCollection, MultiPolygon } from 'geojson';
import italiaJson from './italia.json';
import { METERS_PER_PINT, bounds, findDesert, haversine, metersToPints, type LngLat } from './geo';
import { heatImage } from './heat';
import { strings, type Lang } from './i18n';
import { pintRow, pintSvg } from './pint';
import { isochrones, loadPubs, walkToNearest, type Dataset, type Pub, type Walk } from './services';
import { C, stout } from './style';

setWorkerUrl(workerUrl);
const italia = (italiaJson as any).geometries[0] as MultiPolygon;
const RINGS = [5, 3, 1];
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/* ---------- stato ---------- */
let saved: string | null = null;
try { saved = localStorage.getItem('aqp-lang'); } catch { /* storage non disponibile */ }
let lang: Lang = saved === 'it' || saved === 'en' ? saved : navigator.language.startsWith('it') ? 'it' : 'en';
let mode: 'near' | 'desert' = 'near';
let data: Dataset | null = null;
let origin: LngLat | null = null;
let walk: Walk | null = null;
let isoEstimated = false;
let busy = false;
let geoFailed = false;
let desert: ReturnType<typeof findDesert> = null;
let job = new AbortController();

const t = () => strings[lang];
const active = () => (data?.pubs ?? []).filter((p) => p.confirmed || !$<HTMLInputElement>('#only').checked);
const num = (v: number, d = 0) => v.toLocaleString(lang, { maximumFractionDigits: d });
const pintNum = (p: number) => num(p, p < 10 ? 1 : 0);
const pintWord = (p: number) => (pintNum(p) === '1' ? t().pint : t().pints);
const dist = (m: number) => (m < 1000 ? `${num(Math.round(m / 10) * 10)} m` : `${num(m / 1000, m < 20_000 ? 1 : 0)} km`);
const mins = (p: number) => {
  const m = Math.max(1, Math.round((p * 119.5) / 60));
  return m < 60 ? `${m} min` : `${num(Math.floor(m / 60))} h ${m % 60} min`;
};

/** I testi di OSM sono scritti da chiunque: entrano nella pagina solo come testo. */
function el(tag: string, props: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
}
const html = (markup: string) => document.createRange().createContextualFragment(markup);
const link = (href: string, text: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
const editUrl = (p: Pub) => { const [type, id] = p.osm.split('/'); return `https://www.openstreetmap.org/edit?${type}=${id}`; };

/* ---------- mappa ---------- */
const [w, s, e, n] = bounds(italia);
const wide = matchMedia('(min-width: 800px)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let map: GLMap;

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
const scale = new PintScale();

const pin = (cls: string, svg: string, label: string) => {
  const box = el('div', { class: cls, role: 'img', 'aria-label': label });
  box.append(html(svg));
  return box;
};
let originMark: Marker | null = null;
let desertMark: Marker | null = null;

function startMap() {
  map = new GLMap({
    container: 'map', style: stout, bounds: [[w, s], [e, n]], fitBoundsOptions: { padding: 24 },
    maxBounds: [[-4, 30], [30, 52]], dragRotate: false, attributionControl: false, pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new AttributionControl({ compact: true, customAttribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://openmaptiles.org">OpenMapTiles</a>, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }), 'bottom-right');
  map.addControl(scale, 'top-left');

  return new Promise<void>((done) => map.once('style.load', () => {
    const before = 'street-name';
    map.addSource('iso', { type: 'geojson', data: empty });
    map.addSource('pubs', { type: 'geojson', data: empty });
    map.addLayer({ id: 'iso', type: 'fill', source: 'iso', paint: {
      'fill-color': ['match', ['get', 'pints'], 1, C.foam, 3, C.gold, '#050201'], 'fill-opacity': ['match', ['get', 'pints'], 1, 0.6, 3, 0.45, 0.6] } }, before);
    map.addLayer({ id: 'iso-line', type: 'line', source: 'iso', paint: { 'line-color': C.gold, 'line-width': 1.5 } }, before);
    map.addLayer({ id: 'pubs', type: 'circle', source: 'pubs', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 10, 5, 15, 9],
      'circle-color': ['case', ['get', 'confirmed'], C.foam, C.well],
      'circle-stroke-color': C.gold, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 1.2, 15, 2.5] } });
    map.on('click', (ev) => {
      const r = 8, { x, y } = ev.point;
      const hit = map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: ['pubs'] })[0];
      if (hit) return showPub(hit);
      if (mode === 'near' && data) setOrigin([ev.lngLat.lng, ev.lngLat.lat]);
    });
    map.on('mouseenter', 'pubs', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'pubs', () => (map.getCanvas().style.cursor = ''));
    done();
  }));
}

function showPub(f: MapGeoJSONFeature) {
  const p = data!.pubs.find((q) => q.osm === f.properties.osm);
  if (!p) return;
  const body = el('div', {}, el('strong', {}, p.name || t().noname), el('p', {}, p.confirmed ? t().confirmed : t().probable));
  if (p.address) body.append(el('p', {}, p.address));
  if (p.hours) body.append(el('p', {}, p.hours));
  body.append(link(editUrl(p), t().fix));
  new Popup({ maxWidth: '260px' }).setLngLat([p.lng, p.lat]).setDOMContent(body).addTo(map);
}

const setData = (id: string, g: FeatureCollection) => (map.getSource(id) as GeoJSONSource).setData(g);
function drawPubs() {
  setData('pubs', { type: 'FeatureCollection', features: active().map((p) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { osm: p.osm, confirmed: p.confirmed } })) });
}

/* ---------- la più vicina ---------- */
async function setOrigin(at: LngLat) {
  job.abort(); job = new AbortController();
  const { signal } = job;
  origin = at; walk = null; busy = true; geoFailed = false;
  originMark?.remove();
  originMark = new Marker({ element: pin('you', '<i></i>', t().you) }).setLngLat(at).addTo(map);
  setData('iso', empty);
  render();
  const pubs = active();
  const lat = 6 * METERS_PER_PINT / 111_000, lng = lat / Math.cos(at[1] * Math.PI / 180);
  map.fitBounds([[at[0] - lng, at[1] - lat], [at[0] + lng, at[1] + lat]], { padding: 16, animate: !calm.matches, duration: 1200 });
  try {
    const [route, areas] = await Promise.all([walkToNearest(pubs, at, signal), isochrones(at, RINGS, signal)]);
    if (signal.aborted) return;
    walk = route; isoEstimated = areas.estimated; busy = false;
    areas.data.features.sort((a, b) => b.properties!.pints - a.properties!.pints);
    setData('iso', areas.data);
    render();
    if (walk) {
      const { pub } = walk;
      map.fitBounds([
        [Math.min(at[0] - lng, pub.lng), Math.min(at[1] - lat, pub.lat)],
        [Math.max(at[0] + lng, pub.lng), Math.max(at[1] + lat, pub.lat)],
      ], { padding: 36, animate: !calm.matches, duration: 900 });
    }
  } catch (err) { if (!signal.aborted) throw err; }
}

/* ---------- il deserto ---------- */
function drawDesert() {
  desertMark?.remove(); desertMark = null;
  if (map.getLayer('heat')) { map.removeLayer('heat'); map.removeSource('heat'); }
  const pubs = active();
  desert = findDesert(italia, pubs);
  if (!desert) return;
  map.addSource('heat', { type: 'image', ...heatImage(italia, pubs, desert.meters) } as Parameters<GLMap['addSource']>[1] & Partial<ImageSource>);
  map.addLayer({ id: 'heat', type: 'raster', source: 'heat', paint: { 'raster-opacity': 0.85, 'raster-fade-duration': 0 } }, 'iso');
  desertMark = new Marker({ element: pin('dry', pintSvg(0), t().desertMark), anchor: 'bottom' }).setLngLat([desert.lng, desert.lat]).addTo(map);
}

function setMode(next: typeof mode) {
  mode = next;
  if (!data) return render();
  const near = mode === 'near';
  if (near) {
    desertMark?.remove();
    if (map.getLayer('heat')) { map.removeLayer('heat'); map.removeSource('heat'); }
    if (origin) return void setOrigin(origin);
  } else {
    job.abort(); busy = false;
    originMark?.remove(); setData('iso', empty);
    drawDesert();
  }
  map.fitBounds([[w, s], [e, n]], { padding: { top: 24, left: 24, right: 24, bottom: 48 }, animate: !calm.matches });
  render();
}

/* ---------- pannello ---------- */
function render() {
  document.documentElement.lang = lang;
  document.title = t().title;
  for (const node of document.querySelectorAll<HTMLElement>('[data-t]')) node.textContent = t()[node.dataset.t as 'title'];
  $('#lang').textContent = t().other;
  $('#lang').lang = lang === 'it' ? 'en' : 'it';
  for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('#actions').hidden = mode !== 'near';
  $('#panel').inert = !data;
  if (!data) return;
  const ok = data.pubs.filter((p) => p.confirmed).length;
  $('#data').textContent = t().data(ok, data.pubs.length - ok, data.updated.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' }));

  const out = $('#answer');
  const big = (p: number) => el('p', { class: 'big' }, el('b', {}, pintNum(p)), ` ${pintWord(p)}`);
  out.replaceChildren();
  if (geoFailed && mode === 'near') out.append(el('p', { class: 'warn' }, t().geoError));
  if (!active().length) return out.append(el('p', { class: 'warn' }, t().noPubs), el('p', {}, t().noPubsAdd));

  if (mode === 'desert' && desert) {
    const p = metersToPints(desert.meters), at = `${desert.lat.toFixed(3)}, ${desert.lng.toFixed(3)}`;
    return out.append(el('p', {}, t().desertIntro), big(p), el('p', {}, t().desertResult(dist(desert.meters)) + '.'),
      el('p', { class: 'small' }, `${t().desertCoords} `, link(`https://www.openstreetmap.org/?mlat=${desert.lat}&mlon=${desert.lng}#map=12/${desert.lat}/${desert.lng}`, at), `. ${t().heat}`));
  }
  if (!origin) return out.append(el('p', {}, t().intro), el('p', { class: 'tap' }, t().tap));
  if (busy) return out.append(el('p', { class: 'big wait' }, t().walking));
  if (!walk) return;

  const { pub } = walk;
  out.append(big(walk.pints), html(pintRow(walk.pints)),
    el('p', {}, `${t().to} `, el('strong', {}, pub.name || t().noname)),
    el('p', { class: pub.confirmed ? 'small yes' : 'small maybe' }, pub.confirmed ? t().confirmed : t().probable),
    el('p', { class: 'small' }, `${t().walk(mins(walk.pints), dist(walk.meters))}. ${walk.estimated ? t().estimated + '. ' : ''}${walk.pints > 60 ? t().far : ''}`),
    el('p', { class: 'links' },
      link(`https://www.openstreetmap.org/directions?engine=fossgis_valhalla_foot&route=${origin[1].toFixed(5)},${origin[0].toFixed(5)};${pub.lat},${pub.lng}`, t().directions),
      link(editUrl(pub), t().fix)));
  const key = el('p', { class: 'legend' }, t().legend);
  for (const r of [...RINGS].reverse()) key.append(el('span', { class: `r${r}` }, `${r} ${r === 1 ? t().pint : t().pints}`));
  out.append(key);
  if (isoEstimated) out.append(el('p', { class: 'small' }, t().isoEstimated));
}

function refresh() {
  if (!data) return render();
  drawPubs();
  if (mode === 'desert') { drawDesert(); render(); } else if (origin) setOrigin(origin); else render();
}

/* ---------- avvio ---------- */
async function boot() {
  const loader = $('#loader');
  loader.hidden = false;
  loader.replaceChildren(html(pintSvg(1, 'pour')), el('p', { class: 'loud' }, t().loading), el('p', {}, t().loadingNote));
  try {
    data = await loadPubs();
    await ready;
    drawPubs(); render();
    map.resize();
    map.fitBounds([[w, s], [e, n]], { padding: { top: 24, left: 24, right: 24, bottom: 48 }, animate: false });
    loader.hidden = true;
  } catch (err) {
    console.error(err);
    const again = el('button', { type: 'button', class: 'primary' }, t().retry);
    again.addEventListener('click', boot);
    loader.replaceChildren(html(pintSvg(0)), el('p', { class: 'loud' }, t().loadError), again);
  }
}

$('#lang').addEventListener('click', () => {
  lang = lang === 'it' ? 'en' : 'it';
  try { localStorage.setItem('aqp-lang', lang); } catch { /* storage non disponibile */ }
  scale.draw(); render();
});
document.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode as typeof mode)));
$('#only').addEventListener('change', refresh);
$('#center').addEventListener('click', () => { const c = map.getCenter(); setOrigin([c.lng, c.lat]); });
$('#locate').addEventListener('click', () => {
  const fail = () => { geoFailed = true; render(); };
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition((p) => setOrigin([p.coords.longitude, p.coords.latitude]), fail, { timeout: 10_000, maximumAge: 60_000 });
});
wide.addEventListener('change', () => map?.resize());

render();
let ready: Promise<void>;
try {
  ready = startMap();
  boot();
} catch (err) {
  console.error(err);
  $('#loader').replaceChildren(el('p', { class: 'loud' }, t().noWebgl));
}
