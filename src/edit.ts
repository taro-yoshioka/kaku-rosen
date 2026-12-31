import { distanceTo, realStation, suggestName } from './real';
import { COLORS, LINK, LOCAL_COLOR, stationKey, STRUCTURES, STYLES, type Line, type LineStyle, type Point, type Project, type Structure, type Train } from './model';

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
export function makePoint(p: Project, l: Line, kind: Point['kind'], lng: number, lat: number, station?: { lng: number; lat: number; name?: string; linkedStationCode?: number; transfers?: number[] }, st?: Structure): Point {
  const structureToNext = st ?? l.points.at(-1)?.structureToNext ?? (l.style === 'subway' ? 'tunnel' : 'ground');
  if (station) return { id: uid(), kind: 'station', lng: station.lng, lat: station.lat, name: station.name, structureToNext, ...(station.linkedStationCode === undefined ? {} : { linkedStationCode: station.linkedStationCode }), ...(station.transfers?.length ? { transfers: [...station.transfers] } : {}) };
  return { id: uid(), kind, lng, lat, structureToNext, ...(kind === 'station' ? { name: nextStationName(p, lng, lat) } : {}) };
}
export const nextStationName = (p: Project, lng: number, lat: number) => { const used = new Set(p.lines.flatMap(l => l.points.map(q => q.name))); return suggestName(lng, lat, used) ?? unique('新駅', used); };

/** 同じ駅として扱う点（乗換駅なら複数路線の点） */
export const siblings = (p: Project, pt: Point): Point[] => (pt.kind === 'via' ? [pt] : p.lines.flatMap(l => l.points.filter(q => q.kind === 'station' && stationKey(q) === stationKey(pt))));
export const linesAt = (p: Project, pt: Point) => p.lines.filter(l => l.points.some(q => q.kind === 'station' && stationKey(q) === stationKey(pt)));

export function removePoint(l: Line, id: string) { l.points = l.points.filter(p => p.id !== id); if (l.points.length < 3) l.loop = false; }
export function toggleKind(p: Project, pt: Point) { if (pt.kind === 'via') { pt.name = nextStationName(p, pt.lng, pt.lat); pt.kind = 'station'; } else { pt.kind = 'via'; delete pt.name; delete pt.linkedStationCode; delete pt.transfers; delete pt.through; delete pt.calls; } }
/** 優等列車の種別の上限。路線図に並べて読める数にする */
export const MAX_TRAINS = 5;
/** 種別の名前の候補。追加したときは、まだ無いものを上から使う */
export const TRAIN_NAMES = ['急行', '特急', '快速', '通勤急行', '特別快速', '準急', '区間急行', '通勤特急', '新快速', 'ライナー'];
const TRAIN_COLORS = ['#c8102e', '#1668c7', '#e0761a', '#2f8f4e', '#7a4fa3', '#c79a00', '#0085c7', '#d6489b'];
/** ほかの色と見分けやすい色を選ぶ */
export function pickColor(used: string[]): string {
  const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), far = (c: string) => Math.min(...used.map(u => Math.hypot(...rgb(c).map((v, i) => v - rgb(u)[i]))));
  return TRAIN_COLORS.find(c => far(c) > 130) ?? TRAIN_COLORS.reduce((a, b) => (far(b) > far(a) ? b : a));
}
/** 優等列車の種別を足す。両端の駅に停めておき、途中の駅は選んでもらう */
export function addTrain(l: Line): Train | null {
  const now = l.trains ?? []; if (now.length >= MAX_TRAINS) return null;
  const t: Train = { id: uid(), name: TRAIN_NAMES.find(n => !now.some(x => x.name === n))!, color: pickColor([l.color, l.localColor ?? LOCAL_COLOR, ...now.map(x => x.color)]) }, st = l.points.filter(p => p.kind === 'station');
  l.trains = [...now, t]; if (!l.loop && st.length > 1) for (const p of [st[0], st[st.length - 1]]) toggleCall(p, t.id); return t;
}
export function removeTrain(l: Line, id: string) {
  const left = (l.trains ?? []).filter(t => t.id !== id); if (left.length) l.trains = left; else delete l.trains;
  for (const p of l.points) if (p.calls?.includes(id)) toggleCall(p, id);
}
/** その駅に優等列車を停める、または通過させる */
export function toggleCall(pt: Point, id: string) { const now = pt.calls ?? [], next = now.includes(id) ? now.filter(x => x !== id) : [...now, id]; if (next.length) pt.calls = next; else delete pt.calls; }
/** 乗り入れ先を足す、または外す。乗り入れは路線ごとに決める。足したら true */
export function toggleThrough(pt: Point, id: string): boolean { const now = pt.through ?? [], on = !now.includes(id), next = on ? [...now, id] : now.filter(x => x !== id); if (next.length) pt.through = next; else delete pt.through; return on; }
const put = (ps: Point[], codes: number[]) => { for (const q of ps) if (codes.length) q.transfers = [...codes]; else delete q.transfers; };
/** 実在の駅と乗り換えられるようにする、またはやめる。同じ駅を通る全路線に効く。つないだら true */
export function toggleTransfer(p: Project, pt: Point, code: number): boolean {
  const now = pt.transfers ?? [], on = !now.includes(code); put(siblings(p, pt), on ? [...now, code] : now.filter(c => c !== code)); return on;
}
/** 駅を動かしたあと、まとめた駅どうしのつなぎ先をそろえ、離れすぎた駅や、重なった駅とのつながりを外す。外した駅の名前を返す */
export function settleTransfers(p: Project, pt: Point): string[] {
  const ps = siblings(p, pt), all = [...new Set(ps.flatMap(q => q.transfers ?? []))], far = all.filter(c => { const s = realStation(c); return !s || distanceTo(s, pt.lng, pt.lat) > LINK; });
  put(ps, all.filter(c => !far.includes(c) && c !== pt.linkedStationCode)); return far.map(c => realStation(c)?.name ?? '').filter(Boolean);
}
/** 並びを逆にする。区間の構造は「次の点まで」なので1つずらす */
export function reverse(l: Line) { const o = l.points, n = o.length; l.points = o.map((_, i) => ({ ...o[n - 1 - i], structureToNext: o[(n - 2 - i + n) % n].structureToNext })); }

/** 保存データを確かめて取り込む。壊れていれば例外 */
export function parseProject(d: unknown): Project {
  const bad = (m: string): never => { throw new Error(m); }, o = d as Project;
  if (!o || typeof o !== 'object' || o.version !== 1 || !Array.isArray(o.lines)) return bad('このアプリの保存データではありません');
  const text = (v: unknown, f: string) => (typeof v === 'string' && v.trim() ? v.slice(0, 60) : f), ids = new Set<string>();
  const links = (v: unknown) => { const c = Array.isArray(v) ? [...new Set(v.filter(x => Number.isInteger(x)))].slice(0, 20) as number[] : []; return c.length ? { transfers: c } : {}; };
  const runs = (v: unknown) => { const c = Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x && x.length <= 100))].slice(0, 20) : []; return c.length ? { through: c } : {}; };
  const id = (v: unknown) => { const s = typeof v === 'string' && v && !ids.has(v) ? v : uid(); ids.add(s); return s; };
  return { version: 1, name: text(o.name, '架空路線'), updatedAt: text(o.updatedAt, new Date().toISOString()), lines: o.lines.map(l => {
    if (!l || !Array.isArray(l.points)) return bad('路線のデータが壊れています');
    const style: LineStyle = Object.hasOwn(STYLES, l.style) ? l.style : 'jr';
    const color = /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : COLORS[style], seen = new Set<string>();
    const trains = (Array.isArray(l.trains) ? l.trains : []).filter(t => t && typeof t.id === 'string' && t.id && t.id.length <= 40 && !seen.has(t.id) && seen.add(t.id)).slice(0, MAX_TRAINS).map((t): Train => ({ id: t.id, name: text(t.name, '優等列車').slice(0, 12), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : pickColor([color]) }));
    // 以前の版は「急行」1種類だけで、駅に express: true と保存していた
    const old = (q: Point) => (q as { express?: unknown } | null)?.express === true; if (!trains.length && l.points.some(old)) trains.push({ id: 'express', name: '急行', color: pickColor([color]) });
    const calls = (q: Point) => { const c = Array.isArray(q.calls) ? [...new Set(q.calls)].filter(x => trains.some(t => t.id === x)) : old(q) && trains.some(t => t.id === 'express') ? ['express'] : []; return c.length ? { calls: c } : {}; };
    const line: Line = { id: id(l.id), name: text(l.name, '名称未定'), color, style, loop: l.loop === true && l.points.length > 2, visible: l.visible !== false, ...(trains.length ? { trains } : {}), ...(typeof l.localColor === 'string' && /^#[0-9a-f]{6}$/i.test(l.localColor) ? { localColor: l.localColor } : {}),
      points: l.points.map(q => {
        if (!q || !Number.isFinite(q.lng) || !Number.isFinite(q.lat) || Math.abs(q.lng) > 180 || Math.abs(q.lat) > 85) return bad('点の位置が読み取れません');
        const station = q.kind === 'station';
        return { id: id(q.id), lng: q.lng, lat: q.lat, kind: station ? 'station' : 'via', structureToNext: Object.hasOwn(STRUCTURES, q.structureToNext) ? q.structureToNext : 'ground', ...(station ? { name: text(q.name, '名称未定') } : {}), ...(Number.isInteger(q.linkedStationCode) ? { linkedStationCode: q.linkedStationCode } : {}), ...links(station && q.transfers), ...runs(station && q.through), ...(station ? calls(q) : {}) } as Point;
      }) };
    return hasDuplicate(line) ? bad('同じ位置の点が連続しています') : line;
  }) };
}
