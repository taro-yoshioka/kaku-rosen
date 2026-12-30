import { measure, meters, runSeconds, SPEED } from './calc';
import { LINK, type Line, type LineStyle, type Structure } from './model';

/** 500mメッシュ1つ。pop: 居住者、rail: そのうち鉄道で通勤・通学する人、emp: そこで働く人、edu: そのうち学校・学習支援（通学先の代わりの目安）、shop: そのうち宿泊・飲食・生活関連・娯楽（買い物や外食で来る人の目安） */
export interface Cell { lng: number; lat: number; pop: number; rail: number; emp: number; edu: number; shop: number }
/** 既存駅。riders は1日の乗降客数（不明なら undefined） */
export interface Stop { code: number; lng: number; lat: number; lines: number; riders?: number }
export interface Area { cells(lng: number, lat: number, radius: number): Cell[]; stops(lng: number, lat: number, radius: number): Stop[] }

export interface Params {
  /** 居住者・鉄道通勤通学者・従業者（shop を除く）・教育従業者・shop 1人あたりの、駅の1日の乗降数 */
  perPop: number; perRail: number; perEmp: number; perEdu: number; perShop: number;
  /** 新駅ができて新しく生まれる、買い物・外食客の割合（今いる分に対して） */
  induce: number;
  /** 既存駅の利用者のうち、この路線に乗る割合（路線数で割った取り分に掛ける） */
  transferShare: number;
  /** 乗り換え1回の時間（分）。歩きと待ち */
  change: number;
  /** 所要時間の差に対する選び方のゆるさ（分）と、遠い行き先ほど選ばれにくくなる度合い（分） */
  choice: number; reach: number;
  /** 利用者のうち、既存の鉄道から移る人の割合（残りは車・バスなどからと新規） */
  diverted: number;
  /** 既存ルートの速さ km/h（待ち・乗換を除く）、乗換と待ちの分、遠回りの倍率 */
  oldSpeed: number; oldWait: number; detour: number;
  /** 新路線の平均待ち時間（分） */
  wait: number;
  /** 建設単価 億円/km と、駅1つの費用 億円 */
  perKm: Record<Structure, number>; perStation: Record<Structure, number>;
  /** 車両などの費用（建設費に対する割合） */
  extra: number;
  timeValue: number; fare: number; operating: number; rate: number; years: number; buildYears: number;
  demandScale: number; costScale: number;
}
/** 徒歩圏の上限と、離れるほど利用しにくくなる度合い（m） */
export const WALK = 1500, DECAY = 450;
const pull = (d: number) => Math.exp(-d / DECAY);
/** 道のりを歩く時間（分） */
export const walkMinutes = (d: number) => (d * 1.25) / 80;

/** 駅ごとの潜在的な乗降客数。各メッシュの人を、徒歩圏の全駅に近い順の重みで分ける */
export function potentials(points: { lng: number; lat: number; code?: number }[], area: Area, p: Pick<Params, 'perPop' | 'perRail' | 'perEmp' | 'perEdu' | 'perShop'>) {
  const own = new Set(points.map(q => q.code).filter(c => c !== undefined));
  return points.map(s => {
    let pop = 0, rail = 0, emp = 0, edu = 0, shop = 0;
    for (const c of area.cells(s.lng, s.lat, WALK)) {
      const at: [number, number] = [c.lng, c.lat], d = meters(at, [s.lng, s.lat]); if (d > WALK) continue;
      let sum = 0;
      for (const q of points) { const e = meters(at, [q.lng, q.lat]); if (e <= WALK) sum += pull(e); }
      for (const q of area.stops(c.lng, c.lat, WALK)) { if (own.has(q.code)) continue; const e = meters(at, [q.lng, q.lat]); if (e <= WALK) sum += pull(e); }
      const reach = 1 / (1 + Math.exp((d - 1000) / 150)), w = (pull(d) / sum) * reach; // 1kmを超えると駅を使う人が減る
      pop += c.pop * w; rail += c.rail * w; emp += c.emp * w; edu += c.edu * w; shop += c.shop * w;
    }
    const visit = shop * p.perShop; return { pop, rail, emp, edu, shop, visit, riders: pop * p.perPop + rail * p.perRail + (emp - shop) * p.perEmp + edu * p.perEdu + visit };
  });
}

export function buildCost(l: Line, p: Params) {
  const m = measure(l), km: Record<Structure, number> = { ground: 0, elevated: 0, tunnel: 0 }, st: Record<Structure, number> = { ground: 0, elevated: 0, tunnel: 0 }, n = l.points.length;
  m.segs.forEach((d, i) => { km[l.points[i].structureToNext] += d / 1000; });
  const rank: Structure[] = ['tunnel', 'elevated', 'ground'];
  l.points.forEach((q, i) => {
    if (q.kind !== 'station') return;
    const near = [i > 0 || l.loop ? l.points[(i - 1 + n) % n].structureToNext : null, i < n - 1 || l.loop ? q.structureToNext : null];
    st[rank.find(r => near.includes(r)) ?? 'ground']++; // 前後で違うときは高い方の構造とみなす
  });
  const keys = Object.keys(km) as Structure[], track = keys.reduce((a, k) => a + km[k] * p.perKm[k], 0), stations = keys.reduce((a, k) => a + st[k] * p.perStation[k], 0);
  return { km, st, track: track * p.costScale, stations: stations * p.costScale, extra: (track + stations) * p.extra * p.costScale, total: (track + stations) * (1 + p.extra) * p.costScale };
}

/** 駅間の乗車時間（分）。環状線は短い方を通る */
function rideMinutes(l: Line) {
  const legs = [...measure(l).legs.values()].map(d => runSeconds(d, l.style) + SPEED[l.style as LineStyle].dwell), n = l.points.filter(q => q.kind === 'station').length, sum = (a: number, b: number) => { let s = 0; for (let k = a; k < b; k++) s += legs[k % legs.length]; return s; };
  return (i: number, j: number) => { const [a, b] = i < j ? [i, j] : [j, i], one = sum(a, b); return (l.loop && legs.length === n ? Math.min(one, sum(b, a + n)) : one) / 60; };
}

export interface Result { riders: number; /** 近くの駅から歩いて移る人と、新駅の買い物・外食客（どちらも1日の乗り降り、内訳） */ moved: { code: number; to: string; riders: number }[]; /** 「つなぐ」でつないだ駅から乗り換えてくる人（1日の利用者。riders に含む） */ joined: { code: number; id: string; walk: number; riders: number }[]; visit: number; /** 直通先から乗り通す人（riders に含む） */ through: number; /** 駅間ごとの1日の通過人数（両方向） */ loads: { from: string; to: string; riders: number }[]; stations: { id: string; name: string; riders: number; linked: boolean }[]; diverted: number; saved: number; cost: ReturnType<typeof buildCost>; userBenefit: number; revenue: number; operating: number; benefitPV: number; costPV: number; bcr: number }
/** 直通先。stops は端の駅に近い順の、直通先の沿線の駅。change はその駅での乗り換え時間（分、分かっているとき） */
export interface Through { stops: Stop[]; change?: number; /** 乗り入れる駅から先の、同じ路線の駅（近い順）。乗り入れずにそのまま乗って行ける */ beyond?: Stop[]; /** 乗り入れる実在の駅と、その駅で数える路線名 */ at?: number; line?: string }
/** 乗り入れ先。start と end は両端の駅、at は駅の順番ごと（途中の駅も可） */
export interface Ends { start?: Through; end?: Through; at?: Through[][] }
/** 概算。riders は1日にこの路線に乗る人数、金額は億円（年額または現在価値） */
export function simulate(l: Line, area: Area, stopOf: (code: number | undefined) => Stop | undefined, p: Params, ends: Ends = {}, all: Stop[] = []): Result | null {
  const st = l.points.filter(q => q.kind === 'station'); if (st.length < 2) return null;
  const cost = buildCost(l, p), pot = potentials(st.map(q => ({ lng: q.lng, lat: q.lat, code: q.linkedStationCode })), area, p), ride = rideMinutes(l);
  // 駅の力: 新駅は徒歩圏の全員、既存駅は現在の利用者のうち1路線分の取り分
  // 新駅では、買い物・外食客が今より増える分を上乗せする
  st.forEach((q, i) => { if (stopOf(q.linkedStationCode)) return; const more = pot[i].visit * p.induce; pot[i].visit += more; pot[i].riders += more; });
  // この路線が停まらない近くの駅（六本木に対する六本木一丁目など）から、歩いて移ってくる人。一番近い自分の駅に、近いほど多く移る。新駅は徒歩圏の分け合いで計算済み
  const nearby = st.map(() => 0), mine = new Set(st.map(q => q.linkedStationCode)), from = new Map<number, { i: number; d: number; s: Stop }>();
  st.forEach((q, i) => { if (stopOf(q.linkedStationCode)) for (const s of area.stops(q.lng, q.lat, 1200)) { if (mine.has(s.code)) continue; const d = meters([q.lng, q.lat], [s.lng, s.lat]), old = from.get(s.code); if (!old || d < old.d) from.set(s.code, { i, d, s }); } });
  const part: { i: number; code: number; n: number }[] = [];
  for (const { i, d, s } of from.values()) { const n = ((s.riders ?? 0) / Math.max(1, s.lines)) * (pull(d) / (1 + pull(d))) * p.transferShare; nearby[i] += n; part.push({ i, code: s.code, n }); }
  const last = st.length - 1, runs = st.map((_, i) => [...(ends.at?.[i] ?? []), ...(i === 0 && ends.start ? [ends.start] : []), ...(i === last && ends.end ? [ends.end] : [])]);
  const ended = runs.map((r, i) => !l.loop && (i === 0 || i === last) && r.length > 0);
  // 途中の駅で乗り入れる路線の利用者は、直通の方で数える。その路線の分を、駅の取り分から除く
  const rest = (i: number, s: Stop) => 1 - Math.min(1, new Set(runs[i].filter(r => r.at === s.code).map(r => r.line)).size / Math.max(1, s.lines));
  // 「つなぐ」でつないだ駅の乗り換え客。同じ駅のときの1路線分の取り分を、歩く距離で減らす。すでに数えた徒歩圏の人・近くの駅から移る人とは重ねない。
  // 距離0なら、駅を実在の駅に重ねたときの1路線分とそろう。直通先を選んだ端の駅は、直通の方で数える
  const ties = st.flatMap((q, i) => (ended[i] ? [] : [...new Set(q.transfers)].flatMap(code => { const s = mine.has(code) ? undefined : stopOf(code), d = s ? meters([q.lng, q.lat], [s.lng, s.lat]) : Infinity; return s && d <= LINK ? [{ i, s, d, w: pull(d), n: 0 }] : []; })));
  for (const t of ties) {
    const own = stopOf(st[t.i].linkedStationCode) ? part.find(m => m.i === t.i && m.code === t.s.code)?.n ?? 0 : pot[t.i].riders, sum = ties.filter(o => o.s === t.s).reduce((a, o) => a + o.w, 0);
    t.n = t.w * Math.max(0, ((t.s.riders ?? 0) / (t.s.lines + 1)) * p.transferShare * rest(t.i, t.s) - t.w * own) * (t.w / sum); // 2つの駅から同じ駅につないだら分け合う
  }
  const mass = st.map((q, i) => { const s = stopOf(q.linkedStationCode); if (s && ended[i]) return Math.min(s.riders ?? 0, pot[i].riders); // 直通先の人は下で別に数える
    if (!s) return pot[i].riders; const share = (Math.max(s.riders ?? 0, pot[i].riders) / (s.lines + 1)) * p.transferShare, left = rest(i, s);
    return (left < 1 ? Math.max(share * left, Math.min(share, pot[i].riders)) : share) + nearby[i]; });
  // 新駅の近くの人が、いま最寄りの駅まで余分にかけている時間。徒歩かバスの速い方で、手前に住む人もいるので6割とみる
  const access = st.map(q => { if (stopOf(q.linkedStationCode)) return 0; const near = area.stops(q.lng, q.lat, 5000).map(s => meters([s.lng, s.lat], [q.lng, q.lat])), d = near.length ? Math.min(...near) : 5000; return Math.min(d / 80, 6 + d / 200) * 0.6; });
  const boards = st.map(() => 0), legs = st.map(() => 0), add = (a: number, b: number, t: number) => { for (let k = a; k < b; k++) legs[k % st.length] += t; };
  const load = (i: number, j: number, t: number) => { const [a, b] = i < j ? [i, j] : [j, i]; if (l.loop && b - a > st.length / 2) add(b, a + st.length, t); else add(a, b, t); };
  const slow = (a: { lng: number; lat: number }, b: { lng: number; lat: number }) => (meters([a.lng, a.lat], [b.lng, b.lat]) / 1000 * p.detour) / p.oldSpeed * 60;
  /** その駅から乗る人の行き先の割り振り */
  const spread = (i: number) => { const a = st[i], w = st.map((b, j) => { if (i === j) return 0; const d = meters([a.lng, a.lat], [b.lng, b.lat]) / 1000; return mass[j] * (1 - Math.exp(-d / 1.2)) * Math.exp(-ride(i, j) / 25); }); return { w, sum: w.reduce((x, y) => x + y, 0) }; };
  let trips = 0, savedSum = 0;
  st.forEach((a, i) => {
    const { w, sum } = spread(i);
    if (!sum) return;
    const useful = 1 - Math.exp(-sum / 40000), out = (mass[i] / 2) * useful * p.demandScale; // 行き先が乏しい路線ほど使われない
    st.forEach((b, j) => {
      if (!w[j]) return; const t = (out * w[j]) / sum, d = meters([a.lng, a.lat], [b.lng, b.lat]) / 1000;
      const before = (d * p.detour) / p.oldSpeed * 60 + p.oldWait + access[i] + access[j], after = ride(i, j) + p.wait, s = Math.max(0, before - after);
      trips += t; savedSum += t * s; boards[i] += t; boards[j] += t; load(i, j, t);
    });
  });
  const moved = part.filter(m => !ended[m.i] && mass[m.i] > 0).map(m => ({ code: m.code, to: st[m.i].name ?? '', riders: boards[m.i] * m.n / mass[m.i] })).filter(m => m.riders >= 50).sort((a, b) => b.riders - a.riders);
  // 乗り換え客を、ほかの利用者を減らさずに上乗せする。行き先の割り振りは、その駅から乗る人と同じ。もともと鉄道の利用者なので、便益は割り引かない
  // n は乗る・降るの合計。片方は相手の駅の人数に入っているので、増える利用者はその半分（mass の数え方と同じ）
  const extra = st.map(() => 0); let transfer = 0, eased = 0;
  const joined = ties.map(t => {
    const { w, sum } = spread(t.i), all = sum ? (t.n / 2) * (1 - Math.exp(-sum / 40000)) * p.demandScale : 0;
    st.forEach((b, j) => {
      if (!w[j]) return; const n = (all * w[j]) / sum, before = slow(st[t.i], b) + p.oldWait + access[j], after = ride(t.i, j) + p.wait + walkMinutes(t.d);
      transfer += n; eased += n * Math.max(0, before - after); extra[t.i] += n; extra[j] += n; load(t.i, j, n);
    });
    return { code: t.s.code, id: st[t.i].id, walk: walkMinutes(t.d), riders: all };
  });
  extra.forEach((n, i) => { boards[i] += n; });
  // 直通: 直通先の各駅の利用者の行き先を関東の全駅に割り振り、新路線を通る方が早い分だけ移ってくるとみる。途中の駅で乗り換えて先へ行く人も含む
  let through = 0, gained = 0;
  const run = (from: Through, a: number) => {
    const change = from.change ?? p.change, order = st.map((_, k) => k).filter(k => k !== a), on = runs.map(r => new Set(r.flatMap(t => t.stops.map(s => s.code)))), here = new Set(from.stops.map(s => s.code)), at = new Map(st.map((q, k) => [q.linkedStationCode, k]));
    const ways = all.map(k => { const old = slow(st[a], k); let best = Infinity, via = order[0]; for (const j of order) { const t = ride(a, j) + (at.get(k.code) === j ? 0 : Math.min(p.change + slow(st[j], k), on[j].has(k.code) ? slow(st[j], k) : Infinity, meters([st[j].lng, st[j].lat], [k.lng, k.lat]) * 1.25 / 80)); if (t < best) { best = t; via = j; } } return { k, old, best, via }; });
    // 今の経路には、乗り入れずにそのまま乗って行き、先の駅で降りるか乗り換える道もある。速さは新路線と同じとみる
    let far = 0, prev: { lng: number; lat: number } = st[a]; const stay = (from.beyond ?? []).map(s => { far += (runSeconds(meters([prev.lng, prev.lat], [s.lng, s.lat]), l.style) + SPEED[l.style].dwell) / 60; prev = s; return { s, t: far }; });
    const remain = (k: { lng: number; lat: number; code?: number }) => { let t = Infinity; for (const v of stay) { if (v.t >= t) break; t = Math.min(t, v.t + (v.s.code === k.code ? 0 : p.change + slow(v.s, k))); } return t; }, kept = ways.map(w => remain(w.k)), keptFresh = st.map(remain);
    const fresh = order.filter(j => !stopOf(st[j].linkedStationCode));
    for (const u of from.stops) {
      const own = (u.riders ?? 0) / Math.max(1, u.lines) / 2 * p.demandScale; if (!own) continue;
      const toEnd = slow(u, st[a]), found: [number, number, number, number][] = []; let total = 0;
      const see = (pull: number, before: number, after: number, via: number) => { const w = pull * Math.exp(-before / p.reach); total += w; const x = (before - after) / p.choice; if (x > -4) found.push([via, w, x > 30 ? 1 : 1 / (1 + Math.exp(-x)), x > 30 ? before - after : p.choice * Math.log1p(Math.exp(x))]); };
      for (let i = 0; i < ways.length; i++) { const { k, old, best, via } = ways[i]; if (k.code === u.code || !k.riders) continue; const before = Math.min(slow(u, k) + p.oldWait, toEnd + change + old, toEnd + kept[i]); see(k.riders, before, here.has(k.code) || k.code === st[a].linkedStationCode ? Infinity : toEnd + best, via); }
      for (const j of fresh) see(pot[j].riders, Math.min(slow(u, st[j]) + p.oldWait, toEnd + change + slow(st[a], st[j]), toEnd + keptFresh[j]) + access[j], toEnd + ride(a, j), j);
      for (const [j, w, share, gain] of found) { const n = (own * w) / total * 2, t = n * share; through += t; gained += n * gain; boards[j] += t; load(a, j, t); } // 行きと帰り
    }
  };
  runs.forEach((r, i) => r.forEach(t => run(t, i)));
  const riders = trips + transfer + through, saved = riders ? (savedSum + eased + gained) / riders : 0, day = 365 * 0.9; // 休日の減少を見込む
  // 移ってきた人は短縮分すべて、新しく使う人は半分を便益とみなす（台形公式）
  // 直通で移る人は、いまの鉄道利用者なので割り引かない（便益は選択モデルのログサム）
  const userBenefit = (savedSum * (p.diverted + (1 - p.diverted) / 2) + eased + gained) * day * p.timeValue / 1e8;
  const revenue = trips * day * p.fare * (1 - p.diverted) / 1e8, operating = p.operating * (cost.km.ground + cost.km.elevated + cost.km.tunnel);
  let annuity = 0; for (let y = 1; y <= p.years; y++) annuity += 1 / (1 + p.rate) ** y;
  let grown = 0; for (let y = 0; y < p.buildYears; y++) grown += (1 + p.rate) ** y / p.buildYears; // 建設中の支出を開業時の価値に直す
  const benefitPV = (userBenefit + revenue - operating) * annuity, costPV = cost.total * grown;
  const visit = st.reduce((t, q, i) => t + (!stopOf(q.linkedStationCode) && pot[i].riders ? (boards[i] - extra[i]) * pot[i].visit / pot[i].riders : 0), 0);
  return { riders, through, moved, joined, visit, loads: st.slice(0, l.loop ? undefined : -1).map((q, i) => ({ from: q.name ?? '', to: st[(i + 1) % st.length].name ?? '', riders: legs[i] })), stations: st.map((q, i) => ({ id: q.id, name: q.name ?? '', riders: boards[i], linked: !!stopOf(q.linkedStationCode) })), diverted: p.diverted, saved, cost, userBenefit, revenue, operating, benefitPV, costPV, bcr: costPV ? benefitPV / costPV : 0 };
}

/**
 * 標準の前提。
 * 乗降の係数は、既存駅のうち1路線だけの1,423駅の乗降客数に合うよう求めた値（人口そのものは効かず、鉄道通勤通学者で説明できた。飲食・娯楽で働く人は、ほかの職場の約8倍効く）。
 * 移動時間・直通・取り分の値は、開業済み9路線の実績と、京葉線の現在の通過人数、国の事業評価2件（有楽町線・南北線の延伸）に照らして選んだ。test/sim.test.ts を参照。
 */
export const DEFAULTS: Params = {
  perPop: 0, perRail: 3.6, perEmp: 0.4, perEdu: 1.3, perShop: 3.2, induce: 0.2, transferShare: 1, change: 8, choice: 5, reach: 25, diverted: 0.8,
  oldSpeed: 35, oldWait: 6, detour: 1.25, wait: 3,
  perKm: { ground: 70, elevated: 130, tunnel: 400 }, perStation: { ground: 10, elevated: 30, tunnel: 200 }, extra: 0.1,
  timeValue: 51.1, fare: 200, operating: 5, rate: 0.04, years: 30, buildYears: 8, demandScale: 1, costScale: 1,
};
/** 実績や公表値が推計の何倍だったかの、おおよその幅 */
export const SPREAD = { demand: [0.75, 1.5], through: [0.6, 2], cost: [0.85, 1.2] } as const;
export function range(r: Result) {
  const demand = r.through > 0 ? SPREAD.through : SPREAD.demand, at = (d: number, c: number) => ((r.userBenefit + r.revenue) * d - r.operating) * (r.benefitPV / (r.userBenefit + r.revenue - r.operating)) / (r.costPV * c);
  return { riders: demand.map(x => r.riders * x), cost: SPREAD.cost.map(x => r.cost.total * x), bcr: [at(demand[0], SPREAD.cost[1]), at(demand[1], SPREAD.cost[0])] };
}
