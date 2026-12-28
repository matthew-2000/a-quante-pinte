import { $, el } from './dom';
import { t } from './format';
import { setOrigin } from './near';
import { findAddress, loadComuni, matchPlaces, samePlace, type Place } from './services';
import { state } from './state';

const input = $<HTMLInputElement>('#q'), found = $('#found'), note = $('#note');
let typed = 0;
function choose(p: Place) {
  typed++;
  input.value = ''; found.replaceChildren(); note.textContent = '';
  input.blur();
  if (state.data) setOrigin(p.at, p.name);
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
    const list = await findAddress(q, state.lang);
    if (mine !== typed) return;
    if (list.length === 1) return choose(list[0]);
    note.textContent = list.length ? '' : t().notFound;
    found.replaceChildren(...list.map((p) => option(p.name, p.note, () => choose(p))));
  } catch { if (mine === typed) note.textContent = t().searchError; }
}

export function startSearch() {
  input.addEventListener('input', suggest);
  $('#search').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const q = input.value.trim();
    if (q.length < 2) return input.focus();
    const list = await suggest();
    if (list[0] && (samePlace(list[0].name, q) || !/[\d,]|\s/.test(q))) choose(list[0]); else address(q);
  });
}
