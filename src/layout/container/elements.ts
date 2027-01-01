import type { ContainerNode } from '../../ast/container.js';
import type { Shape, Style } from '../../scene/types.js';
import { LAYER_COLORS } from '../../parser/common/source.js';
import type { SkinProps } from '../../parser/common/skin.js';
import { cssColor } from '../../parser/common/source.js';
import { spriteArt } from '../common/art.js';
import type { ClusterFrame } from '../common/clusters.js';
import { jsonGrid } from './json-table.js';
import { linked } from '../common/links.js';
import { inkOn } from '../../theme/index.js';
import { amount, attributeLook, fontStack, isHeavy, lookOf, setting, sizeOf } from '../common/looks.js';
import { roundedPolygon, type Rect } from '../common/shapes.js';
import { recolorText, richText, type RichText } from '../common/text.js';
import type { BoxSize, Position } from '../common/types.js';

const NAME_FONT = 14;
const STEREO_FONT = 14;
const PAD_X = 10;
const PAD_Y = 10;
const FILL = '#F1F1F1';
const STROKE = '#181818';
/** Kinds drawn as a symbol with the name underneath. */
const SYMBOLS = new Set(['interface', 'actor', 'boundary', 'control', 'entity']);
const PORTS = new Set(['port', 'portin', 'portout']);
export const PORT_SIZE = 12;
/** Diameter of an interface. */
const SPOT = 16;
/** Diameter of the head above a body of this size. */
const HEAD = 0.42;

export const isPort = (n: ContainerNode): boolean => PORTS.has(n.nodeKind);

function colorOf(token: string): string {
  const layer = LAYER_COLORS[token.replace(/^#/, '').toLowerCase()];
  if (layer) return layer;
  // Keep the author's spelling of named colours; normalise hex and gradients.
  return /^#?[a-z]+$/i.test(token) && !/^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(token) ? token.replace(/^#/, '') : cssColor(token);
}

function styleOf(node: ContainerNode & { look?: SkinProps }, fallback: string, width: number): Style {
  const fill = node.fill ?? node.color;
  const style: Style = {
    fill: fill ? colorOf(fill) : fallback,
    stroke: node.lineColor ?? STROKE,
    strokeWidth: node.lineWidth ?? width,
  };
  if (node.look?.shadow) style.shadow = true;
  if (node.lineStyle === 'bold') style.strokeWidth = 2;
  if (node.lineStyle === 'dashed') style.strokeDasharray = node.look?.lineStyle === 'dashed' && node.look.dash?.includes(',') ? node.look.dash : '7,7';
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
  const look = lookOf(node.nodeKind, node.stereotype?.split(',') ?? [], node.children.length > 0);
  const rows = node.nodeKind === 'object' || node.nodeKind === 'map' ? attributeLook(look) : look;
  const said = node.textColor && node.textColor !== look.text ? node.textColor : rows.text;
  const text = said && /^automatic$/i.test(said) ? inkOn(node.fill ?? node.color ?? look.fill ?? FILL) : said;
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

const isBold = (node: ContainerNode): boolean => isHeavy(node.fontStyle);

/** Recolour text the author did not colour explicitly. */
function tint(shapes: Shape[], node: ContainerNode): Shape[] {
  if (node.fontFamily) {
    shapes = shapes.map((s) => (s.type === 'text' && (!s.font?.family || s.font.family === 'sans-serif')
      ? { ...s, font: { ...s.font, family: node.fontFamily! } } : s));
  }
  if (/italic/.test(node.fontStyle ?? '')) shapes = italic(shapes);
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

/** Stereotypes are slanted unless a font style says something else. */
const slant = (shapes: Shape[], node: ContainerNode): Shape[] => (node.fontStyle && !/italic/.test(node.fontStyle) ? shapes : italic(shapes));
const italic = (shapes: Shape[]): Shape[] => shapes.map((s) =>
  (s.type === 'text' && s.font ? { ...s, font: { ...s.font, style: 'italic' as const } } : s));

function stereoText(node: ContainerNode & { look: SkinProps }, showStereotypes: boolean): RichText {
  const names = node.stereotype?.split(', ') ?? [];
  const picture = node.icon ?? names.find((s) => s.startsWith('$'))?.slice(1);
  const art = picture === undefined ? null : spriteArt(picture);
  if (art) {
    const draw = (cx: number, cy: number): Shape[] => art.draw(cx - art.w / 2, cy - art.h / 2, '#000');
    return { w: art.w, h: art.h, draw, drawCentered: draw };
  }
  const text = richText(showStereotypes ? names.map((s) => `«${s.replace(/^\$/, '')}»`).join('\n') : '', node.stereoSize ?? node.look.stereoSize ?? node.look.fontSize ?? amount('defaultFontSize') ?? (node.nodeKind === 'object' || node.nodeKind === 'map' ? 12 : STEREO_FONT), isBold(node));
  // One that is transparent still takes its room.
  if (node.stereoColor === 'none') return { ...text, w: 0, draw: () => [], drawCentered: () => [] };
  const own = { ...(node.stereoColor ? { text: node.stereoColor } : {}), ...(node.look.stereoFamily ? { fontFamily: node.look.stereoFamily } : {}) };
  return {
    ...text, draw: (...at) => recolorText(text.draw(...at), own), drawCentered: (...at) => recolorText(text.drawCentered(...at), own),
  };
}

/** `==Name` is a heading. */
const heading = (name: string, size: number): string => name.replace(/^={1,4}\s*$/gm, ' ').replace(/^(={1,4})(?!=)\s*(\S.*)$/gm,
  (_, mark: string, text: string) => `<size:${size + [4, 2, 1, 0][mark.length - 1]!}><b>${text}</b></size>`);

/** Middle of a text that is `w` wide in an element with a `MinimumWidth`. */
function textX(node: { look: SkinProps }, w: number, left: number, right: number): number {
  if (!node.look.minWidth || node.look.align === 'center') return (left + right) / 2;
  return node.look.align === 'right' ? right - w / 2 : left + w / 2;
}

/** Middle of a stereotype between `left` and `right`. */
function stereoX(node: { look: SkinProps }, stereo: RichText, left: number, right: number): number {
  const side = node.look.stereoAlign ?? setting('stereotypeAlignment');
  return side === 'right' ? right - stereo.w / 2 : side === 'left' ? left + stereo.w / 2 : (left + right) / 2;
}

// --- outlines ----------------------------------------------------------------

interface Inset {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** Of the corners of most shapes. */
const ROUND = 2.5;

/** Room an outline needs around its text. */
function inset(kind: ContainerNode['nodeKind']): Inset {
  const i = { l: PAD_X, t: PAD_Y, r: PAD_X, b: PAD_Y };
  switch (kind) {
    case 'component': return setting('componentStyle') === 'uml1' ? i : { l: 15, t: 20, r: 25, b: 10 };
    case 'node': case 'frame': return { l: 15, t: 20, r: 25, b: 10 };
    case 'artifact': return { ...i, t: 13, r: 20 };
    case 'folder': case 'package': return { ...i, t: 28, r: 20 };
    case 'database': return { ...i, t: 24, b: 5 };
    case 'cloud': return { l: 15, t: 15, r: 15, b: 15 };
    case 'queue': return { l: 5, t: 5, r: 15, b: 5 };
    case 'card': return { ...i, t: 3, b: 3 };
    case 'hexagon': return { ...i, t: 5, b: 5 };
    case 'stack': return { ...i, l: 25, r: 25 };
    case 'collections': return { l: 8, t: 8, r: 12, b: 12 };
    case 'action': return { ...i, r: 20 };
    case 'process': return { ...i, l: 20, r: 20 };
    default: return i;
  }
}

function outline(kind: ContainerNode['nodeKind'], x: number, y: number, w: number, h: number, style: Style, round: number): Shape[] {
  const line: Style = { ...style, fill: 'none' };
  const r = x + w;
  const b = y + h;
  const rect = (rx = round): Shape => ({ type: 'rect', x, y, w, h, ...(rx ? { rx, ry: rx } : {}), style });
  switch (kind) {
    case 'component': return setting('componentStyle') === 'uml1'
      ? [rect(), { type: 'rect', x: x - 5, y: y + 5, w: 10, h: 5, style }, { type: 'rect', x: x - 5, y: b - 10, w: 10, h: 5, style }]
      : [rect(), ...componentIcon(r - 20, y + 5, style)];
    case 'artifact': {
      const ix = r - 17;
      const iy = y + 5;
      return [rect(), {
        type: 'polygon', points: [[ix, iy], [ix + 6, iy], [ix + 12, iy + 6], [ix + 12, iy + 14], [ix, iy + 14]], style,
      }, { type: 'polyline', points: [[ix + 6, iy], [ix + 6, iy + 6], [ix + 12, iy + 6]], style: line }];
    }
    case 'file': return [
      roundedPolygon([[x, y], [r - 10, y], [r, y + 10], [r, b], [x, b]], [[x, y], [r, b], [x, b]], round, style),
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
      const e = 5;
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
      type: 'polygon', points: [[x, y + h / 2], [x + w / 4, y], [r - w / 4, y], [r, y + h / 2], [r - w / 4, b], [x + w / 4, b]], style,
    }];
    case 'stack': {
      const e = 15;
      return [
        { type: 'rect', x: x + e, y, w: w - e * 2, h, style: { ...style, stroke: 'none' } },
        { type: 'polyline', points: [[x, y], [x + e, y], [x + e, b], [r - e, b], [r - e, y], [r, y]], style: line },
      ];
    }
    case 'collections': return [
      { type: 'rect', x: x + 4, y: y + 4, w: w - 4, h: h - 4, style },
      { type: 'rect', x, y, w: w - 4, h: h - 4, style },
    ];
    case 'action': return [{ type: 'polygon', points: [[x, y], [r - 10, y], [r, y + h / 2], [r - 10, b], [x, b]], style }];
    case 'process': return [{
      type: 'polygon', points: [[x, y], [r - 10, y], [r, y + h / 2], [r - 10, b], [x, b], [x + 10, y + h / 2]], style,
    }];
    case 'person': {
      const head = personHead(w, h);
      return [
        { type: 'rect', x, y: y + head, w, h: h - head, rx: 12, ry: 12, style },
        { type: 'circle', cx: x + w / 2, cy: y + head / 2, r: head / 2, style },
      ];
    }
    case 'usecase': return [{ type: 'ellipse', cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2, style }];
    case 'storage': return [rect(35)];
    case 'label': return [];
    case 'folder': case 'package': {
      const [tab, th] = [46, 21];
      return [
        folder([[x, y], [x + tab, y], [x + tab + 7, y + th], [r, y + th], [r, b], [x, b]], Math.min(round, tab / 4), style),
        { type: 'line', x1: x, y1: y + th, x2: x + tab + 7, y2: y + th, style: line },
      ];
    }
    case 'frame': {
      const tab = w / 3;
      const cut = Math.min(10, tab / 2);
      return [rect(), { type: 'polyline', points: [[x, y + 12], [x + tab - cut, y + 12], [x + tab, y + 12 - cut], [x + tab, y]], style: line }];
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
  /** Ends of the bumps of one side, from corner to corner; the middle of a side stands out a little. */
  const side = (len: number): Array<[number, number]> => {
    const span = len - 20;
    const n = Math.max(1, Math.round(span / 12));
    return Array.from({ length: n + 1 }, (_, i) => {
      const uneven = i > 0 && i < n ? ((i * 7) % 5 - 2) * 0.5 : 0;
      return [10 + (span * i) / n + uneven, 7.5 - 3 * Math.sin((Math.PI * i) / n) + uneven * 0.6];
    });
  };
  const [across, down] = [side(w), side(h)];
  const pts: Array<[number, number]> = [
    ...across.map(([a, d]): [number, number] => [x + a, y + d]),
    ...down.slice(1, -1).map(([a, d]): [number, number] => [x + w - d, y + a]),
    ...across.map(([a, d]): [number, number] => [x + w - a, y + h - d]),
    ...down.slice(1, -1).map(([a, d]): [number, number] => [x + d, y + h - a]),
  ];
  let out = `M ${pts[0]![0]} ${pts[0]![1]}`;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const len = Math.hypot(dx, dy) || 1;
    const [ox, oy] = [(dy / len) * 6.5 + dx * 0.15, (-dx / len) * 6.5 + dy * 0.15];
    out += ` C ${p[0] + ox} ${p[1] + oy} ${q[0] + ox - dx * 0.3} ${q[1] + oy - dy * 0.3} ${q[0]} ${q[1]}`;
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
      { type: 'circle', cx: cx + 8.5, cy: y + 16, r: 12, style },
      seg(cx - 20.5, y + 4, cx - 20.5, y + 28), seg(cx - 20.5, y + 16, cx - 3.5, y + 16),
    ];
    case 'control': return [
      { type: 'circle', cx, cy: y + 16, r: 12, style },
      { type: 'polygon', points: [[cx - 4, y + 4], [cx + 2, y - 1], [cx, y + 4], [cx + 2, y + 9]], style: { ...style, fill: STROKE } },
    ];
    case 'entity': return [
      { type: 'circle', cx, cy: y + 16, r: 12, style }, seg(cx - 12, y + 30, cx + 12, y + 30),
    ];
    default: return [{ type: 'circle', cx, cy: y + 8, r: 8, style }];
  }
}
export function symbolHeight(drawn: Pick<ContainerNode, 'nodeKind' | 'actorStyle'>): number {
  const n = withFigure(drawn);
  if (n.nodeKind !== 'actor') return n.nodeKind === 'interface' ? SPOT + 9 : 32;
  return n.actorStyle === 'awesome' ? 64 : n.actorStyle === 'hollow' ? 36 : 59.5;
}

/** Height of a port with the room above and below it. */
export const PORT_ROOM = 36;

/** The head of a person `w` × `h` large as a whole: in proportion to the body. */
function personHead(w: number, h: number): number {
  // head = HEAD · √(w · (h - head))
  const k = HEAD * HEAD * w;
  return (-k + Math.sqrt(k * k + 4 * k * h)) / 2;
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
  /** Part of the box that edges end on, when it is not all of it. */
  core?: Rect;
  /** Where a row of a map is. */
  rowOf?(key: string): Rect | undefined;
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
    const name = richText(node.name, font, isBold(node));
    // The same room to every side as around an interface.
    const lead = name.h + 4.7;
    const w = Math.max(PORT_SIZE + lead * 2, name.w);
    return {
      size: { w, h: PORT_ROOM, framed: 4, ink: Math.max(PORT_SIZE, name.w) },
      core: { x: (w - PORT_SIZE) / 2, y: (PORT_ROOM - PORT_SIZE) / 2, w: PORT_SIZE, h: PORT_SIZE },
      draw: ({ x, y }) => tint([
        { type: 'rect', x: x + (w - PORT_SIZE) / 2, y: y + (PORT_ROOM - PORT_SIZE) / 2, w: PORT_SIZE, h: PORT_SIZE, style: styleOf(node, FILL, 1.5) },
        ...name.draw(x + w / 2, node.nodeKind === 'portout' ? y + (PORT_ROOM + PORT_SIZE) / 2 + name.h / 2 : y - name.h / 2, 'middle'),
      ], node),
    };
  }

  const body = node.labelBlocks ? buildBlocks(node) : richText(heading(node.name, font), font, isBold(node), opts.wrapWidth ?? node.look.maxWidth);
  if (SYMBOLS.has(node.nodeKind)) {
    const top = symbolHeight(node);
    const spot = node.nodeKind === 'interface';
    const low = node.look.minWidth ?? 0;
    const ink = Math.max(node.look.align === 'center' ? 0 : low, spot ? SPOT : node.nodeKind === 'actor' ? 26 : 41, body.w, stereo.w);
    const w = spot ? Math.max(SPOT + 40, Math.max(ink, low) + 15) : Math.max(ink, low);
    // The middle of an interface is that of the circle, where edges end.
    const under = body.h + 4.7;
    const lead = spot ? Math.max(stereo.h, under) : stereo.h;
    return {
      size: spot ? { w, ink, h: lead * 2 + SPOT, tight: { w: SPOT, h: SPOT } } : { w, h: stereo.h + top + body.h },
      ...(spot ? { core: { x: w / 2 - SPOT / 2, y: lead, w: SPOT, h: SPOT } } : {}),
      draw: ({ x, y }) => tint([
        ...slant(stereo.drawCentered(x + w / 2, y + lead - stereo.h / 2), node),
        ...symbol(node, x + w / 2, y + lead, styleOf(node, FILL, 0.5)),
        ...body.draw(textX(node, body.w, x + (w - ink) / 2, x + (w + ink) / 2), y + lead + top + body.h / 2, 'middle'),
      ], node),
    };
  }

  const kind = shapeOf(node, opts);
  if (kind === 'package' && !node.labelBlocks && stereo.h === 0) return emptyPackage(node, font);
  const pad = inset(kind);
  const room = Math.max(body.w, stereo.w > 0 ? stereo.w + 2 : 0, node.look.minWidth ?? 0);
  let w = room + pad.l + pad.r;
  let h = body.h + stereo.h + pad.t + pad.b;
  const around = kind === 'usecase' ? ellipseAround(stereo, body) : undefined;
  if (around) [w, h] = [around.w, around.h];
  if (kind === 'hexagon') w = room * 2;
  if (kind === 'folder' || kind === 'package') w = Math.max(w, 70);
  if (kind === 'person') h += HEAD * Math.sqrt(w * h);
  return {
    size: { w, h },
    draw: ({ x, y }) => {
      const cx = kind === 'usecase' || kind === 'hexagon' ? x + w / 2 : x + pad.l + (w - pad.l - pad.r) / 2;
      const tx = around ? cx : textX(node, body.w, cx - room / 2, cx + room / 2);
      const top = around ? y + around.top : y + pad.t + (kind === 'person' ? personHead(w, h) : 0);
      const cut = Math.min(node.diagonal ?? 0, w / 2, h / 2);
      const shapes = cut > 0 && kind === 'rectangle' ? [octagon(x, y, w, h, cut, styleOf(node, FILL, 0.5))]
        : outline(kind, x, y, w, h, styleOf(node, FILL, 0.5), node.round ?? ROUND);
      if (kind === 'usecase' && node.business) {
        shapes.push({ type: 'line', ...businessChord(x, y, w, h), style: styleOf(node, FILL, 0.5) });
      }
      return tint([
        ...shapes,
        ...slant(stereo.drawCentered(around ? cx : stereoX(node, stereo, cx - room / 2, cx + room / 2), top + stereo.h / 2), node),
        ...(node.labelBlocks
          ? (body as BlockText).drawIn(x, w, pad, top + stereo.h)
          : ink(kind === 'usecase' || setting('defaultTextAlignment') === 'center' ? body.drawCentered(tx, top + stereo.h + body.h / 2) : body.draw(tx, top + stereo.h + body.h / 2, 'middle'), node)),
      ], node);
    },
  };
}

/** A package without anything in it has its name on the tab. */
function emptyPackage(node: ContainerNode, font: number): Element {
  const name = richText(node.name, font, isHeavy(node.fontStyle, true));
  const [tab, tabH] = [name.w + 18, name.h + 6];
  return {
    size: { w: tab + 24, h: tabH + 17 },
    draw: ({ x, y }) => {
      const style = styleOf(node, FILL, 0.5);
      const [r, b] = [x + tab + 24, y + tabH + 17];
      return tint([
        folder([[x, y], [x + tab, y], [x + tab + 7, y + tabH], [r, y + tabH], [r, b], [x, b]], node.round ?? ROUND, style),
        { type: 'line', x1: x, y1: y + tabH, x2: x + tab + 7, y2: y + tabH, style: { ...style, fill: 'none' } },
        ...ink(name.draw(x + 10, y + 3 + name.h / 2, 'start'), node),
      ], node);
    },
  };
}

/**
 * Ellipse around the lines of a use case: the smallest circle around them once
 * they are stretched upwards, as an ellipse is as flat as its text.
 */
function ellipseAround(...blocks: RichText[]): { w: number; h: number; top: number } {
  const [tw, th] = [Math.max(...blocks.map((b) => b.w)), blocks.reduce((s, b) => s + b.h, 0)];
  const flat = Math.min(0.8, Math.max(0.2, th / Math.max(tw, 1)));
  const corners: Array<[half: number, y: number]> = [];
  let y = 0;
  for (const b of blocks) {
    const lines = b.lines ?? [{ w: b.w, h: b.h }];
    for (const l of lines) {
      corners.push([l.w / 2, y / flat], [l.w / 2, (y + l.h) / flat]);
      y += l.h;
    }
  }
  const radius = (c: number): number => Math.max(...corners.map(([half, at]) => Math.hypot(half, at - c)));
  let [lo, hi] = [0, th / flat];
  for (let i = 0; i < 60; i++) {
    const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
    if (radius(a) < radius(b)) hi = b;
    else lo = a;
  }
  const [c, r] = [(lo + hi) / 2, radius((lo + hi) / 2)];
  const h = r * 2 * flat + 6;
  return { w: r * 2 + 6, h, top: h / 2 - c * flat };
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
        shapes.push(...(node.nodeKind === 'usecase' ? r.text!.drawCentered(x + width / 2, m)
          : setting('defaultTextAlignment') === 'center' ? r.text!.drawCentered(x + pad.l + (width - pad.l - pad.r) / 2, m) : r.text!.draw(x + pad.l, m, 'start')));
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
  const name = richText(node.name, font, isBold(node));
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
          ...slant(stereo.drawCentered(x + w / 2, y + 2 + stereo.h / 2), node),
          ...name.drawCentered(x + w / 2, y + 1.5 + stereo.h + name.h / 2),
          { type: 'line', x1: x, y1: y + head, x2: x + w, y2: y + head, style: line },
          ...grid.draw(x, y + head, x + w, line),
        ], node);
      },
    };
  }
  const head = stereo.h + name.h + 4;
  const keyed = (node.mapEntries ?? []).map((e) => ({
    key: richText(e.key, font, isBold(node)), value: richText(e.value, font, isBold(node)),
  }));
  const plain = node.nodeKind === 'object' ? node.attributes.map((a) => richText(a, font, isBold(node))) : [];
  const keyW = Math.max(0, ...keyed.map((r) => r.key.w)) + 10;
  const paired = (node.mapEntries ?? []).some((e) => e.value !== '');
  const empty = (node.mapEntries ?? []).some((e) => !e.line);
  const valueW = paired || empty ? Math.max(4.5, ...keyed.map((r) => r.value.w)) + 10 : 7;
  const rowH = (r: { key: RichText; value: RichText }): number => Math.max(r.key.h, r.value.h, font) + 4;
  const w = Math.max(name.w + (node.nodeKind === 'object' ? 14 : 10), stereo.w + 10, keyed.length > 0 ? keyW + valueW : 0, ...plain.map((r) => r.w + 12));
  const bodyH = keyed.reduce((s, r) => s + rowH(r), 0) + plain.reduce((s, r) => s + r.h, 0) + (keyed.length > 0 ? 0 : plain.length > 0 ? 8 : 16);
  const h = head + bodyH;
  return {
    size: { w, h },
    rowOf: (key) => {
      const i = (node.mapEntries ?? []).findIndex((e) => e.key === key);
      return i < 0 ? undefined : { x: 0, y: head + keyed.slice(0, i).reduce((s, r) => s + rowH(r), 0), w, h: rowH(keyed[i]!) };
    },
    draw: ({ x, y }) => {
      const style = styleOf(node, FILL, 0.5);
      const line: Style = { ...style, fill: 'none', ...(keyed.length > 0 ? { strokeWidth: 1 } : {}) };
      const shapes: Shape[] = [
        { type: 'rect', x, y, w, h, rx: node.round ?? 2.5, ry: node.round ?? 2.5, style },
        { type: 'line', x1: x, y1: y + head, x2: x + w, y2: y + head, style: line },
        ...slant(stereo.drawCentered(x + w / 2, y + 2 + stereo.h / 2), node),
        ...name.drawCentered(x + w / 2, y + 2 + stereo.h + name.h / 2),
      ];
      let cy = y + head;
      // Spare width goes to the value column.
      const split = x + keyW;
      keyed.forEach((r, i) => {
        const rh = rowH(r);
        if (i > 0) shapes.push({ type: 'line', x1: x, y1: cy, x2: x + w, y2: cy, style: line });
        // A row that is only the start of a line has no second cell.
        const whole = node.mapEntries![i]!.line === true;
        if (!whole) shapes.push({ type: 'line', x1: split, y1: cy, x2: split, y2: cy + rh, style: line });
        shapes.push(...r.key.draw(x + (whole ? w : keyW) / 2, cy + rh / 2, 'middle'), ...r.value.draw(split + 5, cy + rh / 2, 'start'));
        cy += rh;
      });
      cy += 4;
      for (const r of plain) {
        shapes.push(...r.draw(x + 6, cy + r.h / 2, 'start'));
        cy += r.h;
      }
      return tint(shapes, node);
    },
  };
}

/** Frame of an element that contains others. */
export function elementFrame(source: ContainerNode, opts: ElementOptions = {}): ClusterFrame {
  const node = skinned(source);
  const kind = shapeOf(node, opts);
  const size = sizeOf(node.look, NAME_FONT);
  const title = richText(heading(node.name, size), size, isHeavy(node.fontStyle, true), opts.wrapWidth);
  const stereo = stereoText(node, !opts.hideStereotypes);
  // Even a tiny one takes some room.
  const above = stereo.h > 0 ? Math.max(stereo.h, 10) : 0;
  const tabbed = kind === 'folder' || kind === 'package';
  const deep = kind === 'cloud' || kind === 'node' || kind === 'stack';
  const lead = kind === 'database' ? 22 : deep || kind === 'component' ? 13 : kind === 'storage' ? 7 : kind === 'person' ? 34 : 2;
  // Ports sit on the top border; keep the title clear of them.
  const ports = node.children.some((c) => c.nodeKind === 'port' || c.nodeKind === 'portin') ? 8 : 0;
  // Up to the padding every cluster has.
  const header = title.h + 2.7 + ports + above
    + (kind === 'node' ? 5 : kind === 'database' ? 15 : kind === 'person' ? 30 : 0);
  return {
    minWidth: Math.max(title.w, stereo.w) + 16,
    header,
    ...(tabbed ? { tab: { w: title.w + 13, h: title.h + 6 } } : {}),
    draw: ({ x, y }, { w, h }) => {
      // The outline of a folder is stronger than that of other groups.
      const strong = kind === 'package' || kind === 'folder';
      const style = styleOf(strong && !node.lineColor ? { ...node, lineColor: '#000' } : node, 'none', strong ? 1.5 : 1);
      const line: Style = { ...style, fill: 'none' };
      const tabH = title.h + 6;
      const shapes: Shape[] = [];
      if (tabbed) {
        const tab = Math.min(w - 8, title.w + 6);
        shapes.push(
          folder([[x, y], [x + tab, y], [x + tab + 7, y + tabH], [x + w, y + tabH], [x + w, y + h], [x, y + h]], node.round ?? ROUND, style),
          { type: 'line', x1: x, y1: y + tabH, x2: x + tab + 7, y2: y + tabH, style: line },
          ...title.draw(x + 4, y + 2 + title.h / 2, 'start'),
          ...slant(stereo.drawCentered(x + w / 2, y + tabH + 3 + stereo.h / 2), node));
      } else if (kind === 'frame') {
        const [tab, th] = [title.w + 10, title.h + 3];
        shapes.push(...outline('rectangle', x, y, w, h, style, node.round ?? ROUND),
          { type: 'polyline', points: [[x, y + th], [x + tab - 10, y + th], [x + tab, y + th - 10], [x + tab, y]], style: line },
          ...title.draw(x + 3, y + 1 + title.h / 2, 'start'),
          ...slant(stereo.drawCentered(x + w / 2, y + tabH + 3 + stereo.h / 2), node));
      } else {
        const cx = x + (kind === 'node' ? w - 10 : w) / 2;
        shapes.push(...outline(kind === 'usecase' ? 'rectangle' : kind, x, y, w, h, style, node.round ?? ROUND),
          ...slant(stereo.drawCentered(stereoX(node, stereo, x + 4, 2 * cx - x - 4), y + lead + ports + stereo.h / 2), node),
          ...ink(title.drawCentered(cx, y + lead + ports + above + title.h / 2), node));
        if (kind === 'card') shapes.push({ type: 'line', x1: x, y1: y + title.h + above + 4, x2: x + w, y2: y + title.h + above + 4, style: line });
      }
      return tint(shapes, node);
    },
  };
}
