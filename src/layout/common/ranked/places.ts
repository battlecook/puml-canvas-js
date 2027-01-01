import { centre, straighten, type Apart, type Pull } from '../straighten.js';

/**
 * Places along the ranks: lines as straight as the order allows, by the network
 * simplex method on the graph of the distances (Gansner et al., section 4).
 * The borders of the clusters are variables like the nodes.
 */
export interface PlaceInput {
  rows: number[][];
  /** Extent of each vertex along its rank. */
  extent: number[];
  /** What of it is drawn. */
  ink: number[];
  /** Points of lines on their way; the page does not get wider for them. */
  passing: boolean[];
  /** The innermost cluster around each vertex, -1 outside. */
  home: number[];
  clusters: Array<{
    parent: number;
    /** First and last rank. */
    span: readonly [number, number];
    start: number; end: number;
    /** Smallest extent, for the title. */
    least: number;
    /** What clusters in it need on top of `start` and `end`. */
    around: number;
  }>;
  pulls: Pull[];
  /** Pairs with a distance of their own. */
  aparts: Apart[];
  gap(a: number, b: number): number;
  /** Room between the border of a cluster and what is next to it. */
  beside(vertex: number): number;
  /** Inside the border of the cluster `c`. */
  within(vertex: number, c: number): { start: number; end: number };
}

/** Room between clusters side by side. */
export const CLUSTER_GAP = 24;
/** Least room between the border of a cluster and an element outside. */
export const AROUND = 8;
/** Frames may reach this far into the margin of the page. */
export const EDGE = 1;
const TIGHT = 64;
const PAGE = 0.05;

export function placeRows(input: PlaceInput): { center: number[]; borders: Array<[number, number]>; extent: number } {
  const { rows, extent, home, clusters } = input;
  const count = extent.length;
  if (count === 0) return { center: [], borders: [], extent: 0 };
  const left = (c: number): number => count + c * 2;
  const right = (c: number): number => count + c * 2 + 1;
  const page = [count + clusters.length * 2, count + clusters.length * 2 + 1] as const;
  const aparts: Apart[] = [...input.aparts];
  const pulls: Pull[] = [...input.pulls];
  const chain = (c: number): number[] => {
    const out: number[] = [];
    for (let k = c; k >= 0; k = clusters[k]!.parent) out.unshift(k);
    return out;
  };
  const chains = home.map(chain);
  const half = (v: number): number => extent[v]! / 2;

  const pairs = new Set<string>();
  const apartOnce = (a: number, b: number, apart: number): void => {
    const key = `${a},${b}`;
    if (pairs.has(key)) return;
    pairs.add(key);
    aparts.push({ a, b, apart });
  };
  const outer = (v: number, common: number): number | undefined => chains[v]![common];
  rows.forEach((row) => row.forEach((v, i) => {
    const before = row[i - 1];
    const mine = chains[v]!;
    let common = 0;
    if (before !== undefined) {
      const other = chains[before]!;
      while (common < mine.length && mine[common] === other[common]) common++;
      aparts.push({ a: before, b: v, apart: half(before) + half(v) + input.gap(before, v) });
      const [p, q] = [outer(before, common), outer(v, common)];
      if (p !== undefined && q !== undefined) apartOnce(right(p), left(q), CLUSTER_GAP);
      else if (p !== undefined) aparts.push({ a: right(p), b: v, apart: input.beside(v) + half(v) });
      else if (q !== undefined) aparts.push({ a: before, b: left(q), apart: input.beside(before) + half(before) });
    }
    const next = row[i + 1];
    // The outermost elements of a cluster keep its borders away.
    for (const c of mine) {
      const room = input.within(v, c);
      if (before === undefined || !chains[before]!.includes(c)) aparts.push({ a: left(c), b: v, apart: room.start + half(v) });
      if (next === undefined || !chains[next]!.includes(c)) aparts.push({ a: v, b: right(c), apart: room.end + half(v) });
    }
  }));
  for (const row of rows) {
    const own = row.filter((v) => !input.passing[v]);
    if (own.length === 0) continue;
    const [first, last] = [own[0]!, own[own.length - 1]!];
    aparts.push({ a: page[0], b: first, apart: half(first) }, { a: last, b: page[1], apart: half(last) });
  }
  // A cluster may have a rank without anything on it.
  const heads = new Map<number, number[]>();
  clusters.forEach((c, i) => {
    aparts.push({ a: left(i), b: right(i), apart: c.least });
    if (c.parent >= 0) {
      const p = clusters[c.parent]!;
      aparts.push(
        { a: left(c.parent), b: left(i), apart: p.start + p.around }, { a: right(i), b: right(c.parent), apart: p.end + p.around });
    } else aparts.push({ a: page[0], b: left(i), apart: 0 }, { a: right(i), b: page[1], apart: 0 });
    pulls.push({ from: left(i), to: right(i), shift: c.least, weight: TIGHT });
    heads.set(c.parent, [...heads.get(c.parent) ?? [], i]);
  });
  // Clusters on ranks in common that never stand directly side by side.
  const firstAt = new Map<string, number>();
  rows.forEach((row, r) => row.forEach((v, i) => chains[v]!.forEach((c) => {
    if (!firstAt.has(`${c}:${r}`)) firstAt.set(`${c}:${r}`, i);
  })));
  for (const list of heads.values()) {
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      const [lo, hi] = [Math.max(clusters[a]!.span[0], clusters[b]!.span[0]), Math.min(clusters[a]!.span[1], clusters[b]!.span[1])];
      for (let r = lo; r <= hi; r++) {
        const [p, q] = [firstAt.get(`${a}:${r}`), firstAt.get(`${b}:${r}`)];
        if (p === undefined || q === undefined) continue;
        const [l, m] = p < q ? [a, b] : [b, a];
        if (!pairs.has(`${right(m)},${left(l)}`)) apartOnce(right(l), left(m), CLUSTER_GAP);
        return;
      }
    }));
  }
  pulls.push({ from: page[0], to: page[1], shift: 0, weight: PAGE });

  const start = earliest(count + clusters.length * 2 + 2, aparts);
  const x = straighten(start, pulls, aparts);
  centre(x, count, pulls, aparts.filter((s) => s.a !== page[0] && s.b !== page[1]));
  const own = rows.flat().filter((v) => !input.passing[v]);
  const zero = Math.min(
    ...own.map((v) => x[v]! - input.ink[v]! / 2), ...clusters.map((_, c) => x[left(c)]! + EDGE));
  const end = Math.max(...own.map((v) => x[v]! + input.ink[v]! / 2), ...clusters.map((_, c) => x[right(c)]! - EDGE));
  return {
    center: x.slice(0, count).map((v) => v - zero),
    borders: clusters.map((_, c) => [x[left(c)]! - zero, x[right(c)]! - zero]),
    extent: end - zero,
  };
}

/** Everything as far to the left as the distances allow. */
function earliest(count: number, aparts: Apart[]): number[] {
  const x = new Array<number>(count).fill(0);
  const out: Apart[][] = Array.from({ length: count }, () => []);
  const open = new Array<number>(count).fill(0);
  for (const s of aparts) {
    out[s.a]!.push(s);
    open[s.b]!++;
  }
  const queue = x.map((_, i) => i).filter((i) => open[i] === 0);
  for (let i = 0; i < queue.length; i++) {
    for (const s of out[queue[i]!]!) {
      x[s.b] = Math.max(x[s.b]!, x[s.a]! + s.apart);
      if (--open[s.b]! === 0) queue.push(s.b);
    }
  }
  if (queue.length < count) throw new Error('The order of the clusters contradicts itself');
  return x;
}
