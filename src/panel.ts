import { factLines, reportButtons } from './card';
import { deserts, chooseDesert } from './desert';
import { $, el, html, link } from './dom';
import { draw } from './form';
import { dist, editUrl, hoursText, inPints, longDate, mins, pintNum, pintWord, t } from './format';
import { metersToPints } from './geo';
import { RINGS } from './near';
import { pintRow } from './pint';
import { shareButton } from './share';
import { activePubs, state } from './state';
import { canReport } from './supabase';

const big = (p: number) => el('p', { class: 'big' }, el('b', {}, pintNum(p)), ` ${pintWord(p)}`);

/** Ridisegna il pannello a partire dallo stato. */
export function render() {
  document.documentElement.lang = state.lang;
  document.title = t().title;
  for (const node of document.querySelectorAll<HTMLElement>('[data-t]')) node.textContent = t()[node.dataset.t as 'title'];
  $('#lang').textContent = t().other;
  $('#lang').lang = state.lang === 'it' ? 'en' : 'it';
  for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode));
  $('#main').hidden = state.reporting;
  $('#report').hidden = !state.reporting;
  $('#start-report').hidden = !canReport || state.reporting || !state.data;
  $('#actions').hidden = $('#filter').hidden = state.mode !== 'near';
  $<HTMLInputElement>('#q').placeholder = t().searchHint;
  $<HTMLAnchorElement>('#how').href = t().howUrl;
  $<HTMLAnchorElement>('#privacy').href = t().privacyUrl;
  $('#fold').textContent = state.folded ? t().show : t().hide;
  $('#fold').setAttribute('aria-expanded', String(!state.folded));
  $('#panel').classList.toggle('folded', state.folded);
  $('#panel').inert = !state.data;
  if (!state.data) return;
  draw();
  const there = state.data.pubs.filter((p) => !p.gone), ok = there.filter((p) => p.confirmed).length;
  $('#data').textContent = t().data(ok, there.length - ok, longDate(state.data.updated));
  const { reports, live } = state.data;
  $('#data-reports').textContent = live === false ? (reports ? t().reportsOld(longDate(new Date(reports.updated))) : t().reportsDown) : reports ? t().reportsCount(reports.places.length) : '';

  const out = $('#answer'), peek = $('#peek');
  const view = deserts.get(state.desertAll);
  peek.hidden = !state.folded;
  peek.textContent = state.mode === 'desert' && view ? `${inPints(metersToPints(view.spot.meters))}. ${t().nearTown} ${view.town}`
    : state.busy ? t().walking : state.walk && state.origin ? `${inPints(state.walk.pints)} ${t().to} ${state.walk.pub.name || t().noname}` : t().tap;
  out.replaceChildren();
  if (state.geoFailed && state.mode === 'near') out.append(el('p', { class: 'warn' }, t().geoError));
  if (!activePubs().length) return out.append(el('p', { class: 'warn' }, t().noPubs), el('p', {}, t().noPubsAdd));

  if (state.mode === 'desert') renderDesert(out); else renderNear(out);
}

function renderDesert(out: HTMLElement) {
  const view = deserts.get(state.desertAll);
  if (!view) return;
  const { spot, town } = view;
  const where = link(`https://www.openstreetmap.org/?mlat=${spot.lat}&mlon=${spot.lng}#map=12/${spot.lat}/${spot.lng}`, town || `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`);
  const choices = el('div', { class: 'choices' });
  for (const all of [false, true]) {
    const v = deserts.get(all);
    if (!v) continue;
    const b = el('button', { type: 'button', 'aria-pressed': String(all === state.desertAll) }, el('span', {}, all ? t().desertAll : t().desertOk), el('strong', {}, inPints(metersToPints(v.spot.meters))), el('small', {}, v.town));
    b.addEventListener('click', () => chooseDesert(all));
    choices.append(b);
  }
  out.append(el('p', {}, t().desertIntro), big(metersToPints(spot.meters)), el('p', {}, t().desertResult(dist(spot.meters)) + '.'),
    el('p', { class: 'small' }, `${t().nearTown} `, where, `. ${t().heat}`), choices, el('p', { class: 'small' }, t().desertWhy),
    el('p', { class: 'links' }, shareButton(t().shareDesert(inPints(metersToPints(spot.meters)), town))));
}

function renderNear(out: HTMLElement) {
  if (!state.origin) return out.append(el('p', {}, t().intro), el('p', { class: 'tap' }, t().tap));
  if (state.busy) return out.append(el('p', { class: 'big wait' }, t().walking));
  if (!state.walk) return;

  const { pub } = state.walk;
  const hours = hoursText(pub);
  if (state.originName) out.append(el('p', { class: 'small' }, `${t().from} ${state.originName}`));
  out.append(big(state.walk.pints), html(pintRow(state.walk.pints)),
    el('p', {}, `${t().to} `, el('strong', {}, pub.name || t().noname)),
    ...factLines(pub, 'small'),
    el('p', { class: 'small' }, `${t().walk(mins(state.walk.pints), dist(state.walk.meters))}. ${state.walk.estimated ? t().estimated + '. ' : ''}${state.walk.pints > 60 ? t().far : ''}`),
    ...(hours ? [el('p', { class: 'small' }, hours)] : []),
    el('p', { class: 'links' }, shareButton(t().shareNear(inPints(state.walk.pints), pub.name || t().noname)),
      link(`https://www.openstreetmap.org/directions?engine=fossgis_valhalla_foot&route=${state.origin[1].toFixed(5)},${state.origin[0].toFixed(5)};${pub.lat},${pub.lng}`, t().directions),
      link(editUrl(pub), pub.osm ? t().fix : t().addToOsm)));
  const mineToo = reportButtons(pub);
  if (mineToo.length) out.append(el('p', { class: 'links' }, ...mineToo));
  // Oltre le 40 pinte la mappa è troppo larga per leggere le aree.
  if (state.walk.pints > 40) return;
  const key = el('p', { class: 'legend' }, t().legend);
  for (const r of [...RINGS].reverse()) key.append(el('span', { class: `r${r}` }, `${r} ${r === 1 ? t().pint : t().pints}`));
  out.append(key);
  if (state.isoEstimated) out.append(el('p', { class: 'small' }, t().isoEstimated));
}
