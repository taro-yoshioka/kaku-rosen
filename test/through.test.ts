import { expect, it } from 'vitest';
import { AREA, STOPS, stopOf, throughOptions } from '../src/area';
import { emptyProject, makePoint, newLine, parseProject, toggleKind, toggleThrough } from '../src/edit';
import { REAL } from '../src/real';
import { DEFAULTS, simulate, type Through } from '../src/sim';
import { connectHost, linkable, moveOldThrough, throughGain, throughNames, throughs } from '../src/simpanel';

const real = (n: string) => { const s = REAL.find(x => x.name === n)!; return { lng: s.lng, lat: s.lat, name: n, linkedStationCode: s.code }; };
/** 越谷レイクタウン〜八潮〜北綾瀬。八潮だけが途中の実在の駅 */
const make = () => { const p = emptyProject(), l = newLine(p, 'private'); for (const s of [real('越谷レイクタウン'), { lng: 139.83, lat: 35.83, name: '鶴ヶ曽根' }, real('八潮'), { lng: 139.838, lat: 35.793, name: '神明' }, real('北綾瀬')]) l.points.push(makePoint(p, l, 'station', 0, 0, s, 'tunnel')); connectHost({ changed() {}, lines: () => p.lines, choose() {} }); return { p, l, ya: l.points[2] }; };
const tx = (to: string) => throughOptions(real('八潮').linkedStationCode).find(o => o.to === to)!;

it('途中の駅でも乗り入れられ、向きを足すほど利用者が増える', () => {
  const { l } = make(), run = (at: Through[]) => simulate(l, AREA, stopOf, DEFAULTS, { at: [[], [], at, [], []] }, STOPS)!, none = run([]), one = run([tx('つくば').through]), two = run([tx('つくば').through, tx('秋葉原').through]);
  expect(none.through).toBe(0); expect(one.riders).toBeGreaterThan(none.riders); expect(two.riders).toBeGreaterThan(one.riders); expect(two.bcr).toBeGreaterThan(none.bcr);
});
it('乗り入れずにそのまま乗って行ける道と比べるので、遠回りの直通客は増えすぎない', () => {
  const { l } = make(), o = tx('つくば').through, run = (t: Through) => simulate(l, AREA, stopOf, DEFAULTS, { at: [[], [], [t], [], []] }, STOPS)!.through;
  expect(o.beyond!.map(s => s.code)).toContain(real('秋葉原').linkedStationCode); expect(run(o)).toBeLessThan(run({ ...o, beyond: [] }) * 0.7);
});
it('重ねて置いた駅は、つなげる駅の候補ではなく、乗り入れ先を選べる', () => {
  const { l, ya } = make(); expect(linkable(l, ya)).toEqual([]); expect(throughs(l, ya).map(r => `${r.line} ${r.to}`)).toEqual(['つくばエクスプレス 秋葉原方面', 'つくばエクスプレス つくば方面']);
  expect(toggleThrough(ya, tx('つくば').id)).toBe(true); expect(throughNames(l, ya)).toEqual(['つくばエクスプレス（つくば方面）']); expect(throughGain(l, ya, tx('秋葉原').id)).toMatch(/^利用者 \+/);
  expect(toggleThrough(ya, tx('つくば').id)).toBe(false); expect('through' in ya).toBe(false);
});
it('同じ駅を通るほかの架空路線にも乗り入れられ、互いに指定しても止まらない', () => {
  const { p, l, ya } = make(), m = newLine(p, 'subway'); m.points.push(makePoint(p, m, 'station', 0, 0, real('亀有')), makePoint(p, m, 'station', 0, 0, ya), makePoint(p, m, 'station', 0, 0, real('草加')));
  const mine = throughs(l, ya).filter(r => r.id.startsWith('~')); expect(mine.map(r => r.to)).toEqual(['亀有方面', '草加方面']);
  const back = throughs(m, m.points[1]).find(r => r.id.startsWith('~'))!; toggleThrough(m.points[1], back.id); expect(throughGain(l, ya, mine[0].id)).toMatch(/^利用者 \+/);
  toggleThrough(ya, mine[0].id); p.lines = [l]; expect(throughNames(l, ya)).toEqual([]); // 相手の路線を消しても壊れない
});
it('乗り入れ先は保存でき、壊れた値は読み飛ばす', () => {
  const { p, ya } = make(); toggleThrough(ya, tx('つくば').id); expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p);
  const d = JSON.parse(JSON.stringify(p)); d.lines[0].points[2].through = [1, 'a', 'a', '']; expect(parseProject(d).lines[0].points[2].through).toEqual(['a']); toggleKind(p, ya); expect('through' in ya).toBe(false);
});
it('以前の版で選んだ直通先を引き継ぐ', () => {
  const { p, l } = make(), g = globalThis as unknown as { localStorage?: unknown }, old = g.localStorage; g.localStorage = { getItem: () => JSON.stringify({ through: { [l.points[4].id]: 'x|1' } }) };
  try { expect(moveOldThrough(p.lines)).toBe(true); expect(l.points[4].through).toEqual(['x|1']); expect(moveOldThrough(p.lines)).toBe(false); } finally { g.localStorage = old; }
});
