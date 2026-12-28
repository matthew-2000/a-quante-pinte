import type { Marker } from 'maplibre-gl';
import { $, el, link } from './dom';
import { dist, editUrl, facts, t } from './format';
import { haversine, type LngLat } from './geo';
import { addReport } from './live';
import { approach, closePopup, map, marker } from './map';
import { NAME_MAX, SERVICES, candidatesNear, fromReport, hasLink, plain, twinsOf, type Candidate, type Service } from './reports';
import { nearbyPlaces } from './services';
import { changed, state } from './state';
import { ReportError, mine, remember, sendReport, type Problem, type Submission } from './supabase';

type Step =
  | { is: 'where'; problem?: 'geo' }
  | { is: 'choose'; at: LngLat; osm: Candidate[] | null; status: 'loading' | 'ok' | 'failed' | 'abroad'; filter: string }
  | { is: 'name'; from: Step & { is: 'choose' }; name: string; problem?: Problem }
  | { is: 'twins'; back: Step; target: Candidate; twins: Candidate[] }
  | { is: 'what'; back: Step | null; target: Candidate; isNew: boolean; distinct: boolean; gone: boolean; services: Set<Service>; problem?: Problem | 'empty'; sending?: boolean }
  | { is: 'done'; key: string };

const SHOWN = 8;
const box = $('#report');
let step: Step | null = null;
let drawn: { step: Step | null; lang: string } = { step: null, lang: '' };
let pin: Marker | null = null;
let opener: HTMLElement | null = null;

/* ---------- apertura e chiusura ---------- */

/** Dal pulsante generale: prima si sceglie il punto. */
export const startReport = () => open({ is: 'where' });
/** Dalla scheda di un locale: si va dritti alla conferma. */
export const report = (target: Candidate, gone: boolean) => open(what(target, null, { gone }));

function open(first: Step) {
  opener = document.activeElement as HTMLElement | null;
  closePopup();
  state.reporting = true; state.folded = false;
  changed();
  go(first);
}
export function closeReport() {
  step = null;
  pin?.remove(); pin = null;
  state.reporting = false;
  box.replaceChildren(); drawn = { step: null, lang: '' };
  changed();
  (opener?.isConnected && opener.offsetParent ? opener : $('#start-report')).focus();
}
function go(next: Step, focus = true) {
  step = next;
  draw();
  if (!focus) return;
  $('#body').scrollTop = 0;
  box.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
}

/** Un tocco sulla mappa mentre il modulo è aperto. */
export function pick(at: LngLat, pub?: Candidate) {
  if (step?.is !== 'where' && step?.is !== 'choose') return;
  if (pub) go(what(pub, step)); else choose(at);
}

/* ---------- passaggi ---------- */

function what(target: Candidate, back: Step | null, more: { gone?: boolean; isNew?: boolean; distinct?: boolean } = {}): Step & { is: 'what' } {
  const before = mine(target.id);
  const services = new Set(SERVICES.filter((s) => before?.[`p_${s}`]));
  return { is: 'what', back, target, gone: false, isNew: false, distinct: false, services, ...more };
}

async function choose(at: LngLat) {
  pin?.remove();
  pin = marker('you', '<i></i>', t().reportPoint, at);
  approach(at);
  const mineStep: Step & { is: 'choose' } = { is: 'choose', at, osm: null, status: 'loading', filter: '' };
  go(mineStep);
  let found: Partial<typeof mineStep>;
  try {
    const { inItaly, places } = await nearbyPlaces(at);
    found = inItaly ? { osm: places, status: 'ok' } : { osm: [], status: 'abroad' };
  } catch { found = { osm: [], status: 'failed' }; }
  Object.assign(mineStep, found);
  if (step === mineStep) draw(true);
}
const options = (s: Step & { is: 'choose' }) => candidatesNear(s.status === 'abroad' ? [] : state.data!.pubs, s.osm ?? [], s.at);

function named(s: Step & { is: 'name' }) {
  const name = s.name.replace(/\s+/g, ' ').trim();
  if (plain(name).replaceAll(' ', '').length < 2 || name.length > NAME_MAX || hasLink(name)) return go({ ...s, problem: 'invalid_name' });
  const target: Candidate = { osm: '', name, note: '', lng: s.from.at[0], lat: s.from.at[1] };
  const twins = twinsOf(name, options(s.from), s.from.at);
  go(twins.length ? { is: 'twins', back: s, target, twins } : what(target, s, { isNew: true }));
}

async function send(s: Step & { is: 'what' }) {
  if (s.sending) return;
  if (!s.gone && !s.services.size) { s.problem = 'empty'; return draw(true); }
  s.sending = true; s.problem = undefined;
  draw(true);
  const { target } = s;
  const args: Submission = {
    ...(target.id != null ? { p_place: target.id } : {
      ...(target.osm ? { p_osm: target.osm } : {}),
      // Un nome OSM troppo lungo o con un link non blocca la segnalazione: conta l'ID.
      p_name: target.osm && hasLink(target.name) ? '' : target.name.slice(0, NAME_MAX), p_lng: target.lng, p_lat: target.lat, p_distinct: s.distinct,
    }),
    p_gone: s.gone, p_draft: !s.gone && s.services.has('draft'), p_can: !s.gone && s.services.has('can'), p_bottle: !s.gone && s.services.has('bottle'),
  };
  try {
    const out = await sendReport(args, box.querySelector<HTMLElement>('#human')!, state.lang);
    s.sending = false;
    if ('twins' in out) {
      if (step === s) go({ is: 'twins', back: s.back ?? { is: 'where' }, target, twins: out.twins.map(fromReport) });
      return;
    }
    remember(out.place.id, args);
    addReport(out.place);
    const pub = state.data!.pubs.find((p) => p.report?.id === out.place.id);
    if (step === s && pub) go({ is: 'done', key: pub.key });
  } catch (err) {
    s.sending = false;
    s.problem = err instanceof ReportError ? err.problem : 'network';
    if (!(err instanceof ReportError)) console.error(err);
    if (step === s) draw(true);
  }
}

/* ---------- disegno ---------- */

const button = (text: string, cls: string, act: () => void) => {
  const b = el('button', { type: 'button', class: cls }, text);
  b.addEventListener('click', act);
  return b;
};
const say = (text: string, cls = '') => el('p', { class: cls }, text);
const title = (text: string) => el('h2', { tabindex: '-1', id: 'report-title' }, text);
const row = (c: Candidate, at: LngLat | null, act: () => void) => {
  const small = [c.pub ? t().onMap : '', c.note, at ? dist(haversine(at[0], at[1], c.lng, c.lat)) : ''].filter(Boolean).join(', ');
  const b = button(c.name || t().noname, '', act);
  b.append(el('small', {}, small));
  return el('li', {}, b);
};

/** Ridisegna il modulo quando cambiano passaggio o lingua, non a ogni changed(): si perderebbe ciò che si sta scrivendo. */
export function draw(force = false) {
  if (!step || (!force && drawn.step === step && drawn.lang === state.lang)) return;
  // La verifica in corso vive dentro il modulo: ridisegnarlo adesso la cancellerebbe.
  if (step.is === 'what' && step.sending && drawn.step === step && !force) return;
  const focused = force && box.contains(document.activeElement) ? document.activeElement!.id : '';
  drawn = { step, lang: state.lang };
  const views = { where: viewWhere, choose: viewChoose, name: viewName, twins: viewTwins, what: viewWhat, done: viewDone } as Record<Step['is'], (s: any) => (Node | string)[]>;
  box.replaceChildren(...views[step.is](step));
  if (step.is !== 'done') box.append(button(t().cancel, 'plain', closeReport));
  if (focused) (document.getElementById(focused) ?? box.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true });
}

function viewWhere(s: Step & { is: 'where' }) {
  const locate = () => {
    const fail = () => { if (step === s) go({ is: 'where', problem: 'geo' }); };
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition((p) => { if (step === s) choose([p.coords.longitude, p.coords.latitude]); }, fail, { timeout: 10_000, maximumAge: 60_000, enableHighAccuracy: true });
  };
  return [title(t().report), ...(s.problem ? [el('p', { class: 'warn', role: 'alert' }, t().geoError)] : []), say(t().reportWhere),
    el('div', { class: 'actions' }, button(t().locate, 'primary', locate), button(t().center, 'plain', () => { const c = map.getCenter(); choose([c.lng, c.lat]); }))];
}

function viewChoose(s: Step & { is: 'choose' }) {
  const list = el('ul', { class: 'found' }), more = el('p', { class: 'small', role: 'status' });
  const all = options(s);
  const fill = () => {
    const q = plain(s.filter), hits = q ? all.filter((c) => plain(c.name).includes(q)) : all;
    list.replaceChildren(...hits.slice(0, SHOWN).map((c) => row(c, s.at, () => go(what(c, s)))));
    more.textContent = s.status === 'loading' ? t().nearbyLoading : s.status === 'abroad' ? t().abroad : s.status === 'failed' ? t().nearbyFailed
      : !hits.length ? t().nearbyNone : hits.length > SHOWN ? t().nearbyMore(hits.length - SHOWN) : '';
  };
  const out: (Node | string)[] = [title(t().whichPlace), say(t().tapToMove, 'small')];
  if (all.length > SHOWN) {
    const input = el('input', { id: 'filter-places', type: 'search', autocomplete: 'off' }) as HTMLInputElement;
    input.value = s.filter;
    input.addEventListener('input', () => { s.filter = input.value; fill(); });
    out.push(el('label', { for: 'filter-places', class: 'small' }, t().filterPlaces), el('div', { class: 'field alone' }, input));
  }
  fill();
  out.push(list, more);
  if (s.status === 'failed') out.push(button(t().retry, 'primary', () => choose(s.at)));
  if (s.status === 'ok') out.push(button(t().notListed, 'plain', () => go({ is: 'name', from: s, name: s.filter })));
  return out;
}

function viewName(s: Step & { is: 'name' }) {
  const input = el('input', { id: 'place-name', type: 'text', maxlength: String(NAME_MAX), autocomplete: 'off', required: '', ...(s.problem ? { 'aria-invalid': 'true', 'aria-describedby': 'name-problem' } : {}) }) as HTMLInputElement;
  input.value = s.name;
  input.addEventListener('input', () => { s.name = input.value; });
  const form = el('form', { novalidate: '' }, el('label', { for: 'place-name' }, t().placeName), el('div', { class: 'field' }, input, el('button', { type: 'submit' }, t().next)));
  form.addEventListener('submit', (ev) => { ev.preventDefault(); named(s); });
  return [title(t().newPlace), say(t().newPlaceHint, 'small'), ...(s.problem ? [el('p', { class: 'warn', id: 'name-problem', role: 'alert' }, t().problems.invalid_name)] : []), form, button(t().back, 'plain', () => go(s.from))];
}

function viewTwins(s: Step & { is: 'twins' }) {
  const at: LngLat = [s.target.lng, s.target.lat];
  return [title(t().twins), say(t().twinsHint(s.target.name)), el('ul', { class: 'found' }, ...s.twins.map((c) => row(c, at, () => go(what(c, s))))),
    button(t().noTwin, 'primary', () => go(what(s.target, s, { isNew: true, distinct: true }))), button(t().back, 'plain', () => go(s.back))];
}

function viewWhat(s: Step & { is: 'what' }) {
  const name = s.target.name || t().noname, wait = !!s.sending;
  const out: (Node | string)[] = [title(s.gone ? t().goneTitle(name) : t().whatTitle(name))];
  if (s.gone) out.push(say(t().goneHint));
  else {
    const set = el('fieldset', { ...(wait ? { disabled: '' } : {}), ...(s.problem === 'empty' ? { 'aria-describedby': 'report-problem' } : {}) }, el('legend', {}, t().whatHint));
    for (const kind of SERVICES) {
      const input = el('input', { type: 'checkbox', id: `serve-${kind}` }) as HTMLInputElement;
      input.checked = s.services.has(kind);
      input.addEventListener('change', () => { if (input.checked) s.services.add(kind); else s.services.delete(kind); });
      set.append(el('label', { class: 'check' }, input, t().services[kind]));
    }
    out.push(set);
  }
  if (s.problem) out.push(el('p', { class: 'warn', id: 'report-problem', role: 'alert' }, s.problem === 'empty' ? t().chooseOne : t().problems[s.problem]));
  const submit = button(wait ? t().sending : t().send, 'primary', () => send(s));
  submit.id = 'send-report';
  if (wait) submit.setAttribute('aria-disabled', 'true');
  out.push(el('div', { id: 'human' }), submit,
    el('p', { class: 'small' }, `${t().license} `, link(t().privacyUrl, t().privacy)));
  if (!wait && !s.isNew) out.push(button(s.gone ? t().stillThere : t().notAnymore, 'plain', () => go({ ...s, gone: !s.gone, problem: undefined })));
  if (!wait && s.back) out.push(button(t().back, 'plain', () => go(s.back!)));
  return out;
}

function viewDone(s: Step & { is: 'done' }) {
  const pub = state.data!.pubs.find((p) => p.key === s.key)!;
  return [title(t().thanks), el('p', {}, el('strong', {}, pub.name || t().noname)), ...facts(pub).map(({ text, mark }) => say(text, `small ${mark ?? ''}`)),
    say(mine(pub.report?.id)?.p_gone ? t().osmGone : pub.osm ? t().osmTag : t().osmNew, 'small'),
    el('p', { class: 'links' }, link(editUrl(pub), pub.osm ? t().osmOpen : t().addToOsm)),
    el('div', { class: 'actions' }, button(t().close, 'primary', closeReport), button(t().another, 'plain', () => go({ is: 'where' })))];
}

export function startForm() {
  $('#start-report').addEventListener('click', startReport);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && step && !(step.is === 'what' && step.sending)) closeReport(); });
}
