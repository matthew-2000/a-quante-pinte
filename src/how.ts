import '@fontsource-variable/bricolage-grotesque';
import './how.css';
import type { MultiPolygon } from 'geojson';
import italiaJson from './italia.json';
import { bounds, findDesert, metersToPints, type Cell, type Desert } from './geo';
import { mergeReports } from './reports';
import { loadPubs } from './services';
import { liveReports, savedReports } from './supabase';

const italia = (italiaJson as any).geometries[0] as MultiPolygon;
const lang = document.documentElement.lang === 'it' ? 'it' : 'en';
const num = (v: number) => Math.round(v).toLocaleString(lang);
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const TOL = 250;

const text = {
  it: {
    step: (i: number, n: number) => `Passo ${i} di ${n}`,
    state: (side: string, cells: string, kept: string, km: string, pints: string) => `Celle da ${side}. Ne guardo ${cells}, ne tengo ${kept}. Il candidato migliore è a ${km} km, ${pints} pinte.`,
    done: (cells: string, grid: string) => `Trovato con ${cells} celle in tutto. Una griglia con la stessa precisione ne chiederebbe circa ${grid}.`,
    data: (ok: string, maybe: string) => `Oggi i locali confermati sono ${ok}, quelli probabili ${maybe}.`,
    fail: 'I dati di OpenStreetMap non sono arrivati. Ricarica la pagina per riprovare.',
  },
  en: {
    step: (i: number, n: number) => `Step ${i} of ${n}`,
    state: (side: string, cells: string, kept: string, km: string, pints: string) => `Cells of ${side}. I look at ${cells} and keep ${kept}. The best candidate is ${km} km away, ${pints} pints.`,
    done: (cells: string, grid: string) => `Found with ${cells} cells in all. A grid with the same precision would need about ${grid}.`,
    data: (ok: string, maybe: string) => `Today there are ${ok} confirmed places and ${maybe} likely ones.`,
    fail: 'OpenStreetMap data did not arrive. Reload the page to try again.',
  },
}[lang];

const [w, s, e, n] = bounds(italia);
const merc = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;
const canvas = $<HTMLCanvasElement>('#cells');
const ctx = canvas.getContext('2d')!;

async function start() {
  const [{ pubs: osm }, live, saved] = await Promise.all([loadPubs(), liveReports(), savedReports()]);
  const pubs = mergeReports(osm, (live ?? saved)?.places ?? []).filter((p) => !p.gone);
  const ok = pubs.filter((p) => p.confirmed);
  $('#today').textContent = text.data(num(ok.length), num(pubs.length - ok.length));

  const levels: { cells: Cell[]; best: Desert }[] = [];
  findDesert(italia, ok, TOL, (cells, best) => levels.push({ cells: [...cells], best: { ...best } }));
  const total = levels.reduce((a, l) => a + l.cells.length, 0);
  // Per garantire la stessa tolleranza ogni punto deve stare entro 250 m da un nodo: passo 250·√2, su circa 300.000 km².
  const grid = 300_000e6 / (TOL * Math.SQRT2) ** 2;
  let i = 0;

  const draw = () => {
    const { cells, best } = levels[i];
    const W = canvas.clientWidth, k = W / (e - w), H = (merc(n) - merc(s)) * k, dpr = Math.min(2, devicePixelRatio);
    canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (x: number) => (x - w) * k, Y = (y: number) => (merc(n) - merc(y)) * k;
    ctx.beginPath();
    for (const poly of italia.coordinates) poly[0].forEach(([x, y], j) => (j ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.fillStyle = '#26150e'; ctx.fill();
    const kept = cells.filter((c) => c.max > best.meters + TOL);
    const paint = (list: Cell[], color: string) => {
      for (const c of list) {
        const size = Math.max(3, 2 * c.h * k), y0 = Y(c.y + c.h), hh = Math.max(3, Y(c.y - c.h) - y0);
        ctx.fillStyle = color;
        ctx.fillRect(X(c.x) - size / 2, y0, size, hh);
        if (size > 6) { ctx.strokeStyle = '#120906'; ctx.lineWidth = 1; ctx.strokeRect(X(c.x) - size / 2, y0, size, hh); }
      }
    };
    // Le celle scartate nei passi precedenti restano sulla mappa.
    for (const l of levels.slice(0, i + 1)) paint(l.cells.filter((c) => c.max <= l.best.meters + TOL), 'rgba(143,47,32,.45)');
    paint(kept, 'rgba(208,160,74,.8)');
    ctx.fillStyle = '#f3e3c3';
    for (const p of ok) { ctx.beginPath(); ctx.arc(X(p.lng), Y(p.lat), 2.5, 0, 7); ctx.fill(); }
    ctx.beginPath(); ctx.arc(X(best.lng), Y(best.lat), 9, 0, 7); ctx.strokeStyle = '#f3e3c3'; ctx.lineWidth = 3; ctx.stroke();

    const side = 2 * cells[0].h * 111;
    $('#step').textContent = text.step(i + 1, levels.length);
    $('#state').textContent = text.state(side >= 2 ? `${num(side)} km` : `${num(side * 1000)} m`, num(cells.length), num(kept.length), num(best.meters / 1000), num(metersToPints(best.meters)))
      + (i === levels.length - 1 ? ` ${text.done(num(total), num(Math.round(grid / 1e5) * 1e5))}` : '');
    $<HTMLButtonElement>('#prev').disabled = i === 0;
    $<HTMLButtonElement>('#next').disabled = i === levels.length - 1;
  };
  $('#prev').addEventListener('click', () => { i--; draw(); });
  $('#next').addEventListener('click', () => { i++; draw(); });
  addEventListener('resize', draw);
  $('#demo').hidden = false;
  draw();
}
start().catch((err) => { console.error(err); $('#today').textContent = text.fail; });
