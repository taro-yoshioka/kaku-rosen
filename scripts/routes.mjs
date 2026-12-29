// 路線ごとの駅の並びを src/routes.json にまとめる（stations.json の lines と同じ順）: node scripts/routes.mjs <line.json> <路線ごとの json の置き場>
// 元データ: https://github.com/Seo-4d696b75/station_database out/main/line.json と out/main/line/<code>.json（CC BY-SA 4.0 として扱う）
import { readFileSync, writeFileSync } from 'node:fs';
const [, , list, dir] = process.argv, here = new URL('../src/', import.meta.url), J = f => JSON.parse(readFileSync(f, 'utf8'));
const S = J(new URL('stations.json', here)), known = new Set(S.stations.map(s => s[0])), code = new Map(J(list).filter(l => !l.closed).map(l => [l.name, l.code]));
const out = S.lines.map(n => J(`${dir}/${code.get(n)}.json`).station_list.map(s => s.code).filter(c => known.has(c)));
writeFileSync(new URL('routes.json', here), JSON.stringify(out)); console.log(out.length, '路線', out.flat().length, '駅');
