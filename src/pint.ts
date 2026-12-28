let uid = 0;
const GLASS = 'M3 2h18c1 9-2 13-2.5 20L18 34H6L5.500 22C5 15 2 11 3 2z';

/** Una pinta riempita da 0 a 1, con la schiuma sopra il livello. */
export function pintSvg(fill = 1, cls = ''): string {
  const id = `g${uid++}`;
  const y = 34 - 32 * Math.max(0, Math.min(1, fill));
  return `<svg class="pint ${cls}" viewBox="0 0 24 36" aria-hidden="true"><clipPath id="${id}"><path d="${GLASS}"/></clipPath>
<g clip-path="url(#${id})"><rect class="beer" y="${y}" width="24" height="36"/><rect class="head" y="${y}" width="24" height="${fill > 0 ? 6 : 0}"/></g><path class="glass" d="${GLASS}"/></svg>`;
}

const MAX = 20;
export function pintRow(exact: number): string {
  // Stesso arrotondamento del numero mostrato: sopra le 10 pinte niente decimali.
  const pints = exact < 10 ? Math.round(exact * 10) / 10 : Math.round(exact);
  const n = Math.min(MAX, Math.ceil(pints));
  const glasses = Array.from({ length: n }, (_, i) => pintSvg(pints - i)).join('');
  const rest = Math.ceil(pints) - n;
  return `<div class="row">${glasses}${rest > 0 ? `<span>+${rest.toLocaleString()}</span>` : ''}</div>`;
}
