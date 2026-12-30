import { expressSeconds, expressStops, km, measure, mins } from './calc';
import { el } from './dom';
import { linesAt } from './edit';
import type { Line, Project } from './model';
import { realStation } from './real';
import { forecastView, throughNames } from './simpanel';

/** 路線図の1駅分。bar は急行の帯がこの駅にあるか、from / to は帯の始まりと終わり */
export interface Stop { name: string; express: boolean; bar: boolean; from: boolean; to: boolean; fiction: { name: string; color: string }[]; real: string[]; through: string[] }
export function diagramStops(p: Project, a: Line): Stop[] {
  const st = a.points.filter(q => q.kind === 'station'), ex = expressStops(a), first = ex[0], last = ex[ex.length - 1];
  return st.map((q, i) => ({
    name: q.name ?? '', express: ex.includes(i), bar: ex.length > 0 && (a.loop || (i >= first && i <= last)), from: !a.loop && i === first, to: !a.loop && i === last,
    fiction: linesAt(p, q).filter(l => l !== a).map(l => ({ name: l.name, color: l.color })),
    real: [...(realStation(q.linkedStationCode)?.lines ?? []), ...(q.transfers ?? []).flatMap(c => { const s = realStation(c); return s ? [`${s.name}駅（${s.lines.join('・')}）`] : []; })],
    through: throughNames(a, q),
  }));
}
/** 急行の帯の色。路線の色と見分けにくいときは青にする */
export function expressColor(line: string) {
  const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), a = rgb(line), b = rgb('#c8102e');
  return Math.hypot(...a.map((v, i) => v - b[i])) > 130 ? '#c8102e' : '#1668c7';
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
const W = 308, NAME = 108, NUM = 127, LOCAL = 146, FAST = 172, BAR = 20, HEAD = 52;
function draw(a: Line, stops: Stop[]): SVGElement {
  const c = a.color, x = expressColor(a.color), two = stops.some(s => s.express), left = (two ? FAST : LOCAL) + BAR + 8, n = stops.length;
  const text = (t: string, tx: number, y: number, size: number, at: Record<string, string | number> = {}) => svg('text', { x: tx, y, 'font-size': size, fill: '#1b2126', ...at }, t);
  const dot = (cx: number, cy: number, big: boolean) => svg('circle', { cx, cy, r: big ? 6 : 4, fill: '#fff', stroke: '#0003' });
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
    if (info.length || s.express) ties.push(svg('line', { x1: LOCAL + BAR, x2: info.length ? left - 3 : FAST, y1: cy, y2: cy, stroke: '#aab3ba' }));
    ties.push(svg('line', { x1: NUM + 12, x2: LOCAL, y1: cy, y2: cy, stroke: '#aab3ba' }));
    const name = wrapText(s.name, NAME, v => textWidth(v, 13, 700));
    front.push(svg('g', { role: 'listitem', 'aria-label': `${s.name}${s.express ? '（急行停車）' : ''}`, class: 'stop' }, ...name.map((t, k) => text(t, NAME, cy + 4.5 + k * 16, 13, { 'text-anchor': 'end', 'font-weight': 700 })),
      svg('circle', { cx: NUM, cy, r: 12, fill: '#fff', stroke: c, 'stroke-width': 2 }), text(String(i + 1).padStart(2, '0'), NUM, cy + 4, 11, { 'text-anchor': 'middle', 'font-weight': 700 }),
      dot(LOCAL + BAR / 2, cy, s.express || !two), s.express && dot(FAST + BAR / 2, cy, true), ...info));
    y = Math.max(y + 36, cy + 6 + name.length * 16, ty + 5);
  });
  const end = a.loop ? y + 28 : mids[n - 1] + 16, height = Math.max(end, y) + 2;
  // 帯は上端を斜めに切る。急行は、最初の停車駅から最後の停車駅まで
  const band = (bx: number, top: number, bottom: number, fill: string, cls: string) => svg('path', { class: cls, fill, d: `M${bx} ${top + 10}L${bx + BAR} ${top}V${bottom - 4}Q${bx + BAR} ${bottom} ${bx + BAR - 4} ${bottom}H${bx + 4}Q${bx} ${bottom} ${bx} ${bottom - 4}Z` });
  const label = (t: string, bx: number) => svg('g', { 'aria-hidden': 'true' }, ...[...t].map((v, k) => text(v, bx + BAR / 2, 13 + k * 14, 12, { 'text-anchor': 'middle', 'font-weight': 700 })));
  const from = stops.findIndex(s => s.bar), to = stops.findIndex(s => s.to);
  return svg('svg', { id: 'diagram', viewBox: `0 0 ${W} ${height}`, role: 'list', 'aria-label': '停車駅', 'font-family': FONT },
    ...ties, band(LOCAL, 34, end, c, 'local'), label('各停', LOCAL), two && band(FAST, from > 0 ? mids[from] - 18 : 34, to < 0 ? end : mids[to] + 16, x, 'fast'), two && label('急行', FAST), ...front, a.loop && text(`${stops[0].name}へ戻る`, left, y + 18, 11, { fill: '#3f4a53' })) as SVGElement;
}

/** 選んだ路線の表示。見出しと編集ボタン、縦長の路線図（SVG）。左に駅名、中央に各停と急行の帯、右に乗り換えと乗り入れ */
export function diagram(p: Project, a: Line, on: { edit(): void; fit(): void }): HTMLElement {
  const m = measure(a), stops = diagramStops(p, a), all = expressSeconds(a), quick = all !== undefined && all < m.seconds - 30 ? all : undefined; // 端まで乗って早くならない急行の時間は出さない
  const time = !m.legs.size ? '' : quick === undefined ? `・${mins(m.seconds)}` : `・各停${mins(m.seconds)}・急行${mins(quick)}`;
  return el('section', { id: 'view', 'aria-label': `${a.name}の路線図と予想`, style: `--line:${a.color}` },
    el('div', { id: 'viewhead' }, el('h2', { textContent: a.name }), el('button', { type: 'button', id: 'edit', 'data-k': 'edit', onclick: on.edit }, '編集')),
    el('p', { className: 'note', textContent: stops.length ? `${km(m.total)}・${stops.length}駅${time}` : '駅がまだありません。「編集」を押すと、地図に駅を置けます。' }),
    stops.length > 0 && draw(a, stops),
    stops.length > 0 && el('button', { type: 'button', 'data-k': 'fit', onclick: on.fit }, '地図で路線全体を表示'), ...forecastView(a));
}
