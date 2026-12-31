import { expect, it } from 'vitest';
import { AREA, STOPS, stopOf } from '../src/area';
import { measure, rides, trainStops, trainTimes } from '../src/calc';
import { addTrain, emptyProject, makePoint, MAX_TRAINS, newLine, parseProject, removeTrain, reverse, toggleCall, toggleKind } from '../src/edit';
import type { Line } from '../src/model';
import { DEFAULTS, simulate } from '../src/sim';
const make = (ex: number[] = [], n = 9) => { const p = emptyProject(), l = newLine(p, 'private'); for (let i = 0; i < n; i++) { l.points.push(makePoint(p, l, 'station', 139.6 + i * 0.013, 35.72)); if (ex.includes(i)) l.points[i].calls = ['x']; } if (ex.length) l.trains = [{ id: 'x', name: '急行', color: '#c8102e' }]; return { p, l }; };
const expressStops = (l: Line) => trainStops(l)[0]?.stops ?? [], expressSeconds = (l: Line) => trainTimes(l)[0]?.seconds;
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
  const { p, l } = make([0, 4]); expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p); reverse(l); expect(expressStops(l)).toEqual([4, 8]); expect(makePoint(p, newLine(p), 'station', 0, 0, l.points[4]).calls).toBeUndefined(); toggleKind(p, l.points[4]); expect('calls' in l.points[4]).toBe(false);
});
it('種別を何種類も作れる。両端に停めて追加し、名前は重ならない', () => {
  const { l } = make(), t = Array.from({ length: MAX_TRAINS }, () => addTrain(l)!); expect(addTrain(l)).toBeNull(); expect(new Set(t.map(x => x.name)).size).toBe(MAX_TRAINS); expect(new Set(t.map(x => x.color)).size).toBe(MAX_TRAINS); expect(t.some(x => x.color === l.color)).toBe(false);
  expect(trainStops(l).map(x => x.stops)).toEqual(Array(MAX_TRAINS).fill([0, 8])); removeTrain(l, t[0].id); expect(l.trains).toHaveLength(MAX_TRAINS - 1); expect(l.points[0].calls).not.toContain(t[0].id); for (const x of t.slice(1)) removeTrain(l, x.id); expect('trains' in l).toBe(false); expect('calls' in l.points[0]).toBe(false);
});
it('種別を足すと、どの区間も遅くならない。優等列車どうしの乗り継ぎも使う。倍率は重ねてかけない', () => {
  const { l } = make([0, 2, 4, 6, 8], 12), one = rides(l), a = run(l), s = addTrain(l)!; toggleCall(l.points[4], s.id); const two = rides(l); one.forEach((r, i) => r.forEach((t, j) => expect(two[i][j]).toBeLessThanOrEqual(t + 1e-9)));
  expect(two[0][11]).toBeLessThan(one[0][11]); expect(trainTimes(l).map(t => t.part)).toEqual([`${l.points[0].name}〜${l.points[8].name}`, undefined]); expect(run(l).stations[0].riders / a.stations[0].riders).toBeLessThan(1.2);
});
it('以前の版の「急行」を引き継ぎ、壊れた種別は読み飛ばす', () => {
  const { p } = make(), d = JSON.parse(JSON.stringify(p)); for (const i of [0, 3]) d.lines[0].points[i].express = true; const q = parseProject(d); expect(q.lines[0].trains!.map(t => t.name)).toEqual(['急行']); expect(trainStops(q.lines[0])[0].stops).toEqual([0, 3]); expect(JSON.stringify(q)).not.toContain('"express":'); expect(parseProject(JSON.parse(JSON.stringify(q)))).toEqual(q);
  d.lines[0].trains = [null, { id: 'a', name: ' ', color: 'red' }, { id: 'a', name: '重複' }, { id: 3 }]; d.lines[0].points[1].calls = ['a', 'a', 'zz', 5]; const r = parseProject(d).lines[0]; expect(r.trains).toHaveLength(1); expect(r.trains![0].name).toBe('優等列車'); expect(r.points[1].calls).toEqual(['a']); expect(r.points[0].calls).toBeUndefined();
});
it('各停の色は保存でき、壊れた値は捨てて標準に戻る', () => {
  const { p, l } = make(); l.localColor = '#123abc'; const d = JSON.parse(JSON.stringify(p)); expect(parseProject(d)).toEqual(p); d.lines[0].localColor = 'red'; expect('localColor' in parseProject(d).lines[0]).toBe(false);
});
