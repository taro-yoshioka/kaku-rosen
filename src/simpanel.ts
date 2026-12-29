import { AREA, STOPS, stopOf, throughOptions } from './area';
import { el } from './dom';
import { nearestReal, realStation, type RealStation } from './real';
import { LINK, stationKey, STRUCTURES, type Line, type Point, type Structure } from './model';
import { DEFAULTS, range, simulate, walkMinutes, type Params, type Result } from './sim';

const KEY = 'kanto-rail-sim', KEYS = Object.keys(STRUCTURES) as Structure[];
interface Settings { induce: number; station: number; demand: number; cost: number; diverted: number; rate: number; years: number; perKm: Record<Structure, number>; through: Record<string, string> }
const standard = (): Settings => ({ induce: DEFAULTS.induce, station: DEFAULTS.perStation.tunnel, demand: 1, cost: 1, diverted: DEFAULTS.diverted, rate: DEFAULTS.rate, years: DEFAULTS.years, perKm: { ...DEFAULTS.perKm }, through: {} });
const within = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && v >= a && v <= b ? v : d);
function load(): Settings {
  const d = standard();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>, km = (s.perKm ?? {}) as Partial<Record<Structure, number>>;
    return { induce: within(s.induce, 0, 1, d.induce), station: within(s.station, 1, 2000, d.station), demand: within(s.demand, 0.5, 2, 1), cost: within(s.cost, 0.5, 2, 1), diverted: within(s.diverted, 0, 1, d.diverted), rate: within(s.rate, 0.01, 0.04, d.rate), years: s.years === 50 ? 50 : 30,
      perKm: { ground: within(km.ground, 1, 2000, d.perKm.ground), elevated: within(km.elevated, 1, 2000, d.perKm.elevated), tunnel: within(km.tunnel, 1, 2000, d.perKm.tunnel) }, through: s.through && typeof s.through === 'object' && !Array.isArray(s.through) ? Object.fromEntries(Object.entries(s.through).filter(([, v]) => typeof v === 'string')) : {} };
  } catch { return d; }
}
let set = load(), open = false, more = false;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch { /* 前提が残らないだけなので続ける */ } };
const people = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(1)}万人` : `${(Math.round(n / 100) * 100).toLocaleString()}人`);
const oku = (n: number) => (Math.abs(n) >= 100 ? (Math.round(n / 10) * 10).toLocaleString() : n.toFixed(n < 10 ? 1 : 0)) + '億円';
const params = (): Params => ({ ...DEFAULTS, demandScale: set.demand, costScale: set.cost, diverted: set.diverted, rate: set.rate, years: set.years, perKm: set.perKm, induce: set.induce, perStation: { ...DEFAULTS.perStation, tunnel: set.station } });

/** 端の駅で直通できる路線。つながっていなくても、すぐ近くの実在の駅を候補にする（東京駅の京葉線ホームのように離れた所もある） */
function options(p: Point) {
  const codes = p.linkedStationCode !== undefined ? [p.linkedStationCode] : nearestReal(p.lng, p.lat, 6).filter(n => n.d < 600).map(n => n.s.code), seen = new Set<string>();
  return codes.flatMap(throughOptions).filter(o => !seen.has(o.id) && seen.add(o.id));
}
const chosen = (p: Point) => (set.through[p.id] ? options(p).find(o => o.id === set.through[p.id]) : undefined);
let listener = () => {};
/** 前提や直通先を変えたときに呼ぶ */
export const onAssumptions = (f: () => void) => { listener = f; };
const memo = new Map<string, Result | null>();
/** 今の前提での計算結果。同じ条件なら使い回す */
function forecast(a: Line) {
  const st = a.points.filter(p => p.kind === 'station'), ends = a.loop || st.length < 2 ? [] : [chosen(st[0]), chosen(st[st.length - 1])];
  const { through: _, ...rest } = set, key = JSON.stringify([a.points, a.style, a.loop, rest, ends.map(e => e?.id)]); let r = memo.get(key);
  if (r === undefined) { r = simulate(a, AREA, stopOf, params(), { start: ends[0]?.through, end: ends[1]?.through }, STOPS); if (memo.size > 60) memo.clear(); memo.set(key, r); }
  return { st, ends, r };
}
/** 選んだ駅の、1日の乗り降りの予想。others は同じ駅を通るほかの架空路線 */
export function stationForecast(a: Line, p: Point, others: Line[]): Node[] {
  if (p.kind !== 'station') return [];
  const of = (l: Line, id: string) => { const { r } = forecast(l), s = r?.stations.find(x => x.id === id); return r && s ? { n: s.riders, g: range(r).riders.map(x => (r.riders ? (x / r.riders) * s.riders : 0)) } : null; }, m = of(a, p.id);
  if (!m) return [el('span', { textContent: '駅を2つ以上置くと、乗降者数の予想が出ます' })];
  const change = forecast(a).r?.joined.filter(j => j.id === p.id) ?? [], sum = change.reduce((t, j) => t + j.riders, 0);
  const now = stopOf(p.linkedStationCode)?.riders, key = stationKey(p);
  const more = others.flatMap(l => { const q = l.points.find(x => x.kind === 'station' && stationKey(x) === key), o = q && of(l, q.id); return o ? [`${l.name} ${people(o.n)}`] : []; });
  return [el('span', {}, '乗降者数の予想 ', el('strong', { textContent: `1日 ${people(m.n)}` })), el('small', { textContent: `幅 ${people(m.g[0])}〜${people(m.g[1])}。「${a.name}」の分` }),
    ...(change.length ? [el('small', { textContent: `うち乗り換え客: 1日 ${people(sum)}（${change.map(j => realStation(j.code)?.name).join('・')}から）` })] : p.transfers?.length ? [el('small', { textContent: `${p.transfers.map(c => realStation(c)?.name).join('・')}とつないでいます。${ended(a, p) ? 'この駅は直通先を選んでいるため、乗り換え客は直通の人数に含めています' : 'この路線が停まる駅なので、乗り換え客は加えていません'}` })] : []),
    ...(more.length ? [el('small', { textContent: `ほかの架空路線: ${more.join('、')}` })] : []), ...(now ? [el('small', { textContent: `実在の駅の現在の乗降客数: 1日 ${people(now)}` })] : [])];
}
const ended = (a: Line, p: Point) => { const { st, ends } = forecast(a); return (st[0]?.id === p.id && !!ends[0]) || (st[st.length - 1]?.id === p.id && !!ends[1]); };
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
/** 「つなぐ」の一覧。人数は後から埋める */
export function linkPanel(a: Line, p: Point, list: Near[], toggle: (code: number) => void): Node[] {
  if (!list.length) return [el('span', { textContent: `${(LINK / 1000).toFixed(1)}km以内に、つなげる実在の駅がありません。` })];
  const gains = list.map(() => el('b')), rows = list.map(({ s, d, on }, i) => el('li', {}, el('span', {}, el('strong', { textContent: s.name }), el('small', { textContent: `徒歩${Math.max(1, Math.round(walkMinutes(d)))}分・${s.lines.length > 2 ? `${s.lines[0]}など${s.lines.length}路線` : s.lines.join('・')}` })), gains[i],
    el('button', { type: 'button', 'data-code': String(s.code), 'aria-pressed': on, 'aria-label': `${s.name}${on ? 'とのつながりを外す' : 'とつなぐ'}`, textContent: on ? '外す' : 'つなぐ', onclick: () => toggle(s.code) })));
  const fill = (i: number) => { if (i >= list.length || (i && !gains[i].isConnected)) return; gains[i].textContent = linkGain(a, p, list[i].s.code); setTimeout(() => fill(i + 1)); };
  setTimeout(() => fill(0));
  return [el('span', { textContent: `「${p.name}」から乗り換えられるようにする駅` }), el('ul', {}, ...rows)];
}
function result(a: Line): (Node | string)[] {
  const { st, ends, r } = forecast(a);
  if (!r) return [el('p', { className: 'note', textContent: '駅を2つ以上置くと計算できます。' })];
  const g = range(r), stat = (t: string, v: string, s: string) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: v }), el('small', { textContent: s }));
  const line = (t: string, v: string) => el('tr', {}, el('th', { scope: 'row', textContent: t }), el('td', { textContent: v })), max = Math.max(1, ...r.stations.map(s => s.riders));
  const moved = r.moved.reduce((t, m) => t + m.riders, 0), joined = r.joined.reduce((t, j) => t + j.riders, 0), busy = r.loads.reduce((x, y) => (y.riders > x.riders ? y : x)), ok = r.bcr >= 1, b = (x: number) => Math.max(0, x).toFixed(1);
  const built = KEYS.filter(k => r.cost.km[k] > 0.005).map(k => `${STRUCTURES[k]}${r.cost.km[k].toFixed(1)}km`).join('・');
  // 実在の駅のすぐそばにあるのに、つながっていない駅。新駅として計算されるので知らせる
  const loose = st.filter((p, i) => !(i === 0 && ends[0]) && !(i === st.length - 1 && ends[1]) && !stopOf(p.linkedStationCode) && !p.transfers?.length && nearestReal(p.lng, p.lat)[0]?.d < 350).map(p => p.name);
  return [
    loose.length ? el('p', { className: 'loose', textContent: `${loose.join('・')}は、近くに実在の駅がありますが、つながっていないため新駅として計算しています。乗り換えられるようにするには、その駅を選んで「つなぐ」を押してください。` }) : '',
    el('div', { className: `bcr ${ok ? 'ok' : 'low'}` }, el('span', { textContent: '費用便益比（B/C）' }), el('strong', { textContent: Math.max(0, r.bcr).toFixed(2) }), el('small', { textContent: `幅 ${b(g.bcr[0])}〜${b(g.bcr[1])}。1.0以上で、効果が費用を上回る計算です` })),
    el('dl', { className: 'sim' }, stat('利用者（1日）', people(r.riders), `幅 ${people(g.riders[0])}〜${people(g.riders[1])}`), stat('建設費', oku(r.cost.total), `幅 ${oku(g.cost[0])}〜${oku(g.cost[1])}`),
      stat('最も混む区間', people(busy.riders), `${busy.from}〜${busy.to}の1日の通過人数`), stat('直通先から乗り通す人', r.through ? people(r.through) : '—', ends.some(Boolean) ? '利用者に含む' : '下で直通先を選ぶと計算')),
    el('table', {}, el('caption', { textContent: '内訳' }), el('tbody', {},
      line(`線路（${built}）`, oku(r.cost.track)), line('駅', oku(r.cost.stations)), line('車両など', oku(r.cost.extra)),
      r.visit > 0 && line('新駅の買い物・外食などの乗り降り', `1日${people(r.visit)}`), joined > 0 && line('「つなぐ」でつないだ駅からの乗り換え客（利用者に含む）', `1日${people(joined)}`), moved > 0 && line('停まらない近くの駅から移る人の乗り降り', `1日${people(moved)}`),
      line('短縮時間（1人平均）', `${r.saved.toFixed(1)}分`), line('時間短縮の効果', `年${oku(r.userBenefit)}`), line('運賃収入（鉄道に新しく移る人の分）', `年${oku(r.revenue)}`), line('運行・維持の費用', `年${oku(r.operating)}`),
      line(`便益の合計（${set.years}年分の現在価値）`, oku(r.benefitPV)), line('費用の合計（現在価値）', oku(r.costPV)))),
    el('details', {}, el('summary', { textContent: '駅ごとの乗り降り（1日）' }), el('ol', { className: 'bars' }, ...r.stations.map(s => el('li', {}, el('span', { textContent: s.name }), el('i', { style: `width:${(s.riders / max) * 100}%` }), el('small', { textContent: people(s.riders) }))))),
    r.moved.length ? el('details', {}, el('summary', { textContent: '近くの駅から移る人（1日の乗り降り）' }), el('ol', { className: 'bars' }, ...r.moved.slice(0, 12).map(m => el('li', {}, el('span', { textContent: `${realStation(m.code)?.name ?? ''} → ${m.to}` }), el('i', { style: `width:${(m.riders / r.moved[0].riders) * 100}%` }), el('small', { textContent: people(m.riders) }))))) : '',
  ];
}

/** 路線の編集欄に入れる「採算シミュレーション」 */
export function simPanel(a: Line): HTMLElement {
  const out = el('div', { id: 'simout', 'aria-live': 'polite' }), form = el('div', {}), st = a.points.filter(p => p.kind === 'station');
  const draw = () => out.replaceChildren(...result(a)), change = () => { save(); draw(); listener(); };
  const slider = (t: string, k: string, min: number, max: number, step: number, get: () => number, put: (v: number) => void, show: (v: number) => string) => {
    const v = el('output', { textContent: show(get()) });
    return el('label', { className: 'slide' }, el('span', { textContent: t }), v, el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(get()), 'data-k': k, oninput: (e: Event) => { put(+(e.target as HTMLInputElement).value); v.textContent = show(get()); change(); } }));
  };
  const pick = (t: string, k: string, opts: [string, string][], now: string, put: (v: string) => void) => el('label', { className: 'row' }, el('span', { textContent: t }), el('select', { 'data-k': k, onchange: (e: Event) => { put((e.target as HTMLSelectElement).value); change(); } }, ...opts.map(([v, x]) => el('option', { value: v, textContent: x, selected: v === now }))));
  const controls = () => {
    const ends = a.loop || st.length < 2 ? [] : [st[0], st[st.length - 1]], x = (v: number) => `×${v.toFixed(1)}`;
    form.replaceChildren(
      ...ends.flatMap((p, i) => { const o = options(p); return o.length ? [pick(`${p.name}から直通する路線`, 'th' + i, [['', 'なし'], ...o.map(q => [q.id, q.label] as [string, string])], chosen(p)?.id ?? '', v => { if (v) set.through[p.id] = v; else delete set.through[p.id]; })] : []; }),
      el('details', { open: more, ontoggle: (e: Event) => { more = (e.target as HTMLDetailsElement).open; } }, el('summary', { textContent: '前提を変える' }),
        slider('利用者の多さ', 'sd', 0.5, 2, 0.1, () => set.demand, v => { set.demand = v; }, x), slider('建設費の高さ', 'sc', 0.5, 2, 0.1, () => set.cost, v => { set.cost = v; }, x),
        slider('既存の鉄道から移る人の割合', 'sv', 0, 1, 0.05, () => set.diverted, v => { set.diverted = v; }, v => `${Math.round(v * 100)}%`),
        slider('新駅で新しく生まれる買い物・外食客', 'si', 0, 1, 0.1, () => set.induce, v => { set.induce = v; }, v => `+${Math.round(v * 100)}%`),
        ...KEYS.map(k => el('label', { className: 'row' }, el('span', { textContent: `${STRUCTURES[k]}の単価（億円/km）` }), el('input', { type: 'number', min: '1', max: '2000', step: '10', value: String(set.perKm[k]), 'data-k': 'u' + k, onchange: (e: Event) => { const i = e.target as HTMLInputElement; set.perKm[k] = within(i.valueAsNumber, 1, 2000, set.perKm[k]); i.value = String(set.perKm[k]); change(); } }))),
        el('label', { className: 'row' }, el('span', { textContent: '地下駅1つの費用（億円）' }), el('input', { type: 'number', min: '1', max: '2000', step: '10', value: String(set.station), 'data-k': 'ust', onchange: (e: Event) => { const i = e.target as HTMLInputElement; set.station = within(i.valueAsNumber, 1, 2000, set.station); i.value = String(set.station); change(); } })),
        pick('計算する期間', 'sy', [['30', '30年'], ['50', '50年']], String(set.years), v => { set.years = +v; }), pick('割引率', 'sr', [['0.04', '4%（国の標準）'], ['0.02', '2%'], ['0.01', '1%']], String(set.rate), v => { set.rate = +v; }),
        el('button', { type: 'button', 'data-k': 'sreset', textContent: '標準の前提に戻す', onclick: () => { set = { ...standard(), through: set.through }; controls(); change(); } })));
  };
  const link = (href: string, t: string) => el('a', { href, target: '_blank', rel: 'noopener', textContent: t });
  const fill = () => {
    controls(); draw();
    body.replaceChildren(out, form,
      el('p', { className: 'note', textContent: '遊ぶための概算です。実際の事業判断には使えません。利用者数は、駅の徒歩圏に住む鉄道通勤・通学者と、そこで働く人、既存駅の乗降客数から推計しています。直通先を選ぶと、その沿線の各駅から乗り通す人と、途中の駅で乗り換えて先へ行く人を加えます。買い物や外食で来る人は、飲食・娯楽などの店で働く人の数から見積もっています。通学先の人数は、学校などで働く人の数から見積もっています。「つなぐ」でつないだ駅からは、その駅の利用者を路線の数で割った分のうち、歩く距離が長いほど少ない割合が乗り換えてくるとみます。' }),
      el('p', { className: 'note', textContent: '含まないもの: 将来の人口変化、混雑の緩和、既存路線の減収、直通先のさらに先から来る人、ほかの架空路線との乗り継ぎ、空港利用。各駅停車だけの路線とし、急行の追い越し設備と、つないだ駅への連絡通路は建設費に入れていません。地上の単価、運行費、平均運賃、鉄道から移る割合、新しく生まれる買い物客の割合は、根拠となる資料がなく仮に置いた値です。' }),
      a.style === 'shinkansen' ? el('p', { className: 'note', textContent: '新幹線は長距離客が中心なので、この計算には向きません。' }) : '',
      el('p', { className: 'note credit' }, '出典: 「令和2年国勢調査」「令和3年経済センサス‐活動調査」の地域メッシュ統計（総務省・経済産業省、', link('https://www.e-stat.go.jp/gis', 'e-Stat'), '）、', link('https://nlftp.mlit.go.jp/ksj/', '国土数値情報 駅別乗降客数'), '（国土交通省、CC BY 4.0）を加工して作成。割引率と時間の価値は', link('https://www.mlit.go.jp/common/000224631.pdf', '鉄道プロジェクトの評価手法マニュアル（2026年改訂版）'), 'の値です。'));
  };
  const body = el('div', { className: 'simbody' }), box = el('details', { id: 'sim', open, ontoggle: () => { if (box.open === open) return; open = box.open; if (open) fill(); } }, el('summary', { 'data-k': 'sim', textContent: '採算シミュレーション' }), body);
  if (open) fill();
  return box;
}
