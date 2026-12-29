import { describe, expect, it } from 'vitest';
import { measure, meters, runSeconds } from '../src/calc';
import { emptyProject, hasDuplicate, linesAt, makePoint, newLine, parseProject, removePoint, reverse, settleTransfers, siblings, toggleKind, toggleTransfer } from '../src/edit';
import { nearestReal, REAL, suggestName } from '../src/real';
import { build } from '../src/geo';
import { SAMPLE } from '../src/sample';
const make = () => { const p = emptyProject(), l = newLine(p); for (const [x, y] of [[139.7, 35.6], [139.75, 35.62], [139.8, 35.6]]) l.points.push(makePoint(p, l, 'station', x, y)); return { p, l }; };
describe('編集', () => {
  it('仮の駅名は、使用済みの名前とも実在の駅名とも重ならない', () => { const n = make().l.points.map(q => q.name!); expect(new Set(n).size).toBe(3); for (const x of n) expect(REAL.some(s => s.name === x)).toBe(false); });
  it('乗り入れると同じ駅になり、地図でも1つの乗換駅になる', () => { const { p, l } = make(), m = newLine(p, 'subway'); m.points.push(makePoint(p, m, 'station', 0, 0, l.points[1]), makePoint(p, m, 'station', 139.75, 35.7)); expect(siblings(p, l.points[1])).toHaveLength(2); expect(linesAt(p, l.points[1])).toEqual([l, m]); expect(build(p.lines).stations.features).toHaveLength(4); expect(m.points[0].structureToNext).toBe('tunnel'); });
  it('逆向きにしても各区間の構造は変わらない', () => { const { l } = make(), before = l.points.map(q => q.name).reverse(); l.points[0].structureToNext = 'tunnel'; l.points[1].structureToNext = 'elevated'; reverse(l); expect(l.points.map(q => q.name)).toEqual(before); expect(l.points.slice(0, 2).map(q => q.structureToNext)).toEqual(['elevated', 'tunnel']); });
  it('環状線の点が減ると環状をやめる', () => { const { l } = make(); l.loop = true; removePoint(l, l.points[0].id); expect(l.loop).toBe(false); });
  it('隣と同じ位置を見つける', () => { const { l } = make(); expect(hasDuplicate(l)).toBe(false); l.points[1].lng = l.points[0].lng; l.points[1].lat = l.points[0].lat; expect(hasDuplicate(l)).toBe(true); });
});
describe('保存データ', () => {
  it('書いて読むと同じ', () => { const p = { ...emptyProject(), lines: SAMPLE }; expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p); });
  it('壊れたデータは受け付けない', () => { for (const d of [null, {}, { version: 2, lines: [] }, { version: 1, lines: [{}] }, { version: 1, lines: [{ points: [{ lng: 'x', lat: 1 }] }] }]) expect(() => parseProject(d)).toThrow(); });
});
describe('つなぐ', () => {
  const near = (n: string) => REAL.find(s => s.name === n)!;
  it('乗換駅では全路線に効き、もう一度で外れる。保存しても残る', () => {
    const { p, l } = make(), m = newLine(p), pt = l.points[1], c = near('乃木坂').code; m.points.push(makePoint(p, m, 'station', 0, 0, pt));
    expect(toggleTransfer(p, pt, c)).toBe(true); expect(m.points[0].transfers).toEqual([c]); expect(makePoint(p, l, 'station', 0, 0, pt).transfers).toEqual([c]); expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(toggleTransfer(p, m.points[0], c)).toBe(false); expect('transfers' in pt).toBe(false); toggleTransfer(p, pt, c); toggleKind(p, l.points[1]); expect('transfers' in pt).toBe(false);
  });
  it('遠くへ動かすと外れ、重ねた駅とのつながりは残さない', () => {
    const { p, l } = make(), pt = l.points[1], a = near('乃木坂'), b = near('六本木'); pt.lng = a.lng; pt.lat = a.lat; pt.transfers = [a.code, b.code];
    pt.linkedStationCode = a.code; expect(settleTransfers(p, pt)).toEqual([]); expect(pt.transfers).toEqual([b.code]); pt.lng += 0.1; expect(settleTransfers(p, pt)).toEqual(['六本木']); expect(pt.transfers).toBeUndefined();
  });
  it('壊れたつなぎ先は読み飛ばす', () => { const { p, l } = make(), d = JSON.parse(JSON.stringify(p)); d.lines[0].points[0].transfers = ['x', 5, 5, null]; d.lines[0].points[1].transfers = 'y'; const q = parseProject(d).lines[0].points; expect(q[0].transfers).toEqual([5]); expect('transfers' in q[1]).toBe(false); expect(l.points).toHaveLength(3); });
});
describe('計算', () => {
  it('東京駅〜新宿駅の直線距離は約6km', () => { expect(meters([139.7671, 35.6812], [139.7005, 35.6896])).toBeGreaterThan(6000); expect(meters([139.7671, 35.6812], [139.7005, 35.6896])).toBeLessThan(6150); });
  it('区間の合計が総距離になり、環状線は最後の区間も数える', () => { const { l } = make(), a = measure(l); expect([...a.legs.values()].reduce((x, y) => x + y)).toBeCloseTo(a.total, 3); l.loop = true; const b = measure(l); expect(b.legs.size).toBe(3); expect(b.total).toBeGreaterThan(a.total * 1.5); });
  it('短い区間では最高速度に届かない', () => { expect(300 / runSeconds(300, 'jr') * 3.6).toBeLessThan(60); });
});
describe('実在の駅', () => {
  it('品川駅のデータがあり、複数の路線がつながっている', () => { const s = REAL.find(x => x.name === '品川')!; expect(s.lines.length).toBeGreaterThan(3); expect(s.lines).toContain('京急本線'); expect(nearestReal(s.lng, s.lat)[0].s).toBe(s); });
  it('仮の駅名は近ければ新、離れていれば方角。実在する名前は避ける', () => {
    const s = REAL.find(x => x.name === '渋谷')!; expect(suggestName(s.lng + 0.002, s.lat, new Set())).toBe('新渋谷'); expect(suggestName(s.lng + 0.002, s.lat, new Set(['新渋谷']))).toBe('東渋谷');
    const k = REAL.find(x => x.name === '品川')!; expect(suggestName(k.lng, k.lat + 0.001, new Set(['新品川']))).toBe('品川北'); // 北品川は実在
    for (const r of REAL) { const n = suggestName(r.lng + 0.001, r.lat, new Set()); if (n) expect(n).not.toMatch(/^新新|^東東|[〈（(]/); }
  });
  it('海の真ん中など、駅が近くにない所では連番になる', () => { expect(suggestName(140.9, 34.8, new Set())).toBeNull(); });
  it('線を引いて乗り入れた駅は、実在の駅との接続も引き継ぐ', () => { const { p, l } = make(); l.points[1].linkedStationCode = 123; expect(makePoint(p, newLine(p), 'station', 0, 0, l.points[1]).linkedStationCode).toBe(123); });
});
