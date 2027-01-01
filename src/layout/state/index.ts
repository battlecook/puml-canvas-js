import { isOrtho, orthoRoutes } from '../common/routes.js';
import type { ClassRelationship, EndMarker } from '../../ast/class.js';
import type { StateAst, StateNode, StateTransition } from '../../ast/state.js';
import type { Scene, Shape } from '../../scene/types.js';
import {
  layoutClusters, packageKey, linkedFrame, type ClusterFrame, type ClusterInput, type LevelResult,
} from '../common/clusters.js';
import { computeLateralOffsets, drawLayeredEdge, drawLayeredSelfLoops, loopMargins } from '../common/edges.js';
import { PAGE_MARGIN, PAGE_PAD } from '../common/levels.js';
import type { DiagramNote } from '../../parser/common/source.js';
import { drawNoteNodes, noteMargins, noteNodes, placeNotes, withLineNotes } from '../common/notes.js';
import { decoratePage } from '../common/page.js';
import { linked } from '../common/links.js';
import { edgeLook, setting } from '../common/looks.js';
import { snapToBorder } from '../common/ports.js';
import { fitCanvas, type Rect } from '../common/shapes.js';
import { expandTextShapes, recolorText, richText } from '../common/text.js';
import type { BoxSize } from '../common/types.js';
import { borderTrim, buildStateBox, compositeFrame, isEntry, isExit, type StateBox } from './box.js';

const EMPTY: Scene = {
  width: 220, height: 60, background: '#fff',
  children: [{
    type: 'text', x: 110, y: 30, text: '(empty state diagram)', anchor: 'middle', baseline: 'middle',
    font: { family: 'sans-serif', size: 12, color: '#999' },
  }],
};

const REGION_FRAME: ClusterFrame = { minWidth: 0, header: 0, pad: { left: 7, top: 6, right: 7, bottom: 8 }, draw: () => [] };
/** Room between the ranks in a composite state that no line leads into. */
const INNER_GAPS = { node: 18, rank: 36 };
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
  const pins = new Map<string, 'first' | 'last'>();
  const regionKeys = new Set<string>();
  const crossed = (node: StateNode): boolean => {
    const inside = new Set<string>();
    const collect = (nodes: StateNode[]): void => nodes.forEach((n) => { inside.add(n.id); collect(n.children); });
    collect(node.children);
    return ast.transitions.some((t) => inside.has(t.source) !== inside.has(t.target));
  };
  const visit = (nodes: StateNode[], parentOf: (n: StateNode) => string | undefined): void => {
    for (const node of nodes) {
      const parentId = parentOf(node);
      if (parentId !== undefined && isEntry(node)) pins.set(node.id, 'first');
      if (parentId !== undefined && isExit(node)) pins.set(node.id, 'last');
      order.push(node.children.length > 0 ? packageKey(node.id) : node.id);
      if (node.children.length === 0) {
        items.push({ id: node.id, parentId });
        boxes.set(node.id, buildStateBox(node, boxOptions));
        links.set(node.id, node.link);
        continue;
      }
      composites.push(node);
      const regions = node.regions ?? [];
      const joined = crossed(node);
      const axis = node.regionDirection ?? 'vertical';
      clusters.push({
        id: node.id, parentId, frame: linkedFrame(pointFrame(node, compositeFrame(node, joined)), node.link),
        closed: regions.length > 0 ? { stack: (ids, sizes) => stackRegions(ids, sizes, axis) } : joined ? undefined : { gaps: INNER_GAPS },
      });
      regions.forEach((_, i) => {
        order.push(packageKey(regionId(node.id, i)));
        clusters.push({ id: regionId(node.id, i), parentId: node.id, frame: REGION_FRAME, closed: joined ? {} : { gaps: INNER_GAPS } });
        regionKeys.add(packageKey(regionId(node.id, i)));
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
  const parents = new Map([...items, ...clusters.map((c) => ({ ...c, id: packageKey(c.id) }))].map((i) => [i.id, i.parentId]));
  const given = ast.transitions.map((t) => toRelationship(t, keyOf)).flatMap((r, i): ClassRelationship[] => {
    if (setting('stateDiagramEdgeLabelStyle') !== 'node' || !r.label || r.source === r.target) return [r];
    // The label is an element of its own, which the line passes.
    const id = `label:${i}`;
    const text = richText(r.label, style.labelFontSize);
    const home = parents.get(r.source) === parents.get(r.target) ? parents.get(r.source) : undefined;
    items.push({ id, parentId: home });
    order.push(id);
    boxes.set(id, {
      size: { w: text.w + 8, h: text.h + 8 }, outline: 'rect',
      draw: ({ x, y }) => recolorText(text.drawCentered(x + text.w / 2 + 4, y + text.h / 2 + 4), {
        ...(r.textColor ?? style.labelColor ? { text: (r.textColor ?? style.labelColor)! } : {}), fontFamily: style.fontFamily,
      }),
    });
    const { direction: _, ...rest } = r;
    const bare = { ...rest, label: '', arrowToken: '-->' };
    return [{ ...bare, target: id, targetMarker: 'none' }, { ...bare, source: id, sourceMarker: 'none' }];
  });
  const loops = given.filter((r) => r.source === r.target);

  const { rels, notes } = withLineNotes(given, (ast.notes ?? []).map((n) => ({
    ...n, connections: n.connections.map(keyOf), ...(n.target ? { target: keyOf(n.target) } : {}),
  })), () => true);
  const byItem = new Map(items.map((i) => [i.id, i.parentId]));
  /** In the region of what the note is about. */
  const homeOf = (n: DiagramNote): string | undefined => {
    const near = byItem.get(n.target ?? n.connections[0] ?? '');
    const regions = composites.find((c) => c.id === n.scope)?.regions?.length ?? 0;
    if (regions === 0) return n.scope;
    return near?.startsWith(regionId(n.scope!, 0).slice(0, -1)) ? near : regionId(n.scope!, regions - 1);
  };
  const noted = noteNodes(notes, (id) => byItem.has(id) || compositeIds.has(id.replace(/^package:/, '')), homeOf, direction);
  for (const { id, parentId } of noted.nodes) {
    items.push({ id, parentId });
    order.push(id);
  }
  const margins = noteMargins(noted.rest);
  loopMargins(loops, style.labelFontSize, margins);

  const level = layoutClusters({
    items, clusters, margins, order,
    sizes: new Map([...[...boxes].map(([id, b]) => [id, b.size] as const), ...noted.nodes.map(({ id, box }) => [id, { w: box.w, h: box.h }] as const)]),
    rels: [...rels.filter((r) => r.source !== r.target), ...noted.rels],
    pagePad: PAGE_PAD,
    direction, oneRow: true, pins,
  });
  const { positions, sizes, centers } = level;
  const rectOf = (key: string): Rect => ({ ...sizes.get(key)!, ...positions.get(key)! });

  for (const c of composites) {
    const { top, bottom } = borderTrim(c);
    if (top + bottom === 0) continue;
    const key = packageKey(c.id);
    const { x, y, w, h } = rectOf(key);
    const owner = { x, y: y + top, w, h: h - top - bottom };
    positions.set(key, { x, y: owner.y });
    sizes.set(key, { w, h: owner.h });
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
  for (const [id, { core }] of boxes) {
    if (!core) continue;
    const { x, y } = positions.get(id)!;
    positions.set(id, { x: x + core.x, y: y + core.y });
    sizes.set(id, core);
  }
  const notesDrawn = drawNoteNodes(noted.nodes, level.drawable, rectOf, () => false);
  const drawable = level.drawable.filter((e) => !notesDrawn.tips.has(e));
  const placedLabels: Rect[] = [];
  const offsets = computeLateralOffsets(drawable);
  const solids = [...boxes.keys(), ...noted.nodes.map((n) => n.id)].map((id): [string, Rect] => [id, rectOf(id)]);
  const routes = isOrtho() ? orthoRoutes(
    drawable, loops, new Map(solids), (id) => (positions.has(id) ? rectOf(id) : undefined), level.tabs, style.labelFontSize, direction === 'LR') : undefined;
  for (const edge of drawable) {
    shapes.push(...linked(drawLayeredEdge({
      ...edge, positions, sizes, centers, style, lateralOffset: offsets.get(edge) ?? 0, curve: 'bezier',
      placedLabels, ellipses, diamonds, lr: direction === 'LR', route: routes?.get(edge), tabs: level.tabs,
    }), edge.rel.link));
  }
  for (const rel of routes ? loops : []) {
    shapes.push(...drawLayeredEdge({
      fromId: rel.source, toId: rel.source, waypoints: [], rel, positions, sizes, centers, style, ellipses, diamonds, route: routes!.get(rel),
    }));
  }
  for (const id of new Set(routes ? [] : loops.map((r) => r.source))) {
    drawLayeredSelfLoops(loops.filter((r) => r.source === id), positions.get(id)!, sizes.get(id)!, style, (_, drawn) => shapes.push(...drawn));
  }
  shapes.push(...notesDrawn.shapes);
  const anchors = new Map([...positions].filter(([key]) => !regionKeys.has(key)).map(([key]) => [key, rectOf(key)]));
  let canvas = placeNotes(shapes, { width: level.width, height: level.height }, anchors, noted.rest, rels, PAGE_PAD);
  canvas = fitCanvas(shapes, canvas.width, canvas.height, PAGE_PAD);
  canvas = { width: canvas.width + PAGE_MARGIN.after, height: canvas.height + PAGE_MARGIN.after };
  return decoratePage(
    { ...canvas, background: ast.background ?? '#fff', children: expandTextShapes(shapes) },
    { ...ast.page, ...(ast.title ? { title: { text: ast.title } } : {}) }, PAGE_MARGIN);
}

/** The title goes between the entry points and what is in the state. */
function pointFrame(node: StateNode, frame: ClusterFrame): ClusterFrame {
  const { top, bottom } = borderTrim(node);
  if (top + bottom === 0) return frame;
  return {
    ...frame, header: top > 0 ? 0 : frame.header,
    draw: (pos, size) => frame.draw({ x: pos.x, y: pos.y + top }, { ...size, h: size.h - top - bottom }),
  };
}

/** `A <-- B` runs from B to A, with B above. */
function toRelationship(t: StateTransition, keyOf: (id: string) => string): ClassRelationship {
  const backwards = t.sourceMarker !== 'none' && t.targetMarker === 'none';
  const [from, to] = backwards ? [t.target, t.source] : [t.source, t.target];
  const markers = backwards ? [t.targetMarker, t.sourceMarker] : [t.sourceMarker, t.targetMarker];
  const [sourceMarker, targetMarker] = markers.map((m): EndMarker => (m === 'cross' ? 'circle-cross' : m));
  return {
    ...t, sourceMult: '', targetMult: '', kind: 'association', labelDirection: 'none',
    source: keyOf(from), target: keyOf(to), ...(backwards ? { inverted: true } : {}),
    sourceMarker: sourceMarker!, targetMarker: targetMarker!,
  };
}

/** Concurrent regions share the full width (or height) of their state. */
function stackRegions(ids: string[], sizes: ReadonlyMap<string, BoxSize>, axis: 'vertical' | 'horizontal'): LevelResult {
  let [x, y, w, h] = [0, 0, 0, 0];
  const positions = new Map(ids.map((id) => {
    const s = sizes.get(id)!;
    const pos = { x, y };
    if (axis === 'vertical') y += s.h;
    else x += s.w;
    w = Math.max(w, pos.x + s.w);
    h = Math.max(h, pos.y + s.h);
    return [id, pos] as const;
  }));
  return { positions, width: w, height: h };
}
