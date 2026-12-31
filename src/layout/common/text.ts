import type { Shape } from '../../scene/types.js';
import { drawLabelSpans, measureSpansWidth, parseLabelMarkup } from '../sequence/markup.js';

export interface RichText {
  w: number;
  h: number;
  /** Draw vertically centred on `cy`. */
  draw(x: number, cy: number, anchor: 'start' | 'middle' | 'end'): Shape[];
  /** Every line centred on `cx`. */
  drawCentered(cx: number, cy: number): Shape[];
}

/** Height of a line with an `<img:…>` in it. */
const IMAGE_LINE = 44;

/** `[[url label]]` as the label it shows. */
export const plainLinks = (text: string): string =>
  text.replace(/\[\[(\S+?)(?:\s+([^\]]+))?\]\]/g, (_, url: string, label?: string) => label ?? url);

/** Multi-line text with inline markup. Empty text measures 0 × 0. */
export function richText(text: string, size: number, bold = false): RichText {
  if (!text) return { w: 0, h: 0, draw: () => [], drawCentered: () => [] };
  const lines = plainLinks(text)
    .replace(/\\t/g, '    ')
    .split('\n')
    .map((line) => {
      const heading = /^\s*(={1,4})\s+(.*)$/.exec(line);
      const spans = parseLabelMarkup(heading ? heading[2]! : line.replace(/^\s*\*+\s+/, '• '));
      if (bold || heading) for (const s of spans) s.bold = true;
      if (heading) for (const s of spans) s.size ??= size + 5 - heading[1]!.length;
      const max = spans.reduce((m, s) => Math.max(m, s.size ?? size), size);
      const art = Math.max(0, ...spans.map((s) => s.art?.(s.size ?? size)?.h ?? 0));
      const h = Math.max(max * 1.25, art && art + 2, spans.some((s) => s.imgUrl) ? IMAGE_LINE : 0);
      return { spans, h, w: measureSpansWidth(spans, size) };
    });
  const h = lines.reduce((s, l) => s + l.h, 0);
  const multi = lines.length > 1;
  const w = Math.max(...lines.map((l) => l.w));
  return {
    w, h,
    drawCentered(cx, cy) {
      let y = cy - h / 2;
      return lines.flatMap((l) => {
        y += l.h;
        return drawLabelSpans(l.spans, cx, y - l.h / 2, 'middle', 'middle', size);
      });
    },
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

/** Apply font settings to text that has no colour or family of its own. */
export function recolorText(
  shapes: Shape[], look: { text?: string; fontFamily?: string; fontStyle?: string },
): Shape[] {
  if (!look.text && !look.fontFamily && !look.fontStyle) return shapes;
  return shapes.map((s) => {
    // Icons and sprites take the colour of the text around them.
    if (s.type === 'path' && look.text && s.style?.fill === '#000') return { ...s, style: { ...s.style, fill: look.text } };
    if (s.type !== 'text') return s;
    const font = { ...s.font };
    if (look.text && (!font.color || /^#0{3,6}$/.test(font.color))) font.color = look.text;
    if (look.fontFamily && (!font.family || font.family === 'sans-serif')) {
      font.family = `${/\s/.test(look.fontFamily) ? `"${look.fontFamily}"` : look.fontFamily}, sans-serif`;
    }
    if (/bold/.test(look.fontStyle ?? '')) font.weight = 'bold';
    if (/italic/.test(look.fontStyle ?? '')) font.style = 'italic';
    return { ...s, font };
  });
}

const MARKUP = /\n|<[&$:]\w|«\s*\$|\\t|\*\*|""|\/\/|~~|\[\[|<\/?(?:b|i|u|s|w|color|size|back|font|strike|plain)\b/i;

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
