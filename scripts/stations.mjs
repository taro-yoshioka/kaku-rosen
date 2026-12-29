// 既存駅データを関東の範囲に絞って src/stations.json を作る: node scripts/stations.mjs [station.json line.json]
// 元データ: https://github.com/Seo-4d696b75/station_database （CC BY-SA 4.0 として扱う）
import { readFileSync, writeFileSync } from 'node:fs';
const B = 'https://raw.githubusercontent.com/Seo-4d696b75/station_database/main/out/main/', [, , a, b] = process.argv;
const load = async (f, n) => (f ? JSON.parse(readFileSync(f, 'utf8')) : (await fetch(B + n)).json());
const [st, ln] = [await load(a, 'station.json'), await load(b, 'line.json')];
const open = new Map(ln.filter(l => !l.closed).map(l => [l.code, l.name])), lines = [], idx = new Map();
const id = c => { if (!idx.has(c)) { idx.set(c, lines.length); lines.push(open.get(c)); } return idx.get(c); };
const stations = st.filter(s => !s.closed && s.lng >= 138.2 && s.lng <= 141.2 && s.lat >= 34.6 && s.lat <= 37.3)
  .map(s => [s.code, s.original_name, +s.lng.toFixed(5), +s.lat.toFixed(5), s.lines.filter(c => open.has(c)).map(id)]);
writeFileSync(new URL('../src/stations.json', import.meta.url), JSON.stringify({ lines, stations }));
console.log(`${stations.length}駅 ${lines.length}路線`);
