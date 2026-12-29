import { suggestName } from './real';
import { COLORS, stationKey, STRUCTURES, STYLES, type Line, type LineStyle, type Point, type Project, type Structure } from './model';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const emptyProject = (): Project => ({ version: 1, name: '架空路線', lines: [], updatedAt: new Date().toISOString() });
const unique = (base: string, used: Set<string | undefined>) => { let n = 1; while (used.has(base + n)) n++; return base + n; };
const samePos = (a: Point, b: Point) => Math.abs(a.lng - b.lng) < 1e-6 && Math.abs(a.lat - b.lat) < 1e-6;

/** 隣り合う点が同じ位置にあると曲線を計算できない。編集のたびに確かめる */
export const hasDuplicate = (l: Line) => l.points.some((p, i) => { const q = l.points[i + 1] ?? (l.loop && l.points.length > 2 ? l.points[0] : undefined); return !!q && samePos(p, q); });

export function newLine(p: Project, style: LineStyle = 'jr'): Line {
  const l: Line = { id: uid(), name: unique('新路線', new Set(p.lines.map(x => x.name))), color: COLORS[style], style, loop: false, visible: true, points: [] };
  p.lines.push(l); return l;
}
/** 点を作る。station に駅を渡すと、その駅への乗り入れ（同じ名前・位置）になる */
export function makePoint(p: Project, l: Line, kind: Point['kind'], lng: number, lat: number, station?: { lng: number; lat: number; name?: string; linkedStationCode?: number }, st?: Structure): Point {
  const structureToNext = st ?? l.points.at(-1)?.structureToNext ?? (l.style === 'subway' ? 'tunnel' : 'ground');
  if (station) return { id: uid(), kind: 'station', lng: station.lng, lat: station.lat, name: station.name, structureToNext, ...(station.linkedStationCode === undefined ? {} : { linkedStationCode: station.linkedStationCode }) };
  return { id: uid(), kind, lng, lat, structureToNext, ...(kind === 'station' ? { name: nextStationName(p, lng, lat) } : {}) };
}
export const nextStationName = (p: Project, lng: number, lat: number) => { const used = new Set(p.lines.flatMap(l => l.points.map(q => q.name))); return suggestName(lng, lat, used) ?? unique('新駅', used); };

/** 同じ駅として扱う点（乗換駅なら複数路線の点） */
export const siblings = (p: Project, pt: Point): Point[] => (pt.kind === 'via' ? [pt] : p.lines.flatMap(l => l.points.filter(q => q.kind === 'station' && stationKey(q) === stationKey(pt))));
export const linesAt = (p: Project, pt: Point) => p.lines.filter(l => l.points.some(q => q.kind === 'station' && stationKey(q) === stationKey(pt)));

export function removePoint(l: Line, id: string) { l.points = l.points.filter(p => p.id !== id); if (l.points.length < 3) l.loop = false; }
export function toggleKind(p: Project, pt: Point) { if (pt.kind === 'via') { pt.name = nextStationName(p, pt.lng, pt.lat); pt.kind = 'station'; } else { pt.kind = 'via'; delete pt.name; delete pt.linkedStationCode; } }
/** 並びを逆にする。区間の構造は「次の点まで」なので1つずらす */
export function reverse(l: Line) { const o = l.points, n = o.length; l.points = o.map((_, i) => ({ ...o[n - 1 - i], structureToNext: o[(n - 2 - i + n) % n].structureToNext })); }

/** 保存データを確かめて取り込む。壊れていれば例外 */
export function parseProject(d: unknown): Project {
  const bad = (m: string): never => { throw new Error(m); }, o = d as Project;
  if (!o || typeof o !== 'object' || o.version !== 1 || !Array.isArray(o.lines)) return bad('このアプリの保存データではありません');
  const text = (v: unknown, f: string) => (typeof v === 'string' && v.trim() ? v.slice(0, 60) : f), ids = new Set<string>();
  const id = (v: unknown) => { const s = typeof v === 'string' && v && !ids.has(v) ? v : uid(); ids.add(s); return s; };
  return { version: 1, name: text(o.name, '架空路線'), updatedAt: text(o.updatedAt, new Date().toISOString()), lines: o.lines.map(l => {
    if (!l || !Array.isArray(l.points)) return bad('路線のデータが壊れています');
    const style: LineStyle = Object.hasOwn(STYLES, l.style) ? l.style : 'jr';
    const line: Line = { id: id(l.id), name: text(l.name, '名称未定'), color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : COLORS[style], style, loop: l.loop === true && l.points.length > 2, visible: l.visible !== false,
      points: l.points.map(q => {
        if (!q || !Number.isFinite(q.lng) || !Number.isFinite(q.lat) || Math.abs(q.lng) > 180 || Math.abs(q.lat) > 85) return bad('点の位置が読み取れません');
        const station = q.kind === 'station';
        return { id: id(q.id), lng: q.lng, lat: q.lat, kind: station ? 'station' : 'via', structureToNext: Object.hasOwn(STRUCTURES, q.structureToNext) ? q.structureToNext : 'ground', ...(station ? { name: text(q.name, '名称未定') } : {}), ...(Number.isInteger(q.linkedStationCode) ? { linkedStationCode: q.linkedStationCode } : {}) } as Point;
      }) };
    return hasDuplicate(line) ? bad('同じ位置の点が連続しています') : line;
  }) };
}
