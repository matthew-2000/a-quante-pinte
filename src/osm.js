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
 * Da risposta Overpass a GeoJSON. "confirmed" solo se il tag brewery cita
 * Guinness; tutto il resto è un'ipotesi e resta marcato come tale.
 * @param {any} json
 * @returns {import('geojson').FeatureCollection<import('geojson').Point>}
 */
export function toGeoJSON(json) {
  if (json.remark && /error|timed out/i.test(json.remark)) throw new Error(`Overpass: ${json.remark}`);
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
        address: [[t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', '),
        hours: t.opening_hours ?? '',
      },
    });
  }
  return { type: 'FeatureCollection', features };
}
