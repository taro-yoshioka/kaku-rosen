import type { CustomLayerInterface, Map as MLMap } from 'maplibre-gl';
import { mix } from './color';
import type { LineStyle, Structure } from './model';

export type PX = [number, number];
/** 同じ構造が続く線路。pts は 0〜1 のメルカトル座標、at は始点からの累積長 */
export interface Run { style: LineStyle; st: Structure; color: string; pts: PX[]; at: number[] }

const Z = [8, 11, 14, 17];
const lerp = (v: number[], z: number) => {
  if (z <= Z[0]) return v[0]; if (z >= Z[3]) return v[3];
  const i = Z.findIndex(q => z < q); return v[i - 1] + ((v[i] - v[i - 1]) * (z - Z[i - 1])) / 3;
};
const WIDTH: Record<LineStyle, number[]> = { shinkansen: [2.8, 4, 6.4, 13], jr: [2, 3, 4.8, 10], private: [1.1, 1.3, 1.8, 3.4], subway: [1.5, 2, 3, 6], monorail: [1.8, 2.4, 3.6, 7] };
const ORDER: LineStyle[] = ['subway', 'monorail', 'private', 'jr', 'shinkansen'];
export const STRUCTURE_ORDER: Structure[] = ['tunnel', 'ground', 'elevated'];

type Pass = { color: string; w: number; dash?: number[]; off?: number; alpha?: number };
/** 無彩色に近いか。灰色の私鉄の地下区間は、手本に合わせて桃色にする */
const isGray = (c: string) => { const v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) < 24; };
const ramp = (z: number, a: number, b: number) => Math.max(0, Math.min(1, (z - a) / (b - a)));
/** 拡大時の地上線: 淡い敷地の上に細い線路を並べる。太い線と細い線を交互に重ねて等間隔の平行線にする */
function bundle(style: LineStyle, color: string, z: number, alpha: number): { w: number; ps: Pass[] } {
  const jr = style === 'jr', sk = style === 'shinkansen', bed = '#ecebe7';
  const w = lerp(jr ? [5, 6, 9.5, 19] : sk ? [6, 7, 11, 22] : [3, 3.6, 5, 9.5], z);
  const t = lerp([0.7, 0.8, 1, 1.7], z), ps: Pass[] = [{ color, w, alpha }, { color: bed, w: w - 2 * t * (sk ? 1.9 : 1), alpha }];
  if (jr || sk) { const m = jr ? w * 0.36 + t : w * 0.26 + t; ps.push({ color, w: m, alpha }, { color: bed, w: m - 2 * t, alpha }); }
  return { w, ps };
}
/** 1本の線を何重に描くか。under は交差する線どうしの縁取りで、全線分を先に描く */
export function passes(style: LineStyle, st: Structure, color: string, z: number, dz = z): { under: Pass[]; over: Pass[] } {
  const w = lerp(WIDTH[style], z), under: Pass[] = [], over: Pass[] = [];
  const striped = style === 'jr' || style === 'shinkansen', sub = style === 'subway', tun = st === 'tunnel';
  // 縞の長さはズーム操作中は地図と一緒に伸縮させ、滑って見えるのを防ぐ
  const D = 2 ** (z - dz), dw = lerp(WIDTH[style], dz) * D;
  // 広域は記号的な縞・目盛り、拡大すると線路の束へ切り替わる
  const k = tun || sub || style === 'monorail' ? 0 : ramp(z, 14.4, 14.7), far = 1 - k;
  const col = tun && !sub ? (style === 'private' && isGray(color) ? '#ec8f8d' : mix(color, '#ffffff', striped ? 0.3 : 0.35)) : color;
  const b = bundle(style, color, z, k), outer = k ? Math.max(w, b.w) : w;
  if (st === 'elevated') {
    const e = ramp(z, 13.2, 14.2); // 手本に合わせ、引いた画面では高架の縁を出さない
    under.push({ color: '#6b7278', w: outer + 2.4 + 2.8 * e, alpha: e }, { color: '#ffffff', w: outer + 1.4 + 1.8 * e, alpha: 0.95 });
  } else if (!tun) under.push({ color: '#ffffff', w: (k > 0 ? b.w : w) + (sub ? 3 : 2), alpha: 0.95 });
  if (sub && tun) {
    // 引いた画面では細い実線、拡大すると細い破線
    const lw = lerp([1.2, 1.5, 1.9, 2.8], z), d = lerp([5, 7, 9, 13], dz) * D, near = ramp(z, 14.3, 14.7);
    under.push({ color: '#ffffff', w: lw + 1.8, alpha: 0.75 });
    if (near < 1) over.push({ color, w: lw, alpha: 1 - near });
    if (near) over.push({ color, w: lw, dash: [d, d * 0.6], alpha: near });
  } else if (striped) {
    const n = dw * (style === 'shinkansen' ? 4.4 : 3.2);
    if (tun) { const dash = [n * 0.8, n * 0.42]; over.push({ color: col, w: w + 0.4, dash }, { color: '#ffffff', w: w * 0.5, dash }); }
    else if (far) over.push({ color: col, w, alpha: far }, { color: '#ffffff', w: w - Math.max(0.9, w * 0.28), dash: [n, n], alpha: far });
  } else if (style === 'private') {
    const d = lerp([4, 5, 7, 11], dz) * D;
    if (tun) { under.push({ color: '#ffffff', w: w + 2, alpha: 0.7 }); over.push({ color: col, w, dash: [d, d * 0.6] }); }
    else if (far) over.push({ color: col, w, alpha: far });
  } else {
    const n = dw * 1.7, dash = tun ? [n, n * 0.5] : undefined;
    if (tun) under.push({ color: '#ffffff', w: w + 2, alpha: 0.6 });
    over.push({ color: col, w, dash });
    if (style === 'monorail') over.push({ color: '#ffffff', w: w * 0.36, dash });
  }
  if (k) over.push(...b.ps);
  return { under, over };
}

/** 駅の敷地。path は路線全体、at0〜at1 は駅の範囲（path の at と同じ単位） */
export interface Platform { run: Run; under: boolean }
export function cut(r: Run, a: number, b: number): Run {
  const p = (d: number): PX => { let i = r.at.findIndex(v => v >= d); if (i < 1) i = i < 0 ? r.at.length - 1 : 1; const t = Math.max(0, Math.min(1, (d - r.at[i - 1]) / (r.at[i] - r.at[i - 1]))), [m, n] = [r.pts[i - 1], r.pts[i]]; return [m[0] + (n[0] - m[0]) * t, m[1] + (n[1] - m[1]) * t]; };
  const inner = r.pts.map((q, i) => [q, r.at[i]] as const).filter(([, d]) => d > a && d < b);
  return { ...r, pts: [p(a), ...inner.map(q => q[0]), p(b)], at: [a, ...inner.map(q => q[1]), b] };
}
function drawPlatforms(g: CanvasRenderingContext2D, ps: Platform[], cx: number, cy: number, z: number, w: number, h: number) {
  const show = ramp(z, 11.6, 12.2), deep = ramp(z, 13.8, 14.4), k = ramp(z, 14.4, 14.7); if (!show) return;
  const slim: Record<LineStyle, number> = { shinkansen: 7, jr: 5.6, private: 3.8, subway: 4, monorail: 4.4 };
  const items = ps.map(p => ({ p, parts: visible(p.run, cx, cy, 512 * 2 ** z, w, h), w: p.under ? lerp([4, 5, 7, 14], z) : slim[p.run.style] * (1 - k) + (bundle(p.run.style, '#000000', z, 1).w + 4.5) * k }));
  // 縁を先にまとめて描き、同じ駅の敷地どうしがつながって見えるようにする
  for (const under of [true, false]) for (const edge of [true, false]) for (const i of items) if (i.p.under === under) for (const s of i.parts)
    stroke(g, s.pts, 0, [{ color: under ? (edge ? '#e39a9f' : '#f6cfd0') : edge ? '#b4484f' : '#d96c70', w: i.w + (edge ? 0.6 + k : 0), alpha: under ? deep : show }]);
}

export function stroke(g: CanvasRenderingContext2D, pts: PX[], start: number, ps: Pass[]) {
  if (pts.length < 2 || !ps.length) return;
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.lineJoin = 'round'; g.lineCap = 'butt';
  for (const p of ps) { g.globalAlpha = p.alpha ?? 1; g.strokeStyle = p.color; g.lineWidth = p.w; g.setLineDash(p.dash ?? []); g.lineDashOffset = start + (p.off ?? 0); g.stroke(); }
  g.globalAlpha = 1;
}

/** 画面内（余白込み）に入る部分だけを、始点からの距離を保ったまま切り出す */
export function visible(run: Run, cx: number, cy: number, size: number, w: number, h: number, pad = 40): { pts: PX[]; start: number }[] {
  const out: { pts: PX[]; start: number }[] = []; let cur: { pts: PX[]; start: number } | null = null;
  const px = ([x, y]: PX): PX => [(x - cx) * size + w / 2, (y - cy) * size + h / 2];
  for (let i = 1; i < run.pts.length; i++) {
    const a = px(run.pts[i - 1]), b = px(run.pts[i]), dx = b[0] - a[0], dy = b[1] - a[1];
    let t0 = 0, t1 = 1; // Liang–Barsky
    for (const [p, q] of [[-dx, a[0] + pad], [dx, w + pad - a[0]], [-dy, a[1] + pad], [dy, h + pad - a[1]]]) {
      if (p === 0) { if (q < 0) t1 = -1; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
    }
    if (t0 >= t1) { cur = null; continue; }
    if (!cur || t0 > 0) { cur = { pts: [[a[0] + dx * t0, a[1] + dy * t0]], start: (run.at[i - 1] + (run.at[i] - run.at[i - 1]) * t0) * size }; out.push(cur); }
    cur.pts.push([a[0] + dx * t1, a[1] + dy * t1]);
    if (t1 < 1) cur = null;
  }
  return out;
}

export function drawRuns(g: CanvasRenderingContext2D, runs: Run[], cx: number, cy: number, z: number, dz: number, w: number, h: number, platforms: Platform[] = []) {
  const size = 512 * 2 ** z;
  for (const st of STRUCTURE_ORDER) {
    const items = runs.filter(r => r.st === st).sort((a, b) => ORDER.indexOf(a.style) - ORDER.indexOf(b.style)).map(r => ({ parts: visible(r, cx, cy, size, w, h), p: passes(r.style, st, r.color, z, dz) }));
    for (const k of ['under', 'over'] as const) for (const { parts, p } of items) for (const s of parts) stroke(g, s.pts, s.start, p[k]);
  }
  drawPlatforms(g, platforms, cx, cy, z, w, h);
}

/** 線路を canvas に描き、背景地図とラベルの間に重ねる MapLibre のレイヤー */
export class RailLayer implements CustomLayerInterface {
  readonly id = 'rails'; readonly type = 'custom' as const; readonly renderingMode = '2d' as const;
  private runs: Run[] = []; private platforms: Platform[] = []; private map!: MLMap; private dz = 0; private canvas = document.createElement('canvas');
  private g = this.canvas.getContext('2d')!; private prog!: WebGLProgram; private tex!: WebGLTexture; private vao!: WebGLVertexArrayObject; private snap = () => { this.dz = this.map.getZoom(); this.map.triggerRepaint(); };
  setRuns(r: Run[], p: Platform[] = []) { this.runs = r; this.platforms = p; this.map?.triggerRepaint(); }
  onAdd(map: MLMap, ctx: WebGLRenderingContext | WebGL2RenderingContext) {
    const gl = ctx as WebGL2RenderingContext; this.map = map; this.dz = map.getZoom(); map.on('zoomend', this.snap);
    const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, '#version 300 es\n' + s); gl.compileShader(o); return o; };
    this.prog = gl.createProgram()!;
    gl.attachShader(this.prog, sh(gl.VERTEX_SHADER, 'out vec2 v;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1);v=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0,1);}'));
    gl.attachShader(this.prog, sh(gl.FRAGMENT_SHADER, 'precision highp float;in vec2 v;uniform sampler2D t;out vec4 c;void main(){c=texture(t,v);}'));
    gl.linkProgram(this.prog);
    if (!gl.getProgramParameter(this.prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.prog) ?? 'shader');
    this.tex = gl.createTexture()!; this.vao = gl.createVertexArray()!;
  }
  onRemove(map: MLMap, ctx: WebGLRenderingContext | WebGL2RenderingContext) { map.off('zoomend', this.snap); ctx.deleteProgram(this.prog); ctx.deleteTexture(this.tex); (ctx as WebGL2RenderingContext).deleteVertexArray(this.vao); }
  render(ctx: WebGLRenderingContext | WebGL2RenderingContext) {
    const gl = ctx as WebGL2RenderingContext, { canvas: c, g, map } = this, W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, r = W / map.getContainer().clientWidth, z = map.getZoom();
    if (Math.abs(z - this.dz) > 0.7) this.dz = z;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const { lng, lat } = map.getCenter(), cy = 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.setTransform(r, 0, 0, r, 0, 0);
    drawRuns(g, this.runs, lng / 360 + 0.5, cy, z, this.dz, W / r, H / r, this.platforms);
    gl.useProgram(this.prog); gl.bindVertexArray(this.vao); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null);
  }
}
