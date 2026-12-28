import { el, link } from './dom';
import { report } from './form';
import { editUrl, facts, hoursText, t } from './format';
import { openPopup } from './map';
import { fromPub } from './reports';
import type { Pub } from './services';
import { canReport, mine } from './supabase';

/** Cosa si sa del locale, una riga per fonte. */
export const factLines = (p: Pub, cls = '') => facts(p).map(({ text, mark }) => el('p', { class: [cls, mark].filter(Boolean).join(' ') }, text));

/** "C'è anche per me" e "Non c'è più". */
export function reportButtons(p: Pub): HTMLElement[] {
  if (!canReport) return [];
  const button = (text: string, gone: boolean) => {
    const b = el('button', { type: 'button', class: 'as-link' }, text);
    b.addEventListener('click', () => report(fromPub(p), gone));
    return b;
  };
  return mine(p.report?.id) ? [button(t().editMine, !!mine(p.report?.id)!.p_gone)] : [button(t().alsoMe, false), button(t().notAnymore, true)];
}

export function showPub(p: Pub) {
  const body = el('div', { class: 'card' }, el('strong', {}, p.name || t().noname), ...factLines(p));
  if (p.address) body.append(el('p', {}, p.address));
  const hours = hoursText(p);
  if (hours) body.append(el('p', {}, hours));
  body.append(el('p', { class: 'links' }, ...reportButtons(p), link(editUrl(p), p.osm ? t().fix : t().addToOsm)));
  openPopup([p.lng, p.lat], body);
}
