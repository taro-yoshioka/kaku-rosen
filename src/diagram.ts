import { km, measure, mins, trainStops, trainTimes } from './calc';
import { el } from './dom';
import { linesAt } from './edit';
import { LOCAL_COLOR, type Line, type Project } from './model';
import { realStation } from './real';
import { forecastView, throughNames } from './simpanel';

/** 路線図の1駅分。calls は停まる優等列車の名前 */
export interface Stop { name: string; calls: string[]; fiction: { name: string; color: string }[]; real: string[]; through: string[] }
/** 優等列車の帯。from〜to は帯を引く駅の順番（環状線は全駅） */
export interface Band { name: string; color: string; stops: number[]; from: number; to: number }
/** 停まる駅が多い列車ほど、各停の近くに並べる */
export function diagramBands(a: Line): Band[] {
  const n = a.points.filter(q => q.kind === 'station').length;
  return trainStops(a).sort((x, y) => y.stops.length - x.stops.length).map(({ train, stops }) => ({ name: train.name, color: train.color, stops, from: a.loop ? 0 : stops[0], to: a.loop ? n - 1 : stops[stops.length - 1] }));
}
export function diagramStops(p: Project, a: Line): Stop[] {
  const st = a.points.filter(q => q.kind === 'station'), bands = diagramBands(a);
  return st.map((q, i) => ({
    name: q.name ?? '', calls: bands.filter(b => b.stops.includes(i)).map(b => b.name),
    fiction: linesAt(p, q).filter(l => l !== a).map(l => ({ name: l.name, color: l.color })),
    real: [...(realStation(q.linkedStationCode)?.lines ?? []), ...(q.transfers ?? []).flatMap(c => { const s = realStation(c); return s ? [`${s.name}駅（${s.lines.join('・')}）`] : []; })],
    through: throughNames(a, q),
  }));
}
/** 一度に並べる実在の路線の数。残りは「ほか○路線」を押すと開く */
const SHOWN = 4;
/** 「ほか○路線」を開いた駅（路線のid と駅の順番） */
const opened = new Set<string>();

const svg = (tag: string, at: Record<string, string | number> = {}, ...kids: (Node | string | false)[]) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v)); e.append(...kids.filter(k => k !== false)); return e; };
const FONT = '"Hiragino Sans","Noto Sans JP","Yu Gothic",Meiryo,sans-serif';
let pen: CanvasRenderingContext2D | null = null;
const textWidth = (t: string, size: number, weight: number) => { pen ??= document.createElement('canvas').getContext('2d')!; pen.font = `${weight} ${size}px ${FONT}`; return pen.measureText(t).width; };
/** SVGの文字は自動で折り返さないので、幅に収まるように分ける。閉じかっこなどは行の頭に置かない */
export function wrapText(t: string, max: number, width: (t: string) => number): string[] {
  const out: string[] = []; let now = ''; for (const c of t) { if (!now || width(now + c) <= max) now += c; else { const keep = /[)）」・ー]/.test(c) && now.length > 1 ? 1 : 0; out.push(now.slice(0, now.length - keep)); now = now.slice(now.length - keep) + c; } } return [...out, now];
}

/** 図の寸法。横幅はこの値で描き、右の欄の幅に合わせて拡大・縮小する */
const NAME = 108, NUM = 127, LOCAL = 146;
function draw(a: Line, stops: Stop[]): SVGElement {
  const c = a.color, bands = diagramBands(a), many = bands.length > 0, n = stops.length;
  // 種別が多いほど帯を細くする。右の列が狭くなりすぎるときは、図の横幅を広げて全体を縮める
  const PITCH = [26, 26, 26, 20][bands.length] ?? 16, BAR = PITCH - (PITCH > 16 ? 6 : 4), at = (k: number) => LOCAL + PITCH * k, left = at(bands.length) + BAR + 8, W = Math.max(308, left + 92);
  const HEAD = 24 + 14 * Math.max(2, ...bands.map(b => [...b.name].length)), TOP = HEAD - 18;
  const text = (t: string, tx: number, y: number, size: number, at: Record<string, string | number> = {}) => svg('text', { x: tx, y, 'font-size': size, fill: '#1b2126', ...at }, t);
  const dot = (cx: number, cy: number, big: boolean) => svg('circle', { cx, cy, r: (big ? 0.3 : 0.2) * BAR, fill: '#fff', stroke: '#0003' });
  const ties: Node[] = [], front: Node[] = [], mids: number[] = []; let y = HEAD;
  stops.forEach((s, i) => {
    const key = `${a.id}:${i}`, cy = y + 14, more = s.real.length > SHOWN + 1 ? s.real.length - SHOWN : 0, open = opened.has(key); mids.push(cy);
    const info: Node[] = []; let ty = cy + 4;
    const put = (t: string, at: Record<string, string | number> = {}, indent = 0) => { const w = Number(at['font-weight'] ?? 400); for (const [k, part] of wrapText(t, W - left - indent, v => textWidth(v, 11, w)).entries()) { if (!k && indent) info.push(svg('rect', { x: left, y: ty - 8, width: 8, height: 8, rx: 2, fill: at.mark })); info.push(text(part, left + indent, ty, 11, { fill: '#3f4a53', ...at })); ty += 15; } };
    for (const l of s.fiction) put(l.name, { 'font-weight': 700, mark: l.color }, 12);
    for (const t of more && !open ? s.real.slice(0, SHOWN) : s.real) put(t);
    if (more) {
      const flip = () => { if (open) opened.delete(key); else opened.add(key); const old = g.ownerSVGElement!, next = draw(a, stops); old.replaceWith(next); next.querySelector<SVGElement>(`[data-more="${i}"]`)?.focus({ preventScroll: true }); };
      const g = svg('g', { class: 'more', role: 'button', tabindex: 0, 'data-more': i, 'aria-expanded': String(open), 'aria-label': `${s.name}の乗り換え路線を${open ? '減らす' : 'すべて表示'}` }, svg('rect', { x: left - 4, y: ty - 13, width: W - left + 4, height: 20, rx: 4, fill: '#fff' }), text(open ? '▲ 閉じる' : `▼ ほか${more}路線`, left, ty + 1, 11, { fill: '#1668c7', 'font-weight': 700 })) as SVGGElement;
      g.addEventListener('click', flip); g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } }); info.push(g); ty += 18;
    }
    for (const t of s.through) put(`直通 ${t}`, { fill: '#1b6b3a', 'font-weight': 700 });
    if (info.length || s.calls.length) ties.push(svg('line', { x1: LOCAL + BAR, x2: info.length ? left - 3 : at(Math.max(...bands.map((b, k) => (b.stops.includes(i) ? k + 1 : 0)))), y1: cy, y2: cy, stroke: '#aab3ba' }));
    ties.push(svg('line', { x1: NUM + 12, x2: LOCAL, y1: cy, y2: cy, stroke: '#aab3ba' }));
    const name = wrapText(s.name, NAME, v => textWidth(v, 13, 700));
    front.push(svg('g', { role: 'listitem', 'aria-label': `${s.name}${s.calls.length ? `（${s.calls.join('・')}停車）` : ''}`, class: 'stop' }, ...name.map((t, k) => text(t, NAME, cy + 4.5 + k * 16, 13, { 'text-anchor': 'end', 'font-weight': 700 })),
      svg('circle', { cx: NUM, cy, r: 12, fill: '#fff', stroke: c, 'stroke-width': 2 }), text(String(i + 1).padStart(2, '0'), NUM, cy + 4, 11, { 'text-anchor': 'middle', 'font-weight': 700 }),
      dot(LOCAL + BAR / 2, cy, s.calls.length > 0 || !many), ...bands.flatMap((b, k) => (b.stops.includes(i) ? [dot(at(k + 1) + BAR / 2, cy, true)] : [])), ...info));
    y = Math.max(y + 36, cy + 6 + name.length * 16, ty + 5);
  });
  const end = a.loop ? y + 28 : mids[n - 1] + 16, height = Math.max(end, y) + 2;
  // 帯は上端を斜めに切る。優等列車は、最初の停車駅から最後の停車駅まで
  const band = (bx: number, top: number, bottom: number, fill: string, cls: string) => svg('path', { class: cls, fill, d: `M${bx} ${top + 10}L${bx + BAR} ${top}V${bottom - 4}Q${bx + BAR} ${bottom} ${bx + BAR - 4} ${bottom}H${bx + 4}Q${bx} ${bottom} ${bx} ${bottom - 4}Z` });
  const label = (t: string, bx: number) => svg('g', { 'aria-hidden': 'true' }, ...[...t].map((v, k) => text(v === 'ー' ? '｜' : v, bx + BAR / 2, TOP - 7 - ([...t].length - 1 - k) * 14, 12, { 'text-anchor': 'middle', 'font-weight': 700 })));
  return svg('svg', { id: 'diagram', viewBox: `0 0 ${W} ${height}`, role: 'list', 'aria-label': '停車駅', 'font-family': FONT },
    ...ties, band(LOCAL, TOP, end, a.localColor ?? LOCAL_COLOR, 'local'), label('各停', LOCAL), ...bands.flatMap((b, k) => [band(at(k + 1), b.from > 0 ? mids[b.from] - 18 : TOP, a.loop ? end : mids[b.to] + 16, b.color, 'fast'), label(b.name, at(k + 1))]), ...front, a.loop && text(`${stops[0].name}へ戻る`, left, y + 18, 11, { fill: '#3f4a53' })) as SVGElement;
}

/** 選んだ路線の表示。見出しと編集ボタン、縦長の路線図（SVG）。左に駅名、中央に各停と優等列車の帯、右に乗り換えと乗り入れ */
export function diagram(p: Project, a: Line, on: { edit(): void; fit(): void }): HTMLElement {
  const m = measure(a), stops = diagramStops(p, a), fast = trainTimes(a);
  const time = !m.legs.size ? '' : !fast.length ? `・${mins(m.seconds)}` : `・各停${mins(m.seconds)}${fast.map(t => `・${t.train.name}${mins(t.seconds)}${t.part ? `（${t.part}）` : ''}`).join('')}`;
  return el('section', { id: 'view', 'aria-label': `${a.name}の路線図と予想`, style: `--line:${a.color}` },
    el('div', { id: 'viewhead' }, el('h2', { textContent: a.name }), el('button', { type: 'button', id: 'edit', 'data-k': 'edit', onclick: on.edit }, '編集')),
    el('p', { className: 'note', textContent: stops.length ? `${km(m.total)}・${stops.length}駅${time}` : '駅がまだありません。「編集」を押すと、地図に駅を置けます。' }),
    stops.length > 0 && draw(a, stops),
    stops.length > 0 && el('button', { type: 'button', 'data-k': 'fit', onclick: on.fit }, '地図で路線全体を表示'), ...forecastView(a));
}
