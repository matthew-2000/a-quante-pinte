import type { StyleSpecification } from 'maplibre-gl';
import italia from './italia.json';

export const C = { well: '#120906', land: '#26150e', land2: '#321c13', road: '#4b2d1f', ruby: '#8f2f20', gold: '#d0a04a', foam: '#f3e3c3' };

const name = ['coalesce', ['get', 'name:it'], ['get', 'name']] as any;
const cls = (...v: string[]) => ['match', ['get', 'class'], v, true, false] as any;
const w = (...stops: number[]) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops] as any;
const label = { 'text-color': C.foam, 'text-halo-color': C.well, 'text-halo-width': 1.4 };

/** Stile "stout" sulle tile vettoriali OpenFreeMap (schema OpenMapTiles). */
export const stout: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    italia: { type: 'geojson', data: italia as any },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': C.land } },
    { id: 'wood', type: 'fill', source: 'osm', 'source-layer': 'landcover', filter: cls('wood', 'grass'), paint: { 'fill-color': C.land2, 'fill-opacity': 0.55 } },
    { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': C.well } },
    { id: 'river', type: 'line', source: 'osm', 'source-layer': 'waterway', minzoom: 8, paint: { 'line-color': C.well, 'line-width': w(8, 0.5, 16, 4) } },
    { id: 'building', type: 'fill', source: 'osm', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': '#3a2217', 'fill-outline-color': C.land } },
    { id: 'path', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 14, filter: cls('path'), paint: { 'line-color': C.road, 'line-width': 1, 'line-dasharray': [2, 2] } },
    { id: 'minor', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 12, filter: cls('minor', 'service', 'track'), layout: { 'line-cap': 'round' }, paint: { 'line-color': C.road, 'line-width': w(12, 0.4, 15, 2.5, 19, 14) } },
    { id: 'major', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 7, filter: cls('primary', 'secondary', 'tertiary', 'trunk'), layout: { 'line-cap': 'round' }, paint: { 'line-color': '#5f3a28', 'line-width': w(7, 0.4, 12, 1.5, 15, 5, 19, 22) } },
    { id: 'motorway', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 5, filter: cls('motorway'), paint: { 'line-color': '#7a4b32', 'line-width': w(5, 0.6, 12, 2.5, 16, 9) } },
    { id: 'rail', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 12, filter: cls('rail'), paint: { 'line-color': '#6b4a3a', 'line-width': 1, 'line-dasharray': [4, 3] } },
    { id: 'border', type: 'line', source: 'osm', 'source-layer': 'boundary', filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]] as any, paint: { 'line-color': '#6b4433', 'line-width': ['match', ['get', 'admin_level'], 2, 1.4, 0.5] as any } },
    { id: 'italia', type: 'line', source: 'italia', maxzoom: 7.5, paint: { 'line-color': '#a87f3e', 'line-width': 1 } },
    { id: 'street-name', type: 'symbol', source: 'osm', 'source-layer': 'transportation_name', minzoom: 14.5, layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { ...label, 'text-color': '#c2a684' } },
    { id: 'village', type: 'symbol', source: 'osm', 'source-layer': 'place', minzoom: 10, filter: cls('village', 'suburb'), layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { ...label, 'text-color': '#c2a684' } },
    { id: 'town', type: 'symbol', source: 'osm', 'source-layer': 'place', minzoom: 8, filter: cls('town'), layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 12 }, paint: label },
    { id: 'city', type: 'symbol', source: 'osm', 'source-layer': 'place', filter: cls('city'), layout: { 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': w(4, 10, 12, 18), 'symbol-sort-key': ['get', 'rank'] as any }, paint: label },
  ],
};
