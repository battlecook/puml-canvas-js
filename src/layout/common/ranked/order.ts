/**
 * The order of the nodes within their ranks, with few crossings: weighted
 * medians and exchanges of neighbours, after Gansner et al. What belongs to a
 * cluster stays together; a cluster is one node per rank while the nodes around
 * it are ordered, and is ordered itself afterwards.
 */
export interface Vertex { rank: number; /** Index of the cluster it is in, -1 outside. */ home: number; /** Place in the source. */ turn: number; /** Only a point of a line on its way. */ passing?: boolean; /** Ahead of others for an upward line to it. */ risen?: boolean }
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
const FIRST_ROUNDS = 9;
const PATIENCE = 10;
/** Less than this is no progress. */
const ENOUGH = 0.995;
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
    // In a cluster the clusters in it come first. Clusters keep the order of the source when only an upward line leads to them.
    const turn = (i: number): number => {
      const child = chains[i]![depth];
      if (i < graph.leading && (child === undefined || !vertices[i]!.risen)) return i - LEADING;
      if (owner < 0) return i < graph.leading ? vertices[i]!.turn + graph.leading : i;
      return child === undefined ? vertices[i]!.turn : child - graph.parents.length;
    };
    members.sort((a, b) => turn(a) - turn(b)).forEach((i) => {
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
    // Lines between clusters come first on the page, those over several ranks last in a cluster.
    const between = (u: number): boolean => units[u]!.cluster >= 0;
    const passing = (u: number): boolean => !between(u) && vertices[units[u]!.vertex]!.passing === true;
    const pairs = [...merged].map(([key, w]) => {
      const [a, b] = key.split(',').map(Number) as [number, number];
      const late = owner < 0 ? !(between(a) && between(b)) : passing(a) || passing(b);
      return { a, b, w, late: Number(late) };
    });
    pairs.sort((x, y) => x.late - y.late);
    for (const { a, b, w } of pairs) {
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
      return overtakes(seats(a, 'up'), seats(b, 'up')) + overtakes(seats(a, 'down'), seats(b, 'down'));
    };
    const byPlace = (a: [number, number], b: [number, number]): number => a[0] - b[0];
    /** Lines from outside count among each other and with those inside. */
    const crossings = (rows: number[][]): number => rows.reduce((sum, row) => {
      const ends = row.flatMap((u) => seats(u, 'down').sort(byPlace));
      if (!row.some((u) => fixed[u]!.up.length > 0)) return sum + inversions(ends);
      const own = row.flatMap((u) => near[u]!.up.map(([o, w]): [number, number] => [pos[o]!, w]).sort(byPlace));
      const all = row.flatMap((u) => seats(u, 'up').sort(byPlace));
      return sum + inversions(ends) + inversions(all) - inversions(own);
    }, 0);

    /** Blocks in the order of `key`, each in an order its lines allow. */
    const assemble = (row: number[], key: (u: number) => number, turnEqual = false): number[] => {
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
      const moving = list.filter((x) => x.k >= 0);
      for (let pass = 0; pass < moving.length; pass++) {
        for (let i = 0; i + 1 < moving.length; i++) {
          const [a, b] = [moving[i]!, moving[i + 1]!];
          if (a.k > b.k || (turnEqual && a.k === b.k)) [moving[i], moving[i + 1]] = [b, a];
        }
      }
      let next = 0;
      return list.flatMap((x) => (x.k < 0 ? x : moving[next++]!).b);
    };
    const median = (u: number, side: 'up' | 'down'): number =>
      middle(seats(u, side).flatMap(([at, w]) => Array<number>(Math.min(w, FRAME)).fill(at)));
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

    const orderPart = (part: number): number[][] => {
      let best: { rows: number[][]; crossings: number } | undefined;
      const improve = (rows: number[][], rounds: number): void => {
        let last = crossings(rows);
        // Of equally good orders the latest counts.
        const keep = (): void => {
          if (!best || last <= best.crossings) best = { rows: rows.map((r) => [...r]), crossings: last };
        };
        keep();
        for (let n = 0, idle = 0; n < rounds && idle < PATIENCE && last > 0; n++) {
          const down = n % 2 === 0;
          for (let k = 1; k < rows.length; k++) {
            const r = down ? k : rows.length - 1 - k;
            rows[r] = assemble(rows[r]!, (u) => median(u, down ? 'up' : 'down'), down);
            settle(rows);
          }
          exchange(rows, true);
          const now = crossings(rows);
          idle = now < last * ENOUGH ? 0 : idle + 1;
          last = now;
          keep();
        }
      };
      for (const down of [true, false]) {
        if (best?.crossings === 0) break;
        const rows = firstOrder(units, near, count, down, graph.flip && owner < 0, owner < 0)
          .map((row) => assemble(sided(row.filter((u) => root(u) === part)), () => -1));
        settle(rows);
        if (crossings(rows) > 0) exchange(rows, false);
        improve(rows, FIRST_ROUNDS);
      }
      if (owner >= 0 && best!.crossings > 0) {
        const rows = best!.rows.map((r) => assemble([...r].reverse(), () => -1));
        settle(rows);
        const kept = best!;
        best = undefined;
        improve(rows, FIRST_ROUNDS);
        if (best!.crossings >= kept.crossings) best = kept;
      }
      const again = best!.rows.map((r) => [...r]);
      settle(again);
      if (best!.crossings > 0) improve(again, ROUNDS);
      if (best!.crossings > 0) {
        const rows = best!.rows.map((r) => [...r]);
        settle(rows);
        exchange(rows, false);
        if (crossings(rows) < best!.crossings) best = { rows, crossings: crossings(rows) };
      }
      return best!.rows;
    };
    // Parts of the page that are not joined are ordered one by one.
    const joined = units.map((_, i) => i);
    const root = (i: number): number => (joined[i] === i ? i : (joined[i] = root(joined[i]!)));
    const unite = (a: number, b: number): void => {
      const [x, y] = [root(a), root(b)];
      joined[Math.max(x, y)] = Math.min(x, y);
    };
    if (owner >= 0 || sides.some((x) => x !== 0)) units.forEach((_, i) => unite(0, i));
    units.forEach((u, i) => {
      unite(i, find(i));
      for (const [o] of near[i]!.down) unite(i, o);
      if (u.cluster >= 0) unite(i, units.findIndex((v) => v.cluster === u.cluster));
    });
    const ordered: number[][] = Array.from({ length: count }, () => []);
    for (const part of new Set(units.map((_, i) => root(i)))) {
      orderPart(part).forEach((row, r) => ordered[r]!.push(...row));
    }
    inner.set(owner, ordered.map((row) => row.map((u) => units[u]!)));
    for (const c of children) arrange(c);
  };
  arrange(-1);
  const rows = Array.from({ length: count }, (_, r) => flatten(-1, r).filter((v): v is number => v !== 'here'));
  return parents.length > 0 ? orderAgain(graph, rows) : rows;
}

/**
 * Once more over all ranks as a whole, when every vertex knows where the others
 * are. Clusters, and what is beside them, keep their places.
 */
function orderAgain(graph: Graph, given: number[][]): number[][] {
  const { vertices, segments, flats } = graph;
  const near: Near[] = vertices.map(() => ({ up: [], down: [] }));
  for (const s of segments) {
    near[s.from]!.down.push([s.to, s.weight]);
    near[s.to]!.up.push([s.from, s.weight]);
  }
  const after = vertices.map(() => new Set<number>());
  for (const f of flats) if (!leads(after, f.to, f.from)) after[f.from]!.add(f.to);
  const fixed = (a: number, b: number): boolean => vertices[a]!.home !== vertices[b]!.home || leads(after, a, b);

  const pos = new Array<number>(vertices.length).fill(0);
  const settle = (row: number[]): void => row.forEach((v, i) => { pos[v] = i; });
  const seats = (v: number, side: 'up' | 'down'): Array<[number, number]> => near[v]![side].map(([o, w]) => [pos[o]!, w]);
  const crossed = (a: number, b: number): number =>
    overtakes(seats(a, 'up'), seats(b, 'up')) + overtakes(seats(a, 'down'), seats(b, 'down'));
  const crossings = (rows: number[][]): number => rows.reduce((sum, row) =>
    sum + inversions(row.flatMap((v) => seats(v, 'down').sort((a, b) => a[0] - b[0]))), 0);

  const exchange = (rows: number[][], even: boolean): void => {
    for (let more = true, n = 0; more && n < 50; n++) {
      more = false;
      for (const row of rows) {
        for (let i = 0; i + 1 < row.length; i++) {
          const [a, b] = [row[i]!, row[i + 1]!];
          if (fixed(a, b)) continue;
          const [now, then] = [crossed(a, b), crossed(b, a)];
          if (then > now || then === now && (!even || now === 0)) continue;
          [row[i], row[i + 1]] = [b, a];
          [pos[a], pos[b]] = [i + 1, i];
          if (then < now) more = true;
        }
      }
    }
  };
  /** By the middle of the lines; what has none stays, and nothing passes what it must not. */
  const sort = (row: number[], side: 'up' | 'down', turnEqual: boolean): void => {
    const keys = new Map(row.map((v) => [v, middle(seats(v, side).map((x) => x[0]))] as const));
    for (let pass = 0; pass < row.length; pass++) {
      let last = -1;
      for (let i = 0; i < row.length; i++) {
        const b = row[i]!;
        if (keys.get(b)! < 0) continue;
        if (last >= 0) {
          const a = row[last]!;
          const between = row.slice(last + 1, i);
          const free = !fixed(a, b) && between.every((v) => !fixed(a, v) && !fixed(v, b));
          const more = keys.get(a)! - keys.get(b)!;
          if (free && (more > 0 || turnEqual && more === 0)) [row[last], row[i]] = [b, a];
        }
        last = i;
      }
    }
    settle(row);
  };

  const rows = given.map((row) => [...row]);
  rows.forEach(settle);
  let best = { rows: given, crossings: crossings(rows) };
  for (let n = 0, idle = 0; n < ROUNDS && idle < PATIENCE && best.crossings > 0; n++) {
    const down = n % 2 === 0;
    for (let k = 1; k < rows.length; k++) sort(rows[down ? k : rows.length - 1 - k]!, down ? 'up' : 'down', down);
    exchange(rows, true);
    const now = crossings(rows);
    idle = now < best.crossings * ENOUGH ? 0 : idle + 1;
    if (now <= best.crossings) best = { rows: rows.map((row) => [...row]), crossings: now };
  }
  const end = best.rows.map((row) => [...row]);
  end.forEach(settle);
  if (best.crossings > 0) exchange(end, false);
  return end;
}

/** The weight of the lines of `a` that cross those of `b` while `a` is on the left. */
function overtakes(a: Array<[number, number]>, b: Array<[number, number]>): number {
  let sum = 0;
  for (const [p, w] of a) for (const [q, x] of b) if (p > q) sum += w * x;
  return sum;
}

/** The weighted median of the places lines lead to, -1 without any. */
function middle(places: number[]): number {
  const p = places.sort((a, b) => a - b);
  if (p.length === 0) return -1;
  const m = p.length >> 1;
  if (p.length % 2 === 1) return p[m]!;
  if (p.length === 2) return (p[0]! + p[1]!) / 2;
  const [left, right] = [p[m - 1]! - p[0]!, p[p.length - 1]! - p[m]!];
  return left + right === 0 ? (p[m - 1]! + p[m]!) / 2 : (p[m - 1]! * right + p[m]! * left) / (left + right);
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

/**
 * Breadth first from the top (or the bottom); joined parts one after the other.
 * With `follow` the starts are taken as they are found going from line to line.
 */
function firstOrder(units: Unit[], near: Near[], count: number, down: boolean, flip: boolean, follow: boolean): number[][] {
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
  const startsOf = (p: number): number[] => {
    const all = units.flatMap((_, i) => (part[i] === p ? [i] : []));
    if (!follow) return all;
    const found = new Set<number>();
    const visit = (u: number): void => {
      found.add(u);
      for (const [o] of [...near[u]!.down, ...near[u]!.up]) if (!found.has(o)) visit(o);
      for (const o of mates.get(units[u]!.cluster) ?? []) if (!found.has(o)) visit(o);
    };
    visit(all[0]!);
    return [...found];
  };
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
    startsOf(p).forEach((i) => {
      if (placed[i]) return;
      if (near[i]![down ? 'up' : 'down'].length > 0) return;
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
