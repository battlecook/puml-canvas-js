import { isOrtho } from '../routes.js';
import { labelBlock } from '../labels.js';
/**
 * Layout of elements in clusters in the way of Graphviz's `dot`: ranks for the
 * whole drawing, an order with few crossings, then places that keep the lines
 * straight. Written after Gansner, Koutsofios, North and Vo, "A Technique for
 * Drawing Directed Graphs" (1993), and what the drawings of PlantUML look like.
 */
import type { ClassRelationship } from '../../../ast/class.js';
import { flatGap, isSameRank } from '../rows.js';
import { anchorOffset, type BoxSize, type Insets, type NodeCenter, type Position } from '../types.js';
import { orderRanks, type Segment, type Vertex } from './order.js';
import { AROUND, CLUSTER_GAP, placeRows, placeRowsBackwards } from './places.js';
import { shortestWay, type Gate } from './route.js';
import { breakCycles, rankNodes, type Link } from './ranks.js';
import type { DrawableEdge } from '../../class/sugiyama.js';
import type { Apart, Pull } from '../straighten.js';

export interface Group {
  key: string;
  parent: string | undefined;
  /** Room inside the border; the title is part of the upper one. */
  pad: Insets;
  minWidth: number;
  /** What clusters in it need on top of `pad`. */
  around: number;
}

export interface RankedInput {
  /** Elements in the order of the source, with the cluster around them. */
  nodes: Array<{ id: string; parent: string | undefined }>;
  groups: Group[];
  sizes: ReadonlyMap<string, BoxSize>;
  /** The ends are nodes or groups. */
  rels: ClassRelationship[];
  /** Where in a box a line ends, from its middle. */
  attach: ReadonlyMap<ClassRelationship, { source?: Position; target?: Position }>;
  direction: 'TB' | 'LR';
  gaps: { node: number; rank: number };
  /** Elements without lines next to each other and not in a square. */
  oneRow: boolean;
  /** Elements alone on the first or last rank of their cluster, such as ports. */
  pins: ReadonlyMap<string, 'first' | 'last'>;
  /** Elements that come first: drawings of their own. */
  early: ReadonlySet<string>;
}

export interface RankedLayout {
  positions: Map<string, Position>;
  sizes: Map<string, BoxSize>;
  centers: Map<string, NodeCenter>;
  drawable: DrawableEdge[];
  width: number;
  height: number;
}

/** Width of a line on its way past a rank. */
const LANE = 35;
/** Next to labels between the ranks. */
const LABEL_GAP = 5;
const LABEL_ROOM = 4;
/** What a line keeps away from the elements it passes. */
const CLEAR = 17;
/** From the top of a label to the line within a rank below it. */
const OVER = 3.5;
/** Room around the elements in a cluster, inside of what a line to the cluster leads to. */
const INNER = 16;
/** Lines weigh more the longer they are: ends, then the pieces in between. */
const PULL = [1, 1, 8] as const;
/** Too little to matter unless everything else is equal. */
const LEAN = 0.01;
/** A line between clusters may run upwards, but only if much else gets shorter. */
const UPWARDS = 10;
/** Whether something stands next to a line. */
/** Lines with room for a label. Labels of level and upright lines get none. */
const named = (l: Line): boolean => Boolean(l.rel.label || l.rel.note) && !isOrtho();

/** Ranks an arrow spans: one less than its dashes, so `--->` is one longer than `-->`. */
const rankSpan = (rel: ClassRelationship): number =>
  Math.max(1, (rel.arrowToken.match(/[-.=~]/g) ?? []).length - 1);

interface Line {
  rel: ClassRelationship;
  /** Vertices, the upper (or left) one first. */
  from: number; to: number;
  /** Turned round: `from` is the target. */
  turned: boolean;
  flat: boolean;
  length: number;
}

export function layoutRanked(input: RankedInput): RankedLayout {
  const { sizes, direction, gaps } = input;
  const lr = direction === 'LR';
  const groupIndex = new Map(input.groups.map((g, i) => [g.key, i]));
  const parents = input.groups.map((g) => (g.parent === undefined ? -1 : groupIndex.get(g.parent)!));
  const homeOf = (parent: string | undefined): number => (parent === undefined ? -1 : groupIndex.get(parent)!);

  // The vertices: elements, and a point in every cluster that a line leads to.
  const linked = new Set(input.rels.flatMap((r) => [r.source, r.target]));
  const names: string[] = [];
  const home: number[] = [];
  const index = new Map<string, number>();
  const add = (name: string, h: number): number => {
    index.set(name, names.length);
    names.push(name);
    home.push(h);
    return names.length - 1;
  };
  // Elements without lines stand in rows below each other, if there are more than two.
  const rowsOf = new Map<string | undefined, string[]>();
  for (const n of input.nodes) {
    if (linked.has(n.id) || sizes.get(n.id)!.inset) continue;
    rowsOf.set(n.parent, [...rowsOf.get(n.parent) ?? [], n.id]);
  }
  const loose = input.oneRow ? [] : [...rowsOf.values()].filter((ids) => ids.length > 2);
  const flatRels = input.rels.filter(isSameRank);
  const inFlat = new Set([
    ...flatRels.filter((r) => r.direction === 'left').reverse().flatMap((r) => [r.target, r.source]),
    ...flatRels.filter((r) => r.direction !== 'left').flatMap((r) => [r.source, r.target]),
  ]);
  // The ends of lines that lead up or to the left come first, the last of these lines at the front.
  const ahead = new Set([
    ...input.rels.filter((r) => r.direction === 'left' || r.direction === 'up' || r.inverted === true).reverse()
      .flatMap((r) => (r.direction === 'left' ? [r.target, r.source] : r.direction === 'up' ? [r.target] : [])),
    ...inFlat,
  ]);
  const level = new Set(input.rels.filter((r) => isSameRank(r)).flatMap((r) => [r.source, r.target]));
  // Then those of rows, those on the page, and cluster by cluster.
  const first = [...ahead, ...loose.flatMap((ids) => {
    const per = Math.ceil(Math.sqrt(ids.length));
    return ids.filter((_, i) => i % per > 0 || i + 1 < ids.length && (i + 1) % per > 0);
  })];
  for (const n of input.nodes) if (input.early.has(n.id) && !ahead.has(n.id)) first.push(n.id);
  const turn = new Map([...first].map((id, i) => [id, i]));
  const inner = [undefined, ...input.groups.map((g) => g.key)];
  const place = new Map(inner.map((key, i) => [key, i]));
  const sorted = [...input.nodes].sort((a, b) =>
    (turn.get(a.id) ?? Infinity) - (turn.get(b.id) ?? Infinity) || place.get(a.parent)! - place.get(b.parent)!);
  for (const n of sorted) add(n.id, homeOf(n.parent));
  const points = new Set<number>();
  for (const g of input.groups) if (linked.has(g.key)) points.add(add(g.key, groupIndex.get(g.key)!));
  const pointed = input.groups.map((g) => linked.has(g.key));

  const chain = (h: number): number[] => {
    const out: number[] = [];
    for (let c = h; c >= 0; c = parents[c]!) out.unshift(c);
    return out;
  };
  const real = names.length;

  const given = input.rels.map((rel): Line => {
    const [flat, back] = [isSameRank(rel), rel.direction === 'up' || rel.direction === 'left'];
    const [a, b] = [index.get(rel.source)!, index.get(rel.target)!];
    return { rel, from: back ? b : a, to: back ? a : b, turned: back, flat, length: flat ? 0 : rankSpan(rel) };
  });
  // Those written the other way round come first, the last of them at the front.
  const inverted = (l: Line): boolean => l.turned || l.rel.inverted === true;
  const lines = [...given.filter(inverted).reverse(), ...given.filter((l) => !inverted(l))];

  const grid: Array<{ from: number; to: number; flat: boolean }> = [];
  for (const names of loose) {
    const ids = names.map((id) => index.get(id)!);
    const per = Math.ceil(Math.sqrt(ids.length));
    ids.forEach((v, i) => {
      if (i % per > 0) grid.push({ from: ids[i - 1]!, to: v, flat: true });
      else if (i > 0) grid.push({ from: ids[i - per]!, to: v, flat: false });
    });
  }

  const rank = assignRanks(real, home, parents, lines, grid, names.map((name) => input.pins.get(name)));
  // Labels get ranks of their own halfway between the boxes.
  const steps = lines.some((l) => named(l) && rank[l.from] !== rank[l.to]) ? 2 : 1;
  const sourceTurn = new Map(input.nodes.map((n, i) => [n.id, i]));
  /** Empty clusters are last. */
  const turnOf = (v: number): number => (sourceTurn.get(names[v]!) ?? 1e9) + (sizes.get(names[v]!)?.inset ? 1e6 : 0);
  const vertices: Vertex[] = names.map((_, v) => ({ rank: rank[v]! * steps, home: home[v]!, turn: turnOf(v), risen: !level.has(names[v]!) }));
  for (const l of lines) {
    if (rank[l.from]! > rank[l.to]!) [l.from, l.to, l.turned] = [l.to, l.from, !l.turned];
    l.flat = rank[l.from] === rank[l.to];
  }
  // The lines of an element fan out in the order of their other ends.
  lines.sort((a, b) => a.from - b.from || a.to - b.to);

  // Lines over several ranks go by way of a point on each rank in between.
  const labels = new Map<number, { w: number; h: number }>();
  const segments: Array<Segment & { line: Line; first: boolean; last: boolean }> = [];
  /** Lines without labels between the same ends share their way, side by side. */
  const bundles = new Map<string, Line[]>();
  const wayOf = new Map<Line, number[]>();
  const bundleAt = new Map<number, Line[]>();
  const drawable = new Map<Line, DrawableEdge>();
  for (const l of lines) {
    const id = (v: number): string => names[v]!;
    const edge: DrawableEdge = { rel: l.rel, fromId: id(l.from), toId: id(l.to), reversed: l.turned, waypoints: [] };
    drawable.set(l, edge);
    if (l.flat) continue;
    const key = named(l) ? '' : `${l.from},${l.to}`;
    const mates = bundles.get(key);
    if (key && mates) {
      mates.push(l);
      wayOf.set(l, wayOf.get(mates[0]!)!);
      for (const g of segments) if (g.line === mates[0]) g.weight++;
      continue;
    }
    const bundle = [l];
    if (key) bundles.set(key, bundle);
    const way: number[] = [];
    wayOf.set(l, way);
    const [top, bottom] = [vertices[l.from]!.rank, vertices[l.to]!.rank];
    const [a, b] = [chain(home[l.from]!), chain(home[l.to]!)];
    let shared = -1;
    for (let i = 0; i < a.length && a[i] === b[i]; i++) shared = a[i]!;
    let last = l.from;
    for (let r = top + 1; r < bottom; r++) {
      const v = add(`~${names.length}`, shared);
      vertices.push({ rank: r, home: shared, turn: 1e9, passing: true });
      way.push(v);
      bundleAt.set(v, bundle);
      segments.push({ from: last, to: v, weight: 1, line: l, first: last === l.from, last: false });
      last = v;
    }
    segments.push({ from: last, to: l.to, weight: 1, line: l, first: last === l.from, last: true });
    if (named(l) && way.length > 0) {
      edge.labelPoint = names[way[Math.floor((way.length - 1) / 2)]!]!;
      labels.set(index.get(edge.labelPoint)!, labelBlock(l.rel, 13, lr ? 0 : LABEL_ROOM)!);
    }
  }

  // From left to right the first of a rank is at the bottom, except on the page.
  // Across the border of a cluster they only count by the order they are written in.
  const flats = [...given.filter((l) => l.flat && l.from !== l.to && (home[l.from] === home[l.to] || points.has(l.from) || points.has(l.to))), ...grid.filter((g) => g.flat)]
    .map(({ from, to }) => (lr && home[from]! < 0 ? { from: to, to: from } : { from, to }));
  const columns = grid.filter((g) => !g.flat);
  const rows = orderRanks({
    vertices, flats, parents, flip: lr, leading: sorted.filter((n) => ahead.has(n.id)).length,
    segments: [...segments, ...columns.flatMap((g) => (vertices[g.to]!.rank - vertices[g.from]!.rank === 1 ? [{ ...g, weight: 1 }] : []))],
  });
  if (lr) for (const row of rows) row.reverse();
  const seat = new Map(rows.flatMap((row) => row.map((v, i) => [v, i] as const)));

  // Names around symbols do not count between neighbours in a row.
  const boxed = names.map((name, v): BoxSize => {
    if (points.has(v)) return { w: 1, h: 1 };
    if (v >= real) {
      const wide = LANE * bundleAt.get(v)!.length;
      return labels.get(v) ?? (lr ? { w: 0, h: wide } : { w: wide, h: 0 });
    }
    const s = sizes.get(name)!;
    return inFlat.has(name) && s.tight ? { ...s, ...s.tight, ink: s.tight.w } : s;
  });
  const across = boxed.map((s) => (lr ? s.h : s.w));
  const along = boxed.map((s) => (lr ? s.w : s.h));
  /** The line passes left of its label, or below it in LR mode. */
  const lineAt = (v: number): number => (labels.has(v) ? (lr ? across[v]! / 2 : -across[v]! / 2) : 0);
  const portOf = (v: number, l: Line): number => {
    if (v >= real) return lineAt(v);
    if (points.has(v)) return 0;
    const at = input.attach.get(l.rel)?.[names[v] === l.rel.source ? 'source' : 'target'];
    return at ? (lr ? at.y : at.x) : lr ? 0 : anchorOffset(boxed[v]!);
  };

  /** Whether a rank lies between those of the elements. */
  const labelled = (r: number): boolean => steps === 2 && r % 2 === 1;

  const pads = input.groups.map((g, i) => {
    const more = pointed[i] ? g.around : 0;
    const { left, top, right, bottom } = g.pad;
    return { left: left + more, top: top + more, right: right + more, bottom: bottom + more };
  });
  const spans = input.groups.map((_, c) => {
    const ranks = vertices.filter((v) => chain(v.home).includes(c)).map((v) => v.rank);
    return [Math.min(...ranks), Math.max(...ranks)] as const;
  });
  const pulls: Pull[] = segments.map((s) => ({
    from: s.from, to: s.to, shift: portOf(s.from, s.line) - portOf(s.to, s.line),
    weight: s.weight * PULL[s.first && s.last ? 0 : s.first || s.last ? 1 : 2],
  }));
  // Of two lines with labels between the same boxes the right one is straight.
  segments.forEach((g, i) => {
    const mine = wayOf.get(g.line)!;
    if (!named(g.line) || mine.length === 0) return;
    const twins = lines.filter((o) => o !== g.line && !o.flat && named(o) && o.from === g.line.from && o.to === g.line.to);
    if (twins.length > 0 && twins.every((o) => seat.get(wayOf.get(o)![0]!)! < seat.get(mine[0]!)!)) pulls[i]!.weight = pulls[i]!.weight! * (1 + LEAN);
  });
  for (const g of columns) pulls.push({ from: g.from, to: g.to, shift: 0, weight: 1 });
  const aparts: Apart[] = [];
  const wide = new Map<string, number>();
  for (const f of [...lines.filter((l) => l.flat), ...grid.filter((g) => g.flat)]) {
    const [a, b] = seat.get(f.from)! < seat.get(f.to)! ? [f.from, f.to] : [f.to, f.from];
    if (a === b) continue;
    const near = seat.get(b)! - seat.get(a)! === 1;
    const gap = 'rel' in f ? flatGap((f as Line).rel, lr, gaps.node) : gaps.node;
    const apart = (across[a]! + across[b]!) / 2 + gap;
    if (near) wide.set(`${a},${b}`, Math.max(wide.get(`${a},${b}`) ?? 0, gap));
    else aparts.push({ a, b, apart });
    pulls.push({ from: a, to: b, shift: apart, weight: 1 });
  }

  const placed = (lr ? placeRowsBackwards : placeRows)({
    rows, extent: across, ink: boxed.map((s, v) => (lr ? across[v]! : s.ink ?? across[v]!)), passing: names.map((_, v) => v >= real && !labels.has(v)), home, pulls, aparts,
    clusters: input.groups.map((g, c) => ({
      parent: parents[c]!, span: spans[c]!,
      start: lr ? pads[c]!.top : pads[c]!.left, end: lr ? pads[c]!.bottom : pads[c]!.right,
      least: lr ? 0 : g.minWidth, around: g.around,
    })),
    gap: (a, b) => {
      const own = wide.get(`${a},${b}`);
      if (own !== undefined) return own;
      if (labelled(vertices[a]!.rank)) return LABEL_GAP;
      if (a >= real || b >= real) return gaps.node;
      return sizes.get(names[a]!)?.inset && sizes.get(names[b]!)?.inset ? Math.min(CLUSTER_GAP, gaps.node) : gaps.node;
    },
    beside: () => AROUND,
    within: (v, c) => {
      const [start, end] = lr ? [pads[c]!.top, pads[c]!.bottom] : [pads[c]!.left, pads[c]!.right];
      if (home[v] !== c) return { start: 0, end: 0 };
      const spare = lr || v >= real ? 0 : (across[v]! - (sizes.get(names[v]!)?.framed ?? across[v]!)) / 2;
      return points.has(v) ? { start: start - INNER, end: end - INNER } : { start: start - spare, end: end - spare };
    },
  });

  const depths = placeRanks({
    rows, along, home, parents, spans, steps, gap: gaps.rank,
    above: lr ? 0 : Math.max(0, ...lines.filter((l) => l.flat && named(l) && vertices[l.from]!.rank === 0)
      .map((l) => OVER + labelBlock(l.rel)!.h)),
    clusters: input.groups.map((g, c) => ({
      lead: lr ? pads[c]!.left : pads[c]!.top, trail: lr ? pads[c]!.right : pads[c]!.bottom, least: lr ? g.minWidth : 0, around: g.around,
    })),
  });

  // The page ends at what is drawn, not at the room around it.
  if (lr && input.groups.length === 0 && real > 0) {
    const at = names.slice(0, real).map((_, v) => ({ m: depths.center[vertices[v]!.rank]!, half: (boxed[v]!.ink ?? along[v]!) / 2 }));
    const [from, to] = [Math.min(...at.map((e) => e.m - e.half)), Math.max(...at.map((e) => e.m + e.half))];
    depths.center = depths.center.map((m) => m - from);
    depths.extent = to - from;
  }

  const positions = new Map<string, Position>();
  const outSizes = new Map<string, BoxSize>();
  const centers = new Map<string, NodeCenter>();
  names.forEach((name, v) => {
    const [n, m] = [placed.center[v]! + lineAt(v), depths.center[vertices[v]!.rank]!];
    const c = lr ? { cx: m, cy: n } : { cx: n, cy: m };
    centers.set(name, c);
    if (v >= real || points.has(v)) return;
    const s = sizes.get(name)!;
    positions.set(name, { x: c.cx - s.w / 2, y: c.cy - s.h / 2 });
  });
  input.groups.forEach((g, c) => {
    const [[a, b], [p, q]] = [placed.borders[c]!, depths.borders[c]!];
    positions.set(g.key, lr ? { x: p, y: a } : { x: a, y: p });
    outSizes.set(g.key, lr ? { w: q - p, h: b - a } : { w: b - a, h: q - p });
  });
  // Lines past others of their row arch over them, the others take the shortest way.
  const half = rows.map((row) => Math.max(0, ...row.map((v) => along[v]! / 2)));
  const point = (name: string, n: number, m: number): string => {
    centers.set(name, lr ? { cx: m, cy: n } : { cx: n, cy: m });
    return name;
  };
  const end = (v: number, l: Line): { n: number; m: number } => ({ n: placed.center[v]! + portOf(v, l), m: depths.center[vertices[v]!.rank]! });
  const lineOf = new Map<number, Line>();
  for (const s of segments) if (s.to >= real) lineOf.set(s.to, s.line);
  const nAt = (l: Line, r: number): number | undefined => {
    const [top, bottom] = [vertices[l.from]!.rank, vertices[l.to]!.rank];
    if (r < top || r > bottom) return undefined;
    const v = r === top ? l.from : r === bottom ? l.to : wayOf.get(l)![r - top - 1]!;
    return placed.center[v]! + portOf(v, l);
  };
  const crossing = (a: Line, b: Line): boolean => {
    let [before, after] = [false, false];
    for (let r = vertices[a.from]!.rank; r <= vertices[a.to]!.rank; r++) {
      const [p, q] = [nAt(a, r), nAt(b, r)];
      if (p === undefined || q === undefined) continue;
      if (p < q - 0.5) before = true;
      if (p > q + 0.5) after = true;
    }
    return before && after;
  };
  /** How far the line at `v` may go to one side. */
  const limit = (l: Line, v: number, side: -1 | 1): number => {
    const row = rows[vertices[v]!.rank]!;
    const here = placed.center[v]! + lineAt(v);
    const own = side > 0 && labels.has(v) && !lr ? across[v]! : labels.has(v) && lr ? across[v]! : 0;
    for (let i = seat.get(v)! + side; i >= 0 && i < row.length; i += side) {
      const u = row[i]!;
      let edge = placed.center[u]! - side * across[u]! / 2;
      let room = Math.max(own, CLEAR);
      if (u >= real) {
        if (crossing(l, lineOf.get(u)!)) continue;
        const mate = bundleAt.get(u)!.length;
        if (!labels.has(u)) edge = placed.center[u]! - side * LANE * (mate - 1) / 2;
        room = own + LABEL_GAP;
      } else {
        const inside = new Set([...chain(home[l.from]!), ...chain(home[l.to]!)]);
        const outer = chain(home[u]!).find((c) => !inside.has(c));
        if (outer !== undefined) {
          const border = placed.borders[outer]![side > 0 ? 0 : 1];
          edge = side > 0 ? Math.min(edge - CLEAR + AROUND, border) : Math.max(edge + CLEAR - AROUND, border);
          room = Math.max(own, AROUND);
        }
      }
      return side > 0 ? Math.max(here, edge - room) : Math.min(here, edge + room);
    }
    return side * Infinity;
  };
  lines.forEach((l, k) => {
    const edge = drawable.get(l)!;
    if (points.has(l.from) || points.has(l.to)) {
      const aim = (v: number): NodeCenter | undefined => (points.has(v) ? centers.get(names[v]!) : undefined);
      const [from, to] = [aim(l.from), aim(l.to)];
      edge.aims = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
    }
    if (l.flat) {
      if (lr) return;
      const beside = given.filter((o) => o.flat && ((o.from === l.from && o.to === l.to) || (o.from === l.to && o.to === l.from)));
      if (beside.length > 1) edge.lane = { index: beside.indexOf(l), count: beside.length };
      const [i, j] = [seat.get(l.from)!, seat.get(l.to)!].sort((p, q) => p - q) as [number, number];
      const between = rows[vertices[l.from]!.rank]!.slice(i, j + 1).filter((v) => v < real);
      if (between.length <= 2) return;
      edge.waypoints = [point(`~arch${k}`, (placed.center[l.from]! + placed.center[l.to]!) / 2,
        Math.min(...between.map((v) => depths.center[vertices[v]!.rank]! - along[v]! / 2)) - 10 - 12 * (between.length - 1))];
      return;
    }
    const way = wayOf.get(l)!;
    const gates = way.map((v): Gate => {
      const r = vertices[v]!.rank;
      const hi = Math.min(limit(l, v, 1), Math.max(placed.extent, placed.center[v]!));
      return { lo: Math.min(hi, Math.max(0, limit(l, v, -1))), hi, top: depths.center[r]! - half[r]!, bottom: depths.center[r]! + half[r]! };
    });
    const [from, to] = [end(l.from, l), end(l.to, l)];
    let bends = shortestWay(from, to, gates);
    const bundle = bundles.get(`${l.from},${l.to}`);
    if (!named(l) && bundle && bundle.length > 1) {
      const lane = (bundle.indexOf(l) - (bundle.length - 1) / 2) * LANE;
      if (bends.length === 0) bends = [0.25, 0.5, 0.75].map((t) => ({ n: from.n + (to.n - from.n) * t, m: from.m + (to.m - from.m) * t }));
      bends = bends.map((p) => {
        const t = (p.m - from.m) / (to.m - from.m);
        return { n: p.n + lane * 3 * t * (1 - t), m: p.m };
      });
    } else if (bends.length === 0 && named(l) && way.length > 0) {
      // Two labels between the same boxes are not on the same straight line.
      const twins = lines.filter((o) => !o.flat && o.from === l.from && o.to === l.to);
      if (twins.length > 1) {
        const v = index.get(edge.labelPoint!)!;
        bends = [{ n: placed.center[v]! + lineAt(v), m: depths.center[vertices[v]!.rank]! }];
      }
    }
    edge.waypoints = bends.map((p, i) => point(`~bend${k}:${i}`, p.n, p.m));
  });
  return {
    positions, sizes: outSizes, centers, drawable: given.map((l) => drawable.get(l)!),
    width: lr ? depths.extent : placed.extent, height: lr ? placed.extent : depths.extent,
  };
}

/**
 * Ranks, first inside the innermost clusters. A cluster then moves as a whole
 * while the ranks around it are found.
 */
function assignRanks(
  count: number, home: number[], parents: number[], lines: Line[], grid: Array<{ from: number; to: number; flat: boolean }>,
  pins: Array<'first' | 'last' | undefined>,
): number[] {
  const rank = new Array<number>(count).fill(0);
  const chainOf = (h: number): number[] => {
    const out = [-1];
    for (let c = h; c >= 0; c = parents[c]!) out.splice(1, 0, c);
    return out;
  };
  const chains = home.map(chainOf);
  const solve = (owner: number): void => {
    parents.forEach((p, c) => { if (p === owner) solve(c); });
    const depth = owner < 0 ? 0 : chains.find((c) => c.includes(owner))!.indexOf(owner);
    // The units: elements on this level, and clusters as a whole.
    const unit = new Map<string, number>();
    const unitOf = new Array<number>(count).fill(-1);
    for (let v = 0; v < count; v++) {
      if (chains[v]![depth] !== owner) continue;
      const inner = chains[v]![depth + 1];
      const key = inner === undefined ? `v${v}` : `c${inner}`;
      if (!unit.has(key)) unit.set(key, unit.size);
      unitOf[v] = unit.get(key)!;
    }
    const alone = (v: number): boolean => chains[v]!.length === depth + 1;
    const here = lines.filter((l) => unitOf[l.from]! >= 0 && unitOf[l.to]! >= 0 && unitOf[l.from] !== unitOf[l.to]);
    const same = Array.from({ length: unit.size }, (_, i) => i);
    const find = (i: number): number => (same[i] === i ? i : (same[i] = find(same[i]!)));
    const strict: Array<{ from: number; to: number }> = here.filter((l) => !l.flat && alone(l.from) && alone(l.to))
      .map((l) => ({ from: unitOf[l.from]!, to: unitOf[l.to]! }));
    const leads = (from: number, to: number): boolean => {
      const seen = new Set([from]);
      for (const v of seen) {
        for (const s of strict) {
          if (find(s.from) !== v) continue;
          if (find(s.to) === to) return true;
          seen.add(find(s.to));
        }
      }
      return false;
    };
    const join = (a: number, b: number): void => {
      const [p, q] = [find(a), find(b)];
      if (p !== q && !leads(p, q) && !leads(q, p)) same[Math.max(p, q)] = Math.min(p, q);
    };
    const pinned = (l: Line): boolean => pins[l.from] !== pins[l.to];
    // Lines within a rank join their ends. Where other lines contradict that, they only keep the target from rising above the source.
    const level = here.filter((l) => l.flat && !pinned(l) && alone(l.from) && alone(l.to));
    const loosened = contradicted(unit.size, strict, level.map((l) => [unitOf[l.from]!, unitOf[l.to]!]));
    for (const [i, l] of level.entries()) if (!loosened[i]) join(unitOf[l.from]!, unitOf[l.to]!);
    const loose = new Set(level.filter((_, i) => loosened[i]));
    for (const g of grid) if (g.flat && unitOf[g.from]! >= 0 && unitOf[g.to]! >= 0 && alone(g.from) && alone(g.to)) join(unitOf[g.from]!, unitOf[g.to]!);

    for (const side of ['first', 'last'] as const) {
      const all = pins.flatMap((p, v) => (p === side && unitOf[v]! >= 0 && alone(v) ? [unitOf[v]!] : []));
      for (const u of all.slice(1)) join(all[0]!, u);
    }

    const links: Link[] = [];
    const soft: Link[] = [];
    let extra = unit.size;
    // Of equally good ranks those count that come of taking lines out of elements first, then out of cluster by cluster.
    const source = (l: Line): number => (alone(l.from) ? -1 : chains[l.from]![depth + 1]!);
    for (const l of [...here].sort((p, q) => source(p) - source(q))) {
      const [a, b] = [find(unitOf[l.from]!), find(unitOf[l.to]!)];
      if (a === b) continue;
      if (alone(l.from) && alone(l.to)) {
        links.push({ from: a, to: b, length: l.length, weight: loose.has(l) ? 0 : 1 });
        continue;
      }
      // `extra` is above both ends; it costs more the further `to` is above its place.
      const length = l.length + rank[l.from]! - rank[l.to]!;
      soft.push(
        { from: extra, to: a, length: Math.max(0, -length), weight: UPWARDS },
        { from: extra, to: b, length: Math.max(0, length), weight: 1 });
      extra++;
    }
    for (const g of grid) {
      if (!g.flat && unitOf[g.from]! >= 0 && unitOf[g.to]! >= 0 && alone(g.from) && alone(g.to)) {
        links.push({ from: find(unitOf[g.from]!), to: find(unitOf[g.to]!), length: 1, weight: 1 });
      }
    }
    pins.forEach((p, v) => {
      if (!p || unitOf[v]! < 0 || !alone(v)) return;
      for (let u = 0; u < unit.size; u++) {
        const [a, b] = [find(unitOf[v]!), find(u)];
        if (a !== b) links.push(p === 'first' ? { from: a, to: b, length: 1, weight: 0 } : { from: b, to: a, length: 1, weight: 0 });
      }
    });
    breakCycles(unit.size, links);
    const found = rankNodes(extra, [...links, ...soft]);
    const [own, joined] = [new Map<number, number>(), new Map<number, number[]>()];
    // Parts that are not joined begin on the first rank, helpers aside.
    const group = Array.from({ length: extra }, (_, i) => i);
    const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)));
    for (const l of [...links, ...soft]) group[root(l.from)] = root(l.to);
    for (let u = 0; u < unit.size; u++) joined.set(root(find(u)), [...joined.get(root(find(u))) ?? [], u]);
    for (const units of joined.values()) {
      const least = Math.min(...units.map((u) => found[find(u)]!));
      for (const u of units) own.set(u, found[find(u)]! - least);
    }
    for (let v = 0; v < count; v++) if (unitOf[v]! >= 0) rank[v]! += own.get(unitOf[v]!)!;
  };
  solve(-1);
  return rank;
}

/** Which of the groups joined by `pairs` have one member above another; for each pair. */
function contradicted(count: number, strict: Array<{ from: number; to: number }>, pairs: Array<[number, number]>): boolean[] {
  const group = Array.from({ length: count }, (_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)));
  for (const [a, b] of pairs) group[root(a)] = root(b);
  const links = strict.map((l): Link => ({ ...l, length: 1, weight: 1 }));
  breakCycles(count, links);
  const next = new Map<number, number[]>();
  for (const l of links) next.set(root(l.from), [...next.get(root(l.from)) ?? [], root(l.to)]);
  const around = new Map<number, boolean>();
  return pairs.map(([a]) => {
    const start = root(a);
    if (!around.has(start)) {
      const seen = new Set(next.get(start) ?? []);
      for (const v of seen) for (const n of next.get(v) ?? []) seen.add(n);
      around.set(start, seen.has(start));
    }
    return around.get(start)!;
  });
}

/** Where the ranks are, and the borders of the clusters across them. */
function placeRanks(input: {
  rows: number[][]; along: number[]; home: number[]; parents: number[]; spans: Array<readonly [number, number]>;
  steps: number; gap: number;
  /** What the first rank needs above its middle. */
  above: number;
  clusters: Array<{ lead: number; trail: number; least: number; around: number }>;
}): { center: number[]; borders: Array<[number, number]>; extent: number } {
  const { rows, along, home, parents, spans, steps, clusters } = input;
  const half = rows.map((row) => Math.max(0, ...row.map((v) => along[v]! / 2)));
  // How far a cluster reaches above the middle of its first rank and below that of its last.
  const lead = clusters.map((c) => c.lead);
  const trail = clusters.map((c) => c.trail);
  const reach = (c: number, side: 0 | 1): number => {
    const r = spans[c]![side];
    let far = 0;
    for (const v of rows[r]!) if (home[v] === c) far = Math.max(far, along[v]! / 2);
    far += side === 0 ? lead[c]! : trail[c]!;
    parents.forEach((p, k) => {
      if (p === c && spans[k]![side] === r) far = Math.max(far, reach(k, side) + (side === 0 ? lead[c]! : trail[c]!) + input.clusters[c]!.around);
    });
    return far;
  };
  const compute = (): number[] => {
    const up = rows.map((_, r) => Math.max(half[r]!, ...clusters.map((_c, c) => (spans[c]![0] === r ? reach(c, 0) : 0))));
    const down = rows.map((_, r) => Math.max(half[r]!, ...clusters.map((_c, c) => (spans[c]![1] === r ? reach(c, 1) : 0))));
    const center = [Math.max(up[0] ?? 0, input.above)];
    for (let r = 1; r < rows.length; r++) {
      const plain = half[r - 1]! + half[r]! + input.gap / steps;
      const framed = down[r - 1]! + up[r]! + CLUSTER_GAP / steps;
      const crosses = down[r - 1]! > half[r - 1]! || up[r]! > half[r]!;
      center.push(center[r - 1]! + (crosses ? Math.max(plain, framed) : plain));
    }
    return [...center, (center[center.length - 1] ?? 0) + (down[down.length - 1] ?? 0)];
  };
  let all = compute();
  // Titles longer than the ranks below them take part in both directions.
  for (let pass = 0; pass < 2; pass++) {
    let short = false;
    clusters.forEach((c, i) => {
      const [first, last] = spans[i]!;
      const size = all[last]! - all[first]! + reach(i, 0) + reach(i, 1);
      if (size >= c.least - 0.01) return;
      short = true;
      lead[i]! += (c.least - size) / 2;
      trail[i]! += (c.least - size) / 2;
    });
    if (!short) break;
    all = compute();
  }
  return {
    center: all.slice(0, rows.length), extent: all[rows.length]!,
    borders: spans.map(([first, last], c) => [all[first]! - reach(c, 0), all[last]! + reach(c, 1)]),
  };
}
