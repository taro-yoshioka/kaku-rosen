import type { Feature, FeatureCollection } from 'geojson';
import { stationKey, type Line, type LineStyle, type Structure } from './model';
import { mix } from './color';
import { cut, type Platform, type Run } from './rail';
import { smooth, toLngLat, toXY, type XY } from './curve';

const WORLD = 2 * Math.PI * 6378137;
/** 駅の敷地の長さ（m） */
const LENGTH: Record<LineStyle, number> = { shinkansen: 480, jr: 400, private: 280, subway: 200, monorail: 130 };
const fc = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });

/** 保存データ（点）から、表示用の線・駅・路線名の線を作る */
export function build(lines: Line[]) {
  const tracks: Run[] = [], platforms: Platform[] = [], names: Feature[] = [], stations = new Map<string, { f: Feature; lines: Set<string> }>();
  for (const l of lines) {
    if (!l.visible || l.points.length < 1) continue;
    const segs = l.points.length > 1 ? smooth(l.points.map(p => toXY(p.lng, p.lat)), l.loop) : [];
    // 同じ構造が続く区間は1本につなぎ、縞が途中で切れないようにする
    let run: XY[] = [], st: Structure | null = null;
    const toRun = (xy: XY[], k: Structure): Run => {
      const pts = xy.map(p => [p[0] / WORLD + 0.5, 0.5 - p[1] / WORLD] as XY), at = [0];
      for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return { style: l.style, st: k, color: l.color, pts, at };
    };
    const flush = () => { if (run.length > 1 && st) tracks.push(toRun(run, st)); };
    segs.forEach((s, i) => {
      const k = l.points[i].structureToNext;
      if (k !== st) { flush(); run = [s[0]]; st = k; }
      run.push(...s.slice(1));
    });
    flush();
    if (segs.length) names.push({ type: 'Feature', properties: { name: l.name, ink: mix(l.color, '#000000', 0.65) }, geometry: { type: 'LineString', coordinates: [segs[0][0], ...segs.flatMap(s => s.slice(1))].map(toLngLat) } });
    if (segs.length) {
      const all = toRun([segs[0][0], ...segs.flatMap(s => s.slice(1))], 'ground'), total = all.at.at(-1)!, step = segs[0].length - 1;
      l.points.forEach((p, i) => {
        if (p.kind !== 'station') return;
        const half = Math.min(LENGTH[l.style] / 2 / (WORLD * Math.cos((p.lat * Math.PI) / 180)), total / 2), c = all.at[i * step];
        // 駅の前後にある区間だけを見る（終着駅は片側だけ）
        const n = l.points.length, sides = [i > 0 || l.loop ? l.points[(i - 1 + n) % n] : null, i < n - 1 || l.loop ? l.points[i] : null].flatMap(q => (q ? [q.structureToNext === 'tunnel'] : []));
        const under = l.style === 'subway' ? sides.some(Boolean) : sides.every(Boolean);
        const add = (a: number, b: number) => platforms.push({ run: cut(all, a, b), under });
        if (l.loop && (c < half || c > total - half)) { add(0, (c + half) % total); add((c - half + total) % total, total); }
        else { const m = Math.max(half, Math.min(total - half, c)); add(m - half, m + half); } // 終着駅は路線の内側へ寄せる
      });
    }
    l.points.forEach((p, i) => {
      if (p.kind !== 'station') return;
      // 同じ名前・同じ位置の駅は乗換駅として1つにまとめる
      const key = stationKey(p), old = stations.get(key);
      if (old) { old.lines.add(l.id); return; }
      const prev = segs[i - 1]?.at(-2) ?? segs[i]?.[0], next = segs[i]?.[1] ?? segs[i - 1]?.at(-1);
      const rot = prev && next ? (Math.atan2(next[0] - prev[0], next[1] - prev[1]) * 180) / Math.PI - 90 : 0;
      const end = !l.loop && (i === 0 || i === l.points.length - 1);
      stations.set(key, { lines: new Set([l.id]), f: { type: 'Feature', properties: { name: p.name ?? '', rot, style: l.style, color: l.color, linked: p.linkedStationCode !== undefined, rank: end || p.linkedStationCode !== undefined ? 1 : 2 }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } } });
    });
  }
  for (const { f, lines: ls } of stations.values()) { const x = ls.size > 1 || f.properties!.linked; f.properties!.icon = x ? 'st-x' : f.properties!.style === 'subway' || f.properties!.style === 'monorail' ? `st-o-${f.properties!.color}` : 'st-bar'; if (ls.size > 1) f.properties!.rank = 0; }
  return { tracks, platforms, names: fc(names), stations: fc([...stations.values()].map(s => s.f)) };
}
