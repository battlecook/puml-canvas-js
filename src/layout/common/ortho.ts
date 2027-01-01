/**
 * Level and upright lines between boxes. The free space is divided into cells
 * by the sides of the boxes, extended up to the next box. Each line takes the
 * way through the cells with the fewest bends, then the shortest one; lines
 * that share a passage are spread evenly over its width.
 */
import type { Rect } from './shapes.js';

export interface OrthoLine { from: number; to: number }
type Point = { x: number; y: number };

/** Room around everything. */
const MARGIN = 36;
const BEND = 1e4;
/** Passages narrower than this are not used while there are others. */
const NARROW = 7;
const TIGHT = 1e5;
/** Of ways of about the same length, one that leaves to the side is taken. */
const UPRIGHT = 0.2;

/** A free cell; neighbours are cells, boxes (`-2 - box`) or nothing (-1), in the order of `SIDES`. */
interface Cell { x0: number; y0: number; x1: number; y1: number; near: [number, number, number, number]; /** Index in the passages through it, level and upright. */ lanes: [number, number] }
const [LEFT, RIGHT, UP, DOWN] = [0, 1, 2, 3] as const;
type Side = 0 | 1 | 2 | 3;
const upright = (side: Side): boolean => side >= UP;
const opposite = (side: Side): Side => (side ^ 1) as Side;

/** One straight piece of a line in a passage, over the cells `lo`..`hi` of it. */
interface Piece { line: number; index: number; lane: number; side: Side; lo: number; hi: number; at: number; /** Starts (or ends) at a box. */ start: boolean; end: boolean }

export function routeOrtho(boxes: Rect[], lines: OrthoLine[]): Point[][] {
  const cells = divide(boxes);
  /** Cells between two boxes or the border, level ones and upright ones. */
  const lanes: number[][] = [];
  cells.forEach((cell, i) => {
    for (const axis of [0, 1] as const) {
      const [back, on] = axis === 0 ? [LEFT, RIGHT] as const : [UP, DOWN] as const;
      if (cell.near[back] >= 0) continue;
      const lane: number[] = [];
      for (let at = i; at >= 0; at = cells[at]!.near[on]) {
        cells[at]!.lanes[axis] = lanes.length;
        lane.push(at);
      }
      lanes.push(lane);
    }
  });
  const place = (cell: number, side: Side): { lane: number; at: number } => {
    const lane = cells[cell]!.lanes[upright(side) ? 1 : 0];
    return { lane, at: lanes[lane]!.indexOf(cell) };
  };
  const exits = boxes.map((): Array<{ cell: number; side: Side }> => []);
  cells.forEach((cell, i) => cell.near.forEach((n, side) => {
    if (n <= -2) exits[-2 - n]!.push({ cell: i, side: opposite(side as Side) });
  }));

  const size = (cell: Cell, up: boolean): number => (up ? cell.y1 - cell.y0 : cell.x1 - cell.x0);
  const routes: Piece[][] = lines.map(() => []);
  /** Short lines are led first. */
  const far = ({ from, to }: OrthoLine): number => {
    const [a, b] = [middle(boxes[from]!), middle(boxes[to]!)];
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  };
  const sequence = lines.map((_, i) => i).sort((a, b) => far(lines[a]!) - far(lines[b]!));
  const turnOf = new Array<number>(lines.length).fill(0);
  sequence.forEach((l, i) => { turnOf[l] = i; });
  for (const i of sequence) routes[i] = search(i);

  function search(index: number): Piece[] {
    const { from, to } = lines[index]!;
    const narrow = Math.min(NARROW, ...[boxes[from]!, boxes[to]!].map((b) => Math.min(b.w, b.h) * 0.9));
    // A line back to its own box goes round it on the right, from top to bottom.
    const loop = from === to;
    // A state is a cell and the side it is left for.
    const cost = new Float64Array(cells.length * 4).fill(Infinity);
    const before = new Int32Array(cells.length * 4).fill(-1);
    const heap = new Heap();
    const relax = (cell: number, side: Side, c: number, prev: number): void => {
      const state = cell * 4 + side;
      if (c < cost[state]! - 1e-6) {
        cost[state] = c;
        before[state] = prev;
        heap.push(c, state);
      }
    };
    const enter = (cell: number, side: Side, c: number, prev: number): void => {
      const here = cells[cell]!;
      const thin = (up: boolean): number => (size(here, !up) < narrow ? TIGHT : 0);
      relax(cell, side, c + size(here, upright(side)) + thin(upright(side)), prev);
      const turned = c + (size(here, true) + size(here, false)) / 2 + BEND + Math.max(thin(true), thin(false));
      for (const turn of upright(side) ? [RIGHT, LEFT] as const : [UP, DOWN] as const) {
        if (!loop || prev >= 0 || turn === RIGHT) relax(cell, turn, turned, prev);
      }
    };
    for (const { cell, side } of exits[from]!) if (!loop || side === UP) enter(cell, side, upright(side) ? UPRIGHT : 0, -1);
    let end = -1;
    for (let top = heap.pop(); top; top = heap.pop()) {
      const [c, state] = top;
      if (c > cost[state]!) continue;
      const side = (state & 3) as Side;
      const next = cells[state >> 2]!.near[side];
      if (next === -2 - to && (!loop || side === UP && before[state]! >= 0)) { end = state; break; }
      if (next >= 0) enter(next, side, c, state);
    }
    if (end < 0) return [];
    const way: number[] = [];
    for (let at = end; at >= 0; at = before[at]!) way.unshift(at);
    const first = way[0]! >> 2;
    const out: Piece[] = [];
    const add = (cell: number, side: Side): void => {
      const { lane, at } = place(cell, side);
      const last = out[out.length - 1];
      if (last && last.side === side) {
        last.lo = Math.min(last.lo, at);
        last.hi = Math.max(last.hi, at);
      } else out.push({ line: index, index: out.length, lane, side, lo: at, hi: at, at: 0, start: false, end: false });
    };
    const leave = exits[from]!.filter((e) => e.cell === first && (!loop || e.side === UP)).map((e) => e.side);
    const firstSide = (way[0]! & 3) as Side;
    add(first, leave.includes(firstSide) ? firstSide : leave[0]!);
    for (let i = 0; i < way.length; i++) {
      const [cell, side] = [way[i]! >> 2, (way[i]! & 3) as Side];
      // A turn is part of both pieces.
      if (i > 0) add(cell, (way[i - 1]! & 3) as Side);
      add(cell, side);
    }
    out[0]!.start = true;
    out[out.length - 1]!.end = true;
    return out;
  }

  const width = (lane: number, up: boolean): [number, number] => {
    const cell = cells[lanes[lane]![0]!]!;
    return up ? [cell.x0, cell.x1] : [cell.y0, cell.y1];
  };
  const byLane = new Map<number, Piece[]>();
  for (const p of routes.flat()) byLane.set(p.lane, [...(byLane.get(p.lane) ?? []), p]);
  for (const [lane, members] of byLane) {
    const sorted = arrange(members);
    const count = Math.max(...sorted.values()) + 1;
    const [lo, hi] = width(lane, upright(members[0]!.side));
    for (const [p, track] of sorted) p.at = lo + ((hi - lo) * (track + 1)) / (count + 1);
  }

  /** The track of each piece, counted from the low side. */
  function arrange(members: Piece[]): Map<Piece, number> {
    const meet = (p: Piece, q: Piece): boolean => p !== q && p.lo <= q.hi && q.lo <= p.hi;
    const lower = new Map(members.map((p) => [p, members.filter((q) => meet(p, q) && compare(q, p) < 0)]));
    const out = new Map<Piece, number>();
    const rest = new Set(members);
    while (rest.size > 0) {
      const p = [...rest].find((m) => !lower.get(m)!.some((q) => rest.has(q))) ?? [...rest][0]!;
      rest.delete(p);
      let track = 0;
      for (const [q, t] of out) if (meet(p, q)) track = Math.max(track, t + 1);
      out.set(p, track);
    }
    return out;
  }

  /** Negative when `p` should be on the low side of `q`. */
  function compare(p: Piece, q: Piece): number {
    const seen = Math.sign(look(p, q, -1)) + Math.sign(look(p, q, 1));
    if (seen !== 0) return seen;
    const twins = lines[p.line]!.from + lines[p.line]!.to === lines[q.line]!.from + lines[q.line]!.to;
    return (turnOf[p.line]! - turnOf[q.line]!) * (twins ? 1 : -1);
  }

  /** What happens at the low (-1) or high (1) end of the part two pieces share. */
  function look(p: Piece, q: Piece, end: -1 | 1): number {
    const stop = (s: Piece): number => (end < 0 ? s.lo : s.hi);
    const onward = (s: Piece): boolean => (s.side & 1) === (end < 0 ? 0 : 1);
    const next = (s: Piece): Piece | undefined => routes[s.line]![s.index + (onward(s) ? 1 : -1)];
    /** Where it turns to: the low or the high side, or into a box. */
    const turn = (s: Piece): number => {
      const n = next(s);
      if (!n) return 0;
      const high = (n.side & 1) === 1;
      return high === onward(s) ? 1 : -1;
    };
    const [a, b] = [stop(p), stop(q)];
    if (a !== b) return (end < 0 ? a > b : a < b) ? turn(p) : -turn(q);
    if (turn(p) !== turn(q)) return turn(p) - turn(q);
    const [n, m] = [next(p), next(q)];
    if (!n || !m) return 0;
    // Both turn the same way: the order goes on around the corner.
    const sub = look(n, m, turn(p) as -1 | 1);
    return turn(p) === end ? -sub : sub;
  }

  return routes.map((own, i) => {
    if (own.length === 0) return [];
    const [a, b] = [boxes[lines[i]!.from]!, boxes[lines[i]!.to]!];
    const edge = (p: Piece, box: Rect, side: Side): Point => (upright(p.side)
      ? { x: p.at, y: side === DOWN ? box.y + box.h : box.y } : { x: side === RIGHT ? box.x + box.w : box.x, y: p.at });
    const [p0, pn] = [own[0]!, own[own.length - 1]!];
    return [
      edge(p0, a, p0.side),
      ...own.slice(1).map((p, k): Point => (upright(p.side) ? { x: p.at, y: own[k]!.at } : { x: own[k]!.at, y: p.at })),
      edge(pn, b, opposite(pn.side)),
    ];
  });
}

const middle = (b: Rect): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** The free space around the boxes as cells. */
function divide(boxes: Rect[]): Cell[] {
  const cuts = (values: number[]): number[] => [...new Set(values)].sort((a, b) => a - b);
  const snap = (v: number): number => Math.round(v * 100) / 100;
  const sides = boxes.map((b) => ({ l: snap(b.x), r: snap(b.x + b.w), t: snap(b.y), b: snap(b.y + b.h) }));
  const xs = cuts([Math.min(...sides.map((s) => s.l)) - MARGIN, Math.max(...sides.map((s) => s.r)) + MARGIN, ...sides.flatMap((s) => [s.l, s.r])]);
  const ys = cuts([Math.min(...sides.map((s) => s.t)) - MARGIN, Math.max(...sides.map((s) => s.b)) + MARGIN, ...sides.flatMap((s) => [s.t, s.b])]);
  const [cols, rows] = [xs.length - 1, ys.length - 1];
  const [colOf, rowOf] = [new Map(xs.map((x, i) => [x, i])), new Map(ys.map((y, i) => [y, i]))];
  /** -1 free, `-2 - box`, or the index of the cell. */
  const grid = new Int32Array(cols * rows).fill(-1);
  const spans = sides.map((s) => ({ c0: colOf.get(s.l)!, c1: colOf.get(s.r)!, r0: rowOf.get(s.t)!, r1: rowOf.get(s.b)! }));
  spans.forEach((s, i) => {
    for (let r = s.r0; r < s.r1; r++) for (let c = s.c0; c < s.c1; c++) grid[r * cols + c] = -2 - i;
  });
  /** Whether a line runs along the left (upper) border of a grid square. */
  const wallX = new Uint8Array((cols + 1) * rows);
  const wallY = new Uint8Array(cols * (rows + 1));
  const solid = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < cols && r < rows && grid[r * cols + c]! <= -2;
  for (const s of spans) {
    for (const c of [s.c0, s.c1]) {
      const inside = (r: number): boolean => r < 0 || r >= rows || (solid(c - 1, r) && solid(c, r) && grid[r * cols + c] === grid[r * cols + c - 1]);
      for (let r = s.r0; !inside(r); r--) wallX[r * (cols + 1) + c] = 1;
      for (let r = s.r0; !inside(r); r++) wallX[r * (cols + 1) + c] = 1;
    }
    for (const r of [s.r0, s.r1]) {
      const inside = (c: number): boolean => c < 0 || c >= cols || (solid(c, r - 1) && solid(c, r) && grid[r * cols + c] === grid[(r - 1) * cols + c]);
      for (let c = s.c0; !inside(c); c--) wallY[r * cols + c] = 1;
      for (let c = s.c0; !inside(c); c++) wallY[r * cols + c] = 1;
    }
  }
  const cells: Cell[] = [];
  const at: Array<[number, number, number, number]> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r * cols + c] !== -1) continue;
      let [c1, r1] = [c + 1, r + 1];
      while (c1 < cols && grid[r * cols + c1] === -1 && !wallX[r * (cols + 1) + c1]) c1++;
      while (r1 < rows && grid[r1 * cols + c] === -1 && !wallY[r1 * cols + c]) r1++;
      for (let y = r; y < r1; y++) for (let x = c; x < c1; x++) grid[y * cols + x] = cells.length;
      at.push([c, r, c1, r1]);
      cells.push({ x0: xs[c]!, y0: ys[r]!, x1: xs[c1]!, y1: ys[r1]!, near: [-1, -1, -1, -1], lanes: [-1, -1] });
    }
  }
  const look = (c: number, r: number): number => (c < 0 || r < 0 || c >= cols || r >= rows ? -1 : grid[r * cols + c]!);
  cells.forEach((cell, i) => {
    const [c0, r0, c1, r1] = at[i]!;
    cell.near = [look(c0 - 1, r0), look(c1, r0), look(c0, r0 - 1), look(c0, r1)];
  });
  return cells;
}

class Heap {
  private readonly list: Array<[number, number]> = [];

  push(cost: number, value: number): void {
    const { list } = this;
    list.push([cost, value]);
    for (let i = list.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (list[p]![0] <= list[i]![0]) break;
      [list[p], list[i]] = [list[i]!, list[p]!];
      i = p;
    }
  }

  pop(): [number, number] | undefined {
    const { list } = this;
    const top = list[0];
    const end = list.pop();
    if (!top || !end || list.length === 0) return top;
    list[0] = end;
    for (let i = 0; ;) {
      const [l, r] = [2 * i + 1, 2 * i + 2];
      let m = i;
      if (l < list.length && list[l]![0] < list[m]![0]) m = l;
      if (r < list.length && list[r]![0] < list[m]![0]) m = r;
      if (m === i) return top;
      [list[m], list[i]] = [list[i]!, list[m]!];
      i = m;
    }
  }
}
