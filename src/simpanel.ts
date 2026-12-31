import { trainStops } from './calc';
import { AREA, STOPS, stopOf, throughOptions } from './area';
import { el } from './dom';
import { nearestReal, realStation, type RealStation } from './real';
import { LINK, stationKey, STRUCTURES, type Line, type Point, type Structure } from './model';
import { DEFAULTS, range, simulate, walkMinutes, type Params, type Result, type Through } from './sim';

const KEY = 'kanto-rail-sim', KEYS = Object.keys(STRUCTURES) as Structure[];
interface Settings { induce: number; express: number; station: number; demand: number; cost: number; diverted: number; rate: number; years: number; perKm: Record<Structure, number> }
const standard = (): Settings => ({ induce: DEFAULTS.induce, express: DEFAULTS.express, station: DEFAULTS.perStation.tunnel, demand: 1, cost: 1, diverted: DEFAULTS.diverted, rate: DEFAULTS.rate, years: DEFAULTS.years, perKm: { ...DEFAULTS.perKm } });
const within = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && v >= a && v <= b ? v : d);
function load(): Settings {
  const d = standard();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>, km = (s.perKm ?? {}) as Partial<Record<Structure, number>>;
    return { induce: within(s.induce, 0, 1, d.induce), express: within(s.express, 1, 2.5, d.express), station: within(s.station, 1, 2000, d.station), demand: within(s.demand, 0.5, 2, 1), cost: within(s.cost, 0.5, 2, 1), diverted: within(s.diverted, 0, 1, d.diverted), rate: within(s.rate, 0.01, 0.04, d.rate), years: s.years === 50 ? 50 : 30,
      perKm: { ground: within(km.ground, 1, 2000, d.perKm.ground), elevated: within(km.elevated, 1, 2000, d.perKm.elevated), tunnel: within(km.tunnel, 1, 2000, d.perKm.tunnel) } };
  } catch { return d; }
}
/** open は編集画面、viewOpen は路線図の下の「採算シミュレーション」の開閉 */
let set = load(), open = false, viewOpen = true, more = false;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch { /* 前提が残らないだけなので続ける */ } };
const people = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(1)}万人` : `${(Math.round(n / 100) * 100).toLocaleString()}人`);
const oku = (n: number) => (Math.abs(n) >= 100 ? (Math.round(n / 10) * 10).toLocaleString() : n.toFixed(n < 10 ? 1 : 0)) + '億円';
const params = (): Params => ({ ...DEFAULTS, demandScale: set.demand, costScale: set.cost, diverted: set.diverted, rate: set.rate, years: set.years, perKm: set.perKm, induce: set.induce, express: set.express, perStation: { ...DEFAULTS.perStation, tunnel: set.station } });

/** 画面側とのつなぎ。changed: 前提を変えたとき、lines: 全部の架空路線、choose: 駅の乗り入れ先を選ぶ画面を開く */
let host = { changed: () => {}, lines: (): Line[] => [], choose: (_: string) => {} };
export const connectHost = (h: typeof host) => { host = h; };
/** 以前の版では、両端の直通先を前提と一緒に保存していた。路線のデータへ移す。移したら true */
export function moveOldThrough(lines: Line[]): boolean {
  let moved = false;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { through?: Record<string, unknown> }; if (!s.through) return false;
    for (const p of lines.flatMap(l => l.points)) { const v = s.through[p.id]; if (typeof v === 'string' && v && p.kind === 'station' && !p.through) { p.through = [v]; moved = true; } }
  } catch { /* 読めなければ、選び直してもらう */ }
  return moved;
}
/** 移し替えを保存できたあとで、古い控えを消す */
export const forgetOldThrough = () => save();

export interface Run { id: string; line: string; to: string; through: () => Through | undefined }
/** その駅から乗り入れられる路線と方面。重ねた駅・つないだ駅と、どちらもなければすぐ近くの実在の駅（東京駅の京葉線ホームのように離れた所もある）、同じ駅を通るほかの架空路線 */
export function throughs(a: Line, p: Point, fiction = true): Run[] {
  const codes = [...(p.linkedStationCode !== undefined ? [p.linkedStationCode] : nearestReal(p.lng, p.lat, 6).filter(n => n.d < 600).map(n => n.s.code)), ...(p.transfers ?? [])], seen = new Set<string>();
  const real: Run[] = codes.flatMap(throughOptions).filter(o => !seen.has(o.id) && seen.add(o.id)).map(o => ({ id: o.id, line: o.line, to: `${o.to}方面`, through: () => o.through }));
  if (!fiction) return real;
  const key = stationKey(p);
  return [...host.lines().filter(l => l !== a && l.id !== a.id).flatMap(l => {
    const st = l.points.filter(q => q.kind === 'station'), at = st.findIndex(q => stationKey(q) === key || (q.linkedStationCode !== undefined && q.linkedStationCode === p.linkedStationCode)); if (at < 0 || st.length < 2) return [];
    const sides: [string, string, Point[]][] = l.loop ? [['*', '環状線', [...st.slice(at + 1), ...st.slice(0, at)]]] : ([['<', st.slice(0, at).reverse()], ['>', st.slice(at + 1)]] as [string, Point[]][]).filter(([, s]) => s.length).map(([k, s]) => [k, `${s[s.length - 1].name}方面`, s]);
    // 相手の駅の人数は、相手の路線だけを計算した乗降者数を使う
    return sides.map(([k, to, s]): Run => ({ id: `~${l.id}${k}`, line: l.name, to, through: () => { const r = forecast(l, false).r; if (!r) return undefined; const stop = (q: Point) => ({ code: q.linkedStationCode ?? -1 - st.indexOf(q), lng: q.lng, lat: q.lat, lines: 1, riders: r.stations.find(x => x.id === q.id)?.riders }); return { stops: s.map(stop), beyond: sides.filter(x => x[2] !== s).flatMap(x => x[2]).map(stop) }; } }));
  }), ...real];
}
const chosen = (a: Line, p: Point, fiction = true) => (p.through?.length ? throughs(a, p, fiction).filter(o => p.through!.includes(o.id)) : []);
export const throughNames = (a: Line, p: Point) => chosen(a, p).map(o => `${o.line}（${o.to}）`);
const memo = new Map<string, Result | null>();
/** 今の前提での計算結果。同じ条件なら使い回す。fiction が false なら、ほかの架空路線への乗り入れは入れない */
function forecast(a: Line, fiction = true) {
  const st = a.points.filter(p => p.kind === 'station'), runs = st.map(p => chosen(a, p, fiction));
  const other = runs.flat().some(o => o.id.startsWith('~')) ? host.lines().filter(l => l.id !== a.id).map(l => [l.id, l.points, l.style, l.loop]) : 0;
  const key = JSON.stringify([a.points, a.style, a.loop, set, runs.map(r => r.map(o => o.id)), other]); let r = memo.get(key);
  if (r === undefined) { r = simulate(a, AREA, stopOf, params(), { at: runs.map(x => x.flatMap(o => o.through() ?? [])) }, STOPS); if (memo.size > 200) memo.clear(); memo.set(key, r); }
  return { st, runs, r };
}
/** 選んだ駅の、1日の乗り降りの予想。others は同じ駅を通るほかの架空路線 */
export function stationForecast(a: Line, p: Point, others: Line[]): Node[] {
  if (p.kind !== 'station') return [];
  const of = (l: Line, id: string) => { const { r } = forecast(l), s = r?.stations.find(x => x.id === id); return r && s ? { n: s.riders, g: range(r).riders.map(x => (r.riders ? (x / r.riders) * s.riders : 0)) } : null; }, m = of(a, p.id);
  if (!m) return [el('span', { textContent: '駅を2つ以上置くと、乗降者数の予想が出ます' })];
  const change = forecast(a).r?.joined.filter(j => j.id === p.id) ?? [], sum = change.reduce((t, j) => t + j.riders, 0);
  const now = stopOf(p.linkedStationCode)?.riders, key = stationKey(p);
  const more = others.flatMap(l => { const q = l.points.find(x => x.kind === 'station' && stationKey(x) === key), o = q && of(l, q.id); return o ? [`${l.name} ${people(o.n)}`] : []; });
  const fast = trainStops(a).some(t => p.calls?.includes(t.train.id));
  return [el('span', {}, '乗降者数の予想 ', el('strong', { textContent: `1日 ${people(m.n)}` })), el('small', { textContent: `幅 ${people(m.g[0])}〜${people(m.g[1])}。「${a.name}」の分${fast ? `。優等列車の停車駅として${set.express.toFixed(1)}倍` : ''}` }),
    ...(change.length ? [el('small', { textContent: `うち乗り換え客: 1日 ${people(sum)}（${change.map(j => realStation(j.code)?.name).join('・')}から）` })] : p.transfers?.length ? [el('small', { textContent: `${p.transfers.map(c => realStation(c)?.name).join('・')}とつないでいます。${ended(a, p) ? 'この駅は直通先を選んでいるため、乗り換え客は直通の人数に含めています' : 'この路線が停まる駅なので、乗り換え客は加えていません'}` })] : []),
    ...(p.through?.length ? [el('small', { textContent: `乗り入れ: ${throughNames(a, p).join('、')}` })] : []),
    ...(more.length ? [el('small', { textContent: `ほかの架空路線: ${more.join('、')}` })] : []), ...(now ? [el('small', { textContent: `実在の駅の現在の乗降客数: 1日 ${people(now)}` })] : [])];
}
/** 乗り入れ先を選んだ端の駅。乗り換え客は直通の方で数える */
const ended = (a: Line, p: Point) => { const st = a.points.filter(q => q.kind === 'station'); return !a.loop && (st[0]?.id === p.id || st[st.length - 1]?.id === p.id) && chosen(a, p).length > 0; };
export interface Near { s: RealStation; d: number; on: boolean }
/** 選んだ駅から「つなぐ」ことができる実在の駅。近い順。この路線がもともと停まる駅は除く */
export function linkable(a: Line, p: Point): Near[] {
  const mine = new Set(a.points.map(q => q.linkedStationCode));
  return nearestReal(p.lng, p.lat, 30).map(({ s, d }) => ({ s, d, on: !!p.transfers?.includes(s.code) })).filter((n, i, all) => n.on || (n.d <= LINK && !mine.has(n.s.code) && all.slice(0, i).filter(m => !m.on && !mine.has(m.s.code)).length < 10));
}
/** その駅とつないだときに増える、この路線の1日の利用者（乗り換え客）。計算できないときは理由 */
export function linkGain(a: Line, p: Point, code: number): string {
  if (ended(a, p)) return '直通の人数に含む';
  const t = { ...a, points: a.points.map(q => (q.id === p.id && !q.transfers?.includes(code) ? { ...q, transfers: [...(q.transfers ?? []), code] } : q)) }, r = forecast(t).r;
  if (!r) return ''; if (!stopOf(code)?.riders) return '乗降客数が不明'; const j = r.joined.find(x => x.id === p.id && x.code === code); return j ? `利用者 +${people(j.riders)}` : '';
}
/** その駅で乗り入れると増える（やめると減る）、この路線の1日の利用者 */
export function throughGain(a: Line, p: Point, id: string): string {
  const on = [...(p.through ?? []).filter(x => x !== id), id], use = (t: string[]) => forecast({ ...a, points: a.points.map(q => (q.id === p.id ? { ...q, through: t } : q)) }).r?.riders, x = use(on), y = use(on.slice(0, -1));
  return x === undefined || y === undefined ? '' : `利用者 ${x >= y ? '+' : '−'}${people(Math.abs(x - y))}`;
}
interface Row { key: string; name: string; note: string; label: string; on: boolean; act: string; gain: () => string; toggle: () => void }
/** 一覧。人数は後から埋める */
function rowList(rows: Row[], head: Node[] = []): HTMLElement {
  const gains = rows.map(() => el('b')), fill = (i: number) => { if (i >= rows.length || (i && !gains[i].isConnected)) return; gains[i].textContent = rows[i].gain(); setTimeout(() => fill(i + 1)); }; setTimeout(() => fill(0));
  return el('ul', {}, ...head, ...rows.map((r, i) => el('li', {}, el('span', {}, el('strong', { textContent: r.name }), el('small', { textContent: r.note })), gains[i], el('button', { type: 'button', 'data-code': r.key, 'aria-pressed': r.on, 'aria-label': r.label, textContent: r.act, onclick: r.toggle }))));
}
export type Tab = 'transfer' | 'through';
/** 「つなぐ」の欄。乗り換えと乗り入れを切り替える */
export function linkPanel(a: Line, p: Point, tab: Tab, on: { tab(t: Tab): void; transfer(code: number): void; through(r: Run): void }): Node[] {
  const list = linkable(a, p), runs = throughs(a, p), own = realStation(p.linkedStationCode), n = (list.filter(x => x.on).length) + (own ? 1 : 0), m = runs.filter(r => p.through?.includes(r.id)).length;
  const head = el('div', { className: 'tabs', role: 'group', 'aria-label': 'つなぎ方' }, ...([['transfer', '乗り換え', n], ['through', '乗り入れ（直通）', m]] as [Tab, string, number][]).map(([k, t, c]) => el('button', { type: 'button', 'data-code': k, 'aria-pressed': k === tab, textContent: t + (c ? ` ${c}` : ''), onclick: () => on.tab(k) })));
  if (tab === 'transfer') {
    const joined = own ? [el('li', {}, el('span', {}, el('strong', { textContent: own.name }), el('small', { textContent: `${own.lines.length > 3 ? `${own.lines.slice(0, 2).join('・')}など${own.lines.length}路線` : own.lines.join('・')}。乗り換え客は計算に入っています` })), el('b', { className: 'done', textContent: '乗換駅に設定済み' }))] : [];
    return [head, rowList(list.map(({ s, d, on: c }) => ({ key: String(s.code), name: s.name, note: `徒歩${Math.max(1, Math.round(walkMinutes(d)))}分・${s.lines.length > 2 ? `${s.lines[0]}など${s.lines.length}路線` : s.lines.join('・')}`, label: `${s.name}${c ? 'とのつながりを外す' : 'とつなぐ'}`, on: c, act: c ? '外す' : 'つなぐ', gain: () => linkGain(a, p, s.code), toggle: () => on.transfer(s.code) })), joined),
      ...(list.length ? [] : [el('small', { textContent: `${own ? 'ほかに、' : ''}${(LINK / 1000).toFixed(1)}km以内でつなげる実在の駅はありません。` })])];
  }
  if (!runs.length) return [head, el('span', { textContent: '乗り入れられる路線がありません。実在の駅に重ねて置くか、「乗り換え」で近くの駅とつなぐと選べます。' })];
  return [head, rowList(runs.map(r => { const c = !!p.through?.includes(r.id); return { key: r.id, name: r.line, note: r.to + (r.id.startsWith('~') ? '・架空路線' : ''), label: `${r.line}（${r.to}）${c ? 'への乗り入れをやめる' : 'に乗り入れる'}`, on: c, act: c ? 'やめる' : '乗り入れる', gain: () => throughGain(a, p, r.id), toggle: () => on.through(r) }; }))];
}
function result(a: Line, view = false): (Node | string)[] {
  const { st, runs, r } = forecast(a);
  if (!r) return [el('p', { className: 'note', textContent: '駅を2つ以上置くと計算できます。' })];
  const g = range(r), stat = (t: string, v: string, s: string) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: v }), el('small', { textContent: s }));
  const line = (t: string, v: string) => el('tr', {}, el('th', { scope: 'row', textContent: t }), el('td', { textContent: v }));
  const moved = r.moved.reduce((t, m) => t + m.riders, 0), joined = r.joined.reduce((t, j) => t + j.riders, 0), busy = r.loads.reduce((x, y) => (y.riders > x.riders ? y : x)), ok = r.bcr >= 1, b = (x: number) => Math.max(0, x).toFixed(1);
  const built = KEYS.filter(k => r.cost.km[k] > 0.005).map(k => `${STRUCTURES[k]}${r.cost.km[k].toFixed(1)}km`).join('・');
  // 実在の駅のすぐそばにあるのに、つながっていない駅。新駅として計算されるので知らせる
  const loose = st.filter((p, i) => !runs[i].length && !stopOf(p.linkedStationCode) && !p.transfers?.length && nearestReal(p.lng, p.lat)[0]?.d < 350).map(p => p.name);
  return [
    loose.length ? el('p', { className: 'loose', textContent: `${loose.join('・')}は、近くに実在の駅がありますが、つながっていないため新駅として計算しています。乗り換えられるようにするには、${view ? '「編集」を押してから、' : ''}その駅を選んで「つなぐ」を押してください。` }) : '',
    el('div', { className: `bcr ${ok ? 'ok' : 'low'}` }, el('span', { textContent: '費用便益比（B/C）' }), el('strong', { textContent: Math.max(0, r.bcr).toFixed(2) }), el('small', { textContent: `幅 ${b(g.bcr[0])}〜${b(g.bcr[1])}。1.0以上で、効果が費用を上回る計算です` })),
    el('dl', { className: 'sim' }, stat('利用者（1日）', people(r.riders), `幅 ${people(g.riders[0])}〜${people(g.riders[1])}`), stat('建設費', oku(r.cost.total), `幅 ${oku(g.cost[0])}〜${oku(g.cost[1])}`),
      stat('最も混む区間', people(busy.riders), `${busy.from}〜${busy.to}の1日の通過人数`), stat('直通先から乗り通す人', r.through ? people(r.through) : '—', runs.some(x => x.length) ? '利用者に含む' : '乗り入れ先を選ぶと計算')),
    el('table', {}, el('caption', { textContent: '内訳' }), el('tbody', {},
      line(`線路（${built}）`, oku(r.cost.track)), line('駅', oku(r.cost.stations)), line('車両など', oku(r.cost.extra)),
      r.visit > 0 && line('新駅の買い物・外食などの乗り降り', `1日${people(r.visit)}`), joined > 0 && line('「つなぐ」でつないだ駅からの乗り換え客（利用者に含む）', `1日${people(joined)}`), moved > 0 && line('停まらない近くの駅から移る人の乗り降り', `1日${people(moved)}`),
      line('短縮時間（1人平均）', `${r.saved.toFixed(1)}分`), line('時間短縮の効果', `年${oku(r.userBenefit)}`), line('運賃収入（鉄道に新しく移る人の分）', `年${oku(r.revenue)}`), line('運行・維持の費用', `年${oku(r.operating)}`),
      line(`便益の合計（${set.years}年分の現在価値）`, oku(r.benefitPV)), line('費用の合計（現在価値）', oku(r.costPV)))),
    view ? '' : el('details', {}, el('summary', { textContent: '駅ごとの乗り降り（1日）' }), stationBars(r)),
    r.moved.length ? el('details', {}, el('summary', { textContent: '近くの駅から移る人（1日の乗り降り）' }), el('ol', { className: 'bars' }, ...r.moved.slice(0, 12).map(m => el('li', {}, el('span', { textContent: `${realStation(m.code)?.name ?? ''} → ${m.to}` }), el('i', { style: `width:${(m.riders / r.moved[0].riders) * 100}%` }), el('small', { textContent: people(m.riders) }))))) : '',
  ];
}

const stationBars = (r: Result) => { const max = Math.max(...r.stations.map(s => s.riders), 1); return el('ol', { className: 'bars' }, ...r.stations.map(s => el('li', {}, el('span', { textContent: s.name }), el('i', { style: `width:${(s.riders / max) * 100}%` }), el('small', { textContent: people(s.riders) })))); };
/** 路線図の下に出す、駅ごとの乗降者数の予想と採算シミュレーション */
export function forecastView(a: Line): Node[] {
  if (a.points.filter(p => p.kind === 'station').length < 2) return [];
  const box = el('section', { id: 'riders', 'aria-label': '乗降者数の予想' }), draw = () => { const { r } = forecast(a); box.hidden = !r; if (!r) return; const [low, high] = range(r).riders.map(x => (r.riders ? x / r.riders : 0).toFixed(1).replace('.0', '')); box.replaceChildren(el('h3', { textContent: '乗降者数の予想（1日）' }), el('p', { className: 'note', textContent: `「${a.name}」の分です。おおよその予想で、${low}〜${high}倍の幅があります。` }), stationBars(r)); };
  draw(); return [box, simPanel(a, draw)];
}
/** 「採算シミュレーション」。viewed を渡すと路線図の下に出す形（駅の乗り入れ先は選べない）になり、前提を変えるたびに呼ぶ */
export function simPanel(a: Line, viewed?: () => void): HTMLElement {
  const shown = () => (viewed ? viewOpen : open);
  const out = el('div', { id: 'simout', 'aria-live': 'polite' }), form = el('div', {}), st = a.points.filter(p => p.kind === 'station');
  const draw = () => out.replaceChildren(...result(a, !!viewed)), change = () => { save(); draw(); viewed?.(); host.changed(); };
  const slider = (t: string, k: string, min: number, max: number, step: number, get: () => number, put: (v: number) => void, show: (v: number) => string) => {
    const v = el('output', { textContent: show(get()) });
    return el('label', { className: 'slide' }, el('span', { textContent: t }), v, el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(get()), 'data-k': k, oninput: (e: Event) => { put(+(e.target as HTMLInputElement).value); v.textContent = show(get()); change(); } }));
  };
  const pick = (t: string, k: string, opts: [string, string][], now: string, put: (v: string) => void) => el('label', { className: 'row' }, el('span', { textContent: t }), el('select', { 'data-k': k, onchange: (e: Event) => { put((e.target as HTMLSelectElement).value); change(); } }, ...opts.map(([v, x]) => el('option', { value: v, textContent: x, selected: v === now }))));
  const controls = () => {
    const x = (v: number) => `×${v.toFixed(1)}`;
    form.replaceChildren(
      // 乗り入れ先は駅ごとに選ぶ。両端と、選んである途中の駅を並べる
      ...(viewed || st.length < 2 ? [] : st.flatMap((p, i) => { const end = !a.loop && (i === 0 || i === st.length - 1), names = throughNames(a, p); return names.length || (end && throughs(a, p).length) ? [el('div', { className: 'row' }, el('span', {}, `${p.name}の乗り入れ先`, el('small', { textContent: names.join('、') || 'なし' })), el('button', { type: 'button', 'data-k': 'th' + (end ? (i ? 1 : 0) : p.id), 'aria-label': `${p.name}の乗り入れ先を選ぶ`, textContent: '選ぶ', onclick: () => host.choose(p.id) }))] : []; })),
      el('details', { open: more, ontoggle: (e: Event) => { more = (e.target as HTMLDetailsElement).open; } }, el('summary', { textContent: '前提を変える' }),
        slider('利用者の多さ', 'sd', 0.5, 2, 0.1, () => set.demand, v => { set.demand = v; }, x), slider('建設費の高さ', 'sc', 0.5, 2, 0.1, () => set.cost, v => { set.cost = v; }, x),
        slider('既存の鉄道から移る人の割合', 'sv', 0, 1, 0.05, () => set.diverted, v => { set.diverted = v; }, v => `${Math.round(v * 100)}%`),
        slider('新駅で新しく生まれる買い物・外食客', 'si', 0, 1, 0.1, () => set.induce, v => { set.induce = v; }, v => `+${Math.round(v * 100)}%`),
        slider('優等列車の停車駅の利用者', 'sx', 1, 2.5, 0.1, () => set.express, v => { set.express = v; }, x),
        ...KEYS.map(k => el('label', { className: 'row' }, el('span', { textContent: `${STRUCTURES[k]}の単価（億円/km）` }), el('input', { type: 'number', min: '1', max: '2000', step: '10', value: String(set.perKm[k]), 'data-k': 'u' + k, onchange: (e: Event) => { const i = e.target as HTMLInputElement; set.perKm[k] = within(i.valueAsNumber, 1, 2000, set.perKm[k]); i.value = String(set.perKm[k]); change(); } }))),
        el('label', { className: 'row' }, el('span', { textContent: '地下駅1つの費用（億円）' }), el('input', { type: 'number', min: '1', max: '2000', step: '10', value: String(set.station), 'data-k': 'ust', onchange: (e: Event) => { const i = e.target as HTMLInputElement; set.station = within(i.valueAsNumber, 1, 2000, set.station); i.value = String(set.station); change(); } })),
        pick('計算する期間', 'sy', [['30', '30年'], ['50', '50年']], String(set.years), v => { set.years = +v; }), pick('割引率', 'sr', [['0.04', '4%（国の標準）'], ['0.02', '2%'], ['0.01', '1%']], String(set.rate), v => { set.rate = +v; }),
        el('button', { type: 'button', 'data-k': 'sreset', textContent: '標準の前提に戻す', onclick: () => { set = standard(); controls(); change(); } })));
  };
  const link = (href: string, t: string) => el('a', { href, target: '_blank', rel: 'noopener', textContent: t });
  const fill = () => {
    controls(); draw();
    body.replaceChildren(out, form,
      el('p', { className: 'note', textContent: '遊ぶための概算です。実際の事業判断には使えません。利用者数は、駅の徒歩圏に住む鉄道通勤・通学者と、そこで働く人、既存駅の乗降客数から推計しています。駅で乗り入れ先を選ぶと、その沿線の各駅から乗り通す人と、途中の駅で乗り換えて先へ行く人を加えます。途中の駅での乗り入れは、どちらの方向にも直通できるとみます。買い物や外食で来る人は、飲食・娯楽などの店で働く人の数から見積もっています。通学先の人数は、学校などで働く人の数から見積もっています。優等列車（急行や特急など）の停車駅の利用者の倍率は、私鉄8路線の急行停車駅が、同じ条件の各停駅の約1.9倍使われていたことから、もともと利用が多い分を割り引いて標準を1.5倍にしました。何種類の優等列車が停まっても同じ倍率です。各停駅の利用者が減る分や、各停が通過待ちで遅くなる分は入れていません。「つなぐ」でつないだ駅からは、その駅の利用者を路線の数で割った分のうち、歩く距離が長いほど少ない割合が乗り換えてくるとみます。' }),
      el('p', { className: 'note', textContent: '含まないもの: 将来の人口変化、混雑の緩和、既存路線の減収、直通先のさらに先から来る人、乗り入れ先に選んでいない架空路線との乗り継ぎ、空港利用。優等列車の追い越し設備、つないだ駅への連絡通路、乗り入れのための線路の接続は建設費に入れていません。地上の単価、運行費、平均運賃、鉄道から移る割合、新しく生まれる買い物客の割合は、根拠となる資料がなく仮に置いた値です。' }),
      a.style === 'shinkansen' ? el('p', { className: 'note', textContent: '新幹線は長距離客が中心なので、この計算には向きません。' }) : '',
      el('p', { className: 'note credit' }, '出典: 「令和2年国勢調査」「令和3年経済センサス‐活動調査」の地域メッシュ統計（総務省・経済産業省、', link('https://www.e-stat.go.jp/gis', 'e-Stat'), '）、', link('https://nlftp.mlit.go.jp/ksj/', '国土数値情報 駅別乗降客数'), '（国土交通省、CC BY 4.0）を加工して作成。割引率と時間の価値は', link('https://www.mlit.go.jp/common/000224631.pdf', '鉄道プロジェクトの評価手法マニュアル（2026年改訂版）'), 'の値です。'));
  };
  const body = el('div', { className: 'simbody' }), box = el('details', { id: 'sim', open: shown(), ontoggle: () => { if (box.open === shown()) return; if (viewed) viewOpen = box.open; else open = box.open; if (box.open) fill(); } }, el('summary', { 'data-k': 'sim', textContent: '採算シミュレーション' }), body);
  if (shown()) fill();
  return box;
}
