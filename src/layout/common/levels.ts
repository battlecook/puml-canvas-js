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
import { LINE_HEIGHT_RATIO, measureText } from '../sequence/measure.js';
import { alignLayers } from './coordinates.js';
import { withRows, type Ports } from './rows.js';
import type { LevelHints, LevelResult } from './clusters.js';
import { anchorOffset, type BoxSize, type NodeCenter, type Position } from './types.js';

export const PAGE_PAD = 7;
/** There is more room after a drawing than before it. */
export const PAGE_MARGIN = { before: 0, after: 7 };
const HORIZONTAL_GAP = 35;
const VERTICAL_GAP = 60;
const LAYER_GAP = 60;
/** Clusters keep less room between each other than elements. */
const CLUSTER_GAP = 24;
const GAPS = { node: HORIZONTAL_GAP, rank: LAYER_GAP };
const DUMMY_GAP = 12;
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
  // Clusters are not put into rows with them.
  const [frames, single] = [loose.filter((id) => sizes.get(id)!.inset), loose.filter((id) => !sizes.get(id)!.inset)];
  const alone = frames.map((id) => layoutGrid([id], sizes, direction));
  if (!hints.inside) parts.push(...alone);
  if (single.length > 0 || parts.length + frames.length === 0) {
    parts.push(layoutGrid(single, sizes, direction, looseInOneRow ? Math.max(1, single.length) : undefined));
  }
  if (hints.inside) parts.push(...alone);
  const framed = parts.map((p) => [...p.positions.keys()].every((id) => sizes.get(id)?.inset));
  return sideBySide(parts, direction, (i) => (framed[i] && framed[i + 1] ? CLUSTER_GAP : gaps.node));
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
function sideBySide(parts: LevelResult[], direction: 'TB' | 'LR', gapAfter: (i: number) => number): LevelResult {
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
    if (lr) dy += part.height - PAGE_PAD * 2 + gapAfter(i);
    else dx += part.width - PAGE_PAD * 2 + gapAfter(i);
  });
  return { positions, centers, drawable, width, height };
}

/**
 * Rows of about as many boxes as there are rows (columns in LR mode). The first
 * boxes stand below each other, the others follow them closely.
 */
function layoutGrid(
  ids: string[], sizes: Map<string, BoxSize>, direction: 'TB' | 'LR', per = Math.ceil(Math.sqrt(ids.length)),
): LevelResult {
  const lr = direction === 'LR';
  const [along, across] = lr ? ['h', 'w'] as const : ['w', 'h'] as const;
  const lines: string[][] = [];
  ids.forEach((id, i) => (i % per === 0 ? lines.push([id]) : lines[lines.length - 1]!.push(id)));
  const lead = Math.max(0, ...lines.map((l) => sizes.get(l[0]!)![along] / 2));
  const positions = new Map<string, Position>();
  let [depth, end] = [PAGE_PAD, PAGE_PAD];
  lines.forEach((line, i) => {
    const thick = Math.max(...line.map((id) => sizes.get(id)![across]));
    let at = PAGE_PAD + lead - sizes.get(line[0]!)![along] / 2;
    for (const id of line) {
      const size = sizes.get(id)!;
      const off = depth + (thick - size[across]) / 2;
      positions.set(id, lr ? { x: off, y: at } : { x: at, y: off });
      end = Math.max(end, at + size[along]);
      at += size[along] + HORIZONTAL_GAP;
    }
    depth += thick + (i < lines.length - 1 ? VERTICAL_GAP : 0);
  });
  return { positions, width: (lr ? depth : end) + PAGE_PAD, height: (lr ? end : depth) + PAGE_PAD };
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
      w: Math.max(...lines.map((t) => measureText(t.replace(MARKUP, ''), 13).width)) + 4, h: lines.length * 13 * LINE_HEIGHT_RATIO + 2,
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
    gap: (a, b) => (dummy.dummyIds.has(a) || dummy.dummyIds.has(b) ? DUMMY_GAP
      : sizes.get(a)!.inset && sizes.get(b)!.inset ? Math.min(CLUSTER_GAP, gaps.node) : gaps.node),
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
  // Ranks are apart by what lies between the elements, wherever the borders of
  // the clusters around them are.
  const slack = (l: number, side: 'before' | 'after'): number => Math.min(...(ordered[l] ?? []).map((id) => {
    const inset = dummy.dummyIds.has(id) ? undefined : sizes.get(id)!.inset;
    const edge = !inset ? 0 : side === 'before' ? (lr ? inset.left : inset.top) : (lr ? inset.right : inset.bottom);
    return edge + (dummy.dummyIds.has(id) && !labels.has(id) ? Infinity : (extents[l]! - along(id)) / 2);
  }));
  const gapAfter = (l: number): number => {
    const room = [slack(l, 'after'), slack(l + 1, 'before')].reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
    return Math.max(CLUSTER_GAP / steps, gaps.rank / steps - room);
  };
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
