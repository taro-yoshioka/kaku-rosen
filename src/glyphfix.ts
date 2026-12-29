/**
 * MapLibre 5.24.2 の文字描画の不具合を補正する。
 * 内蔵の TinySDF は actualBoundingBoxLeft（左向きが正）を符号を反転せずに使うため、
 * 「（」「〈」「「」のように左の余白が大きい文字は、右側が切れて表示される。
 * MapLibre を更新するときは、この補正がまだ必要か確かめること。
 */
for (const C of [globalThis.OffscreenCanvasRenderingContext2D, globalThis.CanvasRenderingContext2D]) {
  if (!C) continue;
  const original = C.prototype.measureText;
  C.prototype.measureText = function (this: CanvasRenderingContext2D & OffscreenCanvasRenderingContext2D, text: string) {
    const m = original.call(this, text);
    return { width: m.width, actualBoundingBoxAscent: m.actualBoundingBoxAscent, actualBoundingBoxDescent: m.actualBoundingBoxDescent, actualBoundingBoxLeft: -m.actualBoundingBoxLeft, actualBoundingBoxRight: m.actualBoundingBoxRight } as TextMetrics;
  };
}
export {};
