// Condiviso tra il sito e scripts/fetch-pubs.mjs, così le regole restano una sola.
/** Istanze pubbliche, in ordine di preferenza. */
export const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const IRISH_NAME = 'irish|guinness|dublin|shamrock|galway|molly malone';

export const OVERPASS_QUERY = `[out:json][timeout:90];
area["ISO3166-1"="IT"][admin_level=2]->.it;
(
  nwr["brewery"~"guinness",i](area.it);
  nwr["amenity"~"^(pub|bar|restaurant)$"]["cuisine"~"irish",i](area.it);
  nwr["amenity"~"^(pub|bar)$"]["name"~"${IRISH_NAME}",i](area.it);
);
out tags center;`;

/**
 * I locali che si possono segnalare intorno a un punto. Ci sono anche i cafe:
 * in Italia molti bar sono registrati così. La prima parte dice se il punto è in Italia.
 */
export const nearbyQuery = (lat, lng, meters) => `[out:json][timeout:15];
is_in(${lat},${lng})->.a;
area.a["ISO3166-1"="IT"];
out ids;
nwr["amenity"~"^(bar|pub|restaurant|cafe|biergarten)$"](around:${meters},${lat},${lng});
out tags center;`;

/** @param {any} json */
export function toPlaces(json) {
  check(json);
  const elements = json.elements ?? [];
  const places = [];
  for (const el of elements) {
    const lng = el.lon ?? el.center?.lon, lat = el.lat ?? el.center?.lat;
    if (el.type === 'area' || lng == null || lat == null) continue;
    places.push({ osm: `${el.type}/${el.id}`, name: el.tags?.name ?? '', note: address(el.tags ?? {}), lng, lat });
  }
  return { inItaly: elements.some((el) => el.type === 'area'), places };
}

const address = (t) => [[t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', ');
const check = (json) => { if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(`Overpass: ${json.remark}`); };

/**
 * Da risposta Overpass a GeoJSON. "confirmed" solo se il tag brewery cita
 * Guinness; tutto il resto è un'ipotesi e resta marcato come tale.
 * @param {any} json
 * @returns {import('geojson').FeatureCollection<import('geojson').Point>}
 */
export function toGeoJSON(json) {
  check(json);
  const features = [];
  for (const el of json.elements ?? []) {
    const t = el.tags ?? {};
    const lng = el.lon ?? el.center?.lon, lat = el.lat ?? el.center?.lat;
    if (lng == null || lat == null || !t.amenity) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: {
        osm: `${el.type}/${el.id}`,
        name: t.name ?? '',
        confirmed: /guinness/i.test(t.brewery ?? ''),
        address: address(t),
        hours: t.opening_hours ?? '',
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

const DAY = 864e5;
const count = (data) => ({ all: data.features.length, ok: data.features.filter((f) => f.properties.confirmed).length });

/**
 * Overpass può rispondere con dati parziali senza segnalare errori. Un calo
 * oltre il 30% in un giorno è sospetto: si tengono i dati di prima. Se però il
 * calo dura da più di una settimana, è la mappa a essere cambiata davvero.
 * @returns {string | null} il motivo del rifiuto, oppure null se i dati vanno bene
 */
export function whyImplausible(next, previous, now = Date.now()) {
  const a = count(next);
  if (a.all < 50) return `solo ${a.all} locali`;
  if (!previous || now - Date.parse(previous.updated) > 7 * DAY) return null;
  const b = count(previous);
  if (a.all < b.all * 0.7) return `${a.all} locali invece di ${b.all}`;
  if (b.ok >= 10 && a.ok < b.ok * 0.7) return `${a.ok} confermati invece di ${b.ok}`;
  return null;
}
