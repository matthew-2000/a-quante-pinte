import '@fontsource-variable/bricolage-grotesque';
import 'maplibre-gl/dist/maplibre-gl.css';
import './app.css';
import { AttributionControl, Map as GLMap, Marker, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource, type IControl, type MapGeoJSONFeature } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { FeatureCollection, MultiPolygon } from 'geojson';
import italiaJson from './italia.json';
import { METERS_PER_PINT, bounds, findDesert, haversine, metersToPints, nearest, pintTicks, type Desert, type LngLat } from './geo';
import { heatImage } from './heat';
import { clock, dayName, openStatus } from './hours';
import { strings, type Lang } from './i18n';
import { pintRow, pintSvg } from './pint';
import { findAddress, isochrones, loadComuni, loadPubs, matchPlaces, samePlace, walkToNearest, type Dataset, type Place, type Pub, type Walk } from './services';
import { C, stout } from './style';

setWorkerUrl(workerUrl);
const italia = (italiaJson as any).geometries[0] as MultiPolygon;
const RINGS = [5, 3, 1];
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/* ---------- stato ---------- */
let saved: string | null = null;
try { saved = localStorage.getItem('aqp-lang'); } catch { /* storage non disponibile */ }
const asked = new URLSearchParams(location.search).get('lang');
let lang: Lang = asked === 'it' || asked === 'en' ? asked : saved === 'it' || saved === 'en' ? saved : navigator.language.startsWith('it') ? 'it' : 'en';
let mode: 'near' | 'desert' = 'near';
let data: Dataset | null = null;
let origin: LngLat | null = null;
let walk: Walk | null = null;
let isoEstimated = false;
let busy = false;
let geoFailed = false;
let originName = '';
let desertAll = false;
let folded = false;
type DesertView = { spot: Desert; town: string; image?: ReturnType<typeof heatImage> };
const deserts = new Map<boolean, DesertView | null>();
let job = new AbortController();

const t = () => strings[lang];
const pubsFor = (all: boolean) => (data?.pubs ?? []).filter((p) => p.confirmed || all);
const active = () => pubsFor(mode === 'desert' ? desertAll : !$<HTMLInputElement>('#only').checked);
const num = (v: number, d = 0) => v.toLocaleString(lang, { maximumFractionDigits: d });
const pintNum = (p: number) => num(p, p < 10 ? 1 : 0);
const inPints = (p: number) => `${pintNum(p)} ${pintWord(p)}`;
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
    map.on('click', (ev) => {
      const r = 8, { x, y } = ev.point;
      // Con l'Italia intera i pub sono fitti: lì un tocco sceglie sempre il punto di partenza.
      const pick = mode === 'desert' || map.getZoom() >= 9;
      const hit = pick && map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: ['pubs'] })[0];
      if (hit) return showPub(hit);
      if (mode === 'near' && data) setOrigin([ev.lngLat.lng, ev.lngLat.lat]);
    });
    map.on('zoomend', thinTicks);
    map.on('mouseenter', 'pubs', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'pubs', () => (map.getCanvas().style.cursor = ''));
    done();
  }));
}

function hoursText(p: Pub): string {
  const st = openStatus(p.open, data!.updated);
  if (!st) return p.hours;
  if (!st.until) return st.open ? t().openNow : t().closed;
  return (st.open ? t().openUntil : t().opensAt)(clock(st.until, lang), dayName(st.until, lang));
}

let popup: Popup | null = null;
function showPub(f: MapGeoJSONFeature) {
  const p = data!.pubs.find((q) => q.osm === f.properties.osm);
  if (!p) return;
  const body = el('div', {}, el('strong', {}, p.name || t().noname), el('p', {}, p.confirmed ? t().confirmed : t().probable));
  if (p.address) body.append(el('p', {}, p.address));
  const hours = hoursText(p);
  if (hours) body.append(el('p', {}, hours));
  body.append(link(editUrl(p), t().fix));
  popup?.remove();
  popup = new Popup({ maxWidth: '260px' }).setLngLat([p.lng, p.lat]).setDOMContent(body).addTo(map);
}

const setData = (id: string, g: FeatureCollection) => (map.getSource(id) as GeoJSONSource).setData(g);
function drawPubs() {
  setData('pubs', { type: 'FeatureCollection', features: active().map((p) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { osm: p.osm, confirmed: p.confirmed } })) });
}

/* ---------- la più vicina ---------- */
function drawRoute() {
  if (!walk) { setData('route', empty); setData('ticks', empty); return; }
  setData('route', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { straight: walk.estimated }, geometry: { type: 'LineString', coordinates: walk.path } }] });
  setData('ticks', { type: 'FeatureCollection', features: pintTicks(walk.path, walk.pints).map(({ at, pint }) => ({
    type: 'Feature', properties: { pint }, geometry: { type: 'Point', coordinates: at } })) });
  thinTicks();
}

/** Mostra solo le tacche che ci stanno: almeno 24 pixel l'una dall'altra. */
function thinTicks() {
  if (!walk) return;
  const px = walk.path.map((p) => map.project(p));
  const length = px.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - px[i].x, p.y - px[i].y), 0);
  const every = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((k) => (length / walk!.pints) * k >= 24) ?? 1000;
  for (const id of ['ticks', 'tick-n']) map.setFilter(id, ['==', ['%', ['get', 'pint'], every], 0]);
}

const writeHash = (hash: string) => history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);

async function setOrigin(at: LngLat, name = '') {
  job.abort(); job = new AbortController();
  const { signal } = job;
  origin = at; originName = name; walk = null; busy = true; geoFailed = false;
  popup?.remove();
  drawRoute();
  writeHash(`#${at[1].toFixed(4)},${at[0].toFixed(4)}`);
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
    drawRoute();
    render();
    if (walk) {
      const xs = walk.path.map((p) => p[0]), ys = walk.path.map((p) => p[1]);
      map.fitBounds([
        [Math.min(at[0] - lng, ...xs), Math.min(at[1] - lat, ...ys)],
        [Math.max(at[0] + lng, ...xs), Math.max(at[1] + lat, ...ys)],
      ], { padding: 36, animate: !calm.matches, duration: 900 });
    }
  } catch (err) { if (!signal.aborted) throw err; }
}

/* ---------- il deserto ---------- */
function clearDesert() {
  desertMark?.remove(); desertMark = null;
  if (map.getLayer('heat')) { map.removeLayer('heat'); map.removeSource('heat'); }
}

/** I due deserti si calcolano una volta sola, il nome del comune arriva dopo. */
function computeDeserts() {
  for (const all of [false, true]) {
    if (deserts.has(all)) continue;
    const spot = findDesert(italia, pubsFor(all));
    deserts.set(all, spot && { spot, town: '' });
  }
  loadComuni().then((list) => {
    for (const view of deserts.values()) {
      if (view) view.town = nearest(list.map((p) => ({ ...p, lng: p.at[0], lat: p.at[1] })), [view.spot.lng, view.spot.lat])[0].item.name;
    }
    if (mode === 'desert') render();
  }).catch(() => { /* restano le coordinate */ });
}

function drawDesert() {
  clearDesert();
  computeDeserts();
  writeHash(desertAll ? '#deserto-tutti' : '#deserto');
  const view = deserts.get(desertAll);
  if (!view) return;
  view.image ??= heatImage(italia, active(), view.spot.meters);
  map.addSource('heat', { type: 'image', ...view.image });
  map.addLayer({ id: 'heat', type: 'raster', source: 'heat', paint: { 'raster-opacity': 0.85, 'raster-fade-duration': 0 } }, 'iso');
  desertMark = new Marker({ element: pin('dry', pintSvg(0), t().desertMark), anchor: 'bottom' }).setLngLat([view.spot.lng, view.spot.lat]).addTo(map);
}

function setMode(next: typeof mode) {
  mode = next;
  popup?.remove();
  if (!data) return render();
  const near = mode === 'near';
  if (near) {
    clearDesert();
    writeHash('');
    drawPubs();
    if (origin) return void setOrigin(origin, originName);
  } else {
    job.abort(); busy = false;
    originMark?.remove(); setData('iso', empty);
    setData('route', empty); setData('ticks', empty);
    drawPubs(); drawDesert();
  }
  map.fitBounds([[w, s], [e, n]], { padding: { top: 24, left: 24, right: 24, bottom: 48 }, animate: !calm.matches, duration: 900 });
  render();
}

/* ---------- condivisione e ricerca ---------- */
function shareButton(text: string) {
  const b = el('button', { type: 'button', class: 'as-link' }, t().share);
  b.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}${lang === 'en' ? '?lang=en' : ''}${location.hash}`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: t().title, text, url }); return; } catch (err) { if ((err as Error).name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(`${text} ${url}`); b.textContent = t().copied; }
    catch { b.replaceWith(el('span', {}, `${t().copyThis} ${url}`)); }
  });
  return b;
}

const input = $<HTMLInputElement>('#q'), found = $('#found'), note = $('#note');
let typed = 0;
function choose(p: Place) {
  typed++;
  input.value = ''; found.replaceChildren(); note.textContent = '';
  input.blur();
  if (data) setOrigin(p.at, p.name);
}
const option = (label: string, small: string, go: () => void) => {
  const b = el('button', { type: 'button' }, label, ...(small ? [el('small', {}, small)] : []));
  b.addEventListener('click', go);
  return el('li', {}, b);
};
async function suggest() {
  const mine = ++typed, q = input.value.trim();
  note.textContent = '';
  if (q.length < 2) { found.replaceChildren(); return []; }
  const list = matchPlaces(await loadComuni().catch(() => []), q);
  if (mine !== typed) return [];
  found.replaceChildren(...list.map((p) => option(p.name, p.note, () => choose(p))), option(t().asAddress(q), '', () => address(q)));
  return list;
}
async function address(q: string) {
  const mine = ++typed;
  found.replaceChildren(); note.textContent = t().searching;
  try {
    const list = await findAddress(q, lang);
    if (mine !== typed) return;
    if (list.length === 1) return choose(list[0]);
    note.textContent = list.length ? '' : t().notFound;
    found.replaceChildren(...list.map((p) => option(p.name, p.note, () => choose(p))));
  } catch { if (mine === typed) note.textContent = t().searchError; }
}

/* ---------- pannello ---------- */
function render() {
  document.documentElement.lang = lang;
  document.title = t().title;
  for (const node of document.querySelectorAll<HTMLElement>('[data-t]')) node.textContent = t()[node.dataset.t as 'title'];
  $('#lang').textContent = t().other;
  $('#lang').lang = lang === 'it' ? 'en' : 'it';
  for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('#actions').hidden = $('#filter').hidden = mode !== 'near';
  $<HTMLInputElement>('#q').placeholder = t().searchHint;
  $<HTMLAnchorElement>('#how').href = t().howUrl;
  $('#fold').textContent = folded ? t().show : t().hide;
  $('#fold').setAttribute('aria-expanded', String(!folded));
  $('#panel').classList.toggle('folded', folded);
  $('#panel').inert = !data;
  if (!data) return;
  const ok = data.pubs.filter((p) => p.confirmed).length;
  $('#data').textContent = t().data(ok, data.pubs.length - ok, data.updated.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' }));

  const out = $('#answer'), peek = $('#peek');
  const view = deserts.get(desertAll);
  peek.hidden = !folded;
  peek.textContent = mode === 'desert' && view ? `${inPints(metersToPints(view.spot.meters))}. ${t().nearTown} ${view.town}`
    : busy ? t().walking : walk && origin ? `${inPints(walk.pints)} ${t().to} ${walk.pub.name || t().noname}` : t().tap;
  const big = (p: number) => el('p', { class: 'big' }, el('b', {}, pintNum(p)), ` ${pintWord(p)}`);
  out.replaceChildren();
  if (geoFailed && mode === 'near') out.append(el('p', { class: 'warn' }, t().geoError));
  if (!active().length) return out.append(el('p', { class: 'warn' }, t().noPubs), el('p', {}, t().noPubsAdd));

  if (mode === 'desert') {
    if (!view) return;
    const { spot, town } = view;
    const where = link(`https://www.openstreetmap.org/?mlat=${spot.lat}&mlon=${spot.lng}#map=12/${spot.lat}/${spot.lng}`, town || `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`);
    const choices = el('div', { class: 'choices' });
    for (const all of [false, true]) {
      const v = deserts.get(all);
      if (!v) continue;
      const b = el('button', { type: 'button', 'aria-pressed': String(all === desertAll) }, el('span', {}, all ? t().desertAll : t().desertOk), el('strong', {}, inPints(metersToPints(v.spot.meters))), el('small', {}, v.town));
      b.addEventListener('click', () => { desertAll = all; popup?.remove(); drawPubs(); drawDesert(); render(); });
      choices.append(b);
    }
    return out.append(el('p', {}, t().desertIntro), big(metersToPints(spot.meters)), el('p', {}, t().desertResult(dist(spot.meters)) + '.'),
      el('p', { class: 'small' }, `${t().nearTown} `, where, `. ${t().heat}`), choices, el('p', { class: 'small' }, t().desertWhy),
      el('p', { class: 'links' }, shareButton(t().shareDesert(inPints(metersToPints(spot.meters)), town))));
  }
  if (!origin) return out.append(el('p', {}, t().intro), el('p', { class: 'tap' }, t().tap));
  if (busy) return out.append(el('p', { class: 'big wait' }, t().walking));
  if (!walk) return;

  const { pub } = walk;
  const hours = hoursText(pub);
  if (originName) out.append(el('p', { class: 'small' }, `${t().from} ${originName}`));
  out.append(big(walk.pints), html(pintRow(walk.pints)),
    el('p', {}, `${t().to} `, el('strong', {}, pub.name || t().noname)),
    el('p', { class: pub.confirmed ? 'small yes' : 'small maybe' }, pub.confirmed ? t().confirmed : t().probable),
    el('p', { class: 'small' }, `${t().walk(mins(walk.pints), dist(walk.meters))}. ${walk.estimated ? t().estimated + '. ' : ''}${walk.pints > 60 ? t().far : ''}`),
    ...(hours ? [el('p', { class: 'small' }, hours)] : []),
    el('p', { class: 'links' }, shareButton(t().shareNear(inPints(walk.pints), pub.name || t().noname)),
      link(`https://www.openstreetmap.org/directions?engine=fossgis_valhalla_foot&route=${origin[1].toFixed(5)},${origin[0].toFixed(5)};${pub.lat},${pub.lng}`, t().directions),
      link(editUrl(pub), t().fix)));
  // Oltre le 40 pinte la mappa è troppo larga per leggere le aree.
  if (walk.pints > 40) return;
  const key = el('p', { class: 'legend' }, t().legend);
  for (const r of [...RINGS].reverse()) key.append(el('span', { class: `r${r}` }, `${r} ${r === 1 ? t().pint : t().pints}`));
  out.append(key);
  if (isoEstimated) out.append(el('p', { class: 'small' }, t().isoEstimated));
}

function refresh() {
  if (!data) return render();
  drawPubs();
  if (origin) setOrigin(origin, originName); else render();
}

/** #lat,lng riapre un punto; #deserto e #deserto-tutti aprono il deserto. */
function readHash(): boolean {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash === 'deserto' || hash === 'deserto-tutti') { desertAll = hash === 'deserto-tutti'; setMode('desert'); return true; }
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(hash);
  if (!m) return false;
  const lat = +m[1], lng = +m[2];
  if (lat < 35 || lat > 48 || lng < 6 || lng > 19) return false;
  if (mode !== 'near') { mode = 'near'; clearDesert(); drawPubs(); }
  setOrigin([lng, lat]);
  return true;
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
    readHash();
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
$('#fold').addEventListener('click', () => { folded = !folded; render(); });
input.addEventListener('input', suggest);
$('#search').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const q = input.value.trim();
  if (q.length < 2) return input.focus();
  const list = await suggest();
  if (list[0] && (samePlace(list[0].name, q) || !/[\d,]|\s/.test(q))) choose(list[0]); else address(q);
});
window.addEventListener('hashchange', () => { if (data) readHash(); });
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
