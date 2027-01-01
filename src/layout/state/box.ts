import { PORT_ROOM } from '../container/elements.js';
import type { Rect } from '../common/shapes.js';
import type { StateNode } from '../../ast/state.js';
import type { Shape, Style } from '../../scene/types.js';
import type { ClusterFrame } from '../common/clusters.js';
import type { SkinProps } from '../../parser/common/skin.js';
import { attributeLook, fontStack, isHeavy, lookOf, radiusOf, sizeOf } from '../common/looks.js';
import { richText, type RichText } from '../common/text.js';
import type { BoxSize, Position } from '../common/types.js';
import { buildElement } from '../container/elements.js';

const FILL = '#F1F1F1';
const LINE = '#181818';
const DOT = '#222222';
const RADIUS = 12.5;
const MIN_SIZE = 50;

export interface StateBox {
  size: BoxSize;
  /** Shape edges end on. */
  outline: 'rect' | 'ellipse' | 'diamond';
  /** Part of the box that lines end on, when it is not all of it. */
  core?: Rect;
  draw(pos: Position): Shape[];
}

export interface StateBoxOptions {
  hideEmptyDescription: boolean;
  direction: 'TB' | 'LR';
}

export const isEntry = (n: StateNode): boolean => /^(?:entryPoint|inputPin|expansionInput)$/.test(n.stateKind);
export const isExit = (n: StateNode): boolean => /^(?:exitPoint|outputPin|expansionOutput)$/.test(n.stateKind);

export function buildStateBox(node: StateNode, opts: StateBoxOptions): StateBox {
  if (isEntry(node) || isExit(node)) return borderPoint(node);
  const style = styleOf(node);
  switch (node.stateKind) {
    case 'initial':
      return round(10, (cx, cy) => [{ type: 'circle', cx, cy, r: 10, style: { fill: lookOf('start').fill ?? DOT, stroke: DOT, strokeWidth: 1 } }]);
    case 'final':
      return round(11, (cx, cy) => [
        { type: 'circle', cx, cy, r: 11, style: { fill: 'none', stroke: DOT, strokeWidth: 1 } },
        { type: 'circle', cx, cy, r: 6, style: { fill: lookOf('stop').fill ?? DOT, stroke: DOT, strokeWidth: 1 } },
      ]);
    case 'history': {
      const mark = richText(node.isDeep ? 'H*' : 'H', 14);
      return round(11, (cx, cy) => [{ type: 'circle', cx, cy, r: 11, style }, ...mark.draw(cx, cy, 'middle')]);
    }
    case 'choice':
      return {
        size: { w: 24, h: 24 }, outline: 'diamond',
        draw: ({ x, y }) => [{
          type: 'polygon', points: [[x + 12, y], [x + 24, y + 12], [x + 12, y + 24], [x, y + 12]], style,
        }],
      };
    case 'fork':
    case 'join': {
      const size = opts.direction === 'LR' ? { w: 8, h: 80 } : { w: 80, h: 8 };
      return {
        size, outline: 'rect',
        draw: ({ x, y }) => [{ type: 'rect', x, y, ...size, style: { fill: node.fill ?? '#555555', stroke: 'none' } }],
      };
    }
    case 'json':
      return {
        outline: 'rect',
        ...buildElement({
          id: node.id, name: node.name, nodeKind: 'json', attributes: [], children: [], mapEntries: node.mapEntries ?? [],
        }, {}),
      };
    default:
      return node.stereotype === 'sdlreceive' ? receiveBox(node, style) : plainBox(node, style, opts);
  }
}

function round(r: number, draw: (cx: number, cy: number) => Shape[]): StateBox {
  return { size: { w: r * 2, h: r * 2 }, outline: 'ellipse', draw: ({ x, y }) => draw(x + r, y + r) };
}

function plainBox(node: StateNode, style: Style, opts: StateBoxOptions): StateBox {
  const { name, body } = texts(node);
  const bare = body.h === 0 && opts.hideEmptyDescription;
  const head = name.h + 10;
  const w = Math.max(MIN_SIZE, name.w + 20, body.w > 0 ? body.w + 20 : 0);
  const h = bare ? Math.max(40, head) : Math.max(MIN_SIZE, head + (body.h > 0 ? body.h + 10 : 0));
  return {
    size: { w, h }, outline: 'rect',
    draw: ({ x, y }) => tint([
      { type: 'rect', x, y, w, h, rx: radius(), ry: radius(), style },
      ...(bare ? name.draw(x + w / 2, y + h / 2, 'middle') : [
        { type: 'line' as const, x1: x, y1: y + head, x2: x + w, y2: y + head, style: { ...style, fill: 'none' } },
        ...name.draw(x + w / 2, y + head / 2, 'middle'),
        ...body.draw(x + 5, y + head + 5 + body.h / 2, 'start'),
      ]),
    ], node),
  };
}

/** `<<sdlreceive>>`: a box with a tab in its upper left corner. */
function receiveBox(node: StateNode, style: Style): StateBox {
  const { name } = texts(node);
  const [w, h] = [name.w + 42, name.h + 30];
  return {
    size: { w, h }, outline: 'rect',
    draw: ({ x, y }) => tint([
      { type: 'rect', x, y, w, h, rx: radius(), ry: radius(), style },
      {
        type: 'path', d: `M ${x + w / 3} ${y} L ${x + w / 3} ${y + 5} L ${x + w / 3 - 7} ${y + 12} L ${x} ${y + 12}`,
        style: { ...style, fill: 'none' },
      },
      ...name.draw(x + w / 2, y + h / 2 + 5, 'middle'),
    ], node),
  };
}

/** Entry and exit points, pins and expansion nodes on the border of a composite. */
function borderPoint(node: StateNode): StateBox {
  const label = richText(node.name, 14);
  const cells = node.stateKind.startsWith('expansion') ? 4 : 1;
  const circle = /Point$/.test(node.stateKind);
  const [cw, ch] = [12 * cells, 12];
  // Points have the same room to every side as the ports of a component.
  const size = circle ? { w: Math.max(cw + (label.h + 4.7) * 2, label.w), h: PORT_ROOM, framed: 4, ink: Math.max(cw, label.w) } : { w: cw, h: ch, framed: 4 };
  const core = { x: (size.w - cw) / 2, y: (size.h - ch) / 2, w: cw, h: ch };
  const style: Style = { fill: node.fill ?? FILL, stroke: node.lineColor ?? LINE, strokeWidth: 1.5 };
  return {
    size, core, outline: circle ? 'ellipse' : 'rect',
    draw: (at) => {
      const [x, y, w, h] = [at.x + core.x, at.y + core.y, cw, ch];
      const shapes: Shape[] = [];
      if (circle) shapes.push({ type: 'circle', cx: x + 6, cy: y + 6, r: 6, style });
      else shapes.push({ type: 'rect', x, y, w, h, style });
      for (let i = 1; i < cells; i++) {
        shapes.push({ type: 'line', x1: x + 12 * i, y1: y, x2: x + 12 * i, y2: y + h, style });
      }
      if (node.stateKind === 'exitPoint') {
        const d = 6 * Math.SQRT1_2;
        shapes.push(
          { type: 'line', x1: x + 6 - d, y1: y + 6 - d, x2: x + 6 + d, y2: y + 6 + d, style },
          { type: 'line', x1: x + 6 + d, y1: y + 6 - d, x2: x + 6 - d, y2: y + 6 + d, style });
      }
      const cy = isExit(node) ? y + h + label.h / 2 : y + h / 2 - (PORT_ROOM + label.h) / 2;
      return tint([...shapes, ...label.draw(x + w / 2, cy, 'middle')], node);
    },
  };
}

/** How far inside its area the borders of a composite run, so that they cross its points. */
export function borderTrim(node: StateNode): { top: number; bottom: number } {
  const room = (is: (n: StateNode) => boolean): number => Math.max(0, ...node.children.filter(is)
    .map((n) => 16 + (/Point$/.test(n.stateKind) ? PORT_ROOM : 12) / 2));
  return { top: room(isEntry), bottom: room(isExit) };
}

/** Frame of a composite state: a tinted title strip above an open body. */
export function compositeFrame(node: StateNode, crossed: boolean): ClusterFrame {
  const { name, body } = texts(node, node.stateKind === 'frame');
  // One that no line leads into is a drawing of its own.
  const head = name.h + (crossed ? 5 : 10);
  const strip = head + (body.h > 0 ? body.h + 6 : 0);
  return {
    minWidth: Math.max(name.w, body.w) + 20,
    header: crossed ? strip - 2.3 : strip,
    ...(crossed ? {} : { pad: (node.regions ?? []).length > 0 ? { left: 5, top: 5, right: 17, bottom: 5 } : { left: 12, top: 11, right: 24, bottom: 13 } }),
    draw: ({ x, y }, { w, h }) => {
      const style = styleOf(node);
      const line: Style = { ...style, fill: 'none' };
      const outline: Shape = { type: 'rect', x, y, w, h, rx: radius(), ry: radius(), style: { ...style, fill: node.fill ?? 'none' } };
      if (node.stateKind === 'frame') {
        const tab = name.w + 14;
        return tint([
          outline,
          { type: 'path', d: `M ${x + tab} ${y} L ${x + tab} ${y + head - 10} L ${x + tab - 10} ${y + head} L ${x} ${y + head}`, style: line },
          ...name.draw(x + 4, y + head / 2, 'start'),
        ], node);
      }
      const r = radius();
      const k = r * 0.45; // Bézier quarter circle
      const rule = (ry: number): Shape => ({ type: 'line', x1: x, y1: ry, x2: x + w, y2: ry, style: line });
      return tint([
        ...(node.fill ? [] : [{
          type: 'path' as const, style: { fill: FILL, stroke: 'none' },
          d: `M ${x + r} ${y} L ${x + w - r} ${y} C ${x + w - k} ${y} ${x + w} ${y + k} ${x + w} ${y + r} ` +
            `L ${x + w} ${y + strip} L ${x} ${y + strip} L ${x} ${y + r} C ${x} ${y + k} ${x + k} ${y} ${x + r} ${y} Z`,
        }]),
        outline,
        rule(y + head),
        ...(body.h > 0 ? [rule(y + strip)] : []),
        ...name.draw(x + w / 2, y + head / 2, 'middle'),
        ...body.draw(x + 5, y + head + 3 + body.h / 2, 'start'),
      ], node);
    },
  };
}

const lookOfState = (node: StateNode): SkinProps =>
  attributeLook(lookOf(node.stateKind === 'choice' ? 'diamond' : 'state', node.stereotype ? [node.stereotype] : []));
const radius = (): number => radiusOf(lookOf('state'), RADIUS);

function texts(node: StateNode, bold = false): { name: RichText; body: RichText } {
  const look = lookOfState(node);
  const size = node.fontSize ?? sizeOf(look, 14);
  const heavy = bold || isHeavy(node.fontStyle ?? look.fontStyle);
  return {
    name: richText(node.name, size, heavy),
    body: richText(node.descriptions.join('\n').replace(/\\n/g, '\n'), size, heavy),
  };
}

function styleOf(node: StateNode): Style {
  const dash = node.lineStyle === 'dashed' ? '7,7' : node.lineStyle === 'dotted' ? '1,3' : undefined;
  return {
    fill: node.fill ?? FILL,
    stroke: node.lineColor ?? LINE,
    strokeWidth: node.lineWidth ?? (node.lineStyle === 'bold' ? 2 : 0.5),
    ...(dash ? { strokeDasharray: dash } : {}),
  };
}

/** Apply the font settings to text without a colour of its own. */
function tint(shapes: Shape[], source: StateNode): Shape[] {
  const look = lookOfState(source);
  const node = { textColor: source.textColor && source.textColor !== lookOf('state').text ? source.textColor : look.text, fontFamily: look.fontFamily };
  const slanted = /italic/.test(source.fontStyle ?? look.fontStyle ?? '');
  if (!node.textColor && !node.fontFamily && !slanted) return shapes;
  return shapes.map((s) => (s.type !== 'text' ? s : {
    ...s,
    font: {
      ...s.font!,
      ...(node.textColor && s.font!.color === '#000' ? { color: node.textColor } : {}),
      ...(slanted ? { style: 'italic' as const } : {}),
      ...(node.fontFamily && s.font!.family === 'sans-serif' ? { family: fontStack(node.fontFamily) } : {}),
    },
  }));
}
