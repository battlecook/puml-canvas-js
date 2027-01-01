/**
 * A block of creole: lines with inline markup, headings, bullet and numbered
 * lists, rules (plain or with a title), tables and `<code>`.
 */
import type { Shape } from '../../scene/types.js';
import { drawLabelSpans, measureSpansWidth, parseLabelMarkup, type LabelSpan } from '../sequence/markup.js';
import { cssColor } from '../../parser/common/source.js';
import { splitLinks } from './text.js';

export interface BlockLook {
  size: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  family?: string;
  align?: 'left' | 'center' | 'right';
  /** Lines are broken at words so that they stay within this width. */
  maxWidth?: number;
  ruleColor?: string;
  /** Inline markup only: no lists, tables, headings and rules. */
  linesOnly?: boolean;
}

export interface CreoleBlock {
  w: number;
  h: number;
  /** Rules run from `left` to `right`, by default over the width of the text. */
  draw(x: number, y: number, left?: number, right?: number): Shape[];
}

/** Height of a line of text, as a share of the font size. */
export const LINE = 1.1641;
const RULE_H = 10;
/** Height of a line with an `<img:…>` in it. */
const IMAGE_H = 44;
const HEADING = [0, 4, 2, 1, 0];

type Rule = 'single' | 'double' | 'dotted';
interface Row {
  w: number;
  h: number;
  /** Lists and tables keep to the left of a centred block. */
  fixed?: boolean;
  draw(x: number, y: number, left: number, right: number): Shape[];
}

const RULES: Array<[RegExp, Rule]> = [
  [/^\s*-{4,}\s*$|^\s*--(.+)--\s*$/, 'single'],
  [/^\s*={4,}\s*$|^\s*==(.+)==\s*$/, 'double'],
  [/^\s*\.{4,}\s*$|^\s*\.\.(.+)\.\.\s*$/, 'dotted'],
];

/** A row of a table, on its first line perhaps with `<#background,#lines>`. */
export const TABLE = /^\s*(?:<(#\w+)(?:,\s*(#\w+))?>)?\|(.*)\|\s*$/;
const paint = (token: string): string => (/^#?transparent$/i.test(token) ? 'none' : cssColor(token));

export function ruleShapes(kind: Rule | 'thick', x1: number, x2: number, y: number, stroke: string): Shape[] {
  if (x2 <= x1) return [];
  return (kind === 'double' ? [y - 1, y + 1] : [y]).map((at): Shape => ({
    type: 'line', x1, y1: at, x2, y2: at,
    style: { stroke, strokeWidth: kind === 'thick' ? 1.5 : 1, ...(kind === 'dotted' ? { strokeDasharray: '1,2' } : {}) },
  }));
}

/** Break spans at blanks into lines no wider than `max`. */
export function wrap(spans: LabelSpan[], size: number, max: number): LabelSpan[][] {
  const lines: LabelSpan[][] = [[]];
  let used = 0;
  for (const span of spans) {
    for (const text of span.art || span.imgUrl ? [span.text] : span.text.split(/(\s+)/).filter(Boolean)) {
      const word = { ...span, text };
      const blank = !span.art && !span.imgUrl && !text.trim();
      const w = measureSpansWidth([word], size);
      if (used > 0 && used + w > max && !blank) {
        const line = lines[lines.length - 1]!;
        if (line.length > 0 && !line[line.length - 1]!.art && !line[line.length - 1]!.text.trim()) line.pop();
        lines.push([]);
        used = 0;
      }
      if (blank && used === 0) continue;
      lines[lines.length - 1]!.push(word);
      used += w;
    }
  }
  return lines.map((line) => line.reduce<LabelSpan[]>((out, s) => {
    const last = out[out.length - 1];
    const { text: _, ...style } = s;
    const { text: __, ...before } = last ?? { text: '' };
    // Neighbours in the same style become one text again.
    if (last && !last.art && !last.imgUrl && !s.art && !s.imgUrl && JSON.stringify(style) === JSON.stringify(before)) last.text += s.text;
    else out.push(s);
    return out;
  }, []));
}

export function creoleBlock(text: string, look: BlockLook): CreoleBlock {
  const { size, align = 'left', ruleColor = '#181818' } = look;
  const dress = (spans: LabelSpan[], bold = false): LabelSpan[] => spans.map((s) => ({
    ...s,
    bold: s.bold || bold || look.bold === true,
    italic: s.italic || look.italic === true,
    color: s.color ?? look.color,
    ...(s.family ?? look.family ? { family: s.family ?? look.family! } : {}),
  }));
  const lineHeight = (spans: LabelSpan[], fs: number): number => Math.max(
    ...[fs, ...spans.map((s) => s.size ?? 0)].map((v) => v * LINE),
    ...spans.map((s) => s.art?.(s.size ?? fs)?.h ?? 0),
    spans.some((s) => s.imgUrl) ? IMAGE_H : 0);
  const textRow = (spans: LabelSpan[], fs = size): Row => {
    const h = lineHeight(spans, fs);
    return { w: measureSpansWidth(spans, fs), h, draw: (x, y) => drawLabelSpans(spans, x, y + h / 2, 'start', 'middle', fs) };
  };
  const lines = (spans: LabelSpan[], fs = size): Row[] =>
    (look.maxWidth ? wrap(spans, fs, look.maxWidth) : [spans]).map((l) => textRow(l, fs));

  const rows: Row[] = [];
  const source = splitLinks(text).replace(/\\t/g, '    ').split('\n');
  let numbers: number[] = [];
  let code = false;
  for (let i = 0; i < source.length; i++) {
    const line = source[i]!;
    if (look.linesOnly) {
      rows.push(...lines(dress(parseLabelMarkup(line))));
      continue;
    }
    if (/^\s*<\/?code>\s*$/i.test(line)) {
      code = !/\//.test(line);
      continue;
    }
    if (code) {
      rows.push(textRow(line ? dress([{
        text: line.replace(/ /g, '\u00a0'), bold: false, italic: false, underline: false, strike: false, waved: false, mono: true, color: undefined,
      }]) : []));
      continue;
    }

    const rule = RULES.flatMap(([re, kind]) => {
      const m = re.exec(line);
      return m ? [{ kind, title: m[1] }] : [];
    })[0];
    if (rule) {
      const title = rule.title ? textRow(dress(parseLabelMarkup(rule.title))) : undefined;
      const h = title?.h ?? RULE_H;
      rows.push({
        w: title ? title.w + 20 : 0, h, fixed: true,
        draw: (_, y, left, right) => {
          if (!title) return ruleShapes(rule.kind, left, right, y + h / 2, ruleColor);
          const at = (left + right - title.w) / 2;
          return [
            ...ruleShapes(rule.kind, left, at, y + h / 2, ruleColor),
            ...title.draw(at, y, left, right),
            ...ruleShapes(rule.kind, at + title.w, right, y + h / 2, ruleColor),
          ];
        },
      });
      continue;
    }

    if (TABLE.test(line)) {
      let [fill, border]: Array<string | undefined> = [undefined, undefined];
      const cells: Array<Array<{ block: Row; head: boolean; fill?: string }>> = [];
      for (; i < source.length && TABLE.test(source[i]!); i++) {
        const [, own, edge, row] = TABLE.exec(source[i]!)!;
        if (own) fill = paint(own);
        if (edge) border = paint(edge);
        cells.push(row!.split('|').map((raw) => {
          const m = /^(=?)\s*(?:<(#\w+)>)?\s*(.*?)\s*$/.exec(raw)!;
          return { block: textRow(dress(parseLabelMarkup(m[3]!), m[1] === '=')), head: m[1] === '=', ...(m[2] ? { fill: paint(m[2]) } : fill ? { fill } : {}) };
        }));
      }
      i--;
      rows.push(tableRow(cells, border ?? look.color ?? ruleColor));
      continue;
    }

    const item = /^\s*(\*+|#+)\s+(\S.*)$/.exec(line);
    if (item) {
      const level = item[1]!.length;
      const numbered = item[1]![0] === '#';
      numbers = numbered ? [...numbers.slice(0, level), ...Array<number>(Math.max(0, level - numbers.length)).fill(0)] : [];
      if (numbered) numbers[level - 1]!++;
      const label = numbered ? `${numbers[level - 1]}.` : '';
      const indent = (level - 1) * 12 + (numbered ? measureSpansWidth(dress(parseLabelMarkup(`${label} `)), size) : 12);
      const body = textRow(dress(parseLabelMarkup(item[2]!)));
      rows.push({
        w: indent + body.w, h: body.h, fixed: true,
        draw: (x, y, left, right) => [
          ...(numbered
            ? drawLabelSpans(dress(parseLabelMarkup(label)), x + (level - 1) * 12, y + body.h / 2, 'start', 'middle', size)
            : [{
              type: 'circle', cx: x + indent - 6.5, cy: y + body.h / 2, r: level > 1 ? 1.7 : 2.5,
              style: { fill: look.color ?? '#000', stroke: 'none' },
            } satisfies Shape]),
          ...body.draw(x + indent, y, left, right),
        ],
      });
      continue;
    }
    numbers = [];

    const heading = /^\s*(={2,4}|=(?=\s))\s*([^=\s].*)$/.exec(line);
    if (heading) rows.push(...lines(dress(parseLabelMarkup(heading[2]!), true), size + HEADING[heading[1]!.length]!));
    else rows.push(...lines(dress(parseLabelMarkup(line))));
  }

  const w = Math.max(0, ...rows.map((r) => r.w));
  return {
    w, h: rows.reduce((sum, r) => sum + r.h, 0),
    draw(x, y, left = x, right = x + w) {
      return rows.flatMap((r) => {
        const free = r.fixed ? 0 : w - r.w;
        const shapes = r.draw(x + (align === 'center' ? free / 2 : align === 'right' ? free : 0), y, left, right);
        y += r.h;
        return shapes;
      });
    },
  };
}

function tableRow(cells: Array<Array<{ block: Row; head: boolean; fill?: string }>>, stroke: string): Row {
  const widths = Array.from({ length: Math.max(...cells.map((r) => r.length)) },
    (_, c) => Math.max(0, ...cells.map((r) => r[c]?.block.w ?? 0)) + 6);
  const heights = cells.map((r) => Math.max(...r.map((c) => c.block.h)));
  const w = widths.reduce((a, b) => a + b, 0);
  const h = heights.reduce((a, b) => a + b, 0);
  return {
    w, h: h + 4, fixed: true,
    draw(x, y, left, right) {
      const out: Shape[] = [];
      y += 2;
      let cy = y;
      cells.forEach((row, r) => {
        let cx = x;
        widths.forEach((cw, c) => {
          const cell = row[c];
          out.push({ type: 'rect', x: cx, y: cy, w: cw, h: heights[r]!, style: { fill: cell?.fill ?? 'none', stroke, strokeWidth: 1 } });
          if (cell) out.push(...cell.block.draw(cx + (cell.head ? (cw - cell.block.w) / 2 : 3), cy, left, right));
          cx += cw;
        });
        cy += heights[r]!;
      });
      return out;
    },
  };
}
