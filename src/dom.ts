/** Piccoli aiuti per il DOM. */
export const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/** I testi di OSM sono scritti da chiunque: entrano nella pagina solo come testo. */
export function el(tag: string, props: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
}
export const html = (markup: string) => document.createRange().createContextualFragment(markup);
export const link = (href: string, text: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
