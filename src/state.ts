import type { LngLat } from './geo';
import type { Lang } from './i18n';
import type { Dataset, Pub, Walk } from './services';

let saved: string | null = null;
try { saved = localStorage.getItem('aqp-lang'); } catch { /* storage non disponibile */ }
const asked = new URLSearchParams(location.search).get('lang');

/** Tutto ciò che l'interfaccia mostra parte da qui. Dopo una modifica si chiama changed(). */
export const state = {
  lang: ((asked === 'it' || asked === 'en') ? asked : (saved === 'it' || saved === 'en') ? saved : navigator.language.startsWith('it') ? 'it' : 'en') as Lang,
  mode: 'near' as 'near' | 'desert',
  data: null as Dataset | null,
  /** Vista "La più vicina" */
  onlyConfirmed: false,
  origin: null as LngLat | null,
  originName: '',
  walk: null as Walk | null,
  isoEstimated: false,
  busy: false,
  geoFailed: false,
  /** Vista "Il deserto": conta anche i locali probabili */
  desertAll: false,
  /** Pannello ridotto, solo sul telefono */
  folded: false,
};

const listeners: (() => void)[] = [];
export const onChange = (fn: () => void) => void listeners.push(fn);
export const changed = () => listeners.forEach((fn) => fn());

export const pubsFor = (all: boolean): Pub[] => (state.data?.pubs ?? []).filter((p) => p.confirmed || all);
export const activePubs = () => pubsFor(state.mode === 'desert' ? state.desertAll : !state.onlyConfirmed);

/** L'indirizzo della pagina riapre sempre la vista corrente. */
export const writeHash = (hash: string) => history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
