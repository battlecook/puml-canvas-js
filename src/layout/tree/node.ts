/** The boxes of mind maps and work breakdown structures. */
import type { TreeNode } from '../../ast/tree.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { resolveStyle, type BlockStyle, type StyleRule } from '../../parser/common/style-block.js';
import { creoleBlock } from '../common/block.js';
import { setting } from '../common/looks.js';

const LINE = '#181818';

export interface NodeLook {
  kind: 'mindmap' | 'wbs';
  size: number;
  round: number;
  rules: StyleRule[];
}

/** Where a node stands in its tree. */
export interface Place {
  depth: number;
  inherited: string[];
}

export interface NodeBox {
  w: number;
  h: number;
  style: BlockStyle;
  /** Style of the lines to the children. */
  arrow: Style;
  below: Place;
  draw(x: number, y: number): Shape[];
}

export function nodeBox(node: TreeNode, look: NodeLook, place: Place): NodeBox {
  const diagram = `${look.kind}diagram`;
  const classes = node.classes ?? [];
  const inherited = [...place.inherited, ...classes];
  const style = resolveStyle(look.rules, {
    tags: [
      diagram, 'node', ...(place.depth === 0 ? ['rootnode'] : node.children.length === 0 ? ['leafnode'] : []),
      ...(node.boxless ? ['boxless'] : []),
    ],
    depth: place.depth, classes, inherited,
  });
  const line = resolveStyle(look.rules, { tags: [diagram, 'arrow'], depth: place.depth, classes, inherited });
  const maxWidth = style.maxWidth ?? Number(setting('wrapWidth') ?? 0);
  const block = creoleBlock(node.text, {
    size: style.fontSize ?? look.size,
    ...(style.text ? { color: style.text } : {}), ...(style.fontFamily ? { family: style.fontFamily } : {}),
    ...(style.bold ? { bold: true } : {}), ...(style.italic ? { italic: true } : {}),
    ...(style.align ? { align: style.align } : {}), ...(maxWidth > 0 ? { maxWidth } : {}),
  });
  const [padX, padY] = node.boxless ? [3, 1] : [style.padding ?? 10, style.padding ?? 10];
  const w = block.w + padX * 2;
  const h = block.h + padY * 2;
  const round = (style.round ?? look.round) / 2;
  return {
    w, h, style,
    below: { depth: place.depth + 1, inherited },
    arrow: {
      fill: 'none', stroke: line.stroke ?? LINE, strokeWidth: line.strokeWidth ?? (look.kind === 'wbs' ? 1.5 : 1),
      ...(line.dash ? { strokeDasharray: line.dash } : {}),
    },
    draw: (x, y) => [
      ...(node.boxless ? [] : [{
        type: 'rect', x, y, w, h, ...(round > 0 ? { rx: round, ry: round } : {}),
        style: {
          fill: node.color ?? style.fill ?? '#F1F1F1', stroke: style.stroke ?? LINE, strokeWidth: style.strokeWidth ?? 1.5,
          ...(style.dash ? { strokeDasharray: style.dash } : {}),
        },
      } satisfies Shape]),
      ...block.draw(x + padX, y + padY, x, x + w),
    ],
  };
}

/** Colour behind the diagram: `skinparam`, `document` or the diagram itself. */
export function pageColor(rules: StyleRule[], kind: string, given: string | undefined): string {
  return given ?? resolveStyle(rules, { tags: [`${kind}diagram`, 'document'] }).fill ?? '#fff';
}

export function emptyTree(kind: string): Scene {
  return {
    width: 220, height: 60, background: '#fff',
    children: [{
      type: 'text', x: 110, y: 30, text: `(empty ${kind})`, anchor: 'middle', baseline: 'middle',
      font: { family: 'sans-serif', size: 12, color: '#999' },
    }],
  };
}
