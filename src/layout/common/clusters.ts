import { linked } from './links.js';
import { amount } from './looks.js';
import { layoutRanked, type Group, type RankedLayout } from './ranked/index.js';
import { AROUND } from './ranked/places.js';
import type { ClassRelationship } from '../../ast/class.js';
import type { Shape } from '../../scene/types.js';
import { buildLayoutEdges, type DrawableEdge } from '../class/sugiyama.js';
import { anchorOffset, type BoxSize, type Insets, type Margin, type NodeCenter, type Position } from './types.js';

const PAD: Insets = { left: 16, top: 16, right: 16, bottom: 16 };
const GAPS = { node: 35, rank: 60 };
const EMPTY = { w: 60, h: 30 };

/** Id under which a cluster takes part in layout and relationships. */
export const packageKey = (id: string): string => `package:${id}`;

export interface LevelResult {
  positions: Map<string, Position>;
  width: number;
  height: number;
}

/** A cluster that is laid out on its own and then is a box for what is around it. */
export interface Closed {
  gaps?: { node: number; rank: number };
  /** Its contents below (or next to) each other instead of ranks. */
  stack?: (ids: string[], sizes: ReadonlyMap<string, BoxSize>) => LevelResult;
}

export interface ClusterFrame {
  /** Width the title needs. */
  minWidth: number;
  /** Height reserved above the contents. */
  header: number;
  /** Size when there is nothing in it. */
  empty?: { w: number; h: number };
  /** Room around the contents of a cluster that no edge enters or leaves. */
  pad?: Insets;
  /** Size of the tab at the upper left corner; lines beside it end below. */
  tab?: BoxSize;
  draw(pos: Position, size: BoxSize): Shape[];
}

/** A `together` group: nothing to see, but what is in it stays together. */
export const TOGETHER: ClusterFrame = { minWidth: 0, header: 0, pad: { left: 0, top: 0, right: 0, bottom: 0 }, draw: () => [] };

/** The frame as a link. */
export const linkedFrame = (frame: ClusterFrame, link: string | undefined): ClusterFrame =>
  (link ? { ...frame, draw: (pos, size) => linked(frame.draw(pos, size), link) } : frame);

export interface ClusterInput {
  items: Array<{ id: string; parentId?: string | undefined }>;
  clusters: Array<{ id: string; parentId?: string | undefined; frame: ClusterFrame; closed?: Closed | undefined }>;
  sizes: ReadonlyMap<string, BoxSize>;
  /** Room to keep free around items. */
  margins?: ReadonlyMap<string, Margin>;
  /** Cluster ends are named by `packageKey(id)`. */
  rels: ClassRelationship[];
  pagePad: number;
  direction: 'TB' | 'LR';
  /** Room between elements and between ranks. */
  gaps?: { node: number; rank: number };
  /** Elements without relationships in one row instead of a square. */
  oneRow?: boolean;
  /** Elements alone on the first or last rank of their cluster. */
  pins?: ReadonlyMap<string, 'first' | 'last'>;
  /** Ids of items and clusters in source order; items come first when absent. */
  order?: string[];
}

export interface ClusterLayout {
  positions: Map<string, Position>;
  sizes: Map<string, BoxSize>;
  centers: Map<string, NodeCenter>;
  drawable: DrawableEdge[];
  width: number;
  height: number;
  /** Frames, outermost first. */
  frames: Shape[];
  /** Tabs of the clusters that have one. */
  tabs: Map<string, BoxSize>;
}

/** Edge drawn straight between its two ends. */
export function straightEdge(rel: ClassRelationship): DrawableEdge {
  const edge = buildLayoutEdges([rel])[0]!;
  return { fromId: edge.from, toId: edge.to, waypoints: [], rel: edge.rel, reversed: edge.reversed };
}

/**
 * Layout for boxes nested in clusters. The ranks of the page run through all
 * clusters except the closed ones.
 */
export function layoutClusters(input: ClusterInput): ClusterLayout {
  const { pagePad } = input;
  const parent = new Map<string, string | undefined>();
  const children = new Map<string | undefined, string[]>([[undefined, []]]);
  const byKey = new Map(input.clusters.map((c) => [packageKey(c.id), c]));
  for (const key of byKey.keys()) children.set(key, []);
  for (const [key, owner] of [
    ...input.items.map((c) => [c.id, c.parentId] as const), ...input.clusters.map((c) => [packageKey(c.id), c.parentId] as const),
  ]) {
    const home = owner === undefined ? undefined : packageKey(owner);
    parent.set(key, home);
    children.get(home)!.push(key);
  }
  if (input.order) {
    const rank = new Map(input.order.map((id, i) => [id, i]));
    for (const ids of children.values()) ids.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  }
  /** Clusters whose contents are part of the graph around them. */
  const open = (key: string): boolean => byKey.has(key) && !byKey.get(key)!.closed && children.get(key)!.length > 0;
  /** What is around `key` from the outside in, itself last. */
  const chain = (key: string): string[] => {
    const out: string[] = [];
    for (let k: string | undefined = key; k !== undefined; k = parent.get(k)) out.unshift(k);
    return out;
  };

  // Every relationship belongs to the innermost graph with both of its ends.
  interface End { box: string; id: string }
  const graphRels = new Map<string | undefined, Array<{ here: ClassRelationship; rel: ClassRelationship; ends: [End, End] }>>();
  const nested: ClassRelationship[] = [];
  /** Lines between a cluster and something in it, each of which ends on a point of its own there. */
  const inward = new Map<ClassRelationship, { key: string; point: string; outer: 'source' | 'target' }>();
  const rels = input.rels.map((rel) => {
    const outer = chain(rel.target).slice(0, -1).includes(rel.source) ? 'source' : chain(rel.source).slice(0, -1).includes(rel.target) ? 'target' : undefined;
    if (!outer || !open(rel[outer])) return rel;
    const key = rel[outer];
    const point = `inside:${inward.size}`;
    parent.set(point, key);
    children.get(key)!.push(point);
    const here = { ...rel, [outer]: point };
    inward.set(here, { key, point, outer });
    return here;
  });
  for (const rel of rels) {
    const [a, b] = [chain(rel.source), chain(rel.target)];
    let shared = 0;
    while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
    if (shared >= a.length || shared >= b.length) {
      if (a.length !== b.length) nested.push(rel); // one end contains the other
      continue;
    }
    let graph: string | undefined;
    for (const key of a.slice(0, shared)) if (!open(key)) graph = key;
    const end = (way: string[], id: string): End => ({ box: way.slice(shared).find((k) => !open(k)) ?? id, id });
    const ends: [End, End] = [end(a, rel.source), end(b, rel.target)];
    const direct = ends.every((e) => e.box === e.id);
    const here = direct ? rel : { ...rel, source: ends[0].box, target: ends[1].box };
    graphRels.set(graph, [...graphRels.get(graph) ?? [], { here, rel, ends }]);
  }

  // `sizes` includes the room reserved around a box, `natural` does not.
  const natural = new Map<string, BoxSize>(input.sizes);
  for (const { point } of inward.values()) natural.set(point, { w: 1, h: 1 });
  const sizes = new Map<string, BoxSize>();
  const reserve = (key: string): void => {
    const s = natural.get(key)!;
    const m = input.margins?.get(key);
    sizes.set(key, m
      ? { ...s, w: s.w + m.left + m.right, h: Math.max(s.h, m.height), anchorX: m.left + s.w / 2 } : s);
  };
  for (const key of natural.keys()) reserve(key);

  /** Room around the contents of a cluster. */
  const padOf = (key: string): Insets => {
    const own = byKey.get(key)!.frame.pad;
    if (own) return own;
    // Room for the label of a line from an element to the frame around it.
    const labelled = nested.some((r) => r.label && (r.source === key || r.target === key)) ? 20 : 0;
    return { ...PAD, top: PAD.top + labelled, bottom: PAD.bottom + labelled };
  };
  const results = new Map<string | undefined, RankedLayout>();
  /** Where the contents of a closed cluster start, from its corner. */
  const origin = (key: string): Position => {
    const pad = padOf(key);
    return {
      x: pad.left + (natural.get(key)!.w - pad.left - pad.right - results.get(key)!.width) / 2,
      y: byKey.get(key)!.frame.header + pad.top,
    };
  };
  /** Corner of a box from that of the graph it is in, without what is reserved around it. */
  const corner = (graph: string | undefined, id: string): Position => {
    const p = results.get(graph)!.positions.get(id)!;
    return {
      x: p.x + (open(id) ? 0 : input.margins?.get(id)?.left ?? 0),
      y: p.y + (open(id) ? 0 : (sizes.get(id)!.h - natural.get(id)!.h) / 2),
    };
  };
  const graphOf = (id: string): string | undefined => {
    let at = parent.get(id);
    while (at !== undefined && open(at)) at = parent.get(at);
    return at;
  };
  /** From the middle of a box to that of something inside it. */
  const offsetInside = (box: string, id: string): Position => {
    let [x, y] = [0, 0];
    for (let k = id; k !== box; k = graphOf(k)!) {
      const [p, o] = [corner(graphOf(k), k), origin(graphOf(k)!)];
      x += p.x + o.x;
      y += p.y + o.y;
    }
    const [outer, own] = [natural.get(box)!, natural.get(id)!];
    return { x: x + own.w / 2 - outer.w / 2 + anchorOffset(sizes.get(box)!), y: y + own.h / 2 - outer.h / 2 };
  };

  const layOut = (graph: string | undefined): void => {
    const nodes: Array<{ id: string; parent: string | undefined }> = [];
    const groups: Group[] = [];
    const collect = (owner: string | undefined): void => children.get(owner)!.forEach((id) => {
      const home = owner === graph ? undefined : owner;
      if (!open(id)) {
        if (byKey.has(id)) measure(id);
        nodes.push({ id, parent: home });
        return;
      }
      const { frame } = byKey.get(id)!;
      const pad = padOf(id);
      groups.push({
        key: id, parent: home, pad: { ...pad, top: pad.top + frame.header }, minWidth: frame.minWidth, around: frame.pad ? 0 : AROUND,
      });
      collect(id);
    });
    collect(graph);
    const closed = graph === undefined ? undefined : byKey.get(graph)!.closed;
    if (closed?.stack) {
      const res = closed.stack(nodes.map((n) => n.id), sizes);
      results.set(graph, { ...res, sizes: new Map(), centers: new Map(), drawable: [] });
      return;
    }
    const links = graphRels.get(graph) ?? [];
    const attach = new Map(links.filter((l) => l.here !== l.rel).map((l) => {
      const [source, target] = l.ends.map((e) => (e.box === e.id ? undefined : offsetInside(e.box, e.id)));
      return [l.here, { ...(source ? { source } : {}), ...(target ? { target } : {}) }];
    }));
    const usual = closed?.gaps ?? input.gaps ?? GAPS;
    const res = layoutRanked({
      nodes, groups, sizes, attach, rels: links.map((l) => l.here), direction: input.direction, oneRow: input.oneRow ?? false,
      pins: input.pins ?? new Map(), early: new Set(nodes.map((n) => n.id).filter((id) => results.has(id))),
      gaps: { node: amount('nodesep') ?? usual.node, rank: amount('ranksep') ?? usual.rank },
    });
    results.set(graph, res);
    for (const [id, s] of res.sizes) {
      natural.set(id, s);
      sizes.set(id, s);
    }
  };
  /** A cluster that is a box: closed or empty. */
  const measure = (key: string): void => {
    const { frame } = byKey.get(key)!;
    const pad = padOf(key);
    let inner = EMPTY;
    if (children.get(key)!.length > 0) {
      layOut(key);
      const { width: w, height: h } = results.get(key)!;
      inner = { w, h };
    }
    natural.set(key, children.get(key)!.length === 0 && frame.empty ? frame.empty : {
      w: Math.max(inner.w + pad.left + pad.right, frame.minWidth), h: inner.h + frame.header + pad.top + pad.bottom,
      ...(frame.pad ? {} : { inset: { left: 0, top: 0, right: 0, bottom: 0 } }),
    });
    reserve(key);
  };
  layOut(undefined);

  const positions = new Map<string, Position>();
  const centers = new Map<string, NodeCenter>();
  const drawable: DrawableEdge[] = [];
  const frames: Shape[] = [];
  let level = 0;
  const place = (graph: string | undefined, dx: number, dy: number): void => {
    const res = results.get(graph);
    if (!res) return;
    const prefix = `L${level++}:`;
    const moved = (c: NodeCenter): NodeCenter => ({ cx: c.cx + dx, cy: c.cy + dy });
    for (const [id, c] of res.centers) {
      // Points on the way are only unique per graph.
      const name = sizes.has(id) && !open(id) ? id : prefix + id;
      centers.set(name, moved(c));
    }
    for (const e of res.drawable) {
      const { rel } = graphRels.get(graph)!.find((l) => l.here === e.rel)!;
      const end = (id: string): string => (id === e.rel.source ? rel.source : rel.target);
      drawable.push({
        ...e, rel, fromId: end(e.fromId), toId: end(e.toId), waypoints: e.waypoints.map((w) => prefix + w),
        ...(e.labelPoint ? { labelPoint: prefix + e.labelPoint } : {}),
        ...(e.aims ? { aims: { ...(e.aims.from ? { from: moved(e.aims.from) } : {}), ...(e.aims.to ? { to: moved(e.aims.to) } : {}) } } : {}),
      });
    }
    const put = (owner: string | undefined): void => children.get(owner)!.forEach((id) => {
      const [at, size] = [corner(graph, id), natural.get(id)!];
      const pos = { x: at.x + dx, y: at.y + dy };
      positions.set(id, pos);
      if (input.margins?.has(id)) centers.set(id, { cx: pos.x + size.w / 2, cy: pos.y + size.h / 2 });
      if (!byKey.has(id)) return;
      frames.push(...byKey.get(id)!.frame.draw(pos, size));
      if (open(id)) put(id);
      else if (results.has(id)) place(id, pos.x + origin(id).x, pos.y + origin(id).y);
    });
    put(graph);
  };
  place(undefined, pagePad, pagePad);
  // The line goes on from the point to the border it was heading for, or to the title.
  for (const [rel, { key, point, outer }] of inward) {
    const inner = outer === 'source' ? rel.target : rel.source;
    const [at, n, f, fs] = [positions.get(point)!, positions.get(inner)!, positions.get(key)!, natural.get(key)!];
    const middle = { x: n.x + natural.get(inner)!.w / 2, y: n.y + natural.get(inner)!.h / 2 };
    const end = Math.abs(at.y - middle.y) > 2 ? { x: at.x, y: at.y > middle.y ? f.y + fs.h : f.y + byKey.get(key)!.frame.header }
      : { x: outer === 'source' ? at.x : at.x > middle.x ? f.x + fs.w : f.x, y: middle.y };
    positions.set(point, end);
    natural.set(point, { w: 0, h: 0 });
    centers.set(point, { cx: end.x, cy: end.y });
  }
  // From an element to its own frame: end on the nearest horizontal border.
  nested.forEach((rel, i) => {
    const outerIsTarget = chain(rel.source).includes(rel.target);
    const [inner, outer] = outerIsTarget ? [rel.source, rel.target] : [rel.target, rel.source];
    const [p, s, f, fs] = [positions.get(inner)!, natural.get(inner)!, positions.get(outer)!, natural.get(outer)!];
    const top = p.y - f.y <= f.y + fs.h - p.y - s.h;
    const id = `border:${i}`;
    positions.set(id, { x: p.x + s.w / 2, y: top ? f.y : f.y + fs.h });
    natural.set(id, { w: 0, h: 0 });
    drawable.push(straightEdge({ ...rel, [outerIsTarget ? 'target' : 'source']: id }));
  });

  const root = results.get(undefined)!;
  return {
    positions, sizes: natural, centers, drawable, frames, tabs: new Map([...byKey].flatMap(([key, { frame }]) => (frame.tab ? [[key, frame.tab] as const] : []))), width: root.width + pagePad * 2, height: root.height + pagePad * 2,
  };
}
