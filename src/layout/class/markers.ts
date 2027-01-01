import type { EndMarker, MiddleMark } from '../../ast/class.js';
import type { Shape } from '../../scene/types.js';

const TRI_LEN = 18;
const TRI_HALF = 6;
const DIA_LEN = 12;
const DIA_HALF = 4;
const ARROW_LEN = 9;
const ARROW_HALF = 4;
/** The arrow head is notched: the line ends inside it, short of the tip. */
const ARROW_NOTCH = 5;
/** Length of the head of `->>`, and half its width. */
const CLOSED = [8, 3] as const;
const SQUARE = 10;
const CROW = 8;
const PLUS_R = 8;
const RING = 4;
const JOINT_R = 6;

/** A ball, and length, wing and width of half an arrow head. */
const BALL_R = 6;
const HALF = [8, 9, 4] as const;
const COLOR = '#181818';
const FILL_WHITE = '#FFF';

export interface Vec {
  x: number;
  y: number;
}

export function markerLength(m: EndMarker): number {
  switch (m) {
    case 'triangle':       return TRI_LEN;
    case 'diamond-filled':
    case 'diamond-open':   return DIA_LEN;
    case 'square':         return SQUARE;
    case 'plus':           return PLUS_R * 2;
    case 'crow':           return CROW;
    case 'arrow':          return ARROW_NOTCH;
    case 'arrow-closed':   return CLOSED[0];
    case 'arrow-circle':   return ARROW_NOTCH + RING * 2;
    case 'circle-cross':   return PLUS_R;
    case 'ring':           return JOINT_R * 2;
    case 'ball':           return BALL_R * 2;
    case 'half-left':
    case 'half-right':     return HALF[0];
    case 'socket':         return 10;
    case 'ring-socket':    return 10;
    case 'cross':          return 0;
    case 'none':           return 0;
  }
}

export function drawMarker(m: EndMarker, end: Vec, prev: Vec, colorOverride?: string): Shape | null {
  if (m === 'none') return null;
  const dir = unitFrom(prev, end);
  if (dir.x === 0 && dir.y === 0) return null;
  const p = { x: -dir.y, y: dir.x };
  const color = colorOverride ?? COLOR;

  const joint = { stroke: color, strokeWidth: 1.5 };
  switch (m) {
    case 'ring': {
      const c = sub(end, scale(dir, JOINT_R));
      return { type: 'circle', cx: c.x, cy: c.y, r: JOINT_R, style: { ...joint, fill: FILL_WHITE } };
    }
    case 'ball': {
      const c = sub(end, scale(dir, BALL_R));
      return { type: 'circle', cx: c.x, cy: c.y, r: BALL_R, style: { ...joint, fill: color } };
    }
    case 'half-left': case 'half-right': {
      const back = sub(end, scale(dir, HALF[0]));
      const wing = add(sub(end, scale(dir, HALF[1])), scale(p, m === 'half-left' ? -HALF[2] : HALF[2]));
      const style = { stroke: color, strokeWidth: 1 };
      return { type: 'group', children: [
        { type: 'line', x1: end.x, y1: end.y, x2: wing.x, y2: wing.y, style },
        { type: 'line', x1: end.x, y1: end.y, x2: back.x, y2: back.y, style },
      ] };
    }
    case 'socket': return { type: 'path', d: arc(end, scale(dir, -1), 9, 70), style: { ...joint, fill: 'none' } };
    case 'ring-socket': return {
      type: 'group',
      children: [
        { type: 'circle', cx: end.x, cy: end.y, r: JOINT_R, style: { ...joint, fill: FILL_WHITE } },
        { type: 'path', d: arc(end, scale(dir, -1), 10, 45), style: { ...joint, fill: 'none' } },
      ],
    };
    case 'arrow': {
      const back = sub(end, scale(dir, ARROW_LEN));
      const notch = sub(end, scale(dir, ARROW_NOTCH));
      const a1 = add(back, scale(p, ARROW_HALF));
      const a2 = sub(back, scale(p, ARROW_HALF));
      return {
        type: 'polygon',
        points: [end, a1, notch, a2].map((v): [number, number] => [v.x, v.y]),
        style: { stroke: color, strokeWidth: 1, fill: color },
      };
    }
    case 'arrow-closed': {
      const back = sub(end, scale(dir, CLOSED[0]));
      return {
        type: 'polygon', points: [end, add(back, scale(p, CLOSED[1])), sub(back, scale(p, CLOSED[1]))].map((v): [number, number] => [v.x, v.y]),
        style: { stroke: color, strokeWidth: 1, fill: color },
      };
    }
    case 'arrow-circle': {
      const tip = sub(end, scale(dir, RING * 2));
      const c = sub(end, scale(dir, RING));
      return {
        type: 'group',
        children: [
          drawMarker('arrow', tip, prev, colorOverride)!,
          { type: 'circle', cx: c.x, cy: c.y, r: RING, style: { stroke: color, strokeWidth: 1.5, fill: FILL_WHITE } },
        ],
      };
    }
    case 'circle-cross': {
      // Centred on the border of the box.
      const d = PLUS_R * Math.SQRT1_2 * 0.9;
      const style = { stroke: color, strokeWidth: 1.5 };
      return {
        type: 'group',
        children: [
          { type: 'circle', cx: end.x, cy: end.y, r: PLUS_R * 0.9, style: { ...style, fill: FILL_WHITE } },
          { type: 'line', x1: end.x - d, y1: end.y - d, x2: end.x + d, y2: end.y + d, style },
          { type: 'line', x1: end.x + d, y1: end.y - d, x2: end.x - d, y2: end.y + d, style },
        ],
      };
    }
    case 'square': {
      const back = sub(end, scale(dir, SQUARE));
      const side = scale(p, SQUARE / 2);
      return {
        type: 'polygon',
        points: [add(end, side), add(back, side), sub(back, side), sub(end, side)].map((v): [number, number] => [v.x, v.y]),
        style: { stroke: color, strokeWidth: 1, fill: FILL_WHITE },
      };
    }
    case 'crow': {
      // Three toes on the box, meeting away from it.
      const heel = sub(end, scale(dir, CROW));
      const toe = (side: number): string => {
        const v = add(end, scale(p, side));
        return `M ${heel.x} ${heel.y} L ${v.x} ${v.y}`;
      };
      return {
        type: 'path', d: [-CROW, 0, CROW].map(toe).join(' '),
        style: { stroke: color, strokeWidth: 1, fill: 'none' },
      };
    }
    case 'cross': {
      const at = (along: number, side: number): string => {
        const v = add(sub(end, scale(dir, along)), scale(p, side));
        return `${v.x} ${v.y}`;
      };
      return {
        type: 'path', d: `M ${at(5, -4)} L ${at(13, 4)} M ${at(5, 4)} L ${at(13, -4)}`,
        style: { stroke: color, strokeWidth: 1, fill: 'none' },
      };
    }
    case 'plus': {
      const c = sub(end, scale(dir, PLUS_R));
      const line = (d: Vec): Shape => ({
        type: 'line',
        x1: c.x - d.x * PLUS_R, y1: c.y - d.y * PLUS_R, x2: c.x + d.x * PLUS_R, y2: c.y + d.y * PLUS_R,
        style: { stroke: color, strokeWidth: 1 },
      });
      return {
        type: 'group',
        children: [
          { type: 'circle', cx: c.x, cy: c.y, r: PLUS_R, style: { stroke: color, strokeWidth: 1, fill: FILL_WHITE } },
          line(dir), line(p),
        ],
      };
    }
    case 'triangle': {
      const back = sub(end, scale(dir, TRI_LEN));
      const b1 = add(back, scale(p, TRI_HALF));
      const b2 = sub(back, scale(p, TRI_HALF));
      return {
        type: 'polygon',
        points: [
          [end.x, end.y],
          [b1.x, b1.y],
          [b2.x, b2.y],
        ],
        style: { stroke: color, strokeWidth: 1, fill: 'none' },
      };
    }
    case 'diamond-filled':
    case 'diamond-open': {
      const mid = sub(end, scale(dir, DIA_LEN / 2));
      const inner = sub(end, scale(dir, DIA_LEN));
      const s1 = add(mid, scale(p, DIA_HALF));
      const s2 = sub(mid, scale(p, DIA_HALF));
      return {
        type: 'polygon',
        points: [
          [end.x, end.y],
          [s1.x, s1.y],
          [inner.x, inner.y],
          [s2.x, s2.y],
        ],
        style: {
          stroke: color,
          strokeWidth: 1,
          fill: m === 'diamond-filled' ? color : 'none',
        },
      };
    }
  }
}

/** Part of a circle around `c`, `half` degrees to both sides of the direction `u`. */
function arc(c: Vec, u: Vec, r: number, half: number): string {
  const a = (half * Math.PI) / 180;
  const n = { x: -u.y, y: u.x };
  const at = (t: number, k: number): string => {
    // On the circle, and `k` further along its tangent.
    const [x, y] = [Math.cos(t) - k * Math.sin(t), Math.sin(t) + k * Math.cos(t)];
    return `${c.x + r * (u.x * x + n.x * y)} ${c.y + r * (u.y * x + n.y * y)}`;
  };
  const k = (4 / 3) * Math.tan(a / 2);
  return `M ${at(-a, 0)} C ${at(-a, k)} ${at(a, -k)} ${at(a, 0)}`;
}

/** Ball and sockets in the middle of a line that runs in the direction of `next`. */
export function drawMiddle(kind: MiddleMark, at: Vec, next: Vec, color = COLOR): Shape[] {
  const u = unitFrom(at, next);
  const joint = { stroke: color, strokeWidth: 1.5 };
  const socket = (dir: Vec): Shape => ({ type: 'path', d: arc(at, dir, 10, 45), style: { ...joint, fill: 'none' } });
  return [
    ...(kind === 'sockets' ? [{ type: 'circle', cx: at.x, cy: at.y, r: 10, style: { fill: FILL_WHITE, stroke: 'none' } } satisfies Shape] : []),
    ...(kind === 'socket-start' || kind === 'sockets' ? [socket(scale(u, -1))] : []),
    ...(kind === 'socket-end' || kind === 'sockets' ? [socket(u)] : []),
    { type: 'circle', cx: at.x, cy: at.y, r: JOINT_R, style: { ...joint, fill: FILL_WHITE } },
  ];
}

export function shortenPolyline(points: Vec[], frontShorten: number, backShorten: number): Vec[] {
  if (points.length < 2) return points.map((p) => ({ ...p }));
  const out = points.map((p) => ({ ...p }));

  if (frontShorten > 0) {
    const p0 = out[0]!;
    const p1 = out[1]!;
    const d = unitFrom(p0, p1);
    out[0] = add(p0, scale(d, frontShorten));
  }

  if (backShorten > 0) {
    const pN = out[out.length - 1]!;
    const pM = out[out.length - 2]!;
    const d = unitFrom(pM, pN);
    out[out.length - 1] = sub(pN, scale(d, backShorten));
  }

  return out;
}

function unitFrom(from: Vec, to: Vec): Vec {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: 0, y: 0 };
  return { x: dx / len, y: dy / len };
}

function add(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y };
}

function sub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y };
}

function scale(v: Vec, s: number): Vec {
  return { x: v.x * s, y: v.y * s };
}
