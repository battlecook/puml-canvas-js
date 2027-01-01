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

/** `start` must keep the distances; the links must connect all items. */
export function straighten(start: number[], pulls: Pull[], aparts: Apart[]): number[] {
  const x = [...start];
  const arcs: Arc[] = aparts.map((s) => ({ tail: s.a, head: s.b, length: s.apart, weight: 0 }));
  // One more variable per link, left of both ends: the sum of its arcs is the distance.
  for (const p of pulls) {
    const n = x.length;
    x.push(Math.min(x[p.from]! + p.shift, x[p.to]!));
    const weight = p.weight ?? 1;
    arcs.push({ tail: n, head: p.from, length: -p.shift, weight }, { tail: n, head: p.to, length: 0, weight });
  }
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
      const v = queue.pop()!;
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
    if (!best) return start;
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

  const rounds = Math.min(count * 4, Math.floor(BUDGET / (arcs.length + count)));
  let order = survey();
  for (let round = 0; round < rounds; round++) {
    let worst = -1;
    for (let v = 1; v < count; v++) if (gain(v) < -EPS && (worst < 0 || gain(v) < gain(worst))) worst = v;
    if (worst < 0) break;
    const enter = limit(worst);
    if (!enter) break;
    move(worst, order, slack(enter));
    tree.delete(up[worst]!);
    tree.add(enter);
    order = survey();
  }
  // Whatever can move freely goes to the middle of its range.
  if (count * arcs.length < BUDGET) {
    for (const v of order.slice(1)) {
      if (Math.abs(gain(v)) > EPS) continue;
      const enter = limit(v);
      if (enter) move(v, order, slack(enter) / 2);
    }
  }
  return x.slice(0, start.length);
}

/** Items that are as good anywhere between two others go halfway, one at a time. */
export function centre(x: number[], count: number, pulls: Pull[], aparts: Apart[]): void {
  const ends: Array<Array<{ other: number; shift: number; weight: number }>> = Array.from({ length: count }, () => []);
  const walls: Array<Array<{ other: number; apart: number; before: boolean }>> = Array.from({ length: count }, () => []);
  for (const { from, to, shift, weight = 1 } of pulls) {
    ends[from]?.push({ other: to, shift: -shift, weight });
    ends[to]?.push({ other: from, shift, weight });
  }
  for (const { a, b, apart } of aparts) {
    walls[a]?.push({ other: b, apart: -apart, before: false });
    walls[b]?.push({ other: a, apart, before: true });
  }
  for (let round = 0; round < 3; round++) {
    for (let v = 0; v < count; v++) {
      const want = ends[v]!.map((e) => ({ at: x[e.other]! + e.shift, weight: e.weight })).sort((a, b) => a.at - b.at);
      if (want.length < 2) continue;
      const half = want.reduce((sum, w) => sum + w.weight, 0) / 2;
      let i = 0;
      for (let sum = want[0]!.weight; sum < half - EPS; sum += want[i]!.weight) i++;
      const before = want.slice(0, i + 1).reduce((sum, w) => sum + w.weight, 0);
      if (before > half + EPS) continue;
      let [low, high] = [want[i]!.at, want[i + 1]!.at];
      for (const w of walls[v]!) {
        if (w.before) low = Math.max(low, x[w.other]! + w.apart);
        else high = Math.min(high, x[w.other]! + w.apart);
      }
      if (low <= high) x[v] = (low + high) / 2;
    }
  }
}
