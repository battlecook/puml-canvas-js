/**
 * The way of a line over several ranks: the shortest one through the room the
 * ranks leave for it, like a string pulled tight. Lines without anything in
 * their way come out straight.
 */
export interface Point { n: number; m: number }
/** From `lo` to `hi` along a rank, between the depths `top` and `bottom`. */
export interface Gate { lo: number; hi: number; top: number; bottom: number }

/** Bends between the two ends. */
export function shortestWay(from: Point, to: Point, gates: Gate[]): Point[] {
  const portals = gates.flatMap((g) => [{ lo: g.lo, hi: g.hi, m: g.top }, { lo: g.lo, hi: g.hi, m: g.bottom }]);
  const bends: Point[] = [];
  let at = from;
  let next = 0;
  while (next <= portals.length) {
    // Slopes (along the rank per depth) that pass all gates seen so far.
    let [low, high] = [-Infinity, Infinity];
    let [lowAt, highAt] = [next, next];
    let bend: { point: Point; index: number } | undefined;
    for (let i = next; i <= portals.length; i++) {
      const p = i === portals.length ? { lo: to.n, hi: to.n, m: to.m } : portals[i]!;
      const depth = p.m - at.m;
      if (depth <= 1e-6) continue;
      const [lo, hi] = [(p.lo - at.n) / depth, (p.hi - at.n) / depth];
      if (lo > high + 1e-9) {
        bend = { point: { n: portals[highAt]!.hi, m: portals[highAt]!.m }, index: highAt };
        break;
      }
      if (hi < low - 1e-9) {
        bend = { point: { n: portals[lowAt]!.lo, m: portals[lowAt]!.m }, index: lowAt };
        break;
      }
      if (lo >= low) [low, lowAt] = [lo, i];
      if (hi <= high) [high, highAt] = [hi, i];
    }
    if (!bend) break;
    bends.push(bend.point);
    at = bend.point;
    next = bend.index + 1;
  }
  return bends;
}
