/**
 * Ranks for the nodes of a layered graph such that the lines are as short as
 * possible altogether: `Σ weight · (rank[to] - rank[from])` is the least it can
 * be with every line at least `length` ranks long. The network simplex method of
 * Gansner, Koutsofios, North and Vo, "A Technique for Drawing Directed Graphs".
 */
export interface Link { from: number; to: number; length: number; weight: number }

/** Turns links round where they would close a circle; `count` nodes, searched in their order. */
export function breakCycles(count: number, links: Link[]): void {
  const state = new Uint8Array(count);
  const out: Link[][] = Array.from({ length: count }, () => []);
  for (const l of links) out[l.from]!.push(l);
  const visit = (v: number): void => {
    state[v] = 1;
    for (const l of [...out[v]!]) {
      if (l.from !== v) continue;
      if (state[l.to] === 0) visit(l.to);
      else if (state[l.to] === 1) [l.from, l.to] = [l.to, l.from];
    }
    state[v] = 2;
  };
  for (let v = 0; v < count; v++) if (state[v] === 0) visit(v);
}

/** Ranks from 0; the links must not close a circle. Parts that are not joined all start at 0. */
export function rankNodes(count: number, links: Link[]): number[] {
  const rank = new Array<number>(count).fill(0);
  const around: Link[][] = Array.from({ length: count }, () => []);
  for (const l of links) {
    around[l.from]!.push(l);
    around[l.to]!.push(l);
  }
  const seen = new Uint8Array(count);
  for (let s = 0; s < count; s++) {
    if (seen[s]) continue;
    const part = [s];
    seen[s] = 1;
    for (let i = 0; i < part.length; i++) {
      for (const l of around[part[i]!]!) {
        const other = l.from === part[i] ? l.to : l.from;
        if (seen[other]) continue;
        seen[other] = 1;
        part.push(other);
      }
    }
    part.sort((a, b) => a - b);
    solve(part, part.flatMap((v) => around[v]!.filter((l) => l.from === v)), around, rank);
  }
  return rank;
}

function solve(part: number[], links: Link[], around: Link[][], rank: number[]): void {
  // As high up as the links allow.
  const open = new Map(part.map((v) => [v, around[v]!.filter((l) => l.to === v).length]));
  const queue = part.filter((v) => open.get(v) === 0);
  for (let i = 0; i < queue.length; i++) {
    for (const l of around[queue[i]!]!) {
      if (l.from !== queue[i]) continue;
      rank[l.to] = Math.max(rank[l.to]!, rank[l.from]! + l.length);
      open.set(l.to, open.get(l.to)! - 1);
      if (open.get(l.to) === 0) queue.push(l.to);
    }
  }
  const slack = (l: Link): number => rank[l.to]! - rank[l.from]! - l.length;

  // A tree of links that are as short as they may be.
  const tree = new Set<Link>();
  const reached = new Set<number>();
  const grow = (from: number): void => {
    reached.add(from);
    const next = [from];
    while (next.length > 0) {
      const v = next.shift()!;
      for (const l of around[v]!) {
        const other = l.from === v ? l.to : l.from;
        if (reached.has(other) || slack(l) !== 0) continue;
        reached.add(other);
        tree.add(l);
        next.push(other);
      }
    }
  };
  grow(part[0]!);
  while (reached.size < part.length) {
    let best: Link | undefined;
    for (const l of links) if (reached.has(l.from) !== reached.has(l.to) && (!best || slack(l) < slack(best))) best = l;
    if (!best) break;
    const by = reached.has(best.from) ? slack(best) : -slack(best);
    for (const v of reached) rank[v]! += by;
    tree.add(best);
    grow(reached.has(best.from) ? best.to : best.from);
  }

  /** The nodes on the side of `cut` where its start is, once it is taken out of the tree. */
  const tailSide = (cut: Link): Set<number> => {
    const side = new Set([cut.from]);
    const next = [cut.from];
    while (next.length > 0) {
      const v = next.pop()!;
      for (const l of around[v]!) {
        if (l === cut || !tree.has(l)) continue;
        const other = l.from === v ? l.to : l.from;
        if (!side.has(other)) {
          side.add(other);
          next.push(other);
        }
      }
    }
    return side;
  };
  /** What the total changes by per rank when the start of a link in the tree moves down, for all of them at once. */
  const values = (): Map<Link, number> => {
    const near = new Map<number, Link[]>(part.map((v) => [v, []]));
    for (const l of tree) {
      near.get(l.from)!.push(l);
      near.get(l.to)!.push(l);
    }
    const sum = new Map<number, number>();
    const up = new Map<number, Link>();
    const order = [part[0]!];
    for (const v of order) {
      sum.set(v, around[v]!.reduce((n, l) => n + (l.from === v ? l.weight : -l.weight), 0));
      for (const l of near.get(v)!) {
        if (l === up.get(v)) continue;
        const other = l.from === v ? l.to : l.from;
        up.set(other, l);
        order.push(other);
      }
    }
    const out = new Map<Link, number>();
    for (let i = order.length - 1; i > 0; i--) {
      const v = order[i]!;
      const l = up.get(v)!;
      const parent = l.from === v ? l.to : l.from;
      out.set(l, l.from === v ? sum.get(v)! : -sum.get(v)!);
      sum.set(parent, sum.get(parent)! + sum.get(v)!);
    }
    return out;
  };
  for (let round = 0; round < 40 + links.length * 4; round++) {
    let changed = false;
    const value = values();
    for (const l of [...tree]) {
      if (value.get(l)! >= 0) continue;
      const side = tailSide(l);
      let enter: Link | undefined;
      for (const e of links) if (!side.has(e.from) && side.has(e.to) && (!enter || slack(e) < slack(enter))) enter = e;
      if (!enter) continue;
      const by = slack(enter);
      for (const v of side) rank[v]! -= by;
      tree.delete(l);
      tree.add(enter);
      changed = true;
      break;
    }
    if (!changed) break;
  }

  const least = Math.min(...part.map((v) => rank[v]!));
  for (const v of part) rank[v]! -= least;
  balance(part, around, rank);
}

/** Nodes that may as well be on another rank go to the least crowded one. */
function balance(part: number[], around: Link[][], rank: number[]): void {
  const last = Math.max(...part.map((v) => rank[v]!));
  const crowd = new Array<number>(last + 1).fill(0);
  for (const v of part) crowd[rank[v]!]!++;
  for (const v of part) {
    let [low, high, pull] = [0, last, 0];
    for (const l of around[v]!) {
      if (l.to === v) {
        low = Math.max(low, rank[l.from]! + l.length);
        pull += l.weight;
      } else {
        high = Math.min(high, rank[l.to]! - l.length);
        pull -= l.weight;
      }
    }
    if (pull !== 0) continue;
    let best = low;
    for (let r = low + 1; r <= high; r++) if (crowd[r]! < crowd[best]!) best = r;
    if (best > high || crowd[best]! >= crowd[rank[v]!]!) continue;
    crowd[rank[v]!]!--;
    crowd[best]!++;
    rank[v] = best;
  }
}
