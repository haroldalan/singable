// Singable's mark: one line. The ring of 아, level with ㅏ, runs up into the slope of an A,
// comes down its upright (ㅏ), and the stroke across is both the A's bar and ㅏ's short stroke. Drawn on a
// 128 grid, on a rounded square. The icons in public/ are made from it by tools/brand/icon.mjs.
import type { Palette } from './palette';

export const MARK_PATH = 'M40.50 59.00 a13 13 0 1 0 0 26 a13 13 0 1 0 0 -26 Z M51.90 78.24 L80.50 26.00 V102.00 M59.70 64.00 H100.50';
export const MARK_STROKE = 13;
/** Toolbar sizes (32 px and under): a heavier line, so the ring and the A stay open. */
export const MARK_STROKE_SMALL = 16;
/** The line's weight for an icon `size` pixels wide. */
export const markStroke = (size: number) => (size <= 32 ? MARK_STROKE_SMALL : MARK_STROKE);
/** Corner radius of the rounded square, on the 128 grid. */
export const MARK_CORNER = 30;

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Draws the mark filling a `size`-pixel canvas (the toolbar icon in a song's colours). */
export function drawMark(ctx: Ctx, size: number, p: Palette): void {
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(size / 128, size / 128);
  ctx.fillStyle = p.ground;
  ctx.beginPath();
  ctx.roundRect(0, 0, 128, 128, MARK_CORNER);
  ctx.fill();
  ctx.strokeStyle = p.mark;
  ctx.lineWidth = markStroke(size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(MARK_PATH));
  ctx.restore();
}
