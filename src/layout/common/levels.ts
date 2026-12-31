import type { ClassRelationship } from '../../ast/class.js';
import {
  assignLayers,
  buildLayoutEdges,
  groupByLayer,
  insertDummies,
  minimizeCrossings,
  removeCycles,
  type DrawableEdge,
} from '../class/sugiyama.js';
import { withoutLinks } from './links.js';
import { amount } from './looks.js';
import { measureText } from '../sequence/measure.js';
import { alignLayers } from './coordinates.js';
import { withRows, type Ports } from './rows.js';
import type { LevelHints, LevelResult } from './clusters.js';
import { anchorOffset, type BoxSize, type NodeCenter, type Position } from './types.js';

export const PAGE_PAD = 16;
const HORIZONTAL_GAP = 30;
const VERTICAL_GAP = 60;
const LAYER_GAP = 60;
const GAPS = { node: HORIZONTAL_GAP, rank: LAYER_GAP };
const DUMMY_GAP = 12;
const MIN_LABEL_GAP = 18;
const MARKUP = /\*\*|\/\/|""|__|<[^<>]+>/g;

/** Lay out one level of boxes, `PAGE_PAD` included on every side. */
export function layoutLevel(
  ids: string[], sizes: Map<string, BoxSize>, rels: ClassRelationship[], direction: 'TB' | 'LR',
  hints: LevelHints = {},
): LevelResult {
  const { outward = new Set<string>(), attach, looseInOneRow = false } = hints;
  const usual = hints.gaps ?? GAPS;
  const gaps = { node: amount('nodesep') ?? usual.node, rank: amount('ranksep') ?? usual.rank };
  const linked = new Set(rels.flatMap((r) => [r.source, r.target]));
  const joined = ids.filter((id) => linked.has(id));
  const loose = ids.filter((id) => !linked.has(id) && !outward.has(id));
  // Boxes only connected to something outside share one rank.
  const outer = ids.filter((id) => !linked.has(id) && outward.has(id));
  const parts = components(joined, rels).map((part) =>
    withRows(part, sizes, rels.filter((r) => part.includes(r.source)), direction, (i, s, r, ports) =>
      (r.length === 0 ? layoutGrid(i, s, direction) : layoutLayered(i, s, r, direction, ports, gaps)), attach));
  if (outer.length > 0) parts.push(layoutGrid(outer, sizes, direction, outer.length));
  // Boxes without relationships form a block of their own after the graphs.
  if (loose.length > 0 || parts.length === 0) {
    parts.push(layoutGrid(loose, sizes, direction, looseInOneRow ? Math.max(1, loose.length) : undefined));
  }
  return sideBySide(parts, direction, gaps.node);
}

/** Connected groups, in order of first appearance. */
function components(ids: string[], rels: ClassRelationship[]): string[][] {
  const group = new Map(ids.map((id) => [id, new Set([id])]));
  for (const r of rels) {
    const a = group.get(r.source);
    const b = group.get(r.target);
    if (!a || !b || a === b) continue;
    for (const id of b) {
      a.add(id);
      group.set(id, a);
    }
  }
  return [...new Set(group.values())].map((g) => ids.filter((id) => g.has(id)));
}

/** Place independent drawings next to each other (below each other in LR mode). */
function sideBySide(parts: LevelResult[], direction: 'TB' | 'LR', gap: number): LevelResult {
  if (parts.length === 1) return parts[0]!;
  const lr = direction === 'LR';
  const positions = new Map<string, Position>();
  const centers = new Map<string, NodeCenter>();
  const drawable: DrawableEdge[] = [];
  let [dx, dy, width, height] = [0, 0, 0, 0];
  parts.forEach((part, i) => {
    for (const [id, p] of part.positions) positions.set(id, { x: p.x + dx, y: p.y + dy });
    // Routing points are only unique within one part.
    const name = (id: string): string => (part.positions.has(id) ? id : `P${i}:${id}`);
    for (const [id, c] of part.centers ?? []) centers.set(name(id), { cx: c.cx + dx, cy: c.cy + dy });
    for (const e of part.drawable ?? []) drawable.push({ ...e, waypoints: e.waypoints.map(name), ...(e.labelPoint ? { labelPoint: name(e.labelPoint) } : {}) });
    width = Math.max(width, dx + part.width);
    height = Math.max(height, dy + part.height);
    if (lr) dy += part.height - PAGE_PAD * 2 + gap;
    else dx += part.width - PAGE_PAD * 2 + gap;
  });
  return { positions, centers, drawable, width, height };
}

/** Near-square grid, filled row by row (column by column in LR mode). */
function layoutGrid(
  ids: string[], sizes: Map<string, BoxSize>, direction: 'TB' | 'LR', per = Math.ceil(Math.sqrt(ids.length)),
): LevelResult {
  const lr = direction === 'LR';
  const cells = ids.map((id, i) => {
    const [line, at] = [Math.floor(i / per), i % per];
    return { id, size: sizes.get(id)!, col: lr ? line : at, row: lr ? at : line };
  });
  const starts = (key: 'col' | 'row', dim: 'w' | 'h', gap: number): { at: number[]; size: number[]; end: number } => {
    const size: number[] = [];
    for (const c of cells) size[c[key]] = Math.max(size[c[key]] ?? 0, c.size[dim]);
    let pos = PAGE_PAD;
    const at = size.map((s) => {
      const start = pos;
      pos += s + gap;
      return start;
    });
    return { at, size, end: size.length > 0 ? pos - gap + PAGE_PAD : PAGE_PAD * 2 };
  };
  const cols = starts('col', 'w', HORIZONTAL_GAP);
  const rows = starts('row', 'h', VERTICAL_GAP);
  return {
    positions: new Map(cells.map((c) => [c.id, {
      x: cols.at[c.col]! + (cols.size[c.col]! - c.size.w) / 2,
      y: rows.at[c.row]! + (rows.size[c.row]! - c.size.h) / 2,
    }])),
    width: cols.end,
    height: rows.end,
  };
}

/** Ranks an arrow spans: one less than its dashes, so `--->` is one longer than `-->`. */
function rankSpan(rel: ClassRelationship): number {
  return Math.max(1, (rel.arrowToken.match(/[-.=~]/g) ?? []).length - 1);
}

function layoutLayered(
  nodeIds: string[],
  sizes: Map<string, BoxSize>,
  relationships: ClassRelationship[],
  direction: 'TB' | 'LR',
  ports: Ports,
  gaps: { node: number; rank: number },
): LevelResult {
  const edges = buildLayoutEdges(relationships);
  removeCycles(nodeIds, edges);
  // Labels get ranks of their own halfway between the boxes.
  const steps = relationships.some((r) => r.label) ? 2 : 1;
  const layers = assignLayers(nodeIds, edges, (e) => rankSpan(e.rel) * steps);
  const dummy = insertDummies(nodeIds, edges, layers);

  // Ranks advance along X in LR mode and along Y otherwise; `along` is the
  // extent in rank direction, `across` the one within a rank.
  const lr = direction === 'LR';
  const labels = new Map<string, { w: number; h: number }>();
  for (const e of dummy.drawable) {
    if (!e.rel.label || e.waypoints.length === 0) continue;
    const middle = Math.floor((e.waypoints.length - 1) / 2);
    e.labelPoint = e.waypoints[middle - middle % 2]!;
    const lines = withoutLinks(e.rel.label).split(/\\n|\n/);
    labels.set(e.labelPoint, {
      w: Math.max(...lines.map((t) => measureText(t.replace(MARKUP, ''), 13).width)) + 12, h: lines.length * 16,
    });
  }
  const sizeOf = (id: string): { w: number; h: number } =>
    (dummy.dummyIds.has(id) ? labels.get(id) ?? { w: 0, h: 0 } : sizes.get(id)!);
  const along = (id: string): number => (lr ? sizeOf(id).w : sizeOf(id).h);
  const across = (id: string): number => (lr ? sizeOf(id).h : sizeOf(id).w);
  /** The line passes left of its label, or below it in LR mode. */
  const linePort = (id: string): number => (labels.has(id) ? (lr ? across(id) / 2 : 2 - across(id) / 2) : 0);

  const ordered = minimizeCrossings(groupByLayer(dummy.extendedNodeIds, dummy.layers), dummy.segments);
  const aligned = alignLayers({
    layers: ordered,
    segments: dummy.segments,
    extent: across,
    gap: (a, b) => (dummy.dummyIds.has(a) || dummy.dummyIds.has(b) ? DUMMY_GAP : gaps.node),
    port: (id, seg) => {
      if (dummy.dummyIds.has(id)) return linePort(id);
      const rel = dummy.drawable[seg.parentEdgeIdx]!.rel;
      const at = ports.get(rel);
      if (!at) return lr ? 0 : anchorOffset(sizes.get(id)!);
      return id === rel.source ? at.source : id === rel.target ? at.target : 0;
    },
    weight: (id) => (dummy.dummyIds.has(id) ? 4 : 1),
  });

  const positions = new Map<string, Position>();
  const centers = new Map<string, NodeCenter>();
  let rank = PAGE_PAD;
  const extents = ordered.map((layer) => Math.max(...layer.map(along)));
  // A rank of labels takes its height out of the gap around it.
  const gapAfter = (l: number): number => (steps === 1 ? gaps.rank
    : Math.max(MIN_LABEL_GAP, (gaps.rank - extents[l % 2 === 1 ? l : l + 1]!) / 2));
  ordered.forEach((layer, l) => {
    const extent = extents[l]!;
    for (const id of layer) {
      const [m, n] = [rank + extent / 2, PAGE_PAD + aligned.center.get(id)! + linePort(id)];
      const c = lr ? { cx: m, cy: n } : { cx: n, cy: m };
      centers.set(id, c);
      const s = sizes.get(id);
      if (s && !dummy.dummyIds.has(id)) positions.set(id, { x: c.cx - s.w / 2, y: c.cy - s.h / 2 });
    }
    rank += extent + (l < ordered.length - 1 ? gapAfter(l) : 0);
  });

  const rankExtent = rank + PAGE_PAD;
  const span = aligned.extent + PAGE_PAD * 2;
  return {
    positions, centers, drawable: dummy.drawable, width: lr ? rankExtent : span, height: lr ? span : rankExtent,
  };
}
