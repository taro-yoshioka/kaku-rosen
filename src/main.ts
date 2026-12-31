import './glyphfix';
import maplibregl, { type MapMouseEvent, type MapTouchEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './app.css';
import { smooth, toLngLat, toXY } from './curve';
import { hasDuplicate, linesAt, makePoint, newLine, nextStationName, removePoint, settleTransfers, siblings, toggleCall, toggleKind, toggleThrough, toggleTransfer } from './edit';
import { build } from './geo';
import type { Line, Point } from './model';
import { type Host, renderPanel } from './panel';
import { connectHost, forgetOldThrough, linkable, linkGain, linkPanel, moveOldThrough, stationForecast, throughGain, type Run, type Tab } from './simpanel';
import { distanceTo, nearestReal, realStation } from './real';
import { RailLayer } from './rail';
import { SAMPLE } from './sample';
import { Store } from './store';
import { addStationIcons, BASES, mapStyle, type Base } from './style';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
type Mode = 'station' | 'via' | 'select';
/** activeId は編集中の路線、viewId は一覧で選んで路線図を出している路線（編集中は同じ） */
let mode: Mode = 'station', activeId: string | null = null, viewId: string | null = null, selected: string | null = null, clean = false, ready = false, cursor: maplibregl.LngLat | null = null;
const store = new Store(() => render());
if (store.project.lines.length) mode = 'select';
const active = () => store.project.lines.find(l => l.id === activeId);
/** 置いた直後の駅。続けて置く邪魔にならないよう、選び直すまで予想を控えめに出す */
let placed: string | null = null;
/** 「つなぐ」の一覧を開いている駅 */
let linking: string | null = null, tab: Tab = 'transfer';
const point = (id: string | null) => active()?.points.find(p => p.id === id);

/* ---------- 地図 ---------- */
let snap = true; try { snap = localStorage.getItem('kanto-rail-snap') !== '0'; } catch { /* 初期値のまま */ }
const VIEW = 'kanto-rail-view';
let view = { center: [139.745, 35.685] as [number, number], zoom: 11 };
try { const v = JSON.parse(localStorage.getItem(VIEW) ?? 'null'); if (v && [...v.center, v.zoom].every(Number.isFinite) && v.center.length === 2) view = v; } catch { /* 初期表示を使う */ }
const map = new maplibregl.Map({ container: 'map', style: mapStyle(), ...view, minZoom: 7, maxZoom: 18, maxBounds: [[137.6, 34.3], [141.8, 37.6]], dragRotate: false, pitchWithRotate: false, doubleClickZoom: false, attributionControl: false });
map.touchZoomRotate.disableRotation();
map.addControl(new maplibregl.AttributionControl({ compact: false, customAttribution: '駅データ: <a href="https://github.com/Seo-4d696b75/station_database" target="_blank" rel="noopener">station_database</a>' }));
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
map.addControl(new maplibregl.ScaleControl(), 'bottom-left');
addStationIcons(map);
const rails = new RailLayer(), set = (id: string, data: GeoJSON.FeatureCollection) => map.getSource<maplibregl.GeoJSONSource>(id)!.setData(data);
map.on('load', () => { map.addLayer(rails, 'ghost'); ready = true; drawMap(); });
map.on('moveend', () => { try { localStorage.setItem(VIEW, JSON.stringify({ center: map.getCenter().toArray(), zoom: map.getZoom() })); } catch { /* 表示位置は保存できなくてもよい */ } });
let ok = false, bad = 0;
map.on('sourcedata', e => { if (e.sourceId in BASES && e.tile) ok = true; });
map.on('error', e => { console.error(e.error); if (!ok && ++bad === 4) toast('背景地図を読み込めません。インターネット接続を確認してください'); });

function drawMap() {
  if (!ready) return;
  const d = build(store.project.lines), a = active();
  rails.setRuns(d.tracks, d.platforms); set('names', d.names); set('stations', d.stations);
  set('handles', { type: 'FeatureCollection', features: clean || !a?.visible ? [] : a.points.map(p => ({ type: 'Feature', properties: { kind: p.kind, color: a.color, sel: p.id === selected }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) });
  const at = a?.visible && !clean ? point(linking) : undefined, near = at ? linkable(a!, at).filter(n => n.on || tab === 'transfer') : [], tie = (p: Point, s: { lng: number; lat: number }): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[p.lng, p.lat], [s.lng, s.lat]] } });
  const dot = (s: { name: string; lng: number; lat: number }, on: boolean): GeoJSON.Feature => ({ type: 'Feature', properties: { name: s.name, on }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } });
  set('links', { type: 'FeatureCollection', features: clean || !a?.visible ? [] : [...a.points.filter(p => p !== at).flatMap(p => (p.transfers ?? []).flatMap(c => { const s = realStation(c); return s ? [tie(p, s), dot(s, true)] : []; })), ...near.flatMap(n => (n.on ? [tie(at!, n.s), dot(n.s, true)] : [dot(n.s, false)]))] });
  drawGhost();
}
function drawGhost() {
  if (!ready) return;
  const a = active(), p = a?.points.at(-1), features: GeoJSON.Feature[] = [];
  if (cursor && mode !== 'select' && !clean && !drag && (!a || a.visible)) {
    const at = map.project(cursor), taken = nearest(stationsOf(store.project.lines), at) ?? (a && nearest(a.points, at)), real = mode === 'station' && !taken ? realAt(at) : undefined;
    const to = real ? [real.lng, real.lat] : cursor.toArray();
    if (a && p && !a.loop) features.push({ type: 'Feature', properties: { color: a.color }, geometry: { type: 'LineString', coordinates: [[p.lng, p.lat], to] } });
    if (real) features.push({ type: 'Feature', properties: { name: `${real.name}駅につなぐ` }, geometry: { type: 'Point', coordinates: to } });
  }
  set('ghost', { type: 'FeatureCollection', features });
}

/* ---------- 当たり判定 ---------- */
let touched = 0;
map.getCanvas().addEventListener('touchstart', () => { touched = Date.now(); }, { passive: true });
const reach = () => (Date.now() - touched < 1200 ? 22 : 12);
type XYp = { x: number; y: number };
const gap = (p: Point, at: XYp) => { const q = map.project([p.lng, p.lat]); return Math.hypot(q.x - at.x, q.y - at.y); };
function nearest(ps: Point[], at: XYp, r = reach()) { let best: Point | undefined, min = r; for (const p of ps) { const d = gap(p, at); if (d <= min) { min = d; best = p; } } return best; }
/** 線上なら、どの区間に当たったかを返す */
function hitLine(l: Line, at: XYp, r = reach() * 0.7) {
  if (!l.visible || l.points.length < 2) return null;
  let best: { i: number; d: number } | null = null;
  smooth(l.points.map(p => toXY(p.lng, p.lat)), l.loop).forEach((s, i) => {
    const q = s.map(c => map.project(toLngLat(c) as [number, number]));
    for (let k = 1; k < q.length; k++) {
      const [a, b] = [q[k - 1], q[k]], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(at.x - a.x - t * dx, at.y - a.y - t * dy);
      if (d <= r && (!best || d < best.d)) best = { i, d };
    }
  });
  return best as { i: number; d: number } | null;
}
const stationsOf = (ls: Line[]) => ls.filter(l => l.visible).flatMap(l => l.points.filter(p => p.kind === 'station'));

/** 吸着する実在の駅。引いた画面で遠くの駅に吸い付かないよう、実際の距離でも制限する */
function realAt(at: XYp, r = reach()) {
  if (!snap) return undefined;
  const c = map.unproject([at.x, at.y]), n = nearestReal(c.lng, c.lat)[0]; if (n.d > 800) return undefined;
  const q = map.project([n.s.lng, n.s.lat]); return Math.hypot(q.x - at.x, q.y - at.y) <= r ? n.s : undefined;
}

/* ---------- 地図の操作 ---------- */
map.on('click', e => { if (clean) return; if (linking) return tapLink(e.point); if (mode === 'select') choose(e.point); else place(e); });
/** 「つなぐ」の一覧を開いている間は、地図の上の駅でもつなげる。何もない所なら一覧を閉じる */
function tapLink(at: XYp) {
  const p = point(linking), hit = p && tab === 'transfer' && linkable(active()!, p).map(n => { const q = map.project([n.s.lng, n.s.lat]); return { n, r: Math.hypot(q.x - at.x, q.y - at.y) }; }).filter(x => x.r <= Math.max(14, reach())).sort((x, y) => x.r - y.r)[0];
  if (hit) return connect(hit.n.s.code);
  linking = null; render();
}
function connect(code: number) {
  const a = active(), p = point(linking); if (!a || !p) return;
  const on = toggleTransfer(store.project, p, code), name = realStation(code)?.name, gain = on ? linkGain(a, p, code) : ''; store.commit();
  toast(on ? `「${p.name}」と${name}駅をつなぎました${gain ? `（${gain}）` : ''}` : `${name}駅とのつながりを外しました`);
}
function runInto(r: Run) {
  const a = active(), p = point(linking); if (!a || !p) return;
  const on = toggleThrough(p, r.id), gain = on ? throughGain(a, p, r.id) : ''; store.commit();
  toast(on ? `「${p.name}」から${r.line}（${r.to}）に乗り入れます${gain ? `（${gain}）` : ''}` : `${r.line}（${r.to}）への乗り入れをやめました`);
}
function choose(at: XYp) {
  const a = active(), own = a?.visible ? nearest(a.points, at) : undefined;
  if (own) return pick(own.id);
  const others = store.project.lines.filter(l => l !== a && l.visible), st = nearest(stationsOf(others), at);
  if (st && !a) { viewId = others.find(l => l.points.includes(st))!.id; return render(); }
  if (st) { activeId = others.find(l => l.points.includes(st))!.id; return pick(st.id); }
  if (a && hitLine(a, at)) { selected = null; return render(); }
  const l = others.map(l => ({ l, h: hitLine(l, at) })).filter(x => x.h).sort((x, y) => x.h!.d - y.h!.d)[0]?.l;
  if (l) { if (a) activeId = l.id; else viewId = l.id; }
  selected = null; render();
}
function place(e: MapMouseEvent) {
  let a = active();
  if (a && !a.visible) return toast(`「${a.name}」は非表示です。右の一覧で表示にすると続きを引けます`);
  const own = a && nearest(a.points, e.point);
  if (a && own) {
    if (own === a.points[0] && a.points.length > 2 && !a.loop) { a.loop = true; selected = own.id; store.commit(); return toast('環状線にしました'); }
    return pick(own.id);
  }
  const st = nearest(stationsOf(store.project.lines.filter(l => l !== a)), e.point), hit = a ? hitLine(a, e.point) : null;
  const real = mode === 'station' && !st ? realAt(e.point) : undefined;
  a ??= newLine(store.project);
  const p = makePoint(store.project, a, mode === 'via' ? 'via' : 'station', e.lngLat.lng, e.lngLat.lat, st ?? (real && { ...real, linkedStationCode: real.code }), hit ? a.points[hit.i].structureToNext : undefined);
  if (hit) a.points.splice(hit.i + 1, 0, p); else a.points.push(p);
  if (hasDuplicate(a)) { store.revert(); return toast('隣の駅と同じ位置には置けません'); }
  activeId = a.id; selected = placed = p.id; store.commit(); reveal();
  if (st) toast(`「${st.name}」に乗り入れて、乗換駅になりました`);
  else if (real) toast(`実在の${real.name}駅につなぎました（${real.lines.length}路線と乗換）`);
}

let drag: { ids: Point[]; id: string; from: XYp; moved: boolean } | null = null, frame = 0;
function grab(e: MapMouseEvent | MapTouchEvent) {
  if ('points' in e && e.points.length > 1) { if (drag?.moved) store.revert(); drag = null; return; }
  const a = active(); if (clean || !a?.visible || ('button' in e.originalEvent && e.originalEvent.button !== 0)) return;
  const p = nearest(a.points, e.point); if (!p) return;
  e.preventDefault(); drag = { ids: siblings(store.project, p), id: p.id, from: e.point, moved: false };
}
function pull(e: MapMouseEvent | MapTouchEvent) {
  if (!('points' in e)) { cursor = e.lngLat; if (!drag) { map.getCanvas().style.cursor = clean ? '' : active()?.visible && nearest(active()!.points, e.point) ? 'move' : mode === 'select' ? '' : 'crosshair'; return drawGhost(); } }
  if (!drag || (!drag.moved && Math.hypot(e.point.x - drag.from.x, e.point.y - drag.from.y) < 4)) return;
  drag.moved = true;
  for (const p of drag.ids) { p.lng = e.lngLat.lng; p.lat = e.lngLat.lat; }
  frame ||= requestAnimationFrame(() => { frame = 0; if (!store.project.lines.some(hasDuplicate)) drawMap(); });
}
function drop() {
  const d = drag; drag = null; if (!d?.moved) return;
  const p = d.ids[0]; selected = d.id;
  // ほかの駅の上で離すと、その駅にまとめて乗換駅にする
  const target = p.kind === 'station' ? nearest(stationsOf(store.project.lines).filter(q => !d.ids.includes(q)), map.project([p.lng, p.lat]), reach()) : undefined;
  if (target) for (const q of d.ids) { q.lng = target.lng; q.lat = target.lat; q.name = target.name; if (target.linkedStationCode === undefined) delete q.linkedStationCode; else q.linkedStationCode = target.linkedStationCode; }
  const real = p.kind === 'station' && !target ? realAt(map.project([p.lng, p.lat])) : undefined, old = realStation(p.linkedStationCode);
  if (real) for (const q of d.ids) { q.lng = real.lng; q.lat = real.lat; q.name = real.name; q.linkedStationCode = real.code; }
  // 実在の駅から離したら接続を外し、名前がそのままなら仮の名前に替える
  else if (!target && old && distanceTo(old, p.lng, p.lat) > 500) { const name = p.name === old.name ? nextStationName(store.project, p.lng, p.lat) : p.name; for (const q of d.ids) { delete q.linkedStationCode; q.name = name; } }
  if (store.project.lines.some(hasDuplicate)) { store.revert(); return toast('隣の点と同じ位置には置けません'); }
  const cut = p.kind === 'station' ? settleTransfers(store.project, p) : [];
  store.commit(); reveal(); if (cut.length) toast(`遠くなったため、${cut.join('・')}駅とのつながりを外しました`); else if (target) toast(`「${target.name}」にまとめました`); else if (real && real !== old) toast(`実在の${real.name}駅につなぎました（${real.lines.length}路線と乗換）`);
}
map.on('mousedown', grab); map.on('touchstart', grab); map.on('mousemove', pull); map.on('touchmove', pull);
map.on('mouseout', () => { cursor = null; drawGhost(); });
addEventListener('mouseup', drop); addEventListener('touchend', drop);
addEventListener('touchcancel', () => { if (drag?.moved) store.revert(); drag = null; });

/* ---------- 画面 ---------- */
let timer = 0;
function toast(m: string) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(timer); timer = window.setTimeout(() => { t.hidden = true; }, 4000); }
function pick(id: string) { selected = id; placed = null; render(); reveal(); }
/** 選んだ点が下の操作バーに隠れたら、見える位置まで地図をずらす */
function reveal() {
  const p = point(selected); if (!p) return;
  const q = map.project([p.lng, p.lat]), b = $('#point'), over = q.y + 30 - b.offsetTop, half = b.offsetWidth / 2 + 20;
  if (over > 0 && Math.abs(q.x - map.getContainer().clientWidth / 2) < half) map.panBy([0, over], { duration: 250 });
}
const host: Host = {
  get project() { return store.project; }, get active() { return active(); }, get selected() { return selected; },
  get snap() { return snap; }, set snap(v) { snap = v; try { localStorage.setItem('kanto-rail-snap', v ? '1' : '0'); } catch { /* この画面の間だけ有効 */ } },
  commit: () => store.commit(), toast,
  get viewed() { return store.project.lines.find(l => l.id === viewId); },
  view(id) { activeId = null; viewId = id; selected = null; mode = 'select'; render(); },
  edit(id) { activeId = id; selected = null; render(); $('#done').focus({ preventScroll: true }); },
  pick(id) { const p = point(id); selected = id; placed = null; render(); if (p && !map.getBounds().contains([p.lng, p.lat])) map.easeTo({ center: [p.lng, p.lat], offset: [0, -60] }); else reveal(); },
  add() { activeId = newLine(store.project).id; selected = null; mode = 'station'; store.commit(); },
  sample() { store.project.lines = structuredClone(SAMPLE); activeId = null; selected = null; mode = 'select'; store.commit(); map.jumpTo({ center: [139.78, 35.64], zoom: 12 }); },
  fit(l) { const b = new maplibregl.LngLatBounds(); for (const p of l.points) b.extend([p.lng, p.lat]); map.fitBounds(b, { padding: 70, maxZoom: 15 }); },
};
/** 駅の欄の、停まる優等列車のチェック */
function callBoxes(a: Line, p: Point) {
  const f = document.createElement('fieldset'), t = document.createElement('legend'); f.className = 'exbox'; t.textContent = '停まる優等列車'; f.append(t);
  for (const r of a.trains ?? []) {
    const l = document.createElement('label'), i = document.createElement('input'); i.type = 'checkbox'; i.id = 'call-' + r.id; i.checked = !!p.calls?.includes(r.id);
    i.onchange = () => { toggleCall(p, r.id); store.commit(); document.getElementById(i.id)?.focus({ preventScroll: true }); }; l.append(i, r.name); f.append(l);
  }
  return f;
}
function drawForecast() {
  if (linking !== selected) linking = null;
  const list = $('#plink'), t = clean ? undefined : point(linking), focus = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.code : undefined, top = list.scrollTop;
  list.hidden = !t; list.replaceChildren(...(t ? linkPanel(active()!, t, tab, { tab(k) { tab = k; list.scrollTop = 0; render(); }, transfer: connect, through: runInto }) : [])); list.scrollTop = top; if (focus) list.querySelector<HTMLElement>(`[data-code="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  $('#plinkb').setAttribute('aria-expanded', String(!!t));
  const a = active(), p = point(selected), box = $('#pcast'), kids = a && p && !clean ? stationForecast(a, p, linesAt(store.project, p).filter(l => l !== a)) : [];
  if (placed !== selected) placed = null;
  if (kids.length && a?.trains?.length && p) kids.push(callBoxes(a, p));
  const show = t ? [] : !placed ? kids : matchMedia('(max-width:760px)').matches ? [] : kids.slice(0, 1);
  box.replaceChildren(...show); box.hidden = !show.length;
}
connectHost({ changed: drawForecast, lines: () => store.project.lines, choose(id) { host.pick(id); linking = id; tab = 'through'; render(); reveal(); } });
function render() {
  if (!active()) activeId = null; else viewId = activeId;
  const p = point(selected); if (!p) selected = null;
  if (linking !== selected) linking = null;
  drawMap(); renderPanel($('#panel'), host);
  document.body.classList.toggle('clean', clean); $('#clean').setAttribute('aria-pressed', String(clean)); $('#clean').textContent = clean ? (active() ? '編集に戻る' : '一覧に戻る') : '地図だけ見る';
  for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $<HTMLButtonElement>('#undo').disabled = !store.canUndo; $<HTMLButtonElement>('#redo').disabled = !store.canRedo;
  $('#saved').textContent = store.saveFailed ? '保存できていません' : store.project.lines.length ? '自動保存済み' : '';
  $('#done').hidden = !active();
  $('#point').hidden = !p || clean;
  if (p) { const s = p.kind === 'station', i = $<HTMLInputElement>('#pname'); i.hidden = !s; $('#pvia').hidden = s; if (i.dataset.id !== p.id || document.activeElement !== i) i.value = p.name ?? ''; i.dataset.id = p.id; $('#pkind').firstChild!.textContent = s ? '通過点に' : '駅に'; $('#plinkb').hidden = !s; }
  drawForecast();
  const n = active()?.points.length ?? 0;
  $('#hint').textContent = clean || p ? '' : mode === 'select' && !active() ? (host.viewed ? '' : store.project.lines.length ? '路線をタップすると路線図を表示します' : '「駅を置く」を選ぶと路線を引けます') : mode === 'select' ? '駅・点・線をタップで選択、選んだ路線の点はドラッグで移動' : !active() && store.project.lines.length ? '地図をタップすると、新しい路線が始まります' : !n ? '地図をタップして最初の駅を置いてください' : mode === 'via' ? 'タップで線を曲げます。線の上をタップすると途中に点を足せます' : 'タップで次の駅。ほかの路線の駅をタップすると乗換駅になります';
}
for (const b of document.querySelectorAll<HTMLElement>('[data-mode]')) b.onclick = () => { mode = b.dataset.mode as Mode; selected = null; render(); };
for (const [id, [name]] of Object.entries(BASES)) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.setAttribute('aria-pressed', String(id === 'pale')); $('#bases').append(b);
  b.onclick = () => { for (const k of Object.keys(BASES) as Base[]) map.setLayoutProperty(k, 'visibility', k === id ? 'visible' : 'none'); for (const x of $('#bases').children) x.setAttribute('aria-pressed', String(x === b)); };
}
/** 編集を終える。ここまでの内容を保存し、点などの編集用の印を消す */
$('#done').onclick = () => {
  const a = active(); if (!a) return;
  if (!store.flush()) { render(); return toast('保存できませんでした。ブラウザの空き容量や設定を確認してください'); }
  activeId = null; selected = null; mode = 'select'; render(); toast(`「${a.name}」を保存しました`);
};
$('#undo').onclick = () => store.undo(); $('#redo').onclick = () => store.redo();
$('#clean').onclick = () => { clean = !clean; selected = null; render(); map.resize(); };
const nameBox = $<HTMLInputElement>('#pname');
nameBox.onchange = () => { const p = store.project.lines.flatMap(l => l.points).find(q => q.id === nameBox.dataset.id), v = nameBox.value.trim(); if (p?.kind === 'station' && v) { for (const q of siblings(store.project, p)) q.name = v; store.commit(); } };
nameBox.onfocus = () => nameBox.select();
$('#point').onsubmit = e => { e.preventDefault(); nameBox.blur(); };
const removeSelected = () => { const a = active(); if (!a || !selected) return; const i = a.points.findIndex(p => p.id === selected); removePoint(a, selected); selected = null; if (hasDuplicate(a)) { store.revert(); return toast(`前後の点が同じ位置のため、${i + 1}番目の点は削除できません`); } store.commit(); };
$('#pdel').onclick = removeSelected;
$('#pkind').onclick = () => { const p = point(selected); if (p) { toggleKind(store.project, p); store.commit(); } };
$('#plinkb').onclick = () => { linking = linking ? null : selected; tab = 'transfer'; placed = null; render(); reveal(); };
$('#pclose').onclick = () => { selected = null; render(); };
addEventListener('keydown', e => {
  if ((e.target as HTMLElement).matches('input:not([type=checkbox]),select')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') removeSelected();
  else if (e.key === 'Escape') { if (linking) linking = null; else if (selected) selected = null; else mode = 'select'; render(); }
});
if (moveOldThrough(store.project.lines)) store.adopt();
if (!store.saveFailed) forgetOldThrough();
render();
if (store.loadError) toast('前回のデータを読み込めなかったため、新しく始めます');
Object.assign(window, { __map: map }); // 自動テスト用
