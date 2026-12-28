import { deserts, drawDesert } from './desert';
import { drawPubs } from './map';
import { refreshNear } from './near';
import { mergeReports, type Report, type Reports } from './reports';
import { loadPubs } from './services';
import { changed, state } from './state';
import { liveReports, savedReports } from './supabase';

/** Locali OSM e copia delle segnalazioni, pubblicati insieme al sito. */
export async function loadData() {
  const [{ pubs, updated }, reports] = await Promise.all([loadPubs(), savedReports()]);
  state.data = { osm: pubs, updated, reports, live: null, pubs: mergeReports(pubs, reports?.places ?? []) };
}

/** Ricalcola ciò che dipende dai locali. */
export function refresh() {
  deserts.clear();
  drawPubs();
  if (state.mode === 'desert') { drawDesert(); changed(); } else refreshNear();
}

function apply(reports: Reports) {
  const data = state.data!;
  const pubs = mergeReports(data.osm, reports.places);
  const same = JSON.stringify(pubs) === JSON.stringify(data.pubs);
  Object.assign(data, { reports, pubs });
  if (same) changed(); else refresh();
}

/** Sostituisce la copia con i dati di Supabase, se risponde. */
export async function followLive() {
  const reports = await liveReports();
  state.data!.live = !!reports;
  if (reports) apply(reports); else changed();
}

/** Mette subito sulla mappa la segnalazione appena inviata. */
export function addReport(place: Report) {
  const { reports } = state.data!;
  apply({ updated: reports?.updated ?? new Date().toISOString(), places: [...(reports?.places ?? []).filter((r) => r.id !== place.id), place] });
}
