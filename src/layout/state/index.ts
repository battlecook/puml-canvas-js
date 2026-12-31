import type { ClassRelationship, EndMarker } from '../../ast/class.js';
import type { StateAst, StateNode, StateTransition } from '../../ast/state.js';
import type { Scene, Shape } from '../../scene/types.js';
import {
  layoutClusters, packageKey, linkedFrame, type ClusterFrame, type ClusterInput, type LevelResult,
} from '../common/clusters.js';
import { SELF_LOOP_OUT, computeLateralOffsets, drawLayeredEdge, drawLayeredSelfLoop } from '../common/edges.js';
import { PAGE_MARGIN, PAGE_PAD, layoutLevel } from '../common/levels.js';
import { noteMargins, placeNotes } from '../common/notes.js';
import { decoratePage } from '../common/page.js';
import { linked } from '../common/links.js';
import { edgeLook } from '../common/looks.js';
import { snapToBorder } from '../common/ports.js';
import { fitCanvas, type Rect } from '../common/shapes.js';
import { expandTextShapes, richText } from '../common/text.js';
import type { BoxSize } from '../common/types.js';
import { buildStateBox, compositeFrame, isEntry, isExit, type StateBox } from './box.js';

const EMPTY: Scene = {
  width: 220, height: 60, background: '#fff',
  children: [{
    type: 'text', x: 110, y: 30, text: '(empty state diagram)', anchor: 'middle', baseline: 'middle',
    font: { family: 'sans-serif', size: 12, color: '#999' },
  }],
};

const REGION_FRAME: ClusterFrame = { minWidth: 0, header: 0, pad: { left: 7, top: 6, right: 7, bottom: 8 }, draw: () => [] };
/** Room between the ranks in a composite state that no line leads into. */
const INNER_GAPS = { node: 35, rank: 36 };
const regionId = (state: string, index: number): string => `${state}::region${index}`;

export function layoutState(ast: StateAst): Scene {
  if (ast.states.length === 0) return EMPTY;
  const direction = ast.direction ?? 'TB';
  const style = edgeLook(ast.arrowColor);
  const boxOptions = { hideEmptyDescription: ast.hideEmptyDescription ?? false, direction };

  // Composite states become clusters, their concurrent regions clusters inside.
  const items: ClusterInput['items'] = [];
  const clusters: ClusterInput['clusters'] = [];
  const boxes = new Map<string, StateBox>();
  const links = new Map<string, string | undefined>();
  const composites: StateNode[] = [];
  const order: string[] = [];
  const regionAxis = new Map<string, 'vertical' | 'horizontal'>();
  const closed = new Set<string>();
  const crossed = (node: StateNode): boolean => {
    const inside = new Set<string>();
    const collect = (nodes: StateNode[]): void => nodes.forEach((n) => { inside.add(n.id); collect(n.children); });
    collect(node.children);
    const out = ast.transitions.some((t) => inside.has(t.source) !== inside.has(t.target));
    if (!out) for (const n of node.children) closed.add(n.children.length > 0 ? packageKey(n.id) : n.id);
    return out;
  };
  const visit = (nodes: StateNode[], parentOf: (n: StateNode) => string | undefined): void => {
    for (const node of nodes) {
      const parentId = parentOf(node);
      order.push(node.children.length > 0 ? packageKey(node.id) : node.id);
      if (node.children.length === 0) {
        items.push({ id: node.id, parentId });
        boxes.set(node.id, buildStateBox(node, boxOptions));
        links.set(node.id, node.link);
        continue;
      }
      composites.push(node);
      clusters.push({ id: node.id, parentId, frame: linkedFrame(compositeFrame(node, crossed(node)), node.link) });
      const regions = node.regions ?? [];
      regions.forEach((_, i) => {
        order.push(packageKey(regionId(node.id, i)));
        clusters.push({ id: regionId(node.id, i), parentId: node.id, frame: REGION_FRAME });
        regionAxis.set(packageKey(regionId(node.id, i)), node.regionDirection ?? 'vertical');
      });
      visit(node.children, (child) => {
        const at = regions.findIndex((r) => r.includes(child.id));
        return at < 0 ? node.id : regionId(node.id, at);
      });
    }
  };
  visit(ast.states, () => undefined);

  const compositeIds = new Set(composites.map((c) => c.id));
  const keyOf = (id: string): string => (compositeIds.has(id) ? packageKey(id) : id);
  const rels = ast.transitions.map((t) => toRelationship(t, keyOf));
  const loops = rels.filter((r) => r.source === r.target);

  const notes = (ast.notes ?? []).map((n) => ({
    ...n, connections: n.connections.map(keyOf), ...(n.target ? { target: keyOf(n.target) } : {}),
  }));
  const margins = noteMargins(notes);
  for (const r of loops) {
    const m = margins.get(r.source) ?? { left: 0, right: 0, height: 0 };
    margins.set(r.source, { ...m, right: m.right + SELF_LOOP_OUT + 8 + richText(r.label, style.labelFontSize).w });
  }

  const level = layoutClusters({
    items, clusters, margins, order,
    sizes: new Map([...boxes].map(([id, b]) => [id, b.size])),
    rels: rels.filter((r) => r.source !== r.target),
    pagePad: PAGE_PAD,
    layoutLevel: (ids, sizes, levelRels, hints) => {
      const axis = regionAxis.get(ids[0] ?? '');
      return axis ? stackRegions(ids, sizes, axis) : layoutLevel(ids, sizes, levelRels, direction, {
        ...hints, looseInOneRow: true, ...(closed.has(ids[0] ?? '') ? { gaps: INNER_GAPS } : {}),
      });
    },
  });
  const { positions, sizes, centers } = level;
  const rectOf = (key: string): Rect => ({ ...positions.get(key)!, ...sizes.get(key)! });

  for (const c of composites) {
    const owner = rectOf(packageKey(c.id));
    snapToBorder(c.children.filter(isEntry).map((n) => n.id), owner, 'top', level);
    snapToBorder(c.children.filter(isExit).map((n) => n.id), owner, 'bottom', level);
  }

  const shapes: Shape[] = [...level.frames];
  for (const c of composites) {
    const owner = rectOf(packageKey(c.id));
    c.regions?.slice(1).forEach((_, i) => {
      const { x, y } = positions.get(packageKey(regionId(c.id, i + 1)))!;
      shapes.push({
        type: 'line',
        ...(c.regionDirection === 'horizontal'
          ? { x1: x, y1: y, x2: x, y2: owner.y + owner.h - 5 }
          : { x1: owner.x + 5, y1: y, x2: owner.x + owner.w - 5, y2: y }),
        style: { stroke: '#181818', strokeWidth: 1.5, strokeDasharray: '8,10' },
      });
    });
  }

  const ids = (outline: StateBox['outline']): Set<string> =>
    new Set([...boxes].filter(([, b]) => b.outline === outline).map(([id]) => id));
  const [ellipses, diamonds] = [ids('ellipse'), ids('diamond')];
  for (const [id, box] of boxes) shapes.push(...linked(box.draw(positions.get(id)!), links.get(id)));
  const placedLabels: Rect[] = [];
  const offsets = computeLateralOffsets(level.drawable);
  for (const edge of level.drawable) {
    shapes.push(...linked(drawLayeredEdge({
      ...edge, positions, sizes, centers, style, lateralOffset: offsets.get(edge) ?? 0, curve: 'bezier',
      placedLabels, ellipses, diamonds,
    }), edge.rel.link));
  }
  for (const r of loops) shapes.push(...drawLayeredSelfLoop(r, positions.get(r.source)!, sizes.get(r.source)!, style));
  const anchors = new Map([...positions].filter(([key]) => !regionAxis.has(key)).map(([key]) => [key, rectOf(key)]));
  let canvas = placeNotes(shapes, { width: level.width, height: level.height }, anchors, notes, rels, PAGE_PAD);
  canvas = fitCanvas(shapes, canvas.width, canvas.height, PAGE_PAD);
  canvas = { width: canvas.width + PAGE_MARGIN.after, height: canvas.height + PAGE_MARGIN.after };
  return decoratePage(
    { ...canvas, background: ast.background ?? '#fff', children: expandTextShapes(shapes) },
    { ...ast.page, ...(ast.title ? { title: { text: ast.title } } : {}) }, PAGE_MARGIN);
}

/** `A <-- B` runs from B to A, with B above. */
function toRelationship(t: StateTransition, keyOf: (id: string) => string): ClassRelationship {
  const backwards = t.sourceMarker !== 'none' && t.targetMarker === 'none';
  const [from, to] = backwards ? [t.target, t.source] : [t.source, t.target];
  const markers = backwards ? [t.targetMarker, t.sourceMarker] : [t.sourceMarker, t.targetMarker];
  const [sourceMarker, targetMarker] = markers.map((m): EndMarker => (m === 'cross' ? 'circle-cross' : m));
  return {
    ...t, sourceMult: '', targetMult: '', kind: 'association', labelDirection: 'none',
    source: keyOf(from), target: keyOf(to),
    sourceMarker: sourceMarker!, targetMarker: targetMarker!,
  };
}

/** Concurrent regions share the full width (or height) of their state. */
function stackRegions(ids: string[], sizes: Map<string, BoxSize>, axis: 'vertical' | 'horizontal'): LevelResult {
  let [x, y, w, h] = [PAGE_PAD, PAGE_PAD, 0, 0];
  const positions = new Map(ids.map((id) => {
    const s = sizes.get(id)!;
    const pos = { x, y };
    if (axis === 'vertical') y += s.h;
    else x += s.w;
    w = Math.max(w, pos.x + s.w);
    h = Math.max(h, pos.y + s.h);
    return [id, pos] as const;
  }));
  return { positions, width: w + PAGE_PAD, height: h + PAGE_PAD };
}
