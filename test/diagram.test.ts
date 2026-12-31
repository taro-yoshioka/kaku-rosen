import { expect, it } from 'vitest';
import { diagramBands, diagramStops, wrapText } from '../src/diagram';
import { emptyProject, makePoint, newLine, pickColor } from '../src/edit';
import { REAL } from '../src/real';
const make = (ex: number[]) => { const p = emptyProject(), l = newLine(p, 'private'); for (let i = 0; i < 6; i++) { l.points.push(makePoint(p, l, 'station', 139.6 + i * 0.013, 35.72)); if (ex.includes(i)) l.points[i].calls = ['x']; } l.trains = [{ id: 'x', name: '急行', color: '#c8102e' }]; return { p, l }; };
it('通過点は出さず、駅を順番に並べる', () => { const { p, l } = make([]); l.points.splice(1, 0, makePoint(p, l, 'via', 139.605, 35.73)); const s = diagramStops(p, l); expect(s).toHaveLength(6); expect(s.map(x => x.name)).toEqual(l.points.filter(q => q.kind === 'station').map(q => q.name)); expect(s.some(x => x.calls.length > 0)).toBe(false); });
it('優等列車の帯は最初の停車駅から最後の停車駅まで。停車駅の多い順に並べる', () => { const { p, l } = make([1, 4]); l.trains!.push({ id: 'y', name: '快速', color: '#1668c7' }); for (const i of [0, 2, 4]) l.points[i].calls = [...(l.points[i].calls ?? []), 'y']; expect(diagramBands(l).map(b => [b.name, b.from, b.to])).toEqual([['快速', 0, 4], ['急行', 1, 4]]); expect(diagramStops(p, l).map(x => x.calls.join())).toEqual(['快速', '急行', '快速', '', '快速,急行', '']); l.loop = true; expect(diagramBands(l).every(b => b.from === 0 && b.to === 5)).toBe(true); });
it('乗り換え: 架空路線、重ねた実在の駅、「つなぐ」でつないだ駅', () => {
  const { p, l } = make([]), y = REAL.find(r => r.name === '八潮')!, m = newLine(p, 'jr'); m.name = '別の線'; l.points[2].linkedStationCode = y.code; l.points[3].transfers = [y.code]; m.points.push(makePoint(p, m, 'station', 0, 0, l.points[2]));
  const s = diagramStops(p, l); expect(s[2].fiction.map(x => x.name)).toEqual(['別の線']); expect(s[2].real).toEqual(['つくばエクスプレス']); expect(s[3].real).toEqual(['八潮駅（つくばエクスプレス）']); expect(s[0].real).toEqual([]);
});
it('優等列車の色は、路線の色と見分けやすいものにする', () => { expect(pickColor(['#2f8f4e'])).toBe('#c8102e'); for (const c of ['#c8102e', '#e4605e', '#e0761a']) expect(pickColor([c])).toBe('#1668c7'); });
it('長い名前は幅に収まるように分ける', () => { const w = (t: string) => [...t].length; expect(wrapText('東京メトロ千代田線', 5, w)).toEqual(['東京メトロ', '千代田線']); expect(wrapText('八潮', 5, w)).toEqual(['八潮']); expect(wrapText('上野取手)', 4, w)).toEqual(['上野取', '手)']); expect(wrapText('あい', 0, w)).toEqual(['あ', 'い']); });
