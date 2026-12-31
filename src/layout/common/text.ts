import type { Shape } from '../../scene/types.js';
import { drawLabelSpans, measureSpansWidth, parseLabelMarkup } from '../sequence/markup.js';

export interface RichText {
  w: number;
  h: number;
  /** Draw vertically centred on `cy`. */
  draw(x: number, cy: number, anchor: 'start' | 'middle' | 'end'): Shape[];
}

/** Multi-line text with inline markup. Empty text measures 0 × 0. */
export function richText(text: string, size: number, bold = false): RichText {
  if (!text) return { w: 0, h: 0, draw: () => [] };
  const lines = text
    .replace(/\[\[(\S+?)(?:\s+([^\]]+))?\]\]/g, (_, url: string, label?: string) => label ?? url)
    .replace(/\\t/g, '    ')
    .split('\n')
    .map((line) => {
      const spans = parseLabelMarkup(line.replace(/^\s*\*+\s+/, '• '));
      if (bold) for (const s of spans) s.bold = true;
      const max = spans.reduce((m, s) => Math.max(m, s.size ?? size), size);
      return { spans, h: max * 1.25, w: measureSpansWidth(spans, size) };
    });
  const h = lines.reduce((s, l) => s + l.h, 0);
  const multi = lines.length > 1;
  const w = Math.max(...lines.map((l) => l.w));
  return {
    w, h,
    draw(x, cy, anchor) {
      const shapes: Shape[] = [];
      // Multi-line blocks are left-aligned inside their own width.
      const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
      let y = cy - h / 2;
      for (const l of lines) {
        shapes.push(...drawLabelSpans(
          l.spans, multi ? left : x, y + l.h / 2, multi ? 'start' : anchor, 'middle', size));
        y += l.h;
      }
      return shapes;
    },
  };
}

const MARKUP = /\n|\\t|\*\*|""|\/\/|~~|\[\[|<\/?(?:b|i|u|s|w|color|size|back|font|strike|plain)\b/i;

/**
 * Replace text shapes that contain line breaks or inline markup with properly
 * laid out runs. Lets a layout emit one plain text shape per label.
 */
export function expandTextShapes(shapes: Shape[]): Shape[] {
  return shapes.flatMap((s): Shape[] => {
    if (s.type !== 'text' || !MARKUP.test(s.text)) return [s];
    const size = s.font?.size ?? 12;
    const rich = richText(s.text, size, s.font?.weight === 'bold');
    // `alphabetic` anchors the first baseline; `rich` wants the block centre.
    const cy = s.baseline === 'middle' ? s.y : s.y - size * 0.35 + (rich.h - size * 1.25) / 2;
    const drawn = rich.draw(s.x, cy, s.anchor ?? 'start');
    for (const d of drawn) {
      if (d.type !== 'text' || !s.font) continue;
      if (s.font.style === 'italic') d.font = { ...d.font, style: 'italic' };
      if (s.font.color && (!d.font?.color || /^#000/.test(d.font.color))) d.font = { ...d.font, color: s.font.color };
    }
    return drawn;
  });
}
