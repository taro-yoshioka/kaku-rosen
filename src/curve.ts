export type XY = [number, number];
const R = 6378137, RAD = Math.PI / 180;
export const toXY = (lng: number, lat: number): XY => [lng * RAD * R, Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) * R];
export const toLngLat = ([x, y]: XY): XY => [x / R / RAD, (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / RAD];
const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * centripetal Catmull-Rom。区間ごとの点列を返す（区間 i は points[i]→points[i+1]）。
 * 両端では隣の点を折り返して仮の制御点にする。
 */
export function smooth(input: XY[], loop = false, steps = 24): XY[][] {
  const pts = input.filter((p, i) => i === 0 || dist(p, input[i - 1]) > 1e-6);
  if (pts.length !== input.length) throw new Error('同じ位置の点が連続しています');
  const n = pts.length, count = loop && n > 2 ? n : n - 1, out: XY[][] = [];
  const at = (i: number): XY => {
    if (loop && n > 2) return pts[(i + n) % n];
    if (i < 0) return [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]];
    if (i >= n) return [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1]];
    return pts[i];
  };
  for (let i = 0; i < count; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    if (n === 2) { out.push([p1, p2]); continue; }
    const t1 = Math.sqrt(dist(p0, p1)), t2 = t1 + Math.sqrt(dist(p1, p2)), t3 = t2 + Math.sqrt(dist(p2, p3));
    const mix = (a: XY, b: XY, ta: number, tb: number, t: number): XY => {
      const k = (t - ta) / (tb - ta);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    };
    const seg: XY[] = [];
    for (let s = 0; s <= steps; s++) {
      const t = t1 + ((t2 - t1) * s) / steps;
      const a1 = mix(p0, p1, 0, t1, t), a2 = mix(p1, p2, t1, t2, t), a3 = mix(p2, p3, t2, t3, t);
      seg.push(mix(mix(a1, a2, 0, t2, t), mix(a2, a3, t1, t3, t), t1, t2, t));
    }
    seg[0] = p1; seg[steps] = p2;
    out.push(seg);
  }
  return out;
}
