import { PINT_SECONDS } from './geo';
import { clock, dayName, openStatus } from './hours';
import { strings } from './i18n';
import type { Pub } from './services';
import { state } from './state';

export const t = () => strings[state.lang];
export const num = (v: number, d = 0) => v.toLocaleString(state.lang, { maximumFractionDigits: d });
export const pintNum = (p: number) => num(p, p < 10 ? 1 : 0);
export const inPints = (p: number) => `${pintNum(p)} ${pintWord(p)}`;
export const pintWord = (p: number) => (pintNum(p) === '1' ? t().pint : t().pints);
export const dist = (m: number) => (m < 1000 ? `${num(Math.round(m / 10) * 10)} m` : `${num(m / 1000, m < 20_000 ? 1 : 0)} km`);
export const mins = (p: number) => {
  const m = Math.max(1, Math.round((p * PINT_SECONDS) / 60));
  return m < 60 ? `${m} min` : `${num(Math.floor(m / 60))} h ${m % 60} min`;
};

export function hoursText(p: Pub): string {
  const st = openStatus(p.open, state.data!.updated);
  if (!st) return p.hours;
  if (!st.until) return st.open ? t().openNow : t().closed;
  return (st.open ? t().openUntil : t().opensAt)(clock(st.until, state.lang), dayName(st.until, state.lang));
}

export const editUrl = (p: Pub) => { const [type, id] = p.osm.split('/'); return `https://www.openstreetmap.org/edit?${type}=${id}`; };
