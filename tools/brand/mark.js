// Made by tools/brand/render.mjs from src/shared/mark.ts: don't edit, run `node tools/brand/render.mjs mark`.
// Draws Singable's mark (white line, near-black rounded square) into each <i class="mark" data-size="N"></i>.
const MARK = { path: 'M40.50 59.00 a13 13 0 1 0 0 26 a13 13 0 1 0 0 -26 Z M51.90 78.24 L80.50 26.00 V102.00 M59.70 64.00 H100.50', stroke: 13, corner: 30 };
for (const el of document.querySelectorAll('i.mark')) {
  const s = el.dataset.size;
  el.outerHTML = `<svg width="${s}" height="${s}" viewBox="0 0 128 128" aria-hidden="true"><rect x="0.75" y="0.75" width="126.5" height="126.5" rx="${MARK.corner}" fill="#121212" stroke="rgba(255,255,255,0.16)" stroke-width="1.5"/><path d="${MARK.path}" fill="none" stroke="#fff" stroke-width="${MARK.stroke}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
