import data from './area.json';
import { meters } from './calc';
import { REAL } from './real';
import routes from './routes.json';
import stations from './stations.json';
import type { Area, Cell, Stop, Through } from './sim';

/** 緯度経度 0.02度ごとの箱に入れて、近くのものだけを探す */
class Near<T extends { lng: number; lat: number }> {
  private box = new Map<number, T[]>();
  constructor(items: T[]) { for (const i of items) { const k = this.key(Math.floor(i.lng * 50), Math.floor(i.lat * 50)), b = this.box.get(k); if (b) b.push(i); else this.box.set(k, [i]); } }
  private key(x: number, y: number) { return x * 10000 + y; }
  find(lng: number, lat: number, r: number) {
    const out: T[] = [], a = r / 90000, b = r / 110900;
    for (let x = Math.floor((lng - a) * 50); x <= (lng + a) * 50; x++) for (let y = Math.floor((lat - b) * 50); y <= (lat + b) * 50; y++) for (const i of this.box.get(this.key(x, y)) ?? []) if (meters([i.lng, i.lat], [lng, lat]) <= r) out.push(i);
    return out;
  }
}
/** scripts/area.py が作る差分つき可変長整数を戻す */
function decode(s: string): Cell[] {
  const b = atob(s), out: Cell[] = []; let i = 0, y = 0, x = 0;
  const next = () => { let n = 0, k = 1, c; do { c = b.charCodeAt(i++); n += (c & 127) * k; k *= 128; } while (c > 127); return n; };
  while (i < b.length) { const dy = next(), dx = next(); y += dy; x = dy ? dx : x + dx; out.push({ lng: 100 + (x + 0.5) / 160, lat: (y + 0.5) / 240, pop: next(), rail: next(), emp: next(), edu: next(), shop: next() }); }
  return out;
}
export const STOPS: Stop[] = REAL.map((s, i) => ({ code: s.code, lng: s.lng, lat: s.lat, lines: s.lines.length, riders: data.riders[i] || undefined }));
const byCode = new Map(STOPS.map(s => [s.code, s])), stops = new Near(STOPS);
let cells: Near<Cell> | null = null; // 約9万件あるので、最初に使うときに読む
export const AREA: Area = { cells: (x, y, r) => (cells ??= new Near(decode(data.cells))).find(x, y, r), stops: (x, y, r) => stops.find(x, y, r) };
export const stopOf = (code: number | undefined) => (code === undefined ? undefined : byCode.get(code));

/** 乗り換えに特に時間がかかると分かっている所（分）。東京駅の京葉線と他のJR線は平均12〜13分（JR京葉線・りんかい線直通の自治体調査、2014年度） */
const CHANGE: Record<string, number> = { 'JR京葉線|東京': 12.5 };
const nameOf = new Map(REAL.map(s => [s.code, s.name]));
/** その駅から直通できる路線と方面。id は「路線名|端の駅の番号」 */
export function throughOptions(code: number): { id: string; label: string; line: string; to: string; through: Through }[] {
  return (routes as number[][]).flatMap((r, i) => {
    const at = r.indexOf(code), line = stations.lines[i]; if (at < 0 || line.includes('新幹線')) return [];
    const sides = [r.slice(0, at).reverse(), r.slice(at + 1)]; return sides.filter(s => s.length).map(s => { const end = s[s.length - 1]; return { id: `${line}|${end}`, label: `${line}（${nameOf.get(end)}方面）`, line, to: nameOf.get(end)!, through: { at: code, line, beyond: sides[s === sides[0] ? 1 : 0].map(c => byCode.get(c)!), stops: s.map(c => byCode.get(c)!), change: CHANGE[`${line}|${nameOf.get(code)}`] } }; });
  });
}
