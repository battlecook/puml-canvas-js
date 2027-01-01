/** `skinparam linetype ortho`: the course of all lines of a diagram, and where their labels stand. */
import { labelBlock } from './labels.js';
import { setting } from './looks.js';
import { routeOrtho } from './ortho.js';
import type { Rect } from './shapes.js';
import type { BoxSize, EdgeAttrs, NodeCenter } from './types.js';

type Point = { x: number; y: number };
interface Taken extends Rect { /** Overlap from which on it is in the way. */ least: number }
/** `label` is the middle of the label. */
export interface Route { points: Point[]; label?: Point }
interface RoutedEdge { fromId: string; toId: string; rel: EdgeAttrs; aims?: { from?: NodeCenter; to?: NodeCenter } }

/** Where lines to a cluster end inside of it. */
const POINT = 1.2;
/** A label may touch a box, but not another label. */
const TOUCH = 2.5;
/** Room around the label of a line from an element to itself. */
const LOOP_ROOM = 6;

export const isOrtho = (): boolean => setting('linetype') === 'ortho';

/**
 * `boxes` are what the lines go round, `rectOf` also knows the clusters. Lines
 * from an element to itself are keyed by themselves.
 */
export function orthoRoutes<E extends RoutedEdge>(
  edges: E[], loops: EdgeAttrs[], boxes: ReadonlyMap<string, Rect>, rectOf: (id: string) => Rect | undefined,
  tabs: ReadonlyMap<string, BoxSize>, fontSize: number, lr: boolean,
): Map<E | EdgeAttrs, Route> {
  const rects = [...boxes.values()];
  const index = new Map([...boxes.keys()].map((id, i) => [id, i]));
  const solid = rects.length;
  const end = (id: string, aim: NodeCenter | undefined): number | undefined => {
    const own = index.get(id);
    if (own !== undefined) return own;
    const r = rectOf(id);
    if (!r) return undefined;
    const at = aim ?? { cx: r.x + r.w / 2, cy: r.y + r.h / 2 };
    const box = { x: at.cx - POINT / 2, y: at.cy - POINT / 2, w: POINT, h: POINT };
    // Lines to the same cluster may share their point.
    const known = rects.findIndex((o, i) => i >= solid && Math.abs(o.x - box.x) < POINT && Math.abs(o.y - box.y) < POINT);
    return known >= 0 ? known : rects.push(box) - 1;
  };
  const jobs: Array<{ key: E | EdgeAttrs; rel: EdgeAttrs; from: number; to: number; frames: Array<(Rect & { tab?: BoxSize | undefined }) | undefined> }> = [];
  for (const e of edges) {
    const [from, to] = [end(e.fromId, e.aims?.from), end(e.toId, e.aims?.to)];
    if (from === undefined || to === undefined) continue;
    const frame = (i: number, id: string): (Rect & { tab?: BoxSize | undefined }) | undefined => (i >= solid ? { ...rectOf(id)!, tab: tabs.get(id) } : undefined);
    jobs.push({ key: e, rel: e.rel, from, to, frames: [frame(from, e.fromId), frame(to, e.toId)] });
  }
  for (const rel of loops) {
    const own = index.get(rel.source);
    if (own !== undefined) jobs.push({ key: rel, rel, from: own, to: own, frames: [] });
  }
  const out = new Map<E | EdgeAttrs, Route>();
  const taken: Taken[] = rects.slice(0, solid).map((r) => ({ ...r, least: TOUCH }));
  routeOrtho(rects, jobs).forEach((way, i) => {
    const { key, rel, from, to, frames } = jobs[i]!;
    if (way.length < 2) return;
    let points = way;
    if (frames[0]) points = outOf(points, frames[0]);
    if (frames[1]) points = outOf([...points].reverse(), frames[1]).reverse();
    const block = rel.lineStyle === 'hidden' ? undefined : labelBlock(rel, fontSize);
    const room = from === to ? LOOP_ROOM : 1;
    out.set(key, { points, ...(block ? { label: placeLabel(halfway(points), block.w + room * 2, block.h + (room - 1) * 2, taken, lr) } : {}) });
  });
  return out;
}

/** A line from inside of a frame, from the border on. */
function outOf(points: Point[], frame: Rect & { tab?: BoxSize | undefined }): Point[] {
  const { tab } = frame;
  const top = (x: number): number => frame.y + (tab && x > frame.x + tab.w ? tab.h : 0);
  const inside = (p: Point): boolean => p.x > frame.x && p.x < frame.x + frame.w && p.y > top(p.x) && p.y < frame.y + frame.h;
  const i = points.findIndex((p) => !inside(p));
  if (i <= 0) return points;
  const [p, q] = [points[i - 1]!, points[i]!];
  const edge = q.x === p.x ? { x: p.x, y: q.y > p.y ? frame.y + frame.h : top(p.x) } : { x: q.x > p.x ? frame.x + frame.w : frame.x, y: p.y };
  return [edge, ...points.slice(i)];
}

function halfway(points: Point[]): Point {
  const lengths = points.slice(1).map((p, i) => Math.abs(p.x - points[i]!.x) + Math.abs(p.y - points[i]!.y));
  let rest = lengths.reduce((a, b) => a + b, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (rest <= length && length > 0) {
      const [p, q] = [points[i]!, points[i + 1]!];
      return { x: p.x + ((q.x - p.x) * rest) / length, y: p.y + ((q.y - p.y) * rest) / length };
    }
    rest -= length;
  }
  return points[0]!;
}

/** With a corner at the middle of the line, where it is clear of boxes and other labels. */
function placeLabel(at: Point, w: number, h: number, taken: Taken[], lr: boolean): Point {
  const up = lr ? 1 : -1;
  const spots: Array<[number, number]> = [[-1, up], [-1, -up], [1, up], [1, -up], [0, -up], [0, up], [-1, 0], [1, 0]];
  const rectAt = ([sx, sy]: [number, number]): Rect => ({ x: at.x + (sx * w) / 2 - w / 2, y: at.y + (sy * h) / 2 - h / 2, w, h });
  const clashes = (r: Rect): number => taken.reduce((sum, o) => {
    const [x, y] = [Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x), Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y)];
    return x < o.least || y < o.least ? sum : sum + 1 + Math.max(0, x) * Math.max(0, y);
  }, 0);
  let best = rectAt(spots[0]!);
  let least = clashes(best);
  for (const spot of spots.slice(1)) {
    if (least === 0) break;
    const [r, n] = [rectAt(spot), clashes(rectAt(spot))];
    if (n < least) [best, least] = [r, n];
  }
  taken.push({ ...best, least: -0.5 });
  return { x: best.x + w / 2, y: best.y + h / 2 };
}
