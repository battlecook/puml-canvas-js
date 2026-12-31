/** The dashed curve from a cell to the table it stands for. */
import type { Shape, Style } from '../../scene/types.js';

export interface Box { x: number; y: number; w: number; h: number }
type Point = [number, number];
type Curve = [Point, Point, Point, Point];

export interface ArrowInput {
  start: Point;
  /** From the first and the last row an arrow may leave through the border next to it. */
  row: 'first' | 'last' | 'middle';
  target: Box;
  /** The other tables of the column. */
  others: Box[];
  /** Left end of the column. */
  lane: number;
  style: Style;
}

const STRAIGHT = 13;
const HEAD = 7.6;
/** Steeper than this an arrow leaves upwards or downwards. */
const STEEP = 1.2;

const r = (n: number): number => Math.round(n * 1000) / 1000;
const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The parts of a curve before and after `t`. */
function split([a, b, c, d]: Curve, t: number): [Curve, Curve] {
  const [ab, bc, cd] = [mix(a, b, t), mix(b, c, t), mix(c, d, t)];
  const [abc, bcd] = [mix(ab, bc, t), mix(bc, cd, t)];
  const at = mix(abc, bcd, t);
  return [[a, ab, abc, at], [at, bcd, cd, d]];
}
const pointAt = (curve: Curve, t: number): Point => split(curve, t)[0][3];
const within = ([x, y]: Point, b: Box, margin = 0): boolean =>
  x >= b.x - margin && x <= b.x + b.w + margin && y >= b.y - margin && y <= b.y + b.h + margin;

/** Cut a curve that ends inside `box` where it enters it. */
function clip(curve: Curve, box: Box): Curve {
  let [lo, hi] = [0, 1];
  for (let i = 1; i <= 40; i++) {
    if (within(pointAt(curve, i / 40), box)) {
      hi = i / 40;
      break;
    }
    lo = i / 40;
  }
  for (let i = 0; i < 20; i++) {
    const t = (lo + hi) / 2;
    if (within(pointAt(curve, t), box)) hi = t;
    else lo = t;
  }
  return split(curve, lo)[0];
}

export function drawArrow({ start, row, target, others, lane, style }: ArrowInput): Shape[] {
  const goal: Point = [target.x + target.w / 2, target.y + target.h / 2];
  const [dx, dy] = [goal[0] - start[0], goal[1] - start[1]];
  const leaves = Math.abs(dy) > STEEP * dx && row === (dy < 0 ? 'first' : 'last');
  const sign = Math.sign(dy);
  const from: Point = leaves ? [start[0], start[1] + sign * STRAIGHT] : [start[0] + STRAIGHT, start[1]];
  // One bend: first along the way out, then towards the middle of the table.
  const bend: Point = leaves ? mix(from, [start[0], goal[1]], 0.4) : mix(from, [goal[0], start[1]], 0.4);
  const direct = clip([from, bend, mix(bend, goal, 0.5), goal], target);
  let curves: Curve[] = [direct];

  const blocked = Array.from({ length: 24 }, (_, i) => pointAt(direct, (i + 1) / 25))
    .some((p) => others.some((o) => within(p, o, 2)));
  if (blocked && dy !== 0) {
    // Climb in the gap before the column, up to where the table comes into reach.
    const edge = dy < 0 ? target.y + target.h : target.y;
    const reach = start[1] + dy * 0.75;
    const near = dx > lane - start[0] + target.w ? reach : sign * (reach - edge) > -9 ? edge - sign * 9 : reach;
    const turn: Point = [lane, target.x > lane + 12 ? reach : near];
    const lean = Math.min(30, Math.abs(turn[1] - start[1]) / 2);
    const first: Curve = [from, leaves ? mix(from, [start[0], turn[1]], 0.5) : [from[0] + Math.min(40, lean * 1.4), from[1]],
      [turn[0] - lean, turn[1] - sign * lean * 0.85], turn];
    const flat = target.x > lane + 12;
    const second: Curve = flat
      ? [turn, [turn[0] + lean, turn[1] + sign * Math.min(lean * 0.85, Math.abs(goal[1] - turn[1]))], [mix(turn, goal, 0.55)[0], goal[1]], goal]
      : [turn, mix(turn, goal, 0.1), mix(turn, goal, 0.5), goal];
    curves = [first, clip(second, target)];
  }

  const last = curves.pop()!;
  const tip = last[3];
  // The line ends where the head begins.
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 20; i++) {
    const t = (lo + hi) / 2;
    const p = pointAt(last, t);
    if (Math.hypot(p[0] - tip[0], p[1] - tip[1]) > HEAD) lo = t;
    else hi = t;
  }
  const cut = split(last, lo)[0];
  const end = cut[3];
  const length = Math.hypot(tip[0] - end[0], tip[1] - end[1]) || 1;
  const [ux, uy] = [(tip[0] - end[0]) / length, (tip[1] - end[1]) / length];
  const back = (along: number, side: number): Point =>
    [r(tip[0] - ux * along - uy * side), r(tip[1] - uy * along + ux * side)];
  const to = (p: Point): string => `${r(p[0])},${r(p[1])}`;
  const color = style.stroke!;
  return [
    {
      type: 'path', style,
      d: `M${to(start)} L${to(from)} ${[...curves, cut].map((c) => `C${to(c[1])} ${to(c[2])} ${to(c[3])}`).join(' ')}`,
    },
    { type: 'polygon', points: [back(HEAD, 3.04), back(HEAD * 0.7, 0), back(HEAD, -3.04), [r(tip[0]), r(tip[1])]], style: { fill: color, stroke: 'none' } },
    { type: 'circle', cx: start[0], cy: start[1], r: 3, style: { fill: color, stroke: color, strokeWidth: 1 } },
  ];
}
