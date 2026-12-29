import { describe, expect, it } from 'vitest';
import { smooth, toLngLat, toXY, type XY } from '../src/curve';
import { build } from '../src/geo';
import { SAMPLE } from '../src/sample';
const cross = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const hit = (a: XY, b: XY, c: XY, d: XY) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
const off = (p: XY, a: XY, b: XY) => { const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)); return Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1])); };
const cases: Record<string, XY[]> = {
  直角: [[0, 0], [1000, 0], [1000, 1000], [2000, 1000]], 鋭角: [[0, 0], [1000, 0], [100, 150], [1500, 300]],
  極端な間隔差: [[0, 0], [5000, 0], [5050, 60], [5000, 5000], [9000, 5000]], ジグザグ: [[0, 0], [500, 800], [600, -700], [900, 900], [1000, 0]],
};
describe('曲線', () => {
  for (const [n, pts] of Object.entries(cases)) it(`${n}: 全点を通り、輪も大きな飛び出しも出ない`, () => {
    const segs = smooth(pts), all = [segs[0][0], ...segs.flatMap(s => s.slice(1))];
    segs.forEach((s, i) => { expect(s[0]).toEqual(pts[i]); expect(s.at(-1)).toEqual(pts[i + 1]); const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); expect(Math.max(...s.map(p => off(p, pts[i], pts[i + 1]))) / len).toBeLessThan(0.3); });
    let x = 0; for (let i = 0; i < all.length - 1; i++) for (let j = i + 2; j < all.length - 1; j++) if (hit(all[i], all[i + 1], all[j], all[j + 1])) x++;
    expect(x).toBe(0);
  });
  it('環状線は始点に戻る', () => { const s = smooth(cases.直角, true); expect(s).toHaveLength(4); expect(s[3].at(-1)).toEqual([0, 0]); });
  it('座標変換は往復で一致する', () => { const p = toLngLat(toXY(139.7671, 35.6812)); expect(p[0]).toBeCloseTo(139.7671, 9); expect(p[1]).toBeCloseTo(35.6812, 9); });
  it('共有する駅は乗換駅として1つになる', () => { const s = build(SAMPLE).stations.features.filter(f => f.properties!.name === '有明中央'); expect(s).toHaveLength(1); expect(s[0].properties!.icon).toBe('st-x'); });
});
