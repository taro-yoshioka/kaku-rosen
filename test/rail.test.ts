import { expect, it } from 'vitest';
import { build } from '../src/geo';
import { visible } from '../src/rail';
import { SAMPLE } from '../src/sample';
it('画面で切り出しても、縞の位置（始点からの距離）がずれない', () => {
  const run = build([SAMPLE[0]]).tracks[1], size = 512 * 2 ** 14, [cx, cy] = run.pts[30];
  for (const w of [300, 900]) for (const p of visible(run, cx, cy, size, w, w)) {
    const [x, y] = [(p.pts[1][0] - w / 2) / size + cx, (p.pts[1][1] - w / 2) / size + cy];
    const i = run.pts.findIndex(q => Math.hypot(q[0] - x, q[1] - y) < 1e-9); if (i < 0) continue;
    expect(p.start + Math.hypot(p.pts[1][0] - p.pts[0][0], p.pts[1][1] - p.pts[0][1])).toBeCloseTo(run.at[i] * size, 3);
  }
  expect(visible(run, cx, cy, size, 300, 300).length).toBeGreaterThan(0);
  expect(visible(run, 0.1, 0.1, size, 300, 300)).toHaveLength(0);
});
it('駅の敷地は決めた長さになり、終着駅でも路線からはみ出さない', () => {
  const d = build([SAMPLE[0]]), len = d.platforms.map(p => p.run.at.at(-1)! - p.run.at[0]);
  expect(d.platforms).toHaveLength(SAMPLE[0].points.filter(p => p.kind === 'station').length);
  SAMPLE[0].points.filter(p => p.kind === 'station').forEach((p, i) => expect(len[i] * 40075016.7 * Math.cos((p.lat * Math.PI) / 180)).toBeCloseTo(480, 0));
  expect(d.platforms[0].run.at[0]).toBe(0);
});
it('トンネルの終着駅は、地下駅として描く', () => {
  const l = structuredClone(SAMPLE[1]); l.points.forEach((p, i) => { p.structureToNext = i === l.points.length - 1 ? 'ground' : 'tunnel'; });
  expect(build([l]).platforms.every(p => p.under)).toBe(true);
  l.points[0].structureToNext = 'ground'; expect(build([l]).platforms[0].under).toBe(false);
});
