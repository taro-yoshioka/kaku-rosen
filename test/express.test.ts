import { expect, it } from 'vitest';
import { AREA, STOPS, stopOf } from '../src/area';
import { expressSeconds, expressStops, measure, rides } from '../src/calc';
import { emptyProject, makePoint, newLine, parseProject, reverse, toggleKind } from '../src/edit';
import type { Line } from '../src/model';
import { DEFAULTS, simulate } from '../src/sim';
const make = (ex: number[] = [], n = 9) => { const p = emptyProject(), l = newLine(p, 'private'); for (let i = 0; i < n; i++) { l.points.push(makePoint(p, l, 'station', 139.6 + i * 0.013, 35.72)); if (ex.includes(i)) l.points[i].express = true; } return { p, l }; };
const run = (l: Line, express = DEFAULTS.express) => simulate(l, AREA, stopOf, { ...DEFAULTS, express }, {}, STOPS)!;
it('2駅以上で、通過駅もあるときだけ急行が走る', () => { expect(expressStops(make([0]).l)).toEqual([]); expect(expressStops(make([0, 1, 2], 3).l)).toEqual([]); expect(expressStops(make([0, 4, 8]).l)).toEqual([0, 4, 8]); expect(run(make([3]).l).riders).toBeCloseTo(run(make().l).riders, 6); });
it('急行で早くなり、各停より遅くはならない。途中駅へは乗り継ぎも使う', () => {
  const a = rides(make().l), b = rides(make([0, 6, 8]).l); a.forEach((r, i) => r.forEach((t, j) => { expect(b[i][j]).toBeLessThanOrEqual(t + 1e-9); expect(b[i][j]).toBeCloseTo(b[j][i], 9); }));
  expect(b[0][8]).toBeLessThan(a[0][8] - 2); expect(b[0][7]).toBeLessThan(a[0][7]); expect(b[2][3]).toBe(a[2][3]);
  const { l } = make([0, 8]); expect(expressSeconds(l)!).toBeLessThan(measure(l).seconds); expect(expressSeconds(make().l)).toBeUndefined();
});
it('停車駅の乗降者数と、路線の利用者・B/Cが増える', () => {
  const none = run(make().l), one = run(make([0, 4, 8]).l), flat = run(make([0, 4, 8]).l, 1);
  for (const i of [0, 4, 8]) expect(one.stations[i].riders / none.stations[i].riders).toBeGreaterThan(1.25); expect(one.riders).toBeGreaterThan(none.riders); expect(one.bcr).toBeGreaterThan(none.bcr); expect(one.cost.total).toBe(none.cost.total);
  expect(flat.saved).toBeGreaterThan(none.saved); expect(one.riders).toBeGreaterThan(flat.riders); expect(one.stations.reduce((t, s) => t + s.riders, 0)).toBeCloseTo(one.riders * 2, 3);
});
it('環状線でも壊れない', () => { const { p, l } = make([0, 2]); l.points = l.points.slice(0, 4); l.points[2].lat = 35.75; l.points[3].lat = 35.75; l.loop = true; const r = rides(l); expect(r.flat().every(t => Number.isFinite(t) && t >= 0)).toBe(true); expect(expressSeconds(l)).toBeUndefined(); expect(run(l).riders).toBeGreaterThan(0); expect(p.lines).toHaveLength(1); });
it('保存でき、逆向きにしても残り、通過点にすると消える。乗り入れた別の路線には移らない', () => {
  const { p, l } = make([0, 4]); expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p); reverse(l); expect(expressStops(l)).toEqual([4, 8]); expect(makePoint(p, newLine(p), 'station', 0, 0, l.points[4]).express).toBeUndefined(); toggleKind(p, l.points[4]); expect('express' in l.points[4]).toBe(false);
});
