/** The table of a `json` element; objects and lists in it are tables in their cell. */
import type { MapEntry } from '../../ast/container.js';
import type { DataNode } from '../../ast/data.js';
import type { Shape, Style } from '../../scene/types.js';
import { creoleBlock } from '../common/block.js';
import { cellText } from '../data/table.js';

interface Grid {
  w: number;
  h: number;
  /** `right` is where its lines end. */
  draw(x: number, y: number, right: number, line: Style): Shape[];
}

const EMPTY: Grid = { w: 0, h: 0, draw: () => [] };

function textCell(text: string): Grid {
  const block = creoleBlock(cellText(text), { size: 14, linesOnly: true });
  return { w: block.w + 10, h: block.h + 4, draw: (x, y) => block.draw(x + 5, y + 2) };
}

function dataCell(node: DataNode): Grid {
  if (node.kind === 'scalar') return textCell(node.text);
  return stack(node.kind === 'object'
    ? node.entries.map((e) => ({ key: textCell(e.key), value: dataCell(e.value) }))
    : node.items.map((v) => ({ value: dataCell(v) })));
}

function stack(rows: Array<{ key?: Grid; value: Grid }>): Grid {
  // Empty lists take no room.
  const shown = rows.map((r) => ({ ...r, h: Math.max(r.key?.h ?? 0, r.value.h) })).filter((r) => r.h > 0);
  if (shown.length === 0) return EMPTY;
  const keyW = Math.max(...shown.map((r) => r.key?.w ?? 0));
  const h = shown.reduce((s, r) => s + r.h, 0);
  return {
    w: keyW + Math.max(...shown.map((r) => r.value.w)), h,
    draw: (x, y, right, line) => {
      const shapes: Shape[] = keyW > 0 ? [{ type: 'line', x1: x + keyW, y1: y, x2: x + keyW, y2: y + h, style: line }] : [];
      let cy = y;
      shown.forEach((r, i) => {
        if (i > 0) shapes.push({ type: 'line', x1: x, y1: cy, x2: right, y2: cy, style: line });
        shapes.push(...(r.key?.draw(x, cy, right, line) ?? []), ...r.value.draw(x + keyW, cy, right, line));
        cy += r.h;
      });
      return shapes;
    },
  };
}

export const jsonGrid = (entries: MapEntry[]): Grid => {
  const keyed = entries.some((e) => e.key !== '');
  return stack(entries.map((e) => ({
    ...(keyed ? { key: textCell(e.key) } : {}), value: e.nested ? dataCell(e.nested) : textCell(e.value),
  })));
};
