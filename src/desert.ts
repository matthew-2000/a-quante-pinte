import type { Marker } from 'maplibre-gl';
import { t } from './format';
import { findDesert, nearest, type Desert } from './geo';
import { heatImage } from './heat';
import { closePopup, drawPubs, italia, map, marker } from './map';
import { pintSvg } from './pint';
import { loadComuni } from './services';
import { activePubs, changed, pubsFor, state, writeHash } from './state';

type DesertView = { spot: Desert; town: string; image?: ReturnType<typeof heatImage> };
/** false: solo confermati. true: anche i probabili. */
export const deserts = new Map<boolean, DesertView | null>();
let desertMark: Marker | null = null;

export function clearDesert() {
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
    if (state.mode === 'desert') changed();
  }).catch(() => { /* restano le coordinate */ });
}

export function drawDesert() {
  clearDesert();
  computeDeserts();
  writeHash(state.desertAll ? '#deserto-tutti' : '#deserto');
  const view = deserts.get(state.desertAll);
  if (!view) return;
  view.image ??= heatImage(italia, activePubs(), view.spot.meters);
  map.addSource('heat', { type: 'image', ...view.image });
  map.addLayer({ id: 'heat', type: 'raster', source: 'heat', paint: { 'raster-opacity': 0.85, 'raster-fade-duration': 0 } }, 'iso');
  desertMark = marker('dry', pintSvg(0), t().desertMark, [view.spot.lng, view.spot.lat], 'bottom');
}

export function chooseDesert(all: boolean) {
  state.desertAll = all;
  closePopup(); drawPubs(); drawDesert(); changed();
}
