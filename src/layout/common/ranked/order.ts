/**
 * The order of the nodes within their ranks, with few crossings: weighted
 * medians and exchanges of neighbours, after Gansner et al. What belongs to a
 * cluster stays together; a cluster is one node per rank while the nodes around
 * it are ordered, and is ordered itself afterwards.
 */
export interface Vertex { rank: number; /** Index of the cluster it is in, -1 outside. */ home: number; /** Place in the source. */ turn: number }
/** Between neighbouring ranks, from the upper to the lower one. */
export interface Segment { from: number; to: number; weight: number }
export interface Graph {
  vertices: Vertex[];
  segments: Segment[];
  /** Lines within a rank: `from` is left of `to`. */
  flats: Array<{ from: number; to: number }>;
  /** The cluster around each cluster, -1 for none. */
  parents: number[];
  /** So many vertices, the first ones, are in the order of the lines within ranks. */
  leading: number;
  /** The ranks are columns: lines on the page fan out the other way round. */
  flip: boolean;
}

/** Something that is ordered: a vertex, or a cluster on one rank. */
interface Unit { rank: number; vertex: number; cluster: number }
interface Near { up: Array<[number, number]>; down: Array<[number, number]> }

const LEADING = 1e6;
const ROUNDS = 24;
const PATIENCE = 8;
/** Lines must not cut through clusters. */
const FRAME = 100;

export function orderRanks(graph: Graph): number[][] {
  const { vertices, segments, flats, parents } = graph;
  const count = 1 + Math.max(-1, ...vertices.map((v) => v.rank));
  const chain = (home: number): number[] => {
    const out: number[] = [];
    for (let c = home; c >= 0; c = parents[c]!) out.unshift(c);
    return out;
  };
  const chains = vertices.map((v) => chain(v.home));
  const spans = parents.map((_, c) => {
    const ranks = vertices.filter((_, v) => chains[v]!.includes(c)).map((v) => v.rank);
    return [Math.min(...ranks), Math.max(...ranks)] as const;
  });

  /** What each cluster (-1: the page) has on every rank. */
  const inner = new Map<number, Unit[][]>();
  const flatten = (cluster: number, rank: number, stop = -2): Array<number | 'here'> => {
    const rows = inner.get(cluster);
    // Not ordered yet.
    if (!rows) return vertices.flatMap((v, i) => (v.rank === rank && chains[i]!.includes(cluster) ? [i] : []));
    return rows[rank]!.flatMap((u): Array<number | 'here'> =>
      (u.cluster < 0 ? [u.vertex] : u.cluster === stop ? ['here'] : flatten(u.cluster, rank, stop)));
  };

  const arrange = (owner: number): void => {
    const depth = owner < 0 ? 0 : chain(owner).length;
    const units: Unit[] = [];
    const unitOf = new Map<string, number>();
    const mine = vertices.map((_, v) => owner < 0 || chains[v]!.includes(owner));
    const children: number[] = [];
    const add = (vertex: number, cluster: number, rank: number): void => {
      unitOf.set(cluster < 0 ? `v${vertex}` : `c${cluster}:${rank}`, units.length);
      units.push({ rank, vertex, cluster });
    };
    const members = vertices.flatMap((_, i) => (mine[i] ? [i] : []));
    // In a cluster the clusters in it come first.
    const turn = (i: number): number => {
      if (i < graph.leading) return i - LEADING;
      const child = chains[i]![depth];
      return child === undefined ? vertices[i]!.turn : child - graph.parents.length;
    };
    (owner >= 0 ? members.sort((a, b) => turn(a) - turn(b)) : members).forEach((i) => {
      const child = chains[i]![depth];
      if (child === undefined) add(i, -1, vertices[i]!.rank);
      else if (!children.includes(child)) {
        children.push(child);
        for (let r = spans[child]![0]; r <= spans[child]![1]; r++) add(-1, child, r);
      }
    });
    const unit = (v: number): number => {
      const child = chains[v]![depth];
      return unitOf.get(child === undefined ? `v${v}` : `c${child}:${vertices[v]!.rank}`)!;
    };

    // What is outside keeps its place; it only counts by where it is.
    const before = new Array<number>(count).fill(0);
    const place = new Map<number, [number, 0 | 1]>();
    if (owner >= 0) {
      for (let r = 0; r < count; r++) {
        const row = flatten(-1, r, owner);
        const at = row.indexOf('here');
        before[r] = at < 0 ? 0 : at;
        row.forEach((v, i) => { if (v !== 'here') place.set(v, at >= 0 && i > at ? [i, 1] : [i, 0]); });
      }
    }

    const near: Near[] = units.map(() => ({ up: [], down: [] }));
    const fixed: Near[] = units.map(() => ({ up: [], down: [] }));
    const merged = new Map<string, number>();
    const join = (a: number, b: number, w: number): void => {
      merged.set(`${a},${b}`, (merged.get(`${a},${b}`) ?? 0) + w);
    };
    for (const s of segments) {
      const [a, b] = [mine[s.from]!, mine[s.to]!];
      if (!a && !b) continue;
      if (a && b) {
        const [ua, ub] = [unit(s.from), unit(s.to)];
        if (units[ua]!.cluster < 0 || units[ua]!.cluster !== units[ub]!.cluster) join(ua, ub, s.weight);
      } else if (a) fixed[unit(s.from)]!.down.push([s.to, s.weight]);
      else fixed[unit(s.to)]!.up.push([s.from, s.weight]);
    }
    for (const c of children) {
      for (let r = spans[c]![0]; r < spans[c]![1]; r++) join(unitOf.get(`c${c}:${r}`)!, unitOf.get(`c${c}:${r + 1}`)!, FRAME);
    }
    for (const [key, w] of merged) {
      const [a, b] = key.split(',').map(Number) as [number, number];
      near[a]!.down.push([b, w]);
      near[b]!.up.push([a, w]);
    }

    // Units joined within a rank form blocks that stay together.
    const after: Array<Set<number>> = units.map(() => new Set());
    const block = units.map((_, i) => i);
    const find = (i: number): number => (block[i] === i ? i : (block[i] = find(block[i]!)));
    for (const f of flats) {
      if (!mine[f.from] || !mine[f.to]) continue;
      const [a, b] = [unit(f.from), unit(f.to)];
      if (a === b || leads(after, b, a)) continue;
      after[a]!.add(b);
      block[find(b)] = find(a);
    }

    // What a line within the rank leads to from outside stands at that side.
    const sides = new Array<number>(units.length).fill(0);
    for (const f of flats) {
      if (mine[f.to] && !mine[f.from]) sides[unit(f.to)]! -= 1;
      if (mine[f.from] && !mine[f.to]) sides[unit(f.from)]! += 1;
    }
    const sided = (row: number[]): number[] => (row.every((u) => sides[u] === 0) ? row
      : [...row].sort((a, b) => Math.sign(sides[a]!) - Math.sign(sides[b]!)));

    const pos = new Array<number>(units.length).fill(0);
    const size = new Array<number>(count).fill(0);
    const settle = (rows: number[][]): void => rows.forEach((row, r) => {
      size[r] = row.length;
      row.forEach((u, i) => { pos[u] = before[r]! + i; });
    });
    const outside = (v: number): number => {
      const [i, right] = place.get(v)!;
      return right ? i - 1 + size[vertices[v]!.rank]! : i;
    };
    const seats = (u: number, side: 'up' | 'down'): Array<[number, number]> => [
      ...near[u]![side].map(([o, w]): [number, number] => [pos[o]!, w]),
      ...fixed[u]![side].map(([v, w]): [number, number] => [outside(v), w]),
    ];
    const crossed = (a: number, b: number): number => {
      let sum = 0;
      for (const side of ['up', 'down'] as const) {
        const right = seats(b, side);
        for (const [p, w] of seats(a, side)) for (const [q, x] of right) if (p > q) sum += w * x;
      }
      return sum;
    };
    const crossings = (rows: number[][]): number => rows.reduce((sum, row) => {
      const ends = row.flatMap((u) => seats(u, 'down').sort((a, b) => a[0] - b[0]));
      const up = row.flatMap((u) => fixed[u]!.up.map(([v, w]): [number, number] => [outside(v), w]).sort((a, b) => a[0] - b[0]));
      return sum + inversions(ends) + inversions(up);
    }, 0);

    /** Blocks in the order of `key`, each in an order its lines allow. */
    const assemble = (row: number[], key: (u: number) => number): number[] => {
      const blocks = new Map<number, number[]>();
      for (const u of row) {
        const b = find(u);
        if (!blocks.has(b)) blocks.set(b, []);
        blocks.get(b)!.push(u);
      }
      const list = [...blocks.values()].map((b) => {
        const keys = b.map(key).filter((k) => k >= 0);
        return { b: b.length > 1 ? unfold(b, after) : b, k: keys.length > 0 ? keys.reduce((s, k) => s + k, 0) / keys.length : -1 };
      });
      // Those without lines to go by stay where they are.
      const moving = list.filter((x) => x.k >= 0).sort((a, b) => a.k - b.k);
      let next = 0;
      return list.flatMap((x) => (x.k < 0 ? x : moving[next++]!).b);
    };
    const median = (u: number, side: 'up' | 'down'): number => {
      const p = seats(u, side).flatMap(([at, w]) => Array<number>(Math.min(w, FRAME)).fill(at)).sort((a, b) => a - b);
      if (p.length === 0) return -1;
      const m = p.length >> 1;
      if (p.length % 2 === 1) return p[m]!;
      if (p.length === 2) return (p[0]! + p[1]!) / 2;
      const [left, right] = [p[m - 1]! - p[0]!, p[p.length - 1]! - p[m]!];
      return left + right === 0 ? (p[m - 1]! + p[m]!) / 2 : (p[m - 1]! * right + p[m]! * left) / (left + right);
    };
    const exchange = (rows: number[][], even: boolean): void => {
      for (let again = true, n = 0; again && n < 50; n++) {
        again = false;
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r]!;
          for (let i = 0; i + 1 < row.length; i++) {
            const [a, b] = [row[i]!, row[i + 1]!];
            if (find(a) === find(b)) {
              if (leads(after, a, b)) continue;
              const [now, then] = [crossed(a, b), crossed(b, a)];
              if (then < now) {
                [row[i], row[i + 1]] = [b, a];
                [pos[a], pos[b]] = [pos[b]!, pos[a]!];
                again = true;
              }
              continue;
            }
            // Whole blocks change places.
            let [lo, hi] = [i, i + 1];
            while (lo > 0 && find(row[lo - 1]!) === find(a)) lo--;
            while (hi + 1 < row.length && find(row[hi + 1]!) === find(b)) hi++;
            const [left, right] = [row.slice(lo, i + 1), row.slice(i + 1, hi + 1)];
            let [now, then] = [0, 0];
            for (const p of left) for (const q of right) [now, then] = [now + crossed(p, q), then + crossed(q, p)];
            if (then < now || (even && then === now && now > 0)) {
              row.splice(lo, hi - lo + 1, ...right, ...left);
              for (let k = lo; k <= hi; k++) pos[row[k]!] = before[r]! + k;
              if (then < now) again = true;
              i = lo + right.length - 1;
            }
          }
        }
      }
    };

    let best: { rows: number[][]; crossings: number } | undefined;
    for (const start of [0, 1] as const) {
      let rows = firstOrder(units, near, count, start === 0, graph.flip && owner < 0).map((row) => assemble(sided(row), () => -1));
      settle(rows);
      let least = crossings(rows);
      if (!best || least < best.crossings) best = { rows: rows.map((r) => [...r]), crossings: least };
      for (let n = 0, idle = 0; n < ROUNDS && idle < PATIENCE && best.crossings > 0; n++) {
        const down = n % 2 === 0;
        for (let k = 1; k < rows.length; k++) {
          const r = down ? k : rows.length - 1 - k;
          rows[r] = assemble(rows[r]!, (u) => median(u, down ? 'up' : 'down'));
          settle(rows);
        }
        exchange(rows, n % 4 >= 2);
        const now = crossings(rows);
        idle = now < least ? 0 : idle + 1;
        least = Math.min(least, now);
        if (now < best.crossings) best = { rows: rows.map((r) => [...r]), crossings: now };
      }
      rows = best.rows.map((r) => [...r]);
      settle(rows);
      exchange(rows, false);
      const end = crossings(rows);
      if (end < best.crossings) best = { rows, crossings: end };
    }
    inner.set(owner, best!.rows.map((row) => row.map((u) => units[u]!)));
    for (const c of children) arrange(c);
  };
  arrange(-1);
  return Array.from({ length: count }, (_, r) => flatten(-1, r).filter((v): v is number => v !== 'here'));
}

function leads(after: Array<Set<number>>, from: number, to: number): boolean {
  if (after[from]!.has(to)) return true;
  for (const n of after[from]!) if (leads(after, n, to)) return true;
  return false;
}

/** A block so that every line in it runs to the right, neighbours next to each other. */
function unfold(block: number[], after: Array<Set<number>>): number[] {
  const done = new Set<number>();
  const out: number[] = [];
  const visit = (u: number): void => {
    done.add(u);
    for (const n of after[u]!) if (!done.has(n)) visit(n);
    out.unshift(u);
  };
  for (const u of [...block].reverse()) if (!done.has(u) && !block.some((b) => after[b]!.has(u))) visit(u);
  return out;
}

/** Breadth first from the bottom (or the top); joined parts one after the other. */
function firstOrder(units: Unit[], near: Near[], count: number, down: boolean, flip: boolean): number[][] {
  const rows: number[][] = Array.from({ length: count }, () => []);
  const part = new Array<number>(units.length).fill(-1);
  const mates = new Map<number, number[]>();
  units.forEach((u, i) => { if (u.cluster >= 0) mates.set(u.cluster, [...mates.get(u.cluster) ?? [], i]); });
  const byRank = new Map<number, number[]>();
  units.forEach((u, i) => byRank.set(u.rank, [...byRank.get(u.rank) ?? [], i]));
  let parts = 0;
  units.forEach((_, i) => {
    if (part[i]! >= 0) return;
    const stack = [i];
    part[i] = parts;
    while (stack.length > 0) {
      const u = stack.pop()!;
      for (const o of [...near[u]!.up.map((x) => x[0]), ...near[u]!.down.map((x) => x[0]), ...mates.get(units[u]!.cluster) ?? []]) {
        if (part[o]! < 0) {
          part[o] = parts;
          stack.push(o);
        }
      }
    }
    parts++;
  });
  const placed = new Uint8Array(units.length);
  for (let p = 0; p < parts; p++) {
    const before = rows.map((row) => row.length);
    const queue: number[] = [];
    const put = (u: number): void => {
      if (placed[u]) return;
      for (const m of mates.get(units[u]!.cluster) ?? [u]) {
        placed[m] = 1;
        rows[units[m]!.rank]!.push(m);
        queue.push(m);
      }
    };
    units.forEach((_, i) => {
      if (part[i] !== p || placed[i]) return;
      const all = mates.get(units[i]!.cluster) ?? [i];
      if (all.some((m) => near[m]![down ? 'up' : 'down'].some(([o]) => !all.includes(o)))) return;
      put(i);
      for (let q = 0; q < queue.length; q++) for (const [o] of near[queue[q]!]![down ? 'down' : 'up']) put(o);
      queue.length = 0;
    });
    units.forEach((_, i) => { if (part[i] === p) put(i); });
    if (flip) rows.forEach((row, r) => row.push(...row.splice(before[r]!).reverse()));
  }
  return rows;
}

/** Weighted pairs in the wrong order. */
function inversions(ends: Array<[number, number]>): number {
  let sum = 0;
  const top = Math.max(0, ...ends.map((e) => e[0])) + 1;
  const tree = new Float64Array(top + 1);
  let total = 0;
  for (const [at, w] of ends) {
    let below = 0;
    for (let i = at + 1; i > 0; i -= i & -i) below += tree[i]!;
    sum += w * (total - below);
    for (let i = at + 1; i <= top; i += i & -i) tree[i]! += w;
    total += w;
  }
  return sum;
}
