export type OpenStatus = { open: boolean; until?: Date } | null;

/** Da intervalli in minuti Unix allo stato attuale. null se i dati non coprono il momento. */
export function openStatus(intervals: [number, number][] | undefined, updated: Date, now = new Date()): OpenStatus {
  if (!intervals) return null;
  const m = +now / 6e4, horizon = +updated / 6e4 + 8 * 1440;
  if (m > horizon - 1440) return null; // dati vecchi: meglio l'orario testuale
  const current = intervals.find(([a, b]) => a <= m && m < b);
  if (current) return { open: true, until: current[1] < horizon - 5 ? new Date(current[1] * 6e4) : undefined };
  const next = intervals.find(([a]) => a > m);
  return { open: false, until: next && new Date(next[0] * 6e4) };
}

const zone = { timeZone: 'Europe/Rome' } as const;
export const clock = (d: Date, lang: string) => d.toLocaleTimeString(lang === 'en' ? 'en-GB' : 'it', { ...zone, hour: 'numeric', minute: '2-digit' });
const day = (d: Date) => d.toLocaleDateString('en-CA', zone);
/** Nome del giorno, solo se non è oggi. */
export const dayName = (d: Date, lang: string, now = new Date()) => (day(d) === day(now) ? '' : d.toLocaleDateString(lang, { ...zone, weekday: 'long' }));
