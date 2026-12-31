import { km, measure, mins, runSeconds, SPEED, trainStops, trainTimes } from './calc';
import { diagram } from './diagram';
import { el, type Child, type Props } from './dom';
import { addTrain, linesAt, MAX_TRAINS, removeTrain, reverse, toggleCall } from './edit';
import { COLORS, LOCAL_COLOR, STRUCTURES, STYLES, type Line, type LineStyle, type Project, type Structure } from './model';
import { realStation } from './real';
import { passes, stroke } from './rail';
import { simPanel, throughNames } from './simpanel';

const SWATCHES = ['#3c4043', '#4b4e52', '#e4605e', '#c8102e', '#e0761a', '#c79a00', '#2f8f4e', '#1f6b4f', '#0085c7', '#23408f', '#7a4fa3', '#c2478b'];
const preview = (s: LineStyle, color: string) => {
  const c = document.createElement('canvas'), r = Math.max(2, devicePixelRatio), g = c.getContext('2d')!;
  c.width = 56 * r; c.height = 16 * r; g.scale(r, r);
  const p = passes(s, 'ground', color, 14); stroke(g, [[0, 8], [56, 8]], 0, [...p.under, ...p.over]); return c;
};
export interface Host { project: Project; /** 編集中の路線 */ active: Line | undefined; /** 一覧で選んだ、路線図を出す路線 */ viewed: Line | undefined; selected: string | null; commit(): void; view(id: string | null): void; edit(id: string): void; pick(id: string): void; add(): void; sample(): void; fit(l: Line): void; snap: boolean; toast(m: string): void }

let down = false, pending: (() => void) | null = null, shown = '', /** 次に描いたあとで選ぶ入力欄 */ wanted = '';
/** 背景の色の上で読みやすい文字の色 */
export const ink = (c: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return r * 0.3 + g * 0.59 + b * 0.11 > 165 ? '#1b2126' : '#fff'; };
addEventListener('pointerdown', () => { down = true; }, true);
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { down = false; setTimeout(() => { const f = pending; pending = null; f?.(); }); }, true);
/** 入力欄から直接ボタンを押したときに押し損ねないよう、押している間は作り直しを待つ */
export function renderPanel(box: HTMLElement, h: Host) {
  pending = () => {
    const k = wanted || (document.activeElement as HTMLElement | null)?.dataset?.k, top = box.scrollTop;
    box.replaceChildren(...content(h)); box.scrollTop = top;
    // 路線や画面が切り替わったら、一覧の下に出した内容の先頭を見せる
    const now = h.active ? 'e' + h.active.id : h.viewed ? 'v' + h.viewed.id : '', head = box.querySelector<HTMLElement>('#detail,#view');
    if (now !== shown && head) { const y = head.getBoundingClientRect().top - box.getBoundingClientRect().top; if (y < 0 || y + 160 > box.clientHeight) box.scrollTop += y; }
    shown = now;
    const at = k ? box.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`) : null; at?.focus({ preventScroll: true }); if (wanted) { wanted = ''; (at as HTMLInputElement | null)?.select(); }
  };
  if (!down) setTimeout(() => { if (down) return; const f = pending; pending = null; f?.(); });
}
function content(h: Host): Child[] & Node[] {
  const { project: p, active: a, viewed: v } = h, out: Node[] = [];
  out.push(el('div', { className: 'wrap' }, el('button', { type: 'button', id: 'add', 'data-k': 'add', onclick: () => h.add() }, '＋ 路線を追加'), !p.lines.length && el('button', { type: 'button', id: 'sample', onclick: () => h.sample() }, 'サンプルを読み込む')));
  out.push(el('ul', { id: 'lines' }, ...p.lines.map(l => el('li', {},
    el('button', { type: 'button', className: 'line', 'data-k': 'l' + l.id, 'aria-current': l === (a ?? v), onclick: () => h.view(l.id) }, preview(l.style, l.color), el('span', { textContent: l.name }), el('small', { textContent: km(measure(l).total) })),
    el('button', { type: 'button', className: 'eye', 'data-k': 'v' + l.id, 'aria-pressed': l.visible, 'aria-label': `${l.name}を地図に表示`, textContent: l.visible ? '表示中' : '非表示', onclick: () => { l.visible = !l.visible; h.commit(); } })))));
  if (!p.lines.length) out.push(el('p', { className: 'note', textContent: '地図をタップすると最初の駅が置かれ、続けてタップすると線がつながります。' }));
  else if (!a && !v) out.push(el('p', { className: 'note', textContent: '路線名か、地図の上の路線を選ぶと、路線図を表示します。' }));
  if (a) out.push(detail(h, a));
  else if (v) out.push(diagram(p, v, { edit: () => h.edit(v.id), fit: () => h.fit(v) }));
  const link = (href: string, t: string) => el('a', { href, target: '_blank', rel: 'noopener', textContent: t });
  out.push(el('p', { className: 'note credit' }, '実在の駅のデータ: ', link('https://github.com/Seo-4d696b75/station_database', 'station_database（Seo-4d696b75）'), 'を関東の範囲に絞って使用。', link('https://creativecommons.org/licenses/by-sa/4.0/deed.ja', 'CC BY-SA 4.0'), '。位置や路線は最新でない場合があります。'));
  return out;
}
function detail(h: Host, a: Line) {
  const m = measure(a), n = a.points.length, sp = SPEED[a.style];
  const fast = trainTimes(a), trains = a.trains ?? [], running = trainStops(a);
  const btn = (t: string, k: string, fn: () => void, o: Props = {}) => el('button', { type: 'button', textContent: t, 'data-k': k, onclick: fn, ...o });
  const setColor = (c: string) => { a.color = c; h.commit(); };
  const rows = a.points.flatMap((p, i) => {
    const st = p.kind === 'station', others = st ? linesAt(h.project, p).filter(l => l !== a) : [], leg = m.legs.get(i), last = i === n - 1 && !(a.loop && n > 2);
    const real = st ? realStation(p.linkedStationCode) : undefined, via = [...others.map(l => l.name), ...(real ? (p.id === h.selected ? real.lines : [`実在の${real.lines.length}路線`]) : []), ...(p.transfers ?? []).flatMap(c => { const s = realStation(c); return s ? [`${s.name}駅`] : []; })];
    const row = el('li', { className: `pt ${st ? 'st' : 'via'}${p.id === h.selected ? ' sel' : ''}` },
      el('button', { type: 'button', className: 'name', 'data-k': 'p' + p.id, onclick: () => h.pick(p.id) }, el('span', { textContent: st ? p.name! : '通過点' }), via.length > 0 && el('small', { textContent: '乗換 ' + via.join('・') }), !!p.through?.length && el('small', { textContent: '直通 ' + throughNames(a, p).join('・') })),
      st && trains.length > 0 && el('div', { className: 'exs', role: 'group', 'aria-label': `${p.name}に停まる優等列車` }, ...trains.map(t => { const on = !!p.calls?.includes(t.id); return el('button', { type: 'button', className: 'ex', 'data-k': `x${p.id}:${t.id}`, 'aria-pressed': on, style: on ? `background:${t.color};border-color:${t.color};color:${ink(t.color)}` : '', textContent: t.name, onclick: () => { toggleCall(p, t.id); h.commit(); } }); })));
    if (last) return [row];
    return [row, el('li', { className: 'seg-row' }, el('select', { 'data-k': 's' + p.id, 'aria-label': `${st ? p.name : '通過点'}から次までの構造`, onchange: (e: Event) => { p.structureToNext = (e.target as HTMLSelectElement).value as Structure; h.commit(); } }, ...Object.entries(STRUCTURES).map(([v, t]) => el('option', { value: v, textContent: t, selected: v === p.structureToNext }))),
      leg !== undefined && el('small', { textContent: `次の駅まで ${km(leg)}・${mins(runSeconds(leg, a.style))}` }))];
  });
  const trainBox = () => el('section', { id: 'trains', 'aria-label': '列車の種別' }, el('h3', { textContent: '列車の種別' }),
    el('p', { className: 'note', textContent: trains.length ? '優等列車の名前は自由に変えられます。停まる駅は、下の駅の一覧で選びます。' : '急行・特急・快速などを、停車駅を変えて何種類か走らせられます。' }),
    el('ul', {}, el('li', {},
      el('input', { type: 'color', value: a.localColor ?? LOCAL_COLOR, 'data-k': 'tlocal', 'aria-label': '各停の色', onchange: (e: Event) => { a.localColor = (e.target as HTMLInputElement).value; h.commit(); } }), el('strong', { textContent: '各停' }), el('small', { textContent: '全駅に停車' })), ...trains.map(t => { const n = a.points.filter(p => p.calls?.includes(t.id)).length, ok = running.some(r => r.train === t); return el('li', {},
      el('input', { type: 'color', value: t.color, 'data-k': 'tc' + t.id, 'aria-label': `${t.name}の色`, onchange: (e: Event) => { t.color = (e.target as HTMLInputElement).value; h.commit(); } }),
      el('input', { type: 'text', className: 'tname', value: t.name, maxLength: 12, 'data-k': 'tn' + t.id, 'aria-label': '種別の名前', autocomplete: 'off', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing) (e.target as HTMLElement).blur(); }, onchange: (e: Event) => { t.name = (e.target as HTMLInputElement).value.trim() || t.name; h.commit(); } }),
      el('small', { textContent: `${n}駅に停車` }), btn('削除', 'td' + t.id, () => { removeTrain(a, t.id); h.commit(); h.toast(`「${t.name}」を削除しました。「元に戻す」で復元できます`); }, { className: 'danger', 'aria-label': `${t.name}を削除` }),
      !ok && el('small', { className: 'warn', textContent: n < 2 ? '停車駅を2つ以上選ぶと走ります。' : '全駅に停まるので、各停と同じ扱いです。通過する駅を残してください。' })); })),
    trains.length < MAX_TRAINS ? btn('＋ 優等列車を追加', 'tadd', () => { const t = addTrain(a); if (t && matchMedia('(pointer:fine)').matches) wanted = 'tn' + t.id; h.commit(); }) : el('small', { textContent: `優等列車は${MAX_TRAINS}つまでです。` }));
  const stat = (t: string, v: string) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: v }));
  const all = el('select', { 'data-k': 'all', 'aria-label': '全区間の構造をまとめて変更', onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value as Structure; if (v) { for (const q of a.points) q.structureToNext = v; h.commit(); } } }, el('option', { value: '', textContent: '全区間をまとめて変更' }), ...Object.entries(STRUCTURES).map(([v, t]) => el('option', { value: v, textContent: `すべて${t}` })));
  return el('section', { id: 'detail', 'aria-label': '編集中の路線', style: `--line:${a.color}` },
    el('input', { id: 'lname', 'data-k': 'lname', value: a.name, maxLength: 60, 'aria-label': '路線名', autocomplete: 'off', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing) (e.target as HTMLElement).blur(); }, onchange: (e: Event) => { a.name = (e.target as HTMLInputElement).value.trim() || a.name; h.commit(); } }),
    el('div', { className: 'styles', role: 'group', 'aria-label': '線種' }, ...(Object.keys(STYLES) as LineStyle[]).map(s => el('button', { type: 'button', 'data-k': 'k' + s, 'aria-pressed': s === a.style, onclick: () => { if (a.color === COLORS[a.style]) a.color = COLORS[s]; a.style = s; h.commit(); } }, preview(s, a.color === COLORS[a.style] ? COLORS[s] : a.color), el('span', { textContent: STYLES[s] })))),
    el('div', { className: 'colors', role: 'group', 'aria-label': '路線の色' }, ...SWATCHES.map(c => el('button', { type: 'button', 'data-k': 'c' + c, style: `background:${c}`, 'aria-label': `色 ${c}`, 'aria-pressed': c === a.color, onclick: () => setColor(c) })), el('input', { type: 'color', value: a.color, 'data-k': 'cc', 'aria-label': '好きな色を選ぶ', onchange: (e: Event) => setColor((e.target as HTMLInputElement).value) })),
    el('dl', {}, stat('総距離', n > 1 ? km(m.total) : '—'), stat('駅数', String(m.stations)), stat(fast.length ? '各停' : '所要時間', m.legs.size ? mins(m.seconds) : '—'), ...fast.map(t => stat(t.train.name + (t.part ? `（${t.part}）` : ''), mins(t.seconds)))),
    el('p', { className: 'note', textContent: `所要時間は、最高${sp.max}km/h、加減速${sp.acc}km/h/s、途中駅の停車${sp.dwell}秒で${fast.length ? '走る' : '全駅に停まる'}場合の目安です。` }),
    el('label', { className: 'check' }, el('input', { type: 'checkbox', 'data-k': 'snap', checked: h.snap, onchange: (e: Event) => { h.snap = (e.target as HTMLInputElement).checked; } }), '実在の駅の近くなら、その駅に重ねて置く'),
    simPanel(a),
    n > 1 && all, m.stations > 1 && trainBox(), el('ol', { id: 'points' }, ...rows),
    el('label', { className: 'check' }, el('input', { type: 'checkbox', 'data-k': 'loop', checked: a.loop, disabled: n < 3, onchange: (e: Event) => { a.loop = (e.target as HTMLInputElement).checked; h.commit(); } }), '環状線にする（最後の点と最初の点をつなぐ）'),
    el('div', { className: 'wrap' }, btn('路線全体を表示', 'fit', () => h.fit(a), { disabled: !n }), btn('反対側から延ばす', 'rev', () => { reverse(a); h.commit(); h.toast('始点と終点を入れ替えました。次の駅は反対側につながります'); }, { disabled: n < 2 || a.loop }),
      btn('路線を削除', 'del', () => { h.project.lines = h.project.lines.filter(l => l !== a); h.view(null); h.commit(); h.toast(`「${a.name}」を削除しました。「元に戻す」で復元できます`); }, { className: 'danger' })));
}
