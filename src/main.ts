import '@fontsource-variable/bricolage-grotesque';
import 'maplibre-gl/dist/maplibre-gl.css';
import './app.css';
import { showPub } from './card';
import { clearDesert, drawDesert } from './desert';
import { $, el, html } from './dom';
import { pick, startForm } from './form';
import { t } from './format';
import { followLive, loadData, refresh } from './live';
import { closePopup, drawPubs, fitItaly, map, pubAt, scale, startMap } from './map';
import { hideNear, setOrigin, thinTicks } from './near';
import { render } from './panel';
import { pintSvg } from './pint';
import { fromPub } from './reports';
import { startSearch } from './search';
import { changed, onChange, state, writeHash } from './state';

function setMode(next: typeof state.mode) {
  state.mode = next;
  closePopup();
  if (!state.data) return changed();
  const near = state.mode === 'near';
  if (near) {
    clearDesert();
    writeHash('');
    drawPubs();
    if (state.origin) return void setOrigin(state.origin, state.originName);
  } else {
    hideNear();
    drawPubs(); drawDesert();
  }
  fitItaly();
  changed();
}

/** #lat,lng riapre un punto; #deserto e #deserto-tutti aprono il deserto. */
function readHash(): boolean {
  const hash = location.hash.slice(1).replace(/%2C/i, ',');
  if (hash === 'deserto' || hash === 'deserto-tutti') { state.desertAll = hash === 'deserto-tutti'; setMode('desert'); return true; }
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(hash);
  if (!m) return false;
  const lat = +m[1], lng = +m[2];
  if (lat < 35 || lat > 48 || lng < 6 || lng > 19) return false;
  if (state.mode !== 'near') { state.mode = 'near'; clearDesert(); drawPubs(); }
  setOrigin([lng, lat]);
  return true;
}

/* ---------- avvio ---------- */
async function boot() {
  const loader = $('#loader');
  loader.hidden = false;
  loader.replaceChildren(html(pintSvg(1, 'pour')), el('p', { class: 'loud' }, t().loading), el('p', {}, t().loadingNote));
  try {
    await loadData();
    await ready;
    drawPubs(); changed();
    map.resize();
    fitItaly(false);
    loader.hidden = true;
    readHash();
    followLive();
  } catch (err) {
    console.error(err);
    const again = el('button', { type: 'button', class: 'primary' }, t().retry);
    again.addEventListener('click', boot);
    loader.replaceChildren(html(pintSvg(0)), el('p', { class: 'loud' }, t().loadError), again);
  }
}

$('#lang').addEventListener('click', () => {
  state.lang = state.lang === 'it' ? 'en' : 'it';
  try { localStorage.setItem('aqp-lang', state.lang); } catch { /* storage non disponibile */ }
  scale.draw(); changed();
});
document.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode as typeof state.mode)));
$('#only').addEventListener('change', (ev) => { state.onlyConfirmed = (ev.target as HTMLInputElement).checked; closePopup(); refresh(); });
$('#skip').addEventListener('change', (ev) => { state.skipNoDraft = (ev.target as HTMLInputElement).checked; closePopup(); refresh(); });
$('#fold').addEventListener('click', () => { state.folded = !state.folded; changed(); });
window.addEventListener('hashchange', () => { if (state.data) readHash(); });
$('#center').addEventListener('click', () => { const c = map.getCenter(); setOrigin([c.lng, c.lat]); });
$('#locate').addEventListener('click', () => {
  const fail = () => { state.geoFailed = true; changed(); };
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition((p) => setOrigin([p.coords.longitude, p.coords.latitude]), fail, { timeout: 10_000, maximumAge: 60_000 });
});

// Firefox ripristina le spunte quando si ricarica la pagina.
state.onlyConfirmed = $<HTMLInputElement>('#only').checked;
state.skipNoDraft = $<HTMLInputElement>('#skip').checked;
onChange(render);
startSearch();
startForm();
render();
let ready: Promise<void>;
try {
  ready = startMap();
  map.on('click', (ev) => {
    // Con l'Italia intera i pub sono fitti: lì un tocco sceglie sempre il punto di partenza.
    const pub = state.mode === 'desert' || map.getZoom() >= 9 ? pubAt(ev.point) : undefined;
    if (state.reporting) return pick([ev.lngLat.lng, ev.lngLat.lat], pub && fromPub(pub));
    if (pub) showPub(pub);
    else if (state.mode === 'near' && state.data) setOrigin([ev.lngLat.lng, ev.lngLat.lat]);
  });
  map.on('zoomend', thinTicks);
  boot();
} catch (err) {
  console.error(err);
  $('#loader').replaceChildren(el('p', { class: 'loud' }, t().noWebgl));
}
