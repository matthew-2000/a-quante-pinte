import { el } from './dom';
import { t } from './format';
import { state } from './state';

/** Menu di condivisione sul telefono, copia del link altrove. */
export function shareButton(text: string) {
  const b = el('button', { type: 'button', class: 'as-link' }, t().share);
  b.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}${state.lang === 'en' ? '?state.lang=en' : ''}${location.hash}`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: t().title, text, url }); return; } catch (err) { if ((err as Error).name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(`${text} ${url}`); b.textContent = t().copied; }
    catch { b.replaceWith(el('span', {}, `${t().copyThis} ${url}`)); }
  });
  return b;
}
