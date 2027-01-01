import type { Shape } from '../../scene/types.js';
import { amount, fontStack } from './looks.js';
import { TABLE, creoleBlock, wrap, type CreoleBlock } from './block.js';
import { LINE_HEIGHT_RATIO } from '../sequence/measure.js';
import { drawLabelSpans, measureSpansWidth, parseLabelMarkup, type LabelSpan } from '../sequence/markup.js';

export interface RichText {
  w: number;
  h: number;
  /** Size of every line. */
  lines?: Array<{ w: number; h: number }>;
  /** Draw vertically centred on `cy`. */
  draw(x: number, cy: number, anchor: 'start' | 'middle' | 'end'): Shape[];
  /** Every line centred on `cx`. */
  drawCentered(cx: number, cy: number): Shape[];
}

/** How much larger than the text `=`, `==`, … are. */
const HEADING = [0, 4, 2, 1, 0];
/** Height of a line with an `<img:…>` in it. */
const IMAGE_LINE = 44;

/** A link whose label has several lines, as one link per line. */
export const splitLinks = (text: string): string => text.replace(
  /\[\[([^[\]\n]+)(\n[^[\]]*)\]\]/g, (_, first: string, rest: string) => {
    const address = /^\s*(?:"[^"]+"|[^\s{]*)\s*(?:\{[^}]*\})?/.exec(first)![0].trim();
    return `[[${first}]]${rest.replace(/\n([^\n]+)/g, (__, line: string) => `\n[[${address} ${line}]]`)}`;
  });

/** Multi-line text with inline markup. Empty text measures 0 × 0. */
export function richText(text: string, size: number, bold = false, maxWidth = 0): RichText {
  const block = measured(text, size, bold, maxWidth);
  const pad = text ? amount('padding') : undefined;
  if (!pad) return block;
  // `skinparam padding` keeps other things away from every text.
  return {
    w: block.w + pad * 2, h: block.h + pad * 2, drawCentered: block.drawCentered,
    draw: (x, cy, anchor) => block.draw(anchor === 'start' ? x + pad : anchor === 'end' ? x - pad : x, cy, anchor),
  };
}

function measured(text: string, size: number, bold: boolean, maxWidth: number): RichText {
  if (!text) return { w: 0, h: 0, draw: () => [], drawCentered: () => [] };
  const lines = splitLinks(text)
    .replace(/\\t/g, '    ')
    .split('\n')
    .flatMap((line, i, all): Array<{ spans: LabelSpan[]; h: number; w: number; table?: CreoleBlock }> => {
      if (TABLE.test(line)) {
        if (i > 0 && TABLE.test(all[i - 1]!)) return [];
        const end = all.findIndex((l, k) => k > i && !TABLE.test(l));
        const table = creoleBlock(all.slice(i, end < 0 ? undefined : end).join('\n'), { size, ruleColor: '#000' });
        return [{ spans: [], h: table.h, w: table.w, table }];
      }
      const heading = /^\s*(={1,4})\s+(.*)$/.exec(line);
      const spans = parseLabelMarkup(heading ? heading[2]! : line.replace(/^\s*\*+\s+(?=[^\s*])/, '• '));
      if (bold || heading) for (const s of spans) s.bold = true;
      if (heading) for (const s of spans) s.size ??= size + HEADING[heading[1]!.length]!;
      return (maxWidth > 0 ? wrap(spans, size, maxWidth) : [spans]).map((part) => {
        // A line that is small as a whole is a low line.
        const max = part.length > 0 && part.every((s) => s.size !== undefined)
          ? Math.max(...part.map((s) => s.size!)) : part.reduce((m, s) => Math.max(m, s.size ?? size), size);
        const art = Math.max(0, ...part.map((s) => s.art?.(s.size ?? size)?.h ?? 0));
        const h = Math.max(max * LINE_HEIGHT_RATIO, art, part.some((s) => s.imgUrl) ? IMAGE_LINE : 0);
        return { spans: part, h, w: measureSpansWidth(part, size) };
      });
    });
  const h = lines.reduce((s, l) => s + l.h, 0);
  const multi = lines.length > 1;
  const w = Math.max(...lines.map((l) => l.w));
  return {
    w, h, lines,
    drawCentered(cx, cy) {
      let y = cy - h / 2;
      return lines.flatMap((l) => {
        y += l.h;
        if (l.table) return l.table.draw(cx - l.w / 2, y - l.h);
        return drawLabelSpans(l.spans, cx, y - l.h / 2, 'middle', 'middle', size);
      });
    },
    draw(x, cy, anchor) {
      const shapes: Shape[] = [];
      // Multi-line blocks are left-aligned inside their own width.
      const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
      let y = cy - h / 2;
      for (const l of lines) {
        if (l.table) shapes.push(...l.table.draw(left, y));
        else shapes.push(...drawLabelSpans(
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
      font.family = fontStack(look.fontFamily);
    }
    if (/bold/.test(look.fontStyle ?? '')) font.weight = 'bold';
    if (/italic/.test(look.fontStyle ?? '')) font.style = 'italic';
    return { ...s, font };
  });
}

const MARKUP = /\n|<[&$:]\w|<img\b|«\s*\$|\\t|\*\*|""|\/\/|~~|\[\[|<\/?(?:b|i|u|s|w|color|size|back|font|strike|plain)\b/i;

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
    const cy = s.baseline === 'middle' ? s.y : s.y - size * 0.35 + (rich.h - size * LINE_HEIGHT_RATIO) / 2;
    const drawn = rich.draw(s.x, cy, s.anchor ?? 'start').map((d) => (s.link && !d.link ? { ...d, link: s.link } : d));
    for (const d of drawn) {
      if (d.type !== 'text' || !s.font) continue;
      if (s.font.style === 'italic') d.font = { ...d.font, style: 'italic' };
      if (s.font.color && (!d.font?.color || /^#0{3,6}$/.test(d.font.color))) d.font = { ...d.font, color: s.font.color };
    }
    return drawn;
  });
}
