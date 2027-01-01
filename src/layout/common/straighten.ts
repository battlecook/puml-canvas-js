/**
 * Positions on a line for which the distances between linked items add up to
 * the least: `Σ weight · |x[to] - x[from] - shift|`, while `x[b] - x[a] >= apart`.
 * Unlike least squares this makes most links perfectly straight. It is the
 * network simplex method on the dual problem, as used for layered graphs.
 */
export interface Pull { from: number; to: number; shift: number; weight?: number }
export interface Apart { a: number; b: number; apart: number }

interface Arc { tail: number; head: number; length: number; weight: number }

const EPS = 1e-6;
/** Steps times arcs; beyond that the start is good enough. */
const BUDGET = 1.5e8;

/** Shorter arcs only join what is not joined otherwise; they never hold anything back. */
const LOOSE = -1e4;

/** `start` must keep the distances. */
export function straighten(start: number[], pulls: Pull[], aparts: Apart[]): number[] {
  const x = [...start];
  const arcs: Arc[] = [];
  // One more variable per link, left of both ends: the sum of its arcs is the distance.
  for (const p of pulls) {
    const n = x.length;
    x.push(Math.min(x[p.from]! + p.shift, x[p.to]!));
    const weight = p.weight ?? 1;
    arcs.push({ tail: n, head: p.from, length: -p.shift, weight }, { tail: n, head: p.to, length: 0, weight });
  }
  for (const s of aparts) arcs.push({ tail: s.a, head: s.b, length: s.apart, weight: 0 });
  const count = x.length;
  const slack = (e: Arc): number => x[e.head]! - x[e.tail]! - e.length;

  // A spanning tree of tight arcs.
  const tree = new Set<Arc>();
  const reached = new Uint8Array(count);
  const touching: Arc[][] = Array.from({ length: count }, () => []);
  for (const e of arcs) {
    touching[e.tail]!.push(e);
    touching[e.head]!.push(e);
  }
  const members: number[] = [];
  const grow = (from: number): void => {
    reached[from] = 1;
    const queue = [from];
    while (queue.length > 0) {
      const v = queue.shift()!;
      members.push(v);
      for (const e of touching[v]!) {
        const other = e.tail === v ? e.head : e.tail;
        if (reached[other] || slack(e) > EPS) continue;
        reached[other] = 1;
        tree.add(e);
        queue.push(other);
      }
    }
  };
  grow(0);
  while (members.length < count) {
    let best: Arc | undefined;
    for (const e of arcs) if (reached[e.tail] !== reached[e.head] && (!best || slack(e) < slack(best))) best = e;
    if (!best) {
      best = { tail: 0, head: reached.indexOf(0), length: LOOSE * 10, weight: 0 };
      tree.add(best);
      grow(best.head);
      continue;
    }
    const by = reached[best.tail] ? slack(best) : -slack(best);
    for (const v of members) x[v]! += by;
    tree.add(best);
    grow(reached[best.tail] ? best.head : best.tail);
  }

  const net = new Float64Array(count);
  for (const e of arcs) {
    net[e.tail]! += e.weight;
    net[e.head]! -= e.weight;
  }
  const up = new Array<Arc | undefined>(count);
  const first = new Int32Array(count);
  const last = new Int32Array(count);
  const sum = new Float64Array(count);
  /** Number the tree so that a branch is a range, and add up its weights. */
  const survey = (): number[] => {
    const near: Arc[][] = Array.from({ length: count }, () => []);
    for (const e of tree) {
      near[e.tail]!.push(e);
      near[e.head]!.push(e);
    }
    const order: number[] = [];
    const stack = [0];
    up[0] = undefined;
    while (stack.length > 0) {
      const v = stack.pop()!;
      first[v] = order.length;
      order.push(v);
      for (const e of near[v]!) {
        if (e === up[v]) continue;
        const w = e.tail === v ? e.head : e.tail;
        up[w] = e;
        stack.push(w);
      }
    }
    for (const v of order) {
      sum[v] = net[v]!;
      last[v] = first[v]!;
    }
    for (let i = count - 1; i > 0; i--) {
      const v = order[i]!;
      const e = up[v]!;
      const parent = e.tail === v ? e.head : e.tail;
      sum[parent]! += sum[v]!;
      last[parent] = Math.max(last[parent]!, last[v]!);
    }
    return order;
  };
  const inside = (v: number, branch: number): boolean => first[v]! >= first[branch]! && first[v]! <= last[branch]!;
  /** What the total changes by when the arc above `v` gets longer. */
  const gain = (v: number): number => (up[v]!.tail === v ? sum[v]! : -sum[v]!);
  /** The arc that limits how far the arc above `v` can be stretched. */
  const limit = (v: number): Arc | undefined => {
    const below = up[v]!.head === v;
    let best: Arc | undefined;
    for (const e of arcs) {
      if (inside(e.tail, v) === below && inside(e.head, v) !== below && (!best || slack(e) < slack(best))) best = e;
    }
    return best;
  };
  const move = (v: number, order: number[], by: number): void => {
    const d = up[v]!.head === v ? by : -by;
    for (let i = first[v]!; i <= last[v]!; i++) x[order[i]!]! += d;
  };

  // The place in this list stays with what comes in for another arc.
  const list = [...tree];
  const far = (e: Arc): number => (up[e.head] === e ? e.head : e.tail);
  const rounds = Math.min(count * 4, Math.floor(BUDGET / (arcs.length + count)));
  let order = survey();
  for (let round = 0; round < rounds; round++) {
    const at = list.findIndex((e) => gain(far(e)) < -EPS);
    if (at < 0) break;
    const v = far(list[at]!);
    const enter = limit(v);
    if (!enter) break;
    move(v, order, slack(enter));
    tree.delete(list[at]!);
    tree.add(enter);
    list[at] = enter;
    order = survey();
  }
  // Whatever can move freely goes halfway, each once: what is left for the next ones depends on that.
  if (count * arcs.length < BUDGET) {
    for (const e of list) {
      const v = far(e);
      if (Math.abs(gain(v)) > EPS || e.length < LOOSE) continue;
      const enter = limit(v);
      if (enter) move(v, order, slack(enter) / 2);
    }
  }
  return x.slice(0, start.length);
}
