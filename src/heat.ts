import type { MultiPolygon } from 'geojson';
import { bounds, contains, distanceToNearest, type Located } from './geo';

const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const unmerc = (y: number) => (Math.atan(Math.exp(y)) * 360) / Math.PI - 90;

/** Superficie delle distanze, campionata in Mercatore così combacia con la mappa. */
export function heatImage(area: MultiPolygon, items: Located[], max: number) {
  const [w, s, e, n] = bounds(area);
  const W = 260, y0 = merc(n), y1 = merc(s);
  const H = Math.round((W * (y0 - y1)) / ((e - w) * Math.PI / 180));
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  // Dal nero della birra alla schiuma.
  const ramp = [[18, 9, 6], [92, 34, 22], [208, 160, 74], [243, 227, 195]];
  for (let j = 0; j < H; j++) {
    const lat = unmerc(y0 + ((y1 - y0) * (j + 0.5)) / H);
    for (let i = 0; i < W; i++) {
      const lng = w + ((e - w) * (i + 0.5)) / W;
      if (!contains(area, lng, lat)) continue;
      const v = Math.min(0.9999, distanceToNearest(items, lng, lat) / max) * 3;
      const k = Math.floor(v), f = v - k, o = (j * W + i) * 4;
      for (let c = 0; c < 3; c++) img.data[o + c] = ramp[k][c] + (ramp[k + 1][c] - ramp[k][c]) * f;
      img.data[o + 3] = 225;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { url: canvas.toDataURL(), coordinates: [[w, n], [e, n], [e, s], [w, s]] as [[number, number], [number, number], [number, number], [number, number]] };
}
