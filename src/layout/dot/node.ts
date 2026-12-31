/** Nodes: a label inside of a shape. */
import type { DotAst, DotNode } from '../../ast/dot.js';
import type { Shape, Style } from '../../scene/types.js';
import { fillOf, flag, fontOf, num, penOf, str, styles, type Rect } from './look.js';
import { expand, htmlLabel, recordLabel, textLabel, type Label } from './label.js';

export type Point = [number, number];

export interface NodeBox {
  w: number;
  h: number;
  hidden: boolean;
  draw(x: number, y: number): Shape[];
  /** What edges end on. */
  outline(x: number, y: number): Point[];
  ports(x: number, y: number): Map<string, Rect>;
}

/** Corners in a box from (0,0) to (1,1). */
const POLYGONS: Record<string, Point[]> = {
  triangle: [[0.5, 0], [1, 0.75], [0, 0.75]],
  diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  trapezium: [[0.2, 0], [0.8, 0], [1, 1], [0, 1]],
  parallelogram: [[0.2, 0], [1, 0], [0.8, 1], [0, 1]],
  house: [[0.5, 0], [1, 0.3], [1, 1], [0, 1], [0, 0.3]],
  pentagon: [[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]],
  hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  septagon: [[0.5, 0], [0.9, 0.2], [1, 0.64], [0.72, 1], [0.28, 1], [0, 0.64], [0.1, 0.2]],
  octagon: [[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]],
  star: [[0.5, 0], [0.62, 0.38], [1, 0.38], [0.69, 0.62], [0.81, 1], [0.5, 0.76], [0.19, 1], [0.31, 0.62], [0, 0.38], [0.38, 0.38]],
  rpromoter: [[0, 0.2], [0.7, 0.2], [0.7, 0], [1, 0.5], [0.7, 1], [0.7, 0.8], [0, 0.8]],
};
const flip = (points: Point[]): Point[] => points.map(([x, y]) => [x, 1 - y]);
for (const name of ['triangle', 'trapezium', 'house']) POLYGONS[`inv${name}`] = flip(POLYGONS[name]!);
POLYGONS['rarrow'] = POLYGONS['rpromoter']!;
POLYGONS['larrow'] = POLYGONS['rpromoter']!.map(([x, y]) => [1 - x, y]);
/** How much wider and higher than its label a shape has to be. */
const ROOM: Record<string, Point> = {
  triangle: [2, 2], invtriangle: [2, 2], diamond: [2, 2], trapezium: [1.55, 1.2], invtrapezium: [1.55, 1.2], parallelogram: [1.6, 1.2],
  house: [1.2, 1.5], invhouse: [1.2, 1.5], pentagon: [1.4, 1.5], hexagon: [1.45, 1.2], septagon: [1.3, 1.4], octagon: [1.25, 1.25], star: [2.6, 2.6],
  rpromoter: [1.5, 1.7], rarrow: [1.5, 1.7], larrow: [1.5, 1.7],
};
const SAME: Record<string, string> = {
  rect: 'box', rectangle: 'box', oval: 'ellipse', none: 'plaintext', polygon: 'box', mdiamond: 'diamond', msquare: 'square', mcircle: 'circle',
  doubleoctagon: 'octagon', tripleoctagon: 'octagon',
};
const RINGS: Record<string, number> = { doublecircle: 1, doubleoctagon: 1, tripleoctagon: 2 };
const SIDES: Record<number, string> = { 3: 'triangle', 5: 'pentagon', 6: 'hexagon', 7: 'septagon', 8: 'octagon' };
const FOLD = 6;

const round = (v: number): number => Math.round(v * 1000) / 1000;

export function buildNode(node: DotNode, ast: DotAst, lr: boolean): NodeBox {
  const { attrs } = node;
  const given = (str(attrs, 'shape') ?? 'ellipse').toLowerCase();
  const sides = num(attrs, 'sides', 4);
  const shape = given === 'polygon' ? SIDES[sides] ?? (sides > 8 ? 'ellipse' : 'box') : SAME[given] ?? given;
  const look = styles(attrs);
  const font = fontOf(attrs);
  const pen: Style = penOf(attrs);
  const filled = look.has('filled') || look.has('radial') || look.has('wedged');
  const paint = !filled ? (shape === 'point' ? str(attrs, 'color') ?? 'black' : undefined)
    : str(attrs, 'fillcolor') ?? str(attrs, 'color') ?? (shape === 'point' ? 'black' : 'lightgrey');
  const style: Style = { ...pen, fill: paint ? fillOf(paint) : 'none' };

  const raw = attrs['label'] ?? '\\N';
  const isRecord = shape === 'record' || shape === 'mrecord';
  const text = typeof raw === 'string' ? expand(raw, { N: node.id, G: ast.name }) : '';
  const label: Label = typeof raw !== 'string' ? htmlLabel(raw, font)
    : isRecord ? recordLabel(text, font, lr, pen) : textLabel(text, font);

  const margin = (str(attrs, 'margin') ?? '').split(',').map(Number).filter((v) => v >= 0).map((v) => v * 72);
  const plain = shape === 'plain';
  const [mx, my] = plain ? [0, 0] : margin.length > 0 ? [margin[0]!, margin[1] ?? margin[0]!] : [8, 4];
  const own = (isRecord && typeof raw === 'string') || plain;
  let w = label.w + (own ? 0 : mx * 2);
  let h = label.h + (own ? 0 : my * 2);
  const [minW, minH] = plain || flag(attrs, 'fixedsize') && !attrs['width'] ? [0, 0] : [num(attrs, 'width', 0.75) * 72, num(attrs, 'height', 0.5) * 72];
  const round1 = ['ellipse', 'circle', 'doublecircle', 'egg'].includes(shape);
  if (round1) {
    // The label is inside of the ellipse; one with room to spare needs less width.
    const high = h * Math.SQRT2;
    w *= high <= minH && h < minH ? Math.sqrt(1 / (1 - (h / minH) ** 2)) : Math.SQRT2;
    h = high;
  } else if (ROOM[shape]) {
    w *= ROOM[shape]![0];
    h *= ROOM[shape]![1];
  }
  if (shape === 'point') [w, h] = [num(attrs, 'width', 0.05) * 72, num(attrs, 'width', 0.05) * 72];
  else if (flag(attrs, 'fixedsize')) [w, h] = [minW, minH];
  else {
    const extra = { folder: 4, tab: 4, cylinder: 8, box3d: 4, component: 8 }[shape] ?? 0;
    [w, h] = [Math.max(w + (shape === 'component' ? 8 : 0), minW), Math.max(h + extra, minH)];
  }
  if (['circle', 'doublecircle', 'square'].includes(shape) || flag(attrs, 'regular')) w = h = Math.max(w, h);
  const rings = RINGS[given] ?? num(attrs, 'peripheries', 1) - 1;
  const inset = Math.max(0, rings) * 4;
  const [W, H] = [w + inset * 2, h + inset * 2];

  const corners = POLYGONS[shape];
  const polygon = (x: number, y: number, by = 0): Point[] =>
    (corners ?? [[0, 0], [1, 0], [1, 1], [0, 1]]).map(([a, b]) => [round(x - by + a * (w + by * 2)), round(y - by + b * (h + by * 2))]);

  const outline = (x: number, y: number): Point[] => {
    if (round1 || shape === 'point') {
      return Array.from({ length: 48 }, (_, i): Point => {
        const a = (i / 48) * Math.PI * 2;
        return [x + W / 2 + Math.cos(a) * W / 2, y + H / 2 + Math.sin(a) * H / 2];
      });
    }
    return corners ? polygon(x + inset, y + inset, inset) : [[x, y], [x + W, y], [x + W, y + H], [x, y + H]];
  };

  const border = (x: number, y: number, by: number, s: Style): Shape[] => {
    const r: Rect = { x: x - by, y: y - by, w: w + by * 2, h: h + by * 2 };
    const [right, bottom] = [r.x + r.w, r.y + r.h];
    if (round1 || shape === 'point') return [{ type: 'ellipse', cx: x + w / 2, cy: y + h / 2, rx: r.w / 2, ry: r.h / 2, style: s }];
    if (corners) return [{ type: 'polygon', points: polygon(x, y, by), style: s }];
    const line = (points: Point[]): Shape => ({ type: 'polyline', points, style: { ...pen, fill: 'none' } });
    switch (shape) {
      case 'plaintext':
      case 'plain':
        return paint ? [{ type: 'rect', ...r, style: { fill: s.fill!, stroke: 'none' } }] : [];
      case 'underline':
        return [...(paint ? [{ type: 'rect', ...r, style: { fill: s.fill!, stroke: 'none' } } as const] : []), line([[r.x, bottom], [right, bottom]])];
      case 'note':
        return [
          { type: 'polygon', points: [[r.x, r.y], [right - FOLD, r.y], [right, r.y + FOLD], [right, bottom], [r.x, bottom]], style: s },
          line([[right - FOLD, r.y], [right - FOLD, r.y + FOLD], [right, r.y + FOLD]]),
        ];
      case 'tab':
      case 'folder': {
        const [from, to] = shape === 'tab' ? [r.x, r.x + r.w / 3] : [right - r.w / 3 - 3, right - 3];
        const top = r.y + 4;
        return [{ type: 'polygon', points: [[r.x, top], ...(shape === 'tab' ? [] : [[from, top] as Point]), [from, r.y], [to, r.y], [to, top], [right, top], [right, bottom], [r.x, bottom]], style: s }];
      }
      case 'box3d':
        return [
          { type: 'polygon', points: [[r.x + 4, r.y], [right, r.y], [right, bottom - 4], [right - 4, bottom], [r.x, bottom], [r.x, r.y + 4]], style: s },
          line([[r.x, r.y + 4], [right - 4, r.y + 4], [right - 4, bottom]]), line([[right - 4, r.y + 4], [right, r.y]]),
        ];
      case 'component':
        return [
          { type: 'rect', ...r, style: s },
          ...[0.25, 0.65].map((t): Shape => ({ type: 'rect', x: r.x - 4, y: r.y + r.h * t - 2, w: 8, h: 4, style: s })),
        ];
      case 'cylinder': {
        const d = Math.min(8, r.h / 5);
        const [t, b, k] = [r.y + d / 2, bottom - d / 2, d * 2 / 3];
        const at = (px: number, py: number): string => `${round(px)},${round(py)}`;
        /** Half of an ellipse, seen from the end at `x1`. */
        const half = (x1: number, x2: number, y0: number, by: number): string => `C${at(x1, y0 + by)} ${at(x2, y0 + by)} ${at(x2, y0)}`;
        return [
          { type: 'path', d: `M${at(r.x, t)} ${half(r.x, right, t, -k)} L${at(right, b)} ${half(right, r.x, b, k)} Z`, style: s },
          { type: 'path', d: `M${at(r.x, t)} ${half(r.x, right, t, k)}`, style: { ...pen, fill: 'none' } },
        ];
      }
      default: {
        const rx = look.has('rounded') || shape === 'mrecord' ? Math.min(12, r.w / 3, r.h / 3) : 0;
        return [{ type: 'rect', ...r, ...(rx ? { rx, ry: rx } : {}), style: s }];
      }
    }
  };

  const inside = (x: number, y: number): Rect => {
    const r = own ? { x: x + inset, y: y + inset, w, h }
      : { x: x + W / 2 - label.w / 2, y: y + H / 2 - label.h / 2, w: label.w, h: label.h };
    if (own || !['triangle', 'invtriangle', 'house', 'invhouse', 'cylinder', 'folder', 'tab'].includes(shape)) return r;
    const drop = { triangle: 0.02, invtriangle: -0.02, house: 0.12, invhouse: -0.12 }[shape] ?? 0;
    return { ...r, y: r.y + (drop ? h * drop : 2) };
  };
  return {
    w: W, h: H, hidden: look.has('invis'),
    outline,
    ports: (x, y) => label.ports?.(inside(x, y)) ?? new Map(),
    draw: (x, y) => {
      if (look.has('invis')) return [];
      const shapes: Shape[] = [];
      for (let i = Math.max(0, rings); i > 0; i--) shapes.push(...border(x + inset, y + inset, i * 4, { ...pen, fill: 'none' }));
      shapes.push(...border(x + inset, y + inset, 0, style));
      if (/^m(?:diamond|square|circle)$/.test(given)) {
        const [l, t, r, b] = [x + inset, y + inset, x + inset + w, y + inset + h];
        const cut = given === 'mdiamond' ? [[0.8, 0.3], [0.8, 0.7]] : given === 'mcircle' ? [[0.15, 0.15], [0.15, 0.85]] : [];
        for (const [half, at] of cut) shapes.push({ type: 'line', x1: l + w * (1 - half!), y1: t + h * at!, x2: r - w * (1 - half!), y2: t + h * at!, style: pen });
        if (given === 'msquare') for (const [cx, cy, sx, sy] of [[l, t, 1, 1], [r, t, -1, 1], [l, b, 1, -1], [r, b, -1, -1]] as const) shapes.push({ type: 'line', x1: cx + 12 * sx, y1: cy, x2: cx, y2: cy + 12 * sy, style: pen });
      }
      if (shape !== 'point') shapes.push(...label.draw(inside(x, y)));
      return shapes;
    },
  };
}

