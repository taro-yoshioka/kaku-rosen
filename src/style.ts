import type { ExpressionSpecification as Ex, LayerSpecification, Map as MLMap, StyleSpecification } from 'maplibre-gl';

const CREDIT = '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院（地理院タイル）</a>';
export const BASES = { pale: ['淡色', 'png'], std: ['標準', 'png'], seamlessphoto: ['写真', 'jpg'] } as const;
export type Base = keyof typeof BASES;
// 名前に Bold を含めると太字で描かれる（MapLibre の端末フォント描画の仕様）
const FONT = ['Hiragino Sans', 'Noto Sans JP', 'Yu Gothic', 'Meiryo', 'sans-serif'];
const MEDIUM = ['Hiragino Sans Medium', ...FONT];
const BOLD = ['Hiragino Sans Bold', ...FONT];

export function mapStyle(): StyleSpecification {
  const empty = { type: 'FeatureCollection' as const, features: [] };
  const size = (a: number, b: number, c: number, d: number): Ex => ['interpolate', ['linear'], ['zoom'], 8, a, 11, b, 14, c, 17, d];
  return {
    version: 8,
    sources: {
      ...Object.fromEntries(Object.entries(BASES).map(([id, [, ext]]) => [id, { type: 'raster', tiles: [`https://cyberjapandata.gsi.go.jp/xyz/${id}/{z}/{x}/{y}.${ext}`], tileSize: 256, minzoom: 2, maxzoom: 18, attribution: CREDIT }])),
      names: { type: 'geojson', data: empty, maxzoom: 18, tolerance: 0.1 },
      stations: { type: 'geojson', data: empty },
      handles: { type: 'geojson', data: empty },
      ghost: { type: 'geojson', data: empty },
      links: { type: 'geojson', data: empty },
    } as StyleSpecification['sources'],
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#ffffff' } },
      ...(Object.keys(BASES) as Base[]).map((id, i) => ({ id, type: 'raster', source: id, layout: { visibility: i ? 'none' : 'visible' }, paint: { 'raster-opacity': id === 'seamlessphoto' ? 0.9 : ['interpolate', ['linear'], ['zoom'], 9, 0.74, 13, 0.66, 16, 0.58] } }) as LayerSpecification),
      { id: 'ghost', type: 'line', source: 'ghost', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [2, 2], 'line-opacity': 0.7 } },
      // 「つなぐ」でつないだ駅との間（編集中だけ）
      { id: 'links', type: 'line', source: 'links', minzoom: 11, filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1668c7', 'line-width': 3, 'line-dasharray': [0.1, 2] } },
      { id: 'link-ends', type: 'circle', source: 'links', minzoom: 11, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 7, 'circle-color': ['case', ['get', 'on'], '#1668c7', '#ffffff'], 'circle-stroke-width': 2.5, 'circle-stroke-color': ['case', ['get', 'on'], '#ffffff', '#1668c7'] } },
      { id: 'stations', type: 'symbol', source: 'stations', minzoom: 9, maxzoom: 12, layout: { 'icon-image': ['get', 'icon'], 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': size(0.3, 0.5, 0.85, 1.5), 'symbol-sort-key': ['-', 0, ['get', 'rank']] } },
      { id: 'station-marks', type: 'symbol', source: 'stations', minzoom: 12, layout: { 'icon-image': 'mark-train', 'icon-allow-overlap': true, 'icon-size': size(0.5, 0.5, 0.74, 1.05) } },
      { id: 'handles', type: 'circle', source: 'handles', filter: ['any', ['==', ['get', 'kind'], 'via'], ['<', ['zoom'], 9]], paint: { 'circle-radius': ['match', ['get', 'kind'], 'via', 3.2, 5], 'circle-color': ['match', ['get', 'kind'], 'via', ['get', 'color'], '#ffffff'], 'circle-stroke-width': ['match', ['get', 'kind'], 'via', 1, 2], 'circle-stroke-color': ['match', ['get', 'kind'], 'via', '#ffffff', ['get', 'color']] } },
      { id: 'handle-selected', type: 'circle', source: 'handles', filter: ['==', ['get', 'sel'], true], paint: { 'circle-radius': ['match', ['get', 'kind'], 'via', 9, 15], 'circle-color': '#1668c7', 'circle-opacity': 0.14, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#1668c7' } },
      { id: 'snap', type: 'circle', source: 'ghost', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 11, 'circle-color': '#1668c7', 'circle-opacity': 0.18, 'circle-stroke-width': 2, 'circle-stroke-color': '#1668c7' } },
      { id: 'line-names', type: 'symbol', source: 'names', minzoom: 9, layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'name'], 'text-font': MEDIUM, 'text-size': size(10, 11, 12, 14), 'text-letter-spacing': 0.08, 'text-offset': [0, -1.4], 'text-max-angle': 30, 'text-padding': 6 }, paint: { 'text-color': ['get', 'ink'], 'text-halo-color': '#ffffff', 'text-halo-width': 2.4 } },
      { id: 'station-names', type: 'symbol', source: 'stations', minzoom: 9.5, maxzoom: 12, layout: { 'text-field': ['get', 'name'], 'text-font': BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 9, ['match', ['get', 'rank'], 0, 12, 10.5], 14, ['match', ['get', 'rank'], 0, 16, 13.5], 17, ['match', ['get', 'rank'], 0, 21, 18]], 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.9, 'text-justify': 'auto', 'text-padding': 3, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': '#123a63', 'text-halo-color': '#ffffff', 'text-halo-width': 2.6 } },
      // 拡大時は電車マークの真上に駅名を置く
      { id: 'station-names-near', type: 'symbol', source: 'stations', minzoom: 12, layout: { 'text-field': ['get', 'name'], 'text-font': BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 9, ['match', ['get', 'rank'], 0, 12, 10.5], 14, ['match', ['get', 'rank'], 0, 16, 13.5], 17, ['match', ['get', 'rank'], 0, 21, 18]], 'text-variable-anchor': ['bottom', 'top', 'left', 'right'], 'text-radial-offset': 0.8, 'text-justify': 'auto', 'text-padding': 3, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': '#123a63', 'text-halo-color': '#ffffff', 'text-halo-width': 2.6 } },
      { id: 'link-names', type: 'symbol', source: 'links', minzoom: 12.5, filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'name'], 'text-font': BOLD, 'text-size': 13, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.9 }, paint: { 'text-color': '#1668c7', 'text-halo-color': '#ffffff', 'text-halo-width': 2.6 } },
      { id: 'snap-name', type: 'symbol', source: 'ghost', filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'name'], 'text-font': BOLD, 'text-size': 14, 'text-anchor': 'top', 'text-offset': [0, 1], 'text-allow-overlap': true }, paint: { 'text-color': '#1668c7', 'text-halo-color': '#ffffff', 'text-halo-width': 2.6 } },
    ],
  };
}

/** 駅記号。必要になった時に canvas で描いて登録する */
export function addStationIcons(map: MLMap) {
  map.on('styleimagemissing', ({ id }) => {
    if (id === 'mark-train' && !map.hasImage(id)) { map.addImage(id, trainMark(), { pixelRatio: 4 }); return; }
    if (!id.startsWith('st-') || map.hasImage(id)) return;
    const r = 4, bar = id === 'st-bar', w = bar ? 26 : 18, h = bar ? 12 : 18, c = document.createElement('canvas');
    c.width = w * r; c.height = h * r;
    const g = c.getContext('2d')!; g.scale(r, r);
    g.fillStyle = '#ffffff'; g.strokeStyle = id.startsWith('st-o-') ? id.slice(5) : '#2b3136'; g.lineWidth = id === 'st-x' ? 3 : 2.4;
    g.beginPath();
    if (bar) g.roundRect(2, 2, w - 4, h - 4, 2); else g.arc(w / 2, h / 2, id === 'st-x' ? 7 : 5.6, 0, 7);
    g.fill(); g.stroke();
    if (id === 'st-x') { g.fillStyle = '#2b3136'; g.beginPath(); g.arc(w / 2, h / 2, 2.4, 0, 7); g.fill(); }
    map.addImage(id, g.getImageData(0, 0, c.width, c.height), { pixelRatio: r });
  });
}

/** 駅の電車マーク（自作の図柄） */
function trainMark(): ImageData {
  const c = document.createElement('canvas'); c.width = c.height = 104; const g = c.getContext('2d')!; g.scale(4, 4);
  const box = (x: number, y: number, w: number, h: number, r: number | number[], f: string) => { g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  box(0, 0, 26, 26, 6, '#1a93c9'); box(2, 2, 22, 22, 4.2, '#ffffff');
  box(7, 4.6, 12, 13.4, [4, 4, 2.4, 2.4], '#1a7fb5'); box(9, 7.6, 8, 4.4, 1, '#ffffff');
  g.fillStyle = '#ffffff'; for (const x of [10, 16]) { g.beginPath(); g.arc(x, 15, 1.15, 0, 7); g.fill(); }
  g.strokeStyle = '#1a7fb5'; g.lineWidth = 1.8; g.lineCap = 'round'; g.beginPath(); g.moveTo(9.6, 18.6); g.lineTo(7.4, 21.8); g.moveTo(16.4, 18.6); g.lineTo(18.6, 21.8); g.stroke();
  return g.getImageData(0, 0, 104, 104);
}
