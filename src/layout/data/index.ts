/** JSON and YAML: a table per object or list, with arrows to the nested ones. */
import type { JsonAst } from '../../ast/json.js';
import type { YamlAst } from '../../ast/yaml.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { resolveStyle } from '../../parser/common/style-block.js';
import { alignLayers } from '../common/coordinates.js';
import { decoratePage } from '../common/page.js';
import { straighten } from '../common/straighten.js';
import { pageColor } from '../tree/node.js';
import { drawArrow, type Box } from './arrow.js';
import { buildTable, dotX, type Table } from './table.js';

const PAGE = 10;
/** Space between two columns, and between two tables of a column. */
const COLUMN_GAP = 37;
const ROW_GAP = 18;

interface Item {
  table: Table;
  index: number;
  column: number;
  parent?: { item: Item; dot: number; row: 'first' | 'last' | 'middle' };
}

export function layoutData(ast: JsonAst | YamlAst): Scene {
  const rules = ast.styles ?? [];
  const background = pageColor(rules, ast.kind, ast.background);
  if (!ast.root) return decoratePage(unreadable(ast, background), ast.page);

  const items: Item[] = [];
  const add = (table: Table, column: number, parent?: Item['parent']): void => {
    const item: Item = { table, index: items.length, column, ...(parent ? { parent } : {}) };
    items.push(item);
    for (const c of table.children) add(c.table, column + 1, { item, dot: c.dot, row: c.row });
  };
  add(buildTable(ast.root, {
    kind: ast.kind, rules,
    highlights: ast.highlights.map((path, i) => {
      const className = ast.highlightClassNames[i];
      return { path, ...(className ? { className } : {}) };
    }),
  }), 0);

  const columns: Item[][] = [];
  for (const item of items) (columns[item.column] ??= []).push(item);
  const center = place(items, columns);
  const top = Math.min(...items.map((i) => center[i.index]! - i.table.h / 2));
  const boxes: Box[] = [];
  const lanes: number[] = [];
  let x = PAGE;
  for (const column of columns) {
    const width = Math.max(...column.map((i) => i.table.w));
    lanes.push(x);
    for (const i of column) {
      const { w, h } = i.table;
      boxes[i.index] = { x: x + (width - w) / 2, y: PAGE + center[i.index]! - h / 2 - top, w, h };
    }
    x += width + COLUMN_GAP;
  }

  const arrow = resolveStyle(rules, { tags: [`${ast.kind}diagram`, 'arrow'] });
  const line: Style = {
    fill: 'none', stroke: arrow.stroke ?? '#000', strokeWidth: arrow.strokeWidth ?? 1, strokeDasharray: arrow.dash ?? '3,3',
  };
  const shapes: Shape[] = items.flatMap((i) => i.table.draw(boxes[i.index]!.x, boxes[i.index]!.y));
  for (const { index, column, parent } of items) {
    if (!parent) continue;
    const from = boxes[parent.item.index]!;
    shapes.push(...drawArrow({
      start: [from.x + dotX(parent.item.table), from.y + parent.dot], row: parent.row,
      target: boxes[index]!, others: columns[column]!.filter((o) => o.index !== index).map((o) => boxes[o.index]!),
      lane: lanes[column]!, style: line,
    }));
  }
  return decoratePage({
    width: Math.max(...boxes.map((b) => b.x + b.w)) + PAGE,
    height: Math.max(...boxes.map((b) => b.y + b.h)) + PAGE,
    background, children: shapes,
  }, ast.page);
}

/** Middle of every table: as many arrows as possible run straight. */
function place(items: Item[], columns: Item[][]): number[] {
  if (items.length === 1) return [0];
  const dots = new Map(items.flatMap((i) => (i.parent ? [[String(i.index), i.parent.dot - i.parent.item.table.h / 2] as const] : [])));
  const start = alignLayers({
    layers: columns.map((c) => c.map((i) => String(i.index))),
    segments: items.flatMap((i, n) => (i.parent ? [{ from: String(i.parent.item.index), to: String(i.index), parentEdgeIdx: n }] : [])),
    extent: (id) => items[Number(id)]!.table.h,
    gap: () => ROW_GAP,
    port: (id, s) => (s.from === id ? dots.get(s.to)! : 0),
    weight: () => 1,
  }).center;
  return straighten(
    items.map((i) => start.get(String(i.index))!),
    items.flatMap((i) => (i.parent ? [{ from: i.parent.item.index, to: i.index, shift: dots.get(String(i.index))! }] : [])),
    columns.flatMap((c) => c.slice(1).map((b, n) => ({
      a: c[n]!.index, b: b.index, apart: (c[n]!.table.h + b.table.h) / 2 + ROW_GAP,
    }))));
}

/** The message in place of a diagram, with what is wrong below it. */
function unreadable(ast: JsonAst | YamlAst, background: string): Scene {
  const lines = [`Your data does not sound like ${ast.kind.toUpperCase()} data`, ast.parseError];
  return {
    width: 360, height: 60, background,
    children: lines.map((text, i): Shape => ({
      type: 'text', x: 15, y: 20 + i * 18, text, anchor: 'start', baseline: 'middle',
      font: { family: 'monospace', size: i === 0 ? 14 : 11, color: i === 0 ? '#000' : '#A00' },
    })),
  };
}
