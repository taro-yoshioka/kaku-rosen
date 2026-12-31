import type { Line, LineStyle, Train } from './model';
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
/** 途中の駅で、各停や優等列車を乗り継ぐときの時間（分） */
export const CONNECT = 3;
/** 走っている優等列車と、停まる駅の順番。2駅以上に停まり、通過する駅もあるものだけが走るとみる */
export function trainStops(l: Line): { train: Train; stops: number[] }[] {
  const st = l.points.filter(p => p.kind === 'station');
  return (l.trains ?? []).map(train => ({ train, stops: st.flatMap((p, i) => (p.calls?.includes(train.id) ? [i] : [])) })).filter(t => t.stops.length > 1 && t.stops.length < st.length);
}
/** stops に停まる列車の、stops どうしの乗車時間（分、停車時間込み）を返す関数。環状線は短い方を通る */
function runner(l: Line) {
  const legs = [...measure(l).legs.values()], n = l.points.filter(p => p.kind === 'station').length, dwell = SPEED[l.style].dwell, ring = l.loop && legs.length === n;
  return (stops: number[]) => {
    const hop = (a: number, b: number) => { let d = 0; for (let k = a; k < b; k++) d += legs[k % legs.length]; return runSeconds(d, l.style) + dwell; }, m = stops.length, t = stops.slice(0, ring ? m : -1).map((s, k) => hop(s, k === m - 1 ? stops[0] + n : stops[k + 1])), upto = [0]; for (const x of t) upto.push(upto[upto.length - 1] + x);
    return stops.map((_, i) => stops.map((_, j) => { const one = Math.abs(upto[i] - upto[j]); return (ring ? Math.min(one, upto[m] - one) : one) / 60; }));
  };
}
/** 駅どうしの乗車時間（分、停車時間込み）。各停と優等列車を乗り継ぐ道も含めて、いちばん早いもの */
export function rides(l: Line): number[][] {
  const run = runner(l), n = l.points.filter(p => p.kind === 'station').length, best = run([...Array(n).keys()]), fast = trainStops(l); if (!fast.length) return best;
  for (const { stops } of fast) { const t = run(stops); stops.forEach((i, a) => stops.forEach((j, b) => { best[i][j] = Math.min(best[i][j], t[a][b]); })); }
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (i !== k) for (let j = 0; j < n; j++) if (j !== k && j !== i) best[i][j] = Math.min(best[i][j], best[i][k] + CONNECT + best[k][j]);
  return best;
}
/** 優等列車ごとの、最初の停車駅から最後の停車駅までの所要時間（秒）。両端の駅を結ばないものは part に区間を入れる。環状線では出さない */
export function trainTimes(l: Line): { train: Train; seconds: number; part?: string }[] {
  if (l.loop) return []; const st = l.points.filter(p => p.kind === 'station'), run = runner(l);
  return trainStops(l).map(({ train, stops }) => { const from = stops[0], to = stops[stops.length - 1]; return { train, seconds: run(stops)[0][stops.length - 1] * 60 - SPEED[l.style].dwell, ...(from > 0 || to < st.length - 1 ? { part: `${st[from].name}〜${st[to].name}` } : {}) }; });
}
