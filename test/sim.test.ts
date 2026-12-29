import { expect, it } from 'vitest';
import { AREA, STOPS, stopOf, throughOptions } from '../src/area';
import { meters } from '../src/calc';
import type { Line, LineStyle, Structure } from '../src/model';
import { REAL } from '../src/real';
import { buildCost, DEFAULTS, potentials, range, simulate, type Area, type Stop } from '../src/sim';
import known from './known-lines.json';

const real = new Map(REAL.map(s => [s.code, s])), at = (c: number): [number, number] => [real.get(c)!.lng, real.get(c)!.lat];
type Pt = { lng: number; lat: number; name: string; linkedStationCode?: number; transfers?: number[] };
const line = (pts: Pt[], style: LineStyle, structureToNext: Structure): Line => ({ id: 'x', name: 'x', color: '#000', style, loop: false, visible: true, points: pts.map((p, i) => ({ ...p, id: String(i), kind: 'station', structureToNext })) });
const linked = (c: number): Pt => ({ lng: at(c)[0], lat: at(c)[1], name: real.get(c)!.name, linkedStationCode: c });
const free = (lng: number, lat: number): Pt => ({ lng, lat, name: 'n' });
const code = (n: string, by: [number, number]) => REAL.filter(r => r.name === n).sort((p, q) => meters([p.lng, p.lat], by) - meters([q.lng, q.lat], by))[0].code;
/** 駅を近い順につないで路線の並びに戻す */
function chain(codes: number[]) {
  let best: number[] = [], min = Infinity;
  for (const s of codes) { const left = new Set(codes), o = [s]; left.delete(s); let d = 0; while (left.size) { const a = at(o[o.length - 1]), n = [...left].sort((p, q) => meters(a, at(p)) - meters(a, at(q)))[0]; d += meters(a, at(n)); o.push(n); left.delete(n); } if (d < min) { min = d; best = o; } }
  return best;
}

const side = (n: string, by: [number, number], l: string, to: string) => { const o = throughOptions(code(n, by)).find(x => x.id.startsWith(l + '|') && x.label.includes(to)); if (!o) throw new Error(`${n} ${l} ${to}`); return o.through; };
it('開業済みの路線を無かったことにして推計すると、多くは実績の0.65〜1.35倍に入る', () => {
  const ratio = known.map(k => {
    const own = k.riders as unknown as Record<string, number>, without = (s: Stop | undefined) => (!s || !own[s.code] ? s : s.lines <= 1 ? undefined : { ...s, lines: s.lines - 1, riders: Math.max(0, (s.riders ?? 0) - own[s.code]) });
    const area: Area = { cells: AREA.cells, stops: (x, y, r) => AREA.stops(x, y, r).map(without).filter((s): s is Stop => !!s) };
    const r = simulate(line(chain(Object.keys(own).map(Number)).map(linked), k.style as LineStyle, k.structure as Structure), area, c => without(stopOf(c)), DEFAULTS)!;
    return r.riders / (Object.values(own).reduce((a, b) => a + b, 0) / 2);
  });
  expect(ratio.filter(r => r > 0.65 && r < 1.35).length).toBeGreaterThanOrEqual(8);
  expect(Math.min(...ratio)).toBeGreaterThan(0.35);
});
const T: [number, number] = [139.767, 35.681], c = (n: string) => linked(code(n, T));
it('直通先を選ぶと、開業済みの直通4路線の多くは実績に近い', () => {
  const TH: Record<string, [string, string, string]> = { 埼玉高速鉄道: ['赤羽岩淵', '東京メトロ南北線', '目黒'], 東葉高速鉄道: ['西船橋', '東京メトロ東西線', '中野'], りんかい線: ['大崎', 'JR埼京線', '大宮'], みなとみらい線: ['横浜', '東急東横線', '渋谷'] };
  const ratio = known.filter(k => TH[k.name]).map(k => {
    const own = k.riders as unknown as Record<string, number>, w = (s: Stop | undefined) => (!s || !own[s.code] ? s : s.lines <= 1 ? undefined : { ...s, lines: s.lines - 1, riders: Math.max(0, (s.riders ?? 0) - own[s.code]) }), some = (l: (Stop | undefined)[]) => l.map(w).filter((s): s is Stop => !!s);
    const [n, l, to] = TH[k.name]; let cs = chain([...new Set([...Object.keys(own).map(Number), code(n, T)])]); if (cs[0] !== code(n, T)) cs = cs.reverse(); expect(cs[0]).toBe(code(n, T));
    const r = simulate(line(cs.map(linked), k.style as LineStyle, k.structure as Structure), { cells: AREA.cells, stops: (x, y, d) => some(AREA.stops(x, y, d)) }, x => w(stopOf(x)), DEFAULTS, { start: side(n, T, l, to) }, some(STOPS))!;
    return r.riders / (Object.values(own).reduce((a, b) => a + b, 0) / 2);
  });
  expect(ratio.filter(r => r > 0.7 && r < 1.3).length).toBeGreaterThanOrEqual(3); expect(Math.max(...ratio)).toBeLessThan(1.75);
});
it('国の評価がある延伸2件とは、利用者は少なめでも同じ桁', () => {
  const y = simulate(line([c('豊洲'), free(139.8065, 35.664), c('東陽町'), free(139.8155, 35.6795), c('住吉')], 'subway', 'tunnel'), AREA, stopOf, DEFAULTS, { start: side('豊洲', T, '東京メトロ有楽町線', '和光市'), end: side('住吉', T, '東京メトロ半蔵門線', '押上') }, STOPS)!; // 予測30.3万人、2,690億円、B/C 1.41
  const n = simulate(line([c('白金高輪'), c('品川')], 'subway', 'tunnel'), AREA, stopOf, DEFAULTS, { start: side('白金高輪', T, '東京メトロ南北線', '赤羽岩淵') }, STOPS)!; // 予測15.4万人、1,310億円、B/C 1.71
  for (const [r, riders, cost] of [[y, 303000, 2690], [n, 154000, 1310]] as const) {
    expect(r.riders / riders).toBeGreaterThan(0.45); expect(r.riders / riders).toBeLessThan(1.2); expect(Math.abs(r.cost.total / cost - 1)).toBeLessThan(0.2);
    const g = range(r); expect(g.bcr[0]).toBeLessThan(r.bcr); expect(g.bcr[1]).toBeGreaterThan(r.bcr);
  }
});
it('京葉線を東京から延ばすと、新木場や幕張からの乗り通しが加わり、京葉線の輸送量は大きく超えない', () => {
  const l = line([c('東京'), c('桜田門'), c('溜池山王'), c('六本木'), c('表参道'), c('渋谷')], 'jr', 'tunnel'), end = side('東京', T, 'JR京葉線', '蘇我'); expect(end.change).toBe(12.5);
  const a = simulate(l, AREA, stopOf, DEFAULTS)!, b = simulate(l, AREA, stopOf, DEFAULTS, { start: end }, STOPS)!, flip = simulate({ ...l, points: [...l.points].reverse() }, AREA, stopOf, DEFAULTS, { end }, STOPS)!;
  expect(a.through).toBe(0); expect(b.through).toBeGreaterThan(80000); expect(b.through).toBeLessThan(200000); expect(b.riders).toBeGreaterThan(a.riders); expect(b.bcr).toBeGreaterThan(a.bcr);
  expect(flip.riders / b.riders).toBeCloseTo(1, 1); expect(b.loads.length).toBe(5); expect(b.loads[0].riders).toBeGreaterThan(b.through * 0.99);
});
it('六本木一丁目など停まらない近くの駅からも移り、新駅には買い物・外食客が増える', () => {
  const l = line([c('東京'), c('溜池山王'), c('六本木'), free(139.7225, 35.6605), c('表参道'), c('渋谷')], 'jr', 'tunnel'), a = simulate(l, AREA, stopOf, { ...DEFAULTS, induce: 0 })!, b = simulate(l, AREA, stopOf, { ...DEFAULTS, induce: 1 })!;
  expect(a.moved.find(m => m.code === code('六本木一丁目', T))!.riders).toBeGreaterThan(500); expect(a.moved.reduce((t, m) => t + m.riders, 0)).toBeLessThan(a.riders * 2);
  expect(a.visit).toBeGreaterThan(1000); expect(b.visit).toBeGreaterThan(a.visit * 1.5); expect(b.riders).toBeGreaterThan(a.riders); expect(b.cost.total).toBe(a.cost.total);
});
it('新駅を実在の駅とつなぐと、その乗り換え客の分だけ利用者が増え、ほかの駅の利用者は減らない', () => {
  const at = (a: string[], b: string[] = []) => line([c('東京'), c('溜池山王'), { ...c('六本木'), transfers: b.map(n => code(n, T)) }, { ...free(139.7225, 35.6605), transfers: a.map(n => code(n, T)) }, c('表参道'), c('渋谷')], 'jr', 'tunnel'), run = (l: Line, e = {}) => simulate(l, AREA, stopOf, DEFAULTS, e, STOPS)!;
  const none = run(at([])), one = run(at(['乃木坂'])), two = run(at(['乃木坂', '広尾'])), sum = (r: typeof none) => r.joined.reduce((t, j) => t + j.riders, 0);
  expect(none.joined).toEqual([]); expect(sum(one)).toBeGreaterThan(500); expect(one.riders - none.riders).toBeCloseTo(sum(one), 3); expect(two.riders - none.riders).toBeCloseTo(sum(two), 3); expect(sum(two)).toBeGreaterThan(sum(one));
  one.stations.forEach((s, i) => expect(s.riders).toBeGreaterThanOrEqual(none.stations[i].riders)); expect(one.visit).toBeCloseTo(none.visit, 3); expect(one.bcr).toBeGreaterThanOrEqual(none.bcr); expect(one.cost.total).toBe(none.cost.total);
  expect(one.stations.reduce((a, s) => a + s.riders, 0)).toBeCloseTo(one.riders * 2, 3);
  // 路線が停まる駅・遠い駅・存在しない駅は数えない。実在の駅どうし（六本木と六本木一丁目）もつなげる
  expect(run(at(['表参道', '横浜'])).riders).toBeCloseTo(none.riders, 6); const bad = at([]); bad.points[3].transfers = [-1]; expect(run(bad).riders).toBeCloseTo(none.riders, 6);
  expect(run(at([], ['六本木一丁目'])).riders).toBeGreaterThan(none.riders + 500);
  // 2つの駅から同じ駅につないでも、倍にはならない
  expect(sum(run(at(['乃木坂'], ['乃木坂'])))).toBeLessThan(sum(one) * 1.4);
});
it('直通先を選んだ端の駅では、乗り換え客を二重に数えない', () => {
  const l = (t?: number[]) => line([{ ...free(139.7655, 35.6775), ...(t ? { transfers: t } : {}) }, c('溜池山王'), c('渋谷')], 'jr', 'tunnel'), e = { start: side('東京', T, 'JR京葉線', '蘇我') }, code1 = [code('東京', T)];
  expect(simulate(l(code1), AREA, stopOf, DEFAULTS, e, STOPS)!.riders).toBeCloseTo(simulate(l(), AREA, stopOf, DEFAULTS, e, STOPS)!.riders, 6); expect(simulate(l(code1), AREA, stopOf, DEFAULTS)!.joined[0].riders).toBeGreaterThan(1000);
});
it('建設費は構造ごとの距離と駅から決まり、前後で違う駅は高い方で数える', () => {
  const l = line([free(139.7, 35.7), free(139.72, 35.7), free(139.74, 35.7)], 'jr', 'ground'); l.points[1].structureToNext = 'tunnel';
  const c = buildCost(l, DEFAULTS); expect(c.st).toEqual({ ground: 1, elevated: 0, tunnel: 2 }); expect(c.km.ground).toBeCloseTo(c.km.tunnel, 1);
  expect(c.total).toBeCloseTo((c.km.ground * 70 + c.km.tunnel * 400 + 10 + 400) * 1.1, 6);
});
it('人は駅の間で分け合い、二重に数えない', () => {
  const area: Area = { cells: () => [{ lng: 139.7, lat: 35.7, pop: 1000, rail: 100, emp: 0, edu: 0, shop: 0 }], stops: () => [] }, one = potentials([free(139.7, 35.7)], area, DEFAULTS)[0].rail, two = potentials([free(139.7, 35.7), free(139.7, 35.7)], area, DEFAULTS);
  expect(two[0].rail + two[1].rail).toBeCloseTo(one, 6); expect(one).toBeLessThanOrEqual(100);
});
it('駅が足りない・人がいない・環状でも壊れない', () => {
  expect(simulate(line([free(139.7, 35.7)], 'jr', 'ground'), AREA, stopOf, DEFAULTS)).toBeNull();
  const sea = simulate(line([free(140.9, 34.7), free(141, 34.7)], 'jr', 'ground'), AREA, stopOf, DEFAULTS)!; expect(sea.riders).toBe(0); expect(Number.isFinite(sea.bcr)).toBe(true); expect(range(sea).bcr.every(Number.isFinite)).toBe(true);
  const l = line([free(139.7, 35.7), free(139.75, 35.7), free(139.72, 35.73)], 'jr', 'elevated'); l.loop = true; const r = simulate(l, AREA, stopOf, DEFAULTS)!; expect(r.riders).toBeGreaterThan(0); expect(r.stations.reduce((a, s) => a + s.riders, 0)).toBeCloseTo(r.riders * 2, 3);
});
