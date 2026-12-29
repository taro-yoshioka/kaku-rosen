import type { Line, LineStyle } from './model';
import { smooth, toLngLat, toXY, type XY } from './curve';

/** 所要時間の前提。max: 最高速度 km/h、acc: 加速・減速 km/h/s、dwell: 途中駅の停車 秒 */
export const SPEED: Record<LineStyle, { max: number; acc: number; dwell: number }> = {
  shinkansen: { max: 260, acc: 1.8, dwell: 60 }, jr: { max: 110, acc: 2.5, dwell: 30 }, private: { max: 100, acc: 2.8, dwell: 30 }, subway: { max: 80, acc: 3.3, dwell: 30 }, monorail: { max: 70, acc: 3, dwell: 30 },
};
const RAD = Math.PI / 180;
/** 2点間の距離（m、球面） */
export function meters(a: XY, b: XY) {
  const h = Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}
export function runSeconds(m: number, s: LineStyle) {
  const v = SPEED[s].max / 3.6, a = SPEED[s].acc / 3.6;
  return m >= (v * v) / a ? m / v + v / a : 2 * Math.sqrt(m / a);
}
/** segs[i] は点 i から次の点までの長さ。legs は駅から次の駅までの長さ */
export function measure(l: Line) {
  const segs = l.points.length < 2 ? [] : smooth(l.points.map(p => toXY(p.lng, p.lat)), l.loop).map(s => { const q = s.map(toLngLat); let d = 0; for (let i = 1; i < q.length; i++) d += meters(q[i - 1], q[i]); return d; });
  const st = l.points.flatMap((p, i) => (p.kind === 'station' ? [i] : [])), legs = new Map<number, number>(), closed = segs.length === l.points.length && st.length > 1;
  st.forEach((i, k) => {
    if (k === st.length - 1 && !closed) return;
    const end = k === st.length - 1 ? st[0] + l.points.length : st[k + 1]; let d = 0;
    for (let j = i; j < end; j++) d += segs[j % l.points.length]; legs.set(i, d);
  });
  let seconds = 0; for (const d of legs.values()) seconds += runSeconds(d, l.style);
  seconds += Math.max(0, legs.size - 1) * SPEED[l.style].dwell;
  return { segs, legs, total: segs.reduce((a, b) => a + b, 0), seconds, stations: new Set(st.map(i => l.points[i].id)).size };
}
export const km = (m: number) => (m < 995 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
export const mins = (s: number) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m}分` : `${Math.floor(m / 60)}時間${m % 60}分`; };
