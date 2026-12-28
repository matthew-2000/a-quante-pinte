import type { SupabaseClient } from '@supabase/supabase-js';
import type { Report, Reports } from './reports';
import { humanToken } from './turnstile';

const { VITE_SUPABASE_URL: URL_, VITE_SUPABASE_KEY: KEY, VITE_TURNSTILE_SITE_KEY: SITE_KEY } = import.meta.env;
/** Senza la chiave di Turnstile l'accesso anonimo non è protetto: si legge soltanto. */
export const canReport = !!SITE_KEY;

async function read(url: string, init?: RequestInit): Promise<Reports | null> {
  try {
    const res = await fetch(url, init);
    const data = res.ok ? await res.json() : null;
    return Array.isArray(data?.places) ? data : null;
  } catch { return null; }
}
/** La copia notturna, pubblicata con il sito. */
export const savedReports = () => read(`${import.meta.env.BASE_URL}data/reports.json`);
/** I dati di adesso. null se Supabase non risponde: la mappa funziona lo stesso. */
export const liveReports = () => read(`${URL_}/rest/v1/rpc/places_summary`, { headers: { apikey: KEY }, signal: AbortSignal.timeout(8000) });

const CODES = ['daily_limit', 'place_hidden', 'unknown_place', 'invalid_name', 'invalid_position', 'captcha', 'busy'] as const;
export type Problem = (typeof CODES)[number] | 'network';
export class ReportError extends Error { constructor(readonly problem: Problem) { super(problem); } }

export interface Submission {
  p_place?: number; p_osm?: string; p_name?: string; p_lng?: number; p_lat?: number;
  p_gone: boolean; p_draft: boolean; p_can: boolean; p_bottle: boolean; p_distinct?: boolean;
}

let client: Promise<SupabaseClient> | null = null;
const connect = () => (client ??= import('@supabase/supabase-js').then(({ createClient }) =>
  createClient(URL_, KEY, { auth: { storageKey: 'aqp-device', autoRefreshToken: false, detectSessionInUrl: false } }))
  .catch((err) => { client = null; throw err; }));

/** L'identità anonima di questo dispositivo: nasce al primo invio e resta nel browser. */
async function signIn(db: SupabaseClient, box: HTMLElement, lang: string) {
  const { data, error } = await db.auth.getSession();
  if (data.session) return;
  // Un problema di rete non deve creare una seconda identità.
  if (error && !(error.status && error.status >= 400 && error.status < 500)) throw new ReportError('network');
  const captchaToken = await humanToken(box, SITE_KEY!, lang).catch(() => { throw new ReportError('captcha'); });
  const { error: refused } = await db.auth.signInAnonymously({ options: { captchaToken } });
  if (refused) throw new ReportError(refused.code === 'captcha_failed' ? 'captcha' : refused.status === 429 ? 'busy' : 'network');
}

/** Invia la segnalazione. Restituisce il locale aggiornato, oppure i possibili doppioni. */
export async function sendReport(args: Submission, box: HTMLElement, lang: string): Promise<{ place: Report } | { twins: Report[] }> {
  let db: SupabaseClient;
  try { db = await connect(); } catch { throw new ReportError('network'); }
  for (let attempt = 1; ; attempt++) {
    await signIn(db, box, lang);
    const { data, error } = await db.rpc('report_place', args);
    if (!error) return data;
    // L'utente anonimo non esiste più: se ne crea un altro, una volta sola.
    if (attempt === 1 && (error.code === '23503' || error.code?.startsWith('PGRST3'))) { await db.auth.signOut({ scope: 'local' }); continue; }
    throw new ReportError(CODES.find((c) => c === error.message) ?? 'network');
  }
}

/* Cosa ha segnalato questo dispositivo: serve solo a mostrarlo già compilato. */
export type Mine = Pick<Submission, 'p_gone' | 'p_draft' | 'p_can' | 'p_bottle'>;
const MINE = 'aqp-mine';
const all = (): Record<string, Mine> => { try { return JSON.parse(localStorage.getItem(MINE) ?? '{}') ?? {}; } catch { return {}; } };
export const mine = (id?: number): Mine | undefined => (id == null ? undefined : all()[id]);
export function remember(id: number, { p_gone, p_draft, p_can, p_bottle }: Mine) {
  try { localStorage.setItem(MINE, JSON.stringify({ ...all(), [id]: { p_gone, p_draft, p_can, p_bottle } })); } catch { /* storage non disponibile */ }
}
