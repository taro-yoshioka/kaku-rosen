import data from './stations.json';
import { meters } from './calc';

export interface RealStation { code: number; name: string; lng: number; lat: number; lines: string[] }
export const REAL: RealStation[] = (data.stations as [number, string, number, number, number[]][]).map(([code, name, lng, lat, l]) => ({ code, name, lng, lat, lines: l.map(i => data.lines[i]) }));
const byCode = new Map(REAL.map(s => [s.code, s])), names = new Set(REAL.map(s => s.name));
export const realStation = (code: number | undefined) => (code === undefined ? undefined : byCode.get(code));
export const distanceTo = (s: RealStation, lng: number, lat: number) => meters([s.lng, s.lat], [lng, lat]);
export function nearestReal(lng: number, lat: number, n = 1) {
  return REAL.map(s => ({ s, d: distanceTo(s, lng, lat) })).sort((a, b) => a.d - b.d).slice(0, n);
}

/** 最寄り駅から、実際にありそうな仮の駅名を作る。実在の駅名と使用済みの名前は避ける */
export function suggestName(lng: number, lat: number, used: Set<string | undefined>): string | null {
  for (const { s, d } of nearestReal(lng, lat, 4)) {
    if (d > 6000) break;
    const dx = (lng - s.lng) * Math.cos((lat * Math.PI) / 180), dy = lat - s.lat;
    const base = s.name.replace(/[〈（(].*$/, '');
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '東' : '西') : dy > 0 ? '北' : '南';
    const neu = /^新/.test(base) ? [] : ['新' + base], side = /^[東西南北新]/.test(base) ? [base + dir] : [dir + base, base + dir];
    // 近ければ「新○○」、離れていれば方角を付ける
    const c = (d < 700 ? [...neu, ...side] : [...side, ...neu]).find(n => !names.has(n) && !used.has(n));
    if (c) return c;
  }
  return null;
}
