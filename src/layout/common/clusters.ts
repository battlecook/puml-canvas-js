import { linked } from './links.js';
import type { ClassRelationship } from '../../ast/class.js';
import type { Shape } from '../../scene/types.js';
import { buildLayoutEdges, type DrawableEdge } from '../class/sugiyama.js';
import { anchorOffset, type BoxSize, type Insets, type Margin, type NodeCenter, type Position } from './types.js';

const PAD: Insets = { left: 16, top: 16, right: 16, bottom: 16 };
/** What a cluster keeps free around itself inside another one. */
const AROUND = 8;
const EMPTY = { w: 60, h: 30 };

/** Id under which a cluster takes part in layout and relationships. */
export const packageKey = (id: string): string => `package:${id}`;

export interface LevelResult {
  positions: Map<string, Position>;
  centers?: Map<string, NodeCenter>;
  drawable?: DrawableEdge[];
  width: number;
  height: number;
}

/** Offsets from the middle of a cluster to the element inside it that an edge ends on. */
export type Attachments = ReadonlyMap<ClassRelationship, { source?: Position; target?: Position }>;

export interface LevelHints {
  /** Boxes connected to something on another level. */
  outward?: ReadonlySet<string>;
  attach?: Attachments;
  /** The level is that of a cluster and not of the page. */
  inside?: boolean;
  /** Put boxes without relationships next to each other instead of in a grid. */
  looseInOneRow?: boolean;
  /** Room between boxes of one rank and between ranks. */
  gaps?: { node: number; rank: number };
}

/**
 * Lays out one level: opaque boxes `ids` joined by `rels`, page padding
 * included.
 */
export type LevelLayout = (
  ids: string[], sizes: Map<string, BoxSize>, rels: ClassRelationship[], hints: LevelHints,
) => LevelResult;

export interface ClusterFrame {
  /** Width the title needs. */
  minWidth: number;
  /** Height reserved above the contents. */
  header: number;
  /** Room around the contents of a cluster that no edge enters or leaves. */
  pad?: Insets;
  draw(pos: Position, size: BoxSize): Shape[];
}

/** The frame as a link. */
export const linkedFrame = (frame: ClusterFrame, link: string | undefined): ClusterFrame =>
  (link ? { ...frame, draw: (pos, size) => linked(frame.draw(pos, size), link) } : frame);

export interface ClusterInput {
  items: Array<{ id: string; parentId?: string | undefined }>;
  clusters: Array<{ id: string; parentId?: string | undefined; frame: ClusterFrame }>;
  sizes: ReadonlyMap<string, BoxSize>;
  /** Room to keep free around items. */
  margins?: ReadonlyMap<string, Margin>;
  /** Cluster ends are named by `packageKey(id)`. */
  rels: ClassRelationship[];
  pagePad: number;
  layoutLevel: LevelLayout;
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
}

/** Edge drawn straight between its two ends. */
export function straightEdge(rel: ClassRelationship): DrawableEdge {
  const edge = buildLayoutEdges([rel])[0]!;
  return { fromId: edge.from, toId: edge.to, waypoints: [], rel: edge.rel, reversed: edge.reversed };
}

/** Move a level down, e.g. to make room for a title. */
export function shiftLevel(level: LevelResult, dy: number): LevelResult {
  return {
    ...level,
    positions: new Map([...level.positions].map(([id, p]) => [id, { x: p.x, y: p.y + dy }])),
    centers: new Map([...level.centers ?? []].map(([id, c]) => [id, { cx: c.cx, cy: c.cy + dy }])),
    height: level.height + dy,
  };
}

/**
 * Layout for boxes nested in clusters. Each cluster is laid out on its
 * own and then takes part in its parent as a single box. A relationship is
 * ranked at the level where the clusters of its two ends diverge.
 */
export function layoutClusters(input: ClusterInput): ClusterLayout {
  const { rels, pagePad, layoutLevel } = input;
  const parent = new Map<string, string | undefined>();
  const children = new Map<string | undefined, string[]>([[undefined, []]]);
  for (const p of input.clusters) children.set(packageKey(p.id), []);
  const add = (key: string, pkgId: string | undefined): void => {
    const owner = pkgId === undefined ? undefined : packageKey(pkgId);
    parent.set(key, owner);
    children.get(owner)!.push(key);
  };
  for (const c of input.items) add(c.id, c.parentId);
  for (const p of input.clusters) add(packageKey(p.id), p.parentId);

  if (input.order) {
    const rank = new Map(input.order.map((id, i) => [id, i]));
    for (const ids of children.values()) ids.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  }

  const chain = (key: string): string[] => {
    const out: string[] = [];
    for (let k: string | undefined = key; k !== undefined; k = parent.get(k)) out.unshift(k);
    return out;
  };

  // Assign each relationship to its divergence level.
  const levelRels = new Map<string | undefined, ClassRelationship[]>();
  const direct = new Set<ClassRelationship>();
  /** Relationships that cross cluster borders, by their stand-in on the level where they do. */
  const crossing = new Map<ClassRelationship, ClassRelationship>();
  const nested: ClassRelationship[] = [];
  const outward = new Set<string>();
  for (const rel of rels) {
    const a = chain(rel.source);
    const b = chain(rel.target);
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (i >= a.length || i >= b.length) {
      if (a.length !== b.length) nested.push(rel); // one end contains the other
      continue;
    }
    const isDirect = i === a.length - 1 && i === b.length - 1;
    if (isDirect) direct.add(rel);
    else {
      for (const key of [...a.slice(i + 1), ...b.slice(i + 1)]) outward.add(key);
    }
    const level = i === 0 ? undefined : a[i - 1];
    const list = levelRels.get(level) ?? [];
    const here = isDirect ? rel : { ...rel, source: a[i]!, target: b[i]! };
    if (!isDirect) crossing.set(here, rel);
    list.push(here);
    levelRels.set(level, list);
  }

  // `sizes` includes the room reserved around a box, `natural` does not.
  const natural = new Map<string, BoxSize>(input.sizes);
  const sizes = new Map<string, BoxSize>();
  const reserve = (key: string): void => {
    const s = natural.get(key)!;
    const m = input.margins?.get(key);
    sizes.set(key, m
      ? { ...s, w: s.w + m.left + m.right, h: Math.max(s.h, m.height), anchorX: m.left + s.w / 2 } : s);
  };
  for (const key of natural.keys()) reserve(key);
  const results = new Map<string | undefined, LevelResult>();
  const byKey = new Map(input.clusters.map((p) => [packageKey(p.id), p]));

  /** Room around the contents of a cluster; clusters inside need a little more. */
  const padOf = (key: string): Insets => {
    const own = byKey.get(key)!.frame.pad;
    if (own) return own;
    // Room for the label of a line from an element to the frame around it.
    const labelled = nested.some((r) => r.label && (r.source === key || r.target === key)) ? 20 : 0;
    const more = children.get(key)!.some((id) => byKey.has(id) && !byKey.get(id)!.frame.pad) ? AROUND : 0;
    return { left: PAD.left + more, top: PAD.top + more + labelled, right: PAD.right + more, bottom: PAD.bottom + more + labelled };
  };
  /** Where the page padding of the level in a cluster starts, from its corner. */
  const origin = (key: string, width: number): Position => {
    const [pad, innerW] = [padOf(key), (results.get(key)?.width ?? 0) - pagePad * 2];
    return { x: pad.left + (width - pad.left - pad.right - innerW) / 2 - pagePad, y: byKey.get(key)!.frame.header + pad.top - pagePad };
  };

  /** Position of a child relative to the cluster around it. */
  const within = (owner: string, child: string): Position => {
    const res = results.get(owner)!;
    const p = res.positions.get(child)!;
    const at = origin(owner, natural.get(owner)!.w);
    return {
      x: at.x + p.x + (input.margins?.get(child)?.left ?? 0),
      y: at.y + p.y + (sizes.get(child)!.h - natural.get(child)!.h) / 2,
    };
  };
  const offsetInside = (outer: string, id: string): Position | undefined => {
    if (outer === id) return undefined;
    let [x, y] = [0, 0];
    for (let k = id; k !== outer; k = parent.get(k)!) {
      const p = within(parent.get(k)!, k);
      x += p.x;
      y += p.y;
    }
    const [box, own] = [natural.get(outer)!, natural.get(id)!];
    return { x: x + own.w / 2 - box.w / 2 + anchorOffset(sizes.get(outer)!), y: y + own.h / 2 - box.h / 2 };
  };

  const attach = new Map<ClassRelationship, { source?: Position; target?: Position }>();
  const measure = (key: string | undefined): void => {
    const ids = children.get(key)!;
    for (const id of ids) if (byKey.has(id)) measure(id);
    for (const here of levelRels.get(key) ?? []) {
      const rel = crossing.get(here);
      if (!rel) continue;
      const [source, target] = [offsetInside(here.source, rel.source), offsetInside(here.target, rel.target)];
      attach.set(here, { ...(source ? { source } : {}), ...(target ? { target } : {}) });
    }
    let inner = { ...EMPTY };
    if (ids.length > 0) {
      const res = layoutLevel(ids, sizes, levelRels.get(key) ?? [], { outward, attach, inside: key !== undefined });
      results.set(key, res);
      inner = { w: res.width - pagePad * 2, h: res.height - pagePad * 2 };
    }
    if (key !== undefined) {
      const pkg = byKey.get(key)!;
      const pad = padOf(key);
      const w = Math.max(inner.w + pad.left + pad.right, pkg.frame.minWidth);
      natural.set(key, {
        w, h: inner.h + pkg.frame.header + pad.top + pad.bottom,
        ...(pkg.frame.pad ? {} : { inset: { ...pad, top: pkg.frame.header + pad.top } }),
      });
      reserve(key);
    }
  };
  measure(undefined);

  const positions = new Map<string, Position>();
  const centers = new Map<string, NodeCenter>();
  const drawable: DrawableEdge[] = [];
  const frames: Shape[] = [];
  const routed = new Set<ClassRelationship>();
  let level = 0;
  const place = (key: string | undefined, dx: number, dy: number): void => {
    const res = results.get(key);
    if (!res) return;
    const prefix = `L${level++}:`;
    for (const [id, c] of res.centers ?? []) {
      // Routing dummies are only unique per level.
      const name = sizes.has(id) ? id : prefix + id;
      centers.set(name, { cx: c.cx + dx, cy: c.cy + dy });
    }
    for (const e of res.drawable ?? []) {
      const rel = direct.has(e.rel) ? e.rel : crossing.get(e.rel)!;
      const end = (id: string): string => (id === e.rel.source ? rel.source : rel.target);
      routed.add(rel);
      drawable.push({
        ...e, rel, fromId: end(e.fromId), toId: end(e.toId), waypoints: e.waypoints.map((w) => prefix + w),
        ...(e.labelPoint ? { labelPoint: prefix + e.labelPoint } : {}),
      });
    }
    for (const [id, p] of res.positions) {
      const size = natural.get(id)!;
      const pos = { x: p.x + dx + (input.margins?.get(id)?.left ?? 0), y: p.y + dy + (sizes.get(id)!.h - size.h) / 2 };
      positions.set(id, pos);
      if (input.margins?.has(id)) centers.set(id, { cx: pos.x + size.w / 2, cy: pos.y + size.h / 2 });
      const pkg = byKey.get(id);
      if (!pkg) continue;
      frames.push(...pkg.frame.draw(pos, size));
      const at = origin(id, size.w);
      place(id, pos.x + at.x, pos.y + at.y);
    }
  };
  place(undefined, 0, 0);
  for (const rel of crossing.values()) if (!routed.has(rel)) drawable.push(straightEdge(rel));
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
  return { positions, sizes: natural, centers, drawable, width: root.width, height: root.height, frames };
}
