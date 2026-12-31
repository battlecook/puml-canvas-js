/** The tables that JSON and YAML diagrams consist of. */
import type { DataNode } from '../../ast/data.js';
import type { Shape, Style } from '../../scene/types.js';
import { resolveStyle, type BlockStyle, type StyleRule } from '../../parser/common/style-block.js';
import { creoleBlock, type CreoleBlock } from '../common/block.js';

const LINE = '#000';
const PAD_X = 5;
const PAD_Y = 2;
/** Width of a cell whose value is a table of its own, as a share of the font size. */
const LINKED = 0.954;
/** Distance of the start of an arrow from the right border. */
const DOT = 12.5;

export interface TableLook {
  kind: 'json' | 'yaml';
  rules: StyleRule[];
  highlights: Array<{ path: string[]; className?: string }>;
}

export interface Table {
  w: number;
  h: number;
  children: Array<{ table: Table; dot: number; row: 'first' | 'last' | 'middle' }>;
  draw(x: number, y: number): Shape[];
}

/** Whether a path names an entry. `*` and `**` stand for levels above the last. */
export function matchesPath(pattern: string[], path: string[]): boolean {
  if (pattern.length === 0) return path.length === 0;
  if (path.length === 0) return false;
  const [head, ...rest] = pattern;
  if (head === '**' && rest.length > 0) return matchesPath(rest, path) || matchesPath(pattern, path.slice(1));
  return (head === path[0] || (head === '*' && rest.length > 0)) && matchesPath(rest, path.slice(1));
}

/** Text of a value. Line breaks inside a value do not break the line, `\n` written out does. */
function valueText(node: DataNode, kind: TableLook['kind']): string {
  if (node.kind !== 'scalar') return ' ';
  if (kind === 'json' && node.type === 'boolean') return node.text === 'true' ? '☑ true' : '☐ false';
  if (kind === 'json' && node.type === 'null') return '␀';
  return cellText(node.text);
}

export const cellText = (text: string): string => text
  .replace(/\t/g, '\u00a0\u00a0\u00a0\u00a0').replace(/\r\n|[\r\n]/g, ' ')
  .replace(/[\u0000-\u001f\u007f]/g, '')
  .replace(/\\([\\n])/g, (_, c: string) => (c === 'n' ? '\n' : c)) || ' ';

const paint = (s: BlockStyle, stroke: string, width: number): Style => ({
  stroke: s.stroke ?? stroke, strokeWidth: s.strokeWidth ?? width, ...(s.dash ? { strokeDasharray: s.dash } : {}),
});

export function buildTable(node: DataNode, look: TableLook, path: string[] = []): Table {
  const tags = [`${look.kind}diagram`, 'node'];
  const own = resolveStyle(look.rules, { tags });
  const named = (names: string[], classes: string[] = []): BlockStyle => resolveStyle(
    look.rules.filter((r) => r.selectors.some((s) => names.includes(s) || classes.includes(s.replace(/^\./, '')))),
    { tags: [...tags, ...names], classes });
  const { bold: _bold, italic: _italic, ...plain } = own;
  const headStyle: BlockStyle = { ...plain, bold: true, ...named(['header']) };
  const separator = { ...paint({ ...(own.stroke ? { stroke: own.stroke } : {}), ...named(['separator']) }, LINE, 1), fill: 'none' };

  const block = (text: string, s: BlockStyle): CreoleBlock => creoleBlock(text, {
    size: s.fontSize ?? 14, color: s.text ?? '#000', linesOnly: true,
    ...(s.fontFamily ? { family: s.fontFamily } : {}), ...(s.bold ? { bold: true } : {}), ...(s.italic ? { italic: true } : {}),
    ...(s.align ? { align: s.align } : {}), ...(s.maxWidth ? { maxWidth: s.maxWidth } : {}),
  });

  const entries: Array<{ key?: string; value: DataNode }> = node.kind === 'object' ? node.entries
    : node.kind === 'array' ? node.items.map((value) => ({ value })) : [{ value: node }];
  const box: Style = { fill: own.fill ?? '#F1F1F1', ...paint(own, LINE, 1.5) };
  const round = (own.round ?? 10) / 2;
  const corners = round > 0 ? { rx: round, ry: round } : {};
  if (entries.length === 0) {
    const [w, h] = path.length === 0 ? [14.5, 20.3] : [30, 15];
    return { w, h, children: [], draw: (x, y) => [{ type: 'rect', x, y, w, h, ...corners, style: box }] };
  }

  const rows = entries.map((e, i) => {
    const at = node.kind === 'scalar' ? path : [...path, e.key ?? String(i)];
    const hit = node.kind === 'scalar' ? undefined : look.highlights.find((h) => matchesPath(h.path, at));
    const mark: BlockStyle | undefined = hit
      && { fill: '#CCFF02', ...named(['highlight'], hit.className ? [hit.className] : []) };
    const key = e.key === undefined ? undefined : block(cellText(e.key), { ...headStyle, ...mark });
    const text = block(valueText(e.value, look.kind), { ...own, ...mark });
    const value = e.value.kind === 'scalar' ? text : { ...text, w: (own.fontSize ?? 14) * LINKED };
    return { key, value, mark, at, node: e.value, h: Math.max(key?.h ?? 0, value.h) + PAD_Y * 2 };
  });
  const keyW = node.kind === 'object' ? Math.max(...rows.map((r) => r.key!.w)) + PAD_X * 2 : 0;
  const valueW = Math.max(...rows.map((r) => r.value.w)) + PAD_X * 2;
  const w = keyW + valueW;
  const h = rows.reduce((s, r) => s + r.h, 0);

  let top = 0;
  const children = rows.flatMap((r, i): Table['children'] => {
    const dot = top + PAD_Y + r.value.h / 2;
    top += r.h;
    if (r.node.kind === 'scalar') return [];
    return [{
      table: buildTable(r.node, look, r.at), dot, row: i === 0 ? 'first' : i === rows.length - 1 ? 'last' : 'middle',
    }];
  });

  const aligned = (b: CreoleBlock, s: BlockStyle, x: number, width: number): number =>
    x + PAD_X + (s.align === 'center' ? (width - PAD_X * 2 - b.w) / 2 : s.align === 'right' ? width - PAD_X * 2 - b.w : 0);
  return {
    w, h, children,
    draw: (x, y) => {
      const shapes: Shape[] = [{ type: 'rect', x, y, w, h, ...corners, style: { ...box, stroke: box.fill! } }];
      let cy = y;
      rows.forEach((r, i) => {
        if (r.mark) {
          shapes.push({
            type: 'rect', x: x + 1.5, y: cy, w: w - 2, h: r.h, rx: 2, ry: 2,
            style: { fill: r.mark.fill!, stroke: r.mark.fill!, strokeWidth: 1 },
          });
        }
        if (i > 0) shapes.push({ type: 'line', x1: x, y1: cy, x2: x + w, y2: cy, style: separator });
        if (r.key) {
          shapes.push(...r.key.draw(aligned(r.key, headStyle, x, keyW), cy + PAD_Y),
            { type: 'line', x1: x + keyW, y1: cy, x2: x + keyW, y2: cy + r.h, style: separator });
        }
        if (r.node.kind === 'scalar') shapes.push(...r.value.draw(aligned(r.value, own, x + keyW, valueW), cy + PAD_Y));
        cy += r.h;
      });
      shapes.push({ type: 'rect', x, y, w, h, ...corners, style: { ...box, fill: 'none' } });
      return shapes;
    },
  };
}

/** Where the arrow to a child starts, from the left border. */
export const dotX = (table: Table): number => table.w - DOT;
