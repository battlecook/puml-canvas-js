import type { ContainerNode } from '../../ast/container.js';
import type { Shape, Style } from '../../scene/types.js';
import { ARCHIMATE_LAYER_COLORS } from '../../parser/container/shared.js';
import type { SkinProps } from '../../parser/common/skin.js';
import { cssColor } from '../../parser/common/source.js';
import type { ClusterFrame } from '../common/clusters.js';
import { jsonGrid } from './json-table.js';
import { linked } from '../common/links.js';
import { amount, attributeLook, fontStack, lookOf, setting, sizeOf } from '../common/looks.js';
import { roundedPolygon } from '../common/shapes.js';
import { recolorText, richText, type RichText } from '../common/text.js';
import type { BoxSize, Position } from '../common/types.js';

const NAME_FONT = 14;
const STEREO_FONT = 12;
const PAD_X = 12;
const PAD_Y = 10;
const FILL = '#F1F1F1';
const STROKE = '#181818';
/** Kinds drawn as a symbol with the name underneath. */
const SYMBOLS = new Set(['interface', 'actor', 'boundary', 'control', 'entity']);
const PORTS = new Set(['port', 'portin', 'portout']);
export const PORT_SIZE = 12;

export const isPort = (n: ContainerNode): boolean => PORTS.has(n.nodeKind);

function colorOf(token: string): string {
  const layer = ARCHIMATE_LAYER_COLORS[token.replace(/^#/, '').toLowerCase()];
  if (layer) return layer;
  // Keep the author's spelling of named colours; normalise hex and gradients.
  return /^#?[a-z]+$/i.test(token) && !/^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(token) ? token.replace(/^#/, '') : cssColor(token);
}

function styleOf(node: ContainerNode, fallback: string, width: number): Style {
  const fill = node.fill ?? node.color;
  const style: Style = {
    fill: fill ? colorOf(fill) : fallback,
    stroke: node.lineColor ?? STROKE,
    strokeWidth: node.lineWidth ?? width,
  };
  if (node.lineStyle === 'bold') style.strokeWidth = 2;
  if (node.lineStyle === 'dashed') style.strokeDasharray = '7,7';
  if (node.lineStyle === 'dotted') style.strokeDasharray = '1,3';
  return style;
}

/** Slanted chord near the right end of a business use case. */
function businessChord(x: number, y: number, w: number, h: number): { x1: number; y1: number; x2: number; y2: number } {
  const at = (a: number): [number, number] => [x + w / 2 + Math.cos(a) * w / 2, y + h / 2 + Math.sin(a) * h / 2];
  const [[x1, y1], [x2, y2]] = [at(1.0), at(-0.35)];
  return { x1, y1, x2, y2 };
}

/** What the source does not say about an element is taken from the settings. */
function skinned(node: ContainerNode): ContainerNode & { look: SkinProps } {
  const look = lookOf(node.nodeKind, node.stereotype?.split(',') ?? []);
  const rows = node.nodeKind === 'object' || node.nodeKind === 'map' ? attributeLook(look) : look;
  const text = node.textColor && node.textColor !== look.text ? node.textColor : rows.text;
  return {
    ...node, look: rows,
    ...(node.fill ?? node.color ?? look.fill ? { fill: (node.fill ?? node.color ?? look.fill)! } : {}),
    ...(node.lineColor ?? look.stroke ? { lineColor: (node.lineColor ?? look.stroke)! } : {}),
    ...(node.lineStyle ?? look.lineStyle ? { lineStyle: (node.lineStyle ?? look.lineStyle)! } : {}),
    ...(node.lineWidth ?? look.lineWidth ? { lineWidth: (node.lineWidth ?? look.lineWidth)! } : {}),
    ...(node.fontStyle ?? rows.fontStyle ? { fontStyle: (node.fontStyle ?? rows.fontStyle)! } : {}),
    ...(node.fontFamily ?? rows.fontFamily ? { fontFamily: (node.fontFamily ?? fontStack(rows.fontFamily!)) } : {}),
    ...(node.round === undefined && look.round !== undefined ? { round: look.round / 2 } : {}),
    ...(node.stereoColor ?? look.stereoColor ? { stereoColor: (node.stereoColor ?? look.stereoColor)! } : {}),
    ...(text ? { textColor: text } : {}),
  };
}

const isBold = (node: ContainerNode): boolean => /bold/.test(node.fontStyle ?? '');

/** Recolour text the author did not colour explicitly. */
function tint(shapes: Shape[], node: ContainerNode): Shape[] {
  if (node.fontFamily) {
    shapes = shapes.map((s) => (s.type === 'text' && (!s.font?.family || s.font.family === 'sans-serif')
      ? { ...s, font: { ...s.font, family: node.fontFamily! } } : s));
  }
  if (!node.textColor) return shapes;
  return shapes.map((s) => {
    // Icons and sprites are as black as the text by default.
    if (s.type === 'path' && s.style?.fill === '#000') return { ...s, style: { ...s.style, fill: node.textColor! } };
    if (s.type === 'text' && s.font && (!s.font.color || /^#0{3,6}$/.test(s.font.color))) {
      return { ...s, font: { ...s.font, color: node.textColor! } };
    }
    return s;
  });
}

/** The lines of a table have the colour of its text. */
const ink = (shapes: Shape[], node: ContainerNode): Shape[] => (!node.textColor ? shapes : shapes.map((s) =>
  (s.type === 'rect' && s.style?.stroke === '#000' ? { ...s, style: { ...s.style, stroke: node.textColor! } } : s)));

const isPlain = (node: ContainerNode): boolean => /plain|normal/.test(node.fontStyle ?? '');
const italic = (shapes: Shape[]): Shape[] => shapes.map((s) =>
  (s.type === 'text' && s.font ? { ...s, font: { ...s.font, style: 'italic' as const } } : s));

function stereoText(node: ContainerNode & { look: SkinProps }, showStereotypes: boolean): RichText {
  const names = node.stereotype?.split(', ') ?? [];
  const text = richText(showStereotypes ? names.map((s) => `«${s}»`).join('\n') : '', node.stereoSize ?? node.look.stereoSize ?? amount('defaultFontSize') ?? STEREO_FONT);
  // One that is transparent still takes its room.
  if (node.stereoColor === 'none') return { ...text, w: 0, draw: () => [], drawCentered: () => [] };
  const own = { ...(node.stereoColor ? { text: node.stereoColor } : {}), ...(node.look.stereoFamily ? { fontFamily: node.look.stereoFamily } : {}) };
  return {
    ...text, draw: (...at) => recolorText(text.draw(...at), own), drawCentered: (...at) => recolorText(text.drawCentered(...at), own),
  };
}

// --- outlines ----------------------------------------------------------------

interface Inset {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** Room an outline needs around its text. */
function inset(kind: ContainerNode['nodeKind']): Inset {
  const i = { l: PAD_X, t: PAD_Y, r: PAD_X, b: PAD_Y };
  switch (kind) {
    case 'component': return { ...i, t: 18, r: 24, l: 16 };
    case 'artifact': return { ...i, t: 16, r: 24 };
    case 'node': return { ...i, t: 18, r: 20 };
    case 'folder': case 'package': return { ...i, t: 24 };
    case 'frame': return { ...i, t: 18 };
    case 'database': return { ...i, t: 26 };
    case 'cloud': return { l: 20, t: 18, r: 20, b: 18 };
    case 'queue': return { ...i, r: 22 };
    case 'hexagon': return { ...i, l: 22, r: 22 };
    case 'stack': return { ...i, l: 24, r: 24 };
    case 'collections': return { ...i, r: 16, t: 14 };
    case 'action': return { ...i, r: 24 };
    case 'process': return { ...i, l: 24, r: 24 };
    case 'person': return { ...i, t: 42 };
    case 'usecase': return { l: 18, t: 10, r: 18, b: 10 };
    case 'label': return { l: 4, t: 4, r: 4, b: 4 };
    default: return i;
  }
}

function outline(kind: ContainerNode['nodeKind'], x: number, y: number, w: number, h: number, style: Style, round: number): Shape[] {
  const line: Style = { ...style, fill: 'none' };
  const r = x + w;
  const b = y + h;
  const rect = (rx = round): Shape => ({ type: 'rect', x, y, w, h, ...(rx ? { rx, ry: rx } : {}), style });
  switch (kind) {
    case 'component': return [rect(), ...componentIcon(r - 20, y + 5, style)];
    case 'artifact': {
      const ix = r - 17;
      const iy = y + 5;
      return [rect(), {
        type: 'polygon', points: [[ix, iy], [ix + 6, iy], [ix + 12, iy + 6], [ix + 12, iy + 14], [ix, iy + 14]], style,
      }, { type: 'polyline', points: [[ix + 6, iy], [ix + 6, iy + 6], [ix + 12, iy + 6]], style: line }];
    }
    case 'file': return [
      { type: 'polygon', points: [[x, y], [r - 10, y], [r, y + 10], [r, b], [x, b]], style },
      { type: 'polyline', points: [[r - 10, y], [r - 10, y + 10], [r, y + 10]], style: line },
    ];
    case 'node': {
      const d = 10;
      return [
        { type: 'polygon', points: [[x, y + d], [x + d, y], [r, y], [r, b - d], [r - d, b], [x, b]], style },
        { type: 'polyline', points: [[x, y + d], [r - d, y + d], [r - d, b]], style: line },
        { type: 'line', x1: r - d, y1: y + d, x2: r, y2: y, style: line },
      ];
    }
    case 'database': {
      const e = 10;
      const m = x + w / 2;
      return [
        {
          type: 'path',
          d: `M ${x} ${y + e} C ${x} ${y} ${m} ${y} ${m} ${y} C ${m} ${y} ${r} ${y} ${r} ${y + e} L ${r} ${b - e} ` +
            `C ${r} ${b} ${m} ${b} ${m} ${b} C ${m} ${b} ${x} ${b} ${x} ${b - e} L ${x} ${y + e}`,
          style,
        },
        {
          type: 'path',
          d: `M ${x} ${y + e} C ${x} ${y + e * 2} ${m} ${y + e * 2} ${m} ${y + e * 2} C ${m} ${y + e * 2} ${r} ${y + e * 2} ${r} ${y + e}`,
          style: line,
        },
      ];
    }
    case 'queue': {
      const e = 6;
      const m = y + h / 2;
      return [
        {
          type: 'path',
          d: `M ${x + e} ${y} L ${r - e} ${y} C ${r} ${y} ${r} ${m} ${r} ${m} C ${r} ${m} ${r} ${b} ${r - e} ${b} ` +
            `L ${x + e} ${b} C ${x} ${b} ${x} ${m} ${x} ${m} C ${x} ${m} ${x} ${y} ${x + e} ${y}`,
          style,
        },
        {
          type: 'path',
          d: `M ${r - e} ${y} C ${r - e * 2} ${y} ${r - e * 2} ${m} ${r - e * 2} ${m} C ${r - e * 2} ${m} ${r - e * 2} ${b} ${r - e} ${b}`,
          style: line,
        },
      ];
    }
    case 'cloud': return [{ type: 'path', d: cloudPath(x, y, w, h), style }];
    case 'hexagon': return [{
      type: 'polygon', points: [[x, y + h / 2], [x + 12, y], [r - 12, y], [r, y + h / 2], [r - 12, b], [x + 12, b]], style,
    }];
    case 'stack': {
      const e = 12;
      return [
        { type: 'rect', x: x + e, y, w: w - e * 2, h, style: { ...style, stroke: 'none' } },
        { type: 'polyline', points: [[x, y], [x + e, y], [x + e, b], [r - e, b], [r - e, y], [r, y]], style: line },
      ];
    }
    case 'collections': return [
      { type: 'rect', x: x + 4, y, w: w - 4, h: h - 4, style },
      { type: 'rect', x, y: y + 4, w: w - 4, h: h - 4, style },
    ];
    case 'action': return [{ type: 'polygon', points: [[x, y], [r - 12, y], [r, y + h / 2], [r - 12, b], [x, b]], style }];
    case 'process': return [{
      type: 'polygon', points: [[x, y], [r - 12, y], [r, y + h / 2], [r - 12, b], [x, b], [x + 12, y + h / 2]], style,
    }];
    case 'person': return [
      { type: 'rect', x, y: y + 26, w, h: h - 26, rx: 12, ry: 12, style },
      { type: 'circle', cx: x + w / 2, cy: y + 16, r: 16, style },
    ];
    case 'usecase': return [{ type: 'ellipse', cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2, style }];
    case 'storage': return [rect(35)];
    case 'card': return [rect(round || 3)];
    case 'label': return [];
    case 'folder': case 'package': {
      const tab = Math.max(20, w * 0.4);
      return [
        folder([[x, y], [x + tab, y], [x + tab + 6, y + 14], [r, y + 14], [r, b], [x, b]], Math.min(round, tab / 4), style),
        { type: 'line', x1: x, y1: y + 14, x2: x + tab + 6, y2: y + 14, style: line },
      ];
    }
    case 'frame': {
      const tab = Math.max(20, w * 0.4);
      return [rect(), { type: 'polyline', points: [[x, y + 10], [x + tab - 6, y + 10], [x + tab, y + 4], [x + tab, y]], style: line }];
    }
    default: return [rect()];
  }
}

/** All corners but the one where the tab ends may be round. */
const folder = (points: Array<[number, number]>, round: number, style: Style): Shape =>
  roundedPolygon(points, points.filter((_, i) => i !== 2), round, style);

const octagon = (x: number, y: number, w: number, h: number, c: number, style: Style): Shape => ({
  type: 'polygon', style,
  points: [[x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c], [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c]],
});

function componentIcon(x: number, y: number, style: Style): Shape[] {
  return [
    { type: 'rect', x, y, w: 15, h: 10, style },
    { type: 'rect', x: x - 2, y: y + 2, w: 4, h: 2, style },
    { type: 'rect', x: x - 2, y: y + 6, w: 4, h: 2, style },
  ];
}

function cloudPath(x: number, y: number, w: number, h: number): string {
  const d = 8; // depth of the bumps, kept inside the box
  const pts: Array<[number, number]> = [];
  const steps = (len: number): number => Math.max(2, Math.round(len / 32));
  const nx = steps(w - 2 * d);
  const ny = steps(h - 2 * d);
  const [l, t, r, b] = [x + d, y + d, x + w - d, y + h - d];
  for (let i = 0; i < nx; i++) pts.push([l + ((r - l) * i) / nx, t]);
  for (let i = 0; i < ny; i++) pts.push([r, t + ((b - t) * i) / ny]);
  for (let i = 0; i < nx; i++) pts.push([r - ((r - l) * i) / nx, b]);
  for (let i = 0; i < ny; i++) pts.push([l, b - ((b - t) * i) / ny]);
  let out = `M ${pts[0]![0]} ${pts[0]![1]}`;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const len = Math.hypot(dx, dy) || 1;
    const [ox, oy] = [(dy / len) * d * 1.3, (-dx / len) * d * 1.3];
    out += ` C ${p[0] + ox} ${p[1] + oy} ${q[0] + ox} ${q[1] + oy} ${q[0]} ${q[1]}`;
  });
  return out;
}

/** `skinparam actorStyle awesome` (a bust) and `hollow` (an outlined figure). */
function actorFigure(kind: 'awesome' | 'hollow', cx: number, y: number, style: Style): Shape[] {
  if (kind === 'awesome') {
    const p = (dx: number, dy: number): string => `${cx + dx} ${y + dy}`;
    return [
      { type: 'circle', cx, cy: y + 17, r: 16, style },
      {
        type: 'path', style,
        d: `M ${p(0, 37)} C ${p(4, 37)} ${p(7, 37)} ${p(11, 33)} C ${p(19, 33)} ${p(27, 41)} ${p(27, 49)} L ${p(27, 53)} ` +
          `C ${p(27, 57)} ${p(23, 61)} ${p(19, 61)} L ${p(-19, 61)} C ${p(-23, 61)} ${p(-27, 57)} ${p(-27, 53)} ` +
          `L ${p(-27, 49)} C ${p(-27, 41)} ${p(-19, 33)} ${p(-11, 33)} C ${p(-7, 37)} ${p(-4, 37)} ${p(0, 37)}`,
      },
    ];
  }
  const half: Array<[number, number]> = [[12.5, 12], [12.5, 17], [3, 17], [3, 19.3], [12.5, 28.8], [8.3, 33]];
  return [
    { type: 'circle', cx, cy: y + 5.5, r: 4.5, style },
    {
      type: 'polygon', style,
      points: [...half, [0, 24.7] as [number, number], ...[...half].reverse().map(([x, dy]): [number, number] => [-x, dy])]
        .map(([x, dy]) => [cx + x, y + dy]),
    },
  ];
}

/** `skinparam actorStyle`, unless the actor says it itself. */
function withFigure<T extends Pick<ContainerNode, 'nodeKind' | 'actorStyle'>>(n: T): T {
  const usual = setting('actorStyle');
  return n.nodeKind === 'actor' && !n.actorStyle && (usual === 'awesome' || usual === 'hollow') ? { ...n, actorStyle: usual } : n;
}

export function symbol(
  drawn: Pick<ContainerNode, 'nodeKind' | 'actorStyle' | 'business'>, cx: number, y: number, style: Style,
): Shape[] {
  const node = withFigure(drawn);
  const line: Style = { ...style, fill: 'none' };
  const seg = (x1: number, y1: number, x2: number, y2: number): Shape => ({ type: 'line', x1, y1, x2, y2, style: line });
  switch (node.nodeKind) {
    case 'actor': {
      if (node.actorStyle) return actorFigure(node.actorStyle, cx, y, style);
      const shapes: Shape[] = [
        { type: 'circle', cx, cy: y + 9, r: 8, style },
        seg(cx, y + 17, cx, y + 42), seg(cx - 13, y + 25, cx + 13, y + 25),
        seg(cx, y + 42, cx - 13, y + 56), seg(cx, y + 42, cx + 13, y + 56),
      ];
      if (node.business) shapes.push(seg(cx - 2, y + 17, cx + 8, y + 7));
      return shapes;
    }
    case 'boundary': return [
      { type: 'circle', cx: cx + 8, cy: y + 13, r: 12, style },
      seg(cx - 20, y + 1, cx - 20, y + 25), seg(cx - 20, y + 13, cx - 4, y + 13),
    ];
    case 'control': return [
      { type: 'circle', cx, cy: y + 14, r: 12, style },
      { type: 'polygon', points: [[cx - 4, y + 2], [cx + 3, y - 2], [cx + 1, y + 2], [cx + 3, y + 6]], style: { ...style, fill: STROKE } },
    ];
    case 'entity': return [
      { type: 'circle', cx, cy: y + 13, r: 12, style }, seg(cx - 12, y + 26, cx + 12, y + 26),
    ];
    default: return [{ type: 'circle', cx, cy: y + 9, r: 8, style }];
  }
}
export function symbolHeight(drawn: Pick<ContainerNode, 'nodeKind' | 'actorStyle'>): number {
  const n = withFigure(drawn);
  if (n.nodeKind !== 'actor') return n.nodeKind === 'interface' ? 19 : 28;
  return n.actorStyle === 'awesome' ? 64 : n.actorStyle === 'hollow' ? 36 : 58;
}

// --- elements ----------------------------------------------------------------

/** The shape an element has: `componentStyle` and `packageStyle` change it. */
function shapeOf(node: ContainerNode, opts: ElementOptions): ContainerNode['nodeKind'] {
  if (node.nodeKind === 'component' && opts.componentStyle === 'rectangle') return 'rectangle';
  const usual = node.nodeKind === 'package' ? setting('packageStyle') : undefined;
  if (usual === 'rect') return 'rectangle';
  return usual && /^(?:rectangle|node|frame|cloud|folder|database|agent|card|storage)$/.test(usual)
    ? usual as ContainerNode['nodeKind'] : node.nodeKind;
}

export interface Element {
  size: BoxSize;
  draw(pos: Position): Shape[];
}

export interface ElementOptions {
  componentStyle?: string | undefined;
  hideStereotypes?: boolean | undefined;
  wrapWidth?: number | undefined;
}

export function buildElement(node: ContainerNode, opts: ElementOptions = {}): Element {
  const element = build(node, opts);
  return node.link ? { ...element, draw: (pos) => linked(element.draw(pos), node.link) } : element;
}

function build(source: ContainerNode, opts: ElementOptions): Element {
  const node = skinned(source);
  const font = sizeOf(node.look, NAME_FONT);
  if (node.nodeKind === 'object' || node.nodeKind === 'map' || node.nodeKind === 'json') return buildTable(node, opts);
  const stereo = stereoText(node, !opts.hideStereotypes);

  if (isPort(node)) {
    const name = richText(node.name, font - 1);
    const w = Math.max(PORT_SIZE, name.w);
    return {
      size: { w, h: PORT_SIZE },
      draw: ({ x, y }) => tint([
        { type: 'rect', x: x + (w - PORT_SIZE) / 2, y, w: PORT_SIZE, h: PORT_SIZE, style: styleOf(node, FILL, 1.5) },
        // Beside the port, clear of the edge that ends on it.
        ...name.draw(x + w / 2 + 8, node.nodeKind === 'portout' ? y + PORT_SIZE + 8 : y - 7, 'start'),
      ], node),
    };
  }

  const body = node.labelBlocks ? buildBlocks(node) : richText(node.name, font, isBold(node), opts.wrapWidth);
  if (SYMBOLS.has(node.nodeKind)) {
    const top = symbolHeight(node);
    const w = Math.max(node.nodeKind === 'interface' ? 18 : 40, body.w, stereo.w);
    return {
      size: { w, h: stereo.h + top + body.h },
      draw: ({ x, y }) => tint([
        ...italic(stereo.drawCentered(x + w / 2, y + stereo.h / 2)),
        ...symbol(node, x + w / 2, y + stereo.h, styleOf(node, FILL, 0.5)),
        ...body.drawCentered(x + w / 2, y + stereo.h + top + body.h / 2),
      ], node),
    };
  }

  const kind = shapeOf(node, opts);
  const pad = inset(kind);
  let w = Math.max(body.w, stereo.w) + pad.l + pad.r;
  let h = body.h + stereo.h + pad.t + pad.b;
  if (kind === 'usecase') {
    // An ellipse around a rectangle needs √2 of its size.
    w = Math.max(body.w, stereo.w) * 1.3 + 12;
    h = (body.h + stereo.h) * 1.3 + 9;
  }
  if (kind !== 'label' && kind !== 'usecase') w = Math.max(w, 48);
  return {
    size: { w, h },
    draw: ({ x, y }) => {
      const cx = kind === 'usecase' ? x + w / 2 : x + pad.l + (w - pad.l - pad.r) / 2;
      const top = kind === 'usecase' ? y + (h - body.h - stereo.h) / 2 : y + pad.t;
      const cut = Math.min(node.diagonal ?? 0, w / 2, h / 2);
      const shapes = cut > 0 && kind === 'rectangle' ? [octagon(x, y, w, h, cut, styleOf(node, FILL, 0.5))]
        : outline(kind, x, y, w, h, styleOf(node, FILL, 0.5), node.round ?? (kind === 'component' || kind === 'rectangle' ? 2.5 : 0));
      if (kind === 'usecase' && node.business) {
        shapes.push({ type: 'line', ...businessChord(x, y, w, h), style: styleOf(node, FILL, 0.5) });
      }
      return tint([
        ...shapes,
        ...(isPlain(node) ? (all: Shape[]): Shape[] => all : italic)(stereo.drawCentered(cx, top + stereo.h / 2)),
        ...(node.labelBlocks
          ? (body as BlockText).drawIn(x, w, pad, top + stereo.h)
          : ink(body.drawCentered(cx, top + stereo.h + body.h / 2), node)),
      ], node);
    },
  };
}

interface BlockText extends RichText {
  drawIn(x: number, w: number, pad: Inset, y: number): Shape[];
}

/** Bracket labels: text rows interleaved with separator lines. */
function buildBlocks(node: ContainerNode & { look: SkinProps }): BlockText {
  const size = sizeOf(node.look, NAME_FONT);
  const RULE = 8;
  const rows = node.labelBlocks!.map((b) => ({
    kind: b.kind,
    text: 'text' in b && b.text !== undefined ? richText(b.text, size) : null,
  }));
  const h = rows.reduce((s, r) => s + (r.text ? r.text.h : RULE), 0);
  const w = Math.max(0, ...rows.map((r) => (r.text?.w ?? 0) + (r.kind === 'sep-titled' ? 24 : 0)));
  const drawIn = (x: number, width: number, pad: Inset, y: number): Shape[] => {
    const shapes: Shape[] = [];
    const color = node.lineColor ?? STROKE;
    let cy = y;
    for (const r of rows) {
      const rowH = r.text ? r.text.h : RULE;
      const m = cy + rowH / 2;
      // Rules inside an ellipse stop at its edge.
      const v = node.nodeKind === 'usecase' ? (m - y - h / 2) / (h * 0.65 + 4) : 0;
      const cut = (width / 2) * (1 - Math.sqrt(Math.max(0, 1 - v * v)));
      const [x1, x2] = node.nodeKind === 'usecase' ? [x + cut, x + width - cut] : [x + pad.l / 2, x + width - pad.r / 2];
      if (r.kind === 'text') {
        shapes.push(...(node.nodeKind === 'usecase' ? r.text!.drawCentered(x + width / 2, m) : r.text!.draw(x + pad.l, m, 'start')));
      }
      else {
        const style: Style = {
          stroke: color, strokeWidth: r.kind === 'sep-double' ? 2 : 1,
          ...(r.kind === 'sep-dotted' || r.kind === 'sep-titled' ? { strokeDasharray: '1,2' } : {}),
        };
        if (r.text) {
          const half = r.text.w / 2 + 4;
          const mid = (x1 + x2) / 2;
          shapes.push(
            { type: 'line', x1, y1: m, x2: mid - half, y2: m, style },
            { type: 'line', x1: mid + half, y1: m, x2, y2: m, style },
            ...r.text.drawCentered(mid, m));
        } else shapes.push({ type: 'line', x1, y1: m, x2, y2: m, style });
      }
      cy += rowH;
    }
    return shapes;
  };
  return { w, h, drawIn, draw: () => [], drawCentered: () => [] };
}

function buildTable(source: ContainerNode, opts: ElementOptions): Element {
  const node = skinned(source);
  const font = sizeOf(node.look, NAME_FONT);
  const stereo = stereoText(node, !opts.hideStereotypes);
  const name = richText(node.name, font);
  if (node.nodeKind === 'json') {
    const grid = jsonGrid(node.mapEntries ?? []);
    const head = stereo.h + name.h + 3;
    const w = Math.max(grid.w, name.w + 10, stereo.w + 10);
    const h = head + grid.h;
    return {
      size: { w, h },
      draw: ({ x, y }) => {
        const style = styleOf(node, FILL, 0.5);
        const line: Style = { ...style, fill: 'none', strokeWidth: 1 };
        const round = node.round ?? 2.5;
        return tint([
          { type: 'rect', x, y, w, h, rx: round, ry: round, style },
          ...italic(stereo.drawCentered(x + w / 2, y + 2 + stereo.h / 2)),
          ...name.drawCentered(x + w / 2, y + 1.5 + stereo.h + name.h / 2),
          { type: 'line', x1: x, y1: y + head, x2: x + w, y2: y + head, style: line },
          ...grid.draw(x, y + head, x + w, line),
        ], node);
      },
    };
  }
  const head = stereo.h + name.h + 10;
  const keyed = (node.mapEntries ?? []).map((e) => ({
    key: richText(e.key, font), value: richText(e.value, font),
  }));
  const plain = node.nodeKind === 'object' ? node.attributes.map((a) => richText(a, font)) : [];
  const keyW = Math.max(0, ...keyed.map((r) => r.key.w)) + 12;
  const valueW = Math.max(0, ...keyed.map((r) => r.value.w)) + 12;
  const rowH = (r: { key: RichText; value: RichText }): number => Math.max(r.key.h, r.value.h, font) + 6;
  const w = Math.max(name.w + 20, stereo.w + 20, keyed.length > 0 ? keyW + valueW : 0, ...plain.map((r) => r.w + 16), 60);
  const bodyH = keyed.reduce((s, r) => s + rowH(r), 0) + plain.reduce((s, r) => s + r.h + 2, 0) + (keyed.length > 0 ? 0 : 8);
  const h = head + bodyH;
  return {
    size: { w, h },
    draw: ({ x, y }) => {
      const style = styleOf(node, FILL, 0.5);
      const line: Style = { ...style, fill: 'none' };
      const shapes: Shape[] = [
        { type: 'rect', x, y, w, h, rx: node.round ?? 2.5, ry: node.round ?? 2.5, style },
        { type: 'line', x1: x, y1: y + head, x2: x + w, y2: y + head, style: line },
        ...italic(stereo.drawCentered(x + w / 2, y + 5 + stereo.h / 2)),
        ...name.drawCentered(x + w / 2, y + 5 + stereo.h + name.h / 2),
      ];
      let cy = y + head;
      // Spare width goes to the value column.
      const split = x + keyW;
      keyed.forEach((r, i) => {
        const rh = rowH(r);
        if (i > 0) shapes.push({ type: 'line', x1: x, y1: cy, x2: x + w, y2: cy, style: line });
        shapes.push({ type: 'line', x1: split, y1: cy, x2: split, y2: cy + rh, style: line });
        shapes.push(...r.key.draw(x + 6, cy + rh / 2, 'start'), ...r.value.draw(split + 6, cy + rh / 2, 'start'));
        cy += rh;
      });
      cy += 4;
      for (const r of plain) {
        shapes.push(...r.draw(x + 8, cy + r.h / 2, 'start'));
        cy += r.h + 2;
      }
      return tint(shapes, node);
    },
  };
}

/** Frame of an element that contains others. */
export function elementFrame(source: ContainerNode, opts: ElementOptions = {}): ClusterFrame {
  const node = skinned(source);
  const kind = shapeOf(node, opts);
  const plain = isPlain(node);
  const title = richText(node.name, sizeOf(node.look, NAME_FONT), !plain, opts.wrapWidth);
  const stereo = stereoText(node, !opts.hideStereotypes);
  const slant = plain ? (all: Shape[]): Shape[] => all : italic;
  const tabbed = kind === 'folder' || kind === 'package';
  const lead = kind === 'database' ? 22 : kind === 'node' ? 12 : kind === 'cloud' ? 10 : kind === 'person' ? 34 : 4;
  // Ports sit on the top border; keep the title clear of them.
  const ports = node.children.some((c) => c.nodeKind === 'port' || c.nodeKind === 'portin') ? 8 : 0;
  const header = lead + ports + title.h + stereo.h + 6;
  return {
    minWidth: Math.max(title.w, stereo.w) + 40,
    header,
    draw: ({ x, y }, { w, h }) => {
      // The outline of a folder is stronger than that of other groups.
      const strong = kind === 'package' || kind === 'folder';
      const style = styleOf(strong && !node.lineColor ? { ...node, lineColor: '#000' } : node, 'none', strong ? 1.5 : 1);
      const line: Style = { ...style, fill: 'none' };
      const tabH = title.h + 6;
      const shapes: Shape[] = [];
      if (tabbed) {
        const tab = Math.min(w - 8, title.w + 14);
        shapes.push(
          folder([[x, y], [x + tab, y], [x + tab + 7, y + tabH], [x + w, y + tabH], [x + w, y + h], [x, y + h]], node.round ?? 0, style),
          { type: 'line', x1: x, y1: y + tabH, x2: x + tab + 7, y2: y + tabH, style: line },
          ...title.draw(x + 6, y + tabH / 2, 'start'),
          ...slant(stereo.drawCentered(x + w / 2, y + tabH + 3 + stereo.h / 2)));
      } else if (kind === 'frame') {
        const tab = title.w + 14;
        shapes.push(...outline('rectangle', x, y, w, h, style, node.round ?? 0),
          { type: 'polyline', points: [[x, y + tabH], [x + tab - 8, y + tabH], [x + tab, y + tabH - 8], [x + tab, y]], style: line },
          ...title.draw(x + 6, y + tabH / 2, 'start'),
          ...slant(stereo.drawCentered(x + w / 2, y + tabH + 3 + stereo.h / 2)));
      } else {
        const cx = x + (kind === 'node' ? w - 10 : w) / 2;
        shapes.push(...outline(kind === 'usecase' ? 'rectangle' : kind, x, y, w, h, style, node.round ?? 0),
          ...slant(stereo.drawCentered(cx, y + lead + ports + stereo.h / 2)),
          ...ink(title.drawCentered(cx, y + lead + ports + stereo.h + title.h / 2), node));
      }
      return tint(shapes, node);
    },
  };
}
