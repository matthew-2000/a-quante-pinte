// Cloudflare Turnstile: si carica solo quando qualcuno invia la prima segnalazione.
interface Turnstile {
  render(box: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}
const api = () => (window as unknown as { turnstile?: Turnstile }).turnstile;
let script: Promise<void> | null = null;

const load = () => (script ??= new Promise<void>((done, fail) => {
  const tag = document.createElement('script');
  tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  tag.onload = () => done();
  tag.onerror = () => { script = null; tag.remove(); fail(new Error('Turnstile')); };
  document.head.append(tag);
}));

/** Il gettone che prova di non essere un bot. Chiede un gesto solo nei casi dubbi. */
export async function humanToken(box: HTMLElement, sitekey: string, language: string): Promise<string> {
  await load();
  let id = '', timer = 0;
  try {
    return await new Promise<string>((done, fail) => {
      timer = window.setTimeout(() => fail(new Error('Turnstile timeout')), 120_000);
      id = api()!.render(box, {
        sitekey, language, theme: 'dark', size: 'flexible', appearance: 'interaction-only', action: 'segnala',
        callback: done, 'error-callback': (code: string) => { fail(new Error(`Turnstile ${code}`)); return true; },
      });
    });
  } finally {
    clearTimeout(timer);
    if (id) api()!.remove(id);
  }
}
