import type { ClassRelationship } from '../../ast/class.js';
import type { Shape } from '../../scene/types.js';
import { buildLayoutEdges, type DrawableEdge } from '../class/sugiyama.js';
import type { BoxSize, NodeCenter, Position } from './types.js';

const PAD = 14;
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

/** Lays out one level: opaque boxes `ids` joined by `rels`, page padding included. */
export type LevelLayout = (ids: string[], sizes: Map<string, BoxSize>, rels: ClassRelationship[]) => LevelResult;

export interface ClusterFrame {
  /** Width the title needs. */
  minWidth: number;
  /** Height reserved above the contents. */
  header: number;
  draw(pos: Position, size: BoxSize): Shape[];
}

export interface ClusterInput {
  items: Array<{ id: string; parentId?: string | undefined }>;
  clusters: Array<{ id: string; parentId?: string | undefined; frame: ClusterFrame }>;
  sizes: ReadonlyMap<string, BoxSize>;
  /** Cluster ends are named by `packageKey(id)`. */
  rels: ClassRelationship[];
  pagePad: number;
  layoutLevel: LevelLayout;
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

  const chain = (key: string): string[] => {
    const out: string[] = [];
    for (let k: string | undefined = key; k !== undefined; k = parent.get(k)) out.unshift(k);
    return out;
  };

  // Assign each relationship to its divergence level.
  const levelRels = new Map<string | undefined, ClassRelationship[]>();
  const direct = new Set<ClassRelationship>();
  const crossing: ClassRelationship[] = [];
  for (const rel of rels) {
    const a = chain(rel.source);
    const b = chain(rel.target);
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (i >= a.length || i >= b.length) continue; // one end contains the other
    const isDirect = i === a.length - 1 && i === b.length - 1;
    if (isDirect) direct.add(rel);
    else crossing.push(rel);
    const level = i === 0 ? undefined : a[i - 1];
    const list = levelRels.get(level) ?? [];
    list.push(isDirect ? rel : { ...rel, source: a[i]!, target: b[i]! });
    levelRels.set(level, list);
  }

  const sizes = new Map<string, BoxSize>(input.sizes);
  const results = new Map<string | undefined, LevelResult>();
  const byKey = new Map(input.clusters.map((p) => [packageKey(p.id), p]));

  const measure = (key: string | undefined): void => {
    const ids = children.get(key)!;
    for (const id of ids) if (byKey.has(id)) measure(id);
    let inner = { ...EMPTY };
    if (ids.length > 0) {
      const res = layoutLevel(ids, sizes, levelRels.get(key) ?? []);
      results.set(key, res);
      inner = { w: res.width - pagePad * 2, h: res.height - pagePad * 2 };
    }
    if (key !== undefined) {
      const pkg = byKey.get(key)!;
      const w = Math.max(inner.w, pkg.frame.minWidth) + PAD * 2;
      sizes.set(key, { w, h: inner.h + pkg.frame.header + PAD * 2 });
    }
  };
  measure(undefined);

  const positions = new Map<string, Position>();
  const centers = new Map<string, NodeCenter>();
  const drawable: DrawableEdge[] = [];
  const frames: Shape[] = [];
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
      if (direct.has(e.rel)) drawable.push({ ...e, waypoints: e.waypoints.map((w) => prefix + w) });
    }
    for (const [id, p] of res.positions) {
      const pos = { x: p.x + dx, y: p.y + dy };
      positions.set(id, pos);
      const pkg = byKey.get(id);
      if (!pkg) continue;
      const size = sizes.get(id)!;
      frames.push(...pkg.frame.draw(pos, size));
      const innerW = (results.get(id)?.width ?? 0) - pagePad * 2;
      place(id, pos.x + (size.w - innerW) / 2 - pagePad, pos.y + pkg.frame.header + PAD - pagePad);
    }
  };
  place(undefined, 0, 0);
  for (const rel of crossing) drawable.push(straightEdge(rel));

  const root = results.get(undefined)!;
  return { positions, sizes, centers, drawable, width: root.width, height: root.height, frames };
}
