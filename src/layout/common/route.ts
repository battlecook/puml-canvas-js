import type { Rect } from './shapes.js';

type Vec = { x: number; y: number };

/** How far a line keeps away, and how much it may cut a corner. */
const CLEAR = 10;
const CUT = 2;

/** Share of the way from `a` to `b` where it enters `r`, if it does. */
function enters(a: Vec, b: Vec, r: Rect): number | undefined {
  let [from, to] = [0, 1];
  for (const [p, d, low, high] of [[a.x, b.x - a.x, r.x, r.x + r.w], [a.y, b.y - a.y, r.y, r.y + r.h]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p <= low || p >= high) return undefined;
      continue;
    }
    const [t1, t2] = [(low - p) / d, (high - p) / d];
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
  }
  return from < to - 1e-6 ? from : undefined;
}

/** Leads a line round the boxes in its way; `lr` if it mostly runs to the right. */
export function around(points: Vec[], boxes: Rect[], lr: boolean): Vec[] {
  const pass = (a: Vec, b: Vec, left: Rect[], depth: number): Vec[] => {
    let hit: Rect | undefined;
    let first = Infinity;
    for (const r of left) {
      const t = enters(a, b, r);
      if (t !== undefined && t < first) [first, hit] = [t, r];
    }
    if (!hit || depth === 0) return [];
    const { x, y, w, h } = hit;
    const t = lr ? (x + w / 2 - a.x) / (b.x - a.x || 1) : (y + h / 2 - a.y) / (b.y - a.y || 1);
    const at = Math.max(0, Math.min(1, t));
    const here = { x: a.x + (b.x - a.x) * at, y: a.y + (b.y - a.y) * at };
    // Past the nearer side, unless another box is there.
    const sides: Vec[] = lr ? [{ x: x + w / 2, y: y - CLEAR }, { x: x + w / 2, y: y + h + CLEAR }]
      : [{ x: x - CLEAR, y: y + h / 2 }, { x: x + w + CLEAR, y: y + h / 2 }];
    const cost = (p: Vec): number => Math.hypot(p.x - here.x, p.y - here.y)
      + (boxes.some((r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) ? 1000 : 0);
    const via = cost(sides[1]!) < cost(sides[0]!) ? sides[1]! : sides[0]!;
    const rest = left.filter((r) => r !== hit);
    return [...pass(a, via, rest, depth - 1), via, ...pass(via, b, rest, depth - 1)];
  };
  const inner = boxes.map((r) => ({ x: r.x + CUT, y: r.y + CUT, w: r.w - CUT * 2, h: r.h - CUT * 2 }));
  return points.flatMap((p, i) => (i === 0 ? [p] : [...pass(points[i - 1]!, p, inner, 6), p]));
}
