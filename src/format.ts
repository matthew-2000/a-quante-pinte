import { PINT_SECONDS } from './geo';
import { clock, dayName, openStatus } from './hours';
import { strings } from './i18n';
import { SERVICES } from './reports';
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

/** L'editor di OSM sul locale, oppure sul punto in cui aggiungerlo. */
export const editUrl = (p: Pub) => { const [type, id] = p.osm.split('/'); return `https://www.openstreetmap.org/edit${id ? `?${type}=${id}` : `#map=19/${p.lat}/${p.lng}`}`; };

export const longDate = (d: Date) => d.toLocaleDateString(state.lang, { day: 'numeric', month: 'long', year: 'numeric' });

/** Cosa si sa di un locale: una frase per fonte, perché non pesano allo stesso modo. */
export function facts(p: Pub): { text: string; mark?: 'yes' | 'maybe' | 'gone' }[] {
  const r = p.report, out: ReturnType<typeof facts> = [];
  if (p.gone) out.push({ text: t().gone(r!.gone, r!.n), mark: 'gone' });
  if (p.listed) out.push({ text: p.tagged ? t().confirmed : t().probable, ...(p.gone ? {} : { mark: p.tagged ? 'yes' : 'maybe' }) });
  if (r?.n && !p.gone) out.push({ text: r.status === 'confirmed' ? t().confirmedBy(r.n) : t().unverified(r.n), mark: r.status === 'confirmed' ? 'yes' : 'maybe' });
  out.push({ text: r?.n ? t().serves(SERVICES.filter((s) => r[s]).map((s) => `${t().services[s].toLowerCase()} (${r[s]})`).join(', ')) : t().servesUnknown });
  if (r?.last) out.push({ text: t().last(longDate(new Date(`${r.last}T12:00`))) + (r.stale ? ` ${t().stale}` : '') });
  if (r?.gone && !p.gone) out.push({ text: t().doubts(r.gone) });
  return out;
}
