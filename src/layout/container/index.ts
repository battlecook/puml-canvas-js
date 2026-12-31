import type { ClassRelationship } from '../../ast/class.js';
import type { ContainerAst, ContainerNode, ContainerRelationship } from '../../ast/container.js';
import type { DiagramNote } from '../../parser/common/source.js';
import type { Scene, Shape } from '../../scene/types.js';
import { layoutClusters, linkedFrame, packageKey, shiftLevel } from '../common/clusters.js';
import { SELF_LOOP_OUT, computeLateralOffsets, drawLayeredEdge, drawLayeredSelfLoop } from '../common/edges.js';
import { PAGE_PAD, layoutLevel } from '../common/levels.js';
import { buildNote, noteMargins, placeNotes } from '../common/notes.js';
import { linked } from '../common/links.js';
import { decoratePage } from '../common/page.js';
import { snapToBorder } from '../common/ports.js';
import { fitCanvas, translateShapes, type Rect } from '../common/shapes.js';
import { expandTextShapes, richText } from '../common/text.js';
import type { BoxSize, EdgeStyle, Position } from '../common/types.js';
import { buildElement, elementFrame, isPort, type Element } from './elements.js';

/** Component, deployment and object diagrams. */
export function layoutContainer(ast: ContainerAst): Scene {
  if (ast.nodes.length === 0) return emptyScene(ast.kind);
  const edgeStyle: EdgeStyle = {
    color: ast.arrowColor ?? '#181818', fontFamily: 'sans-serif', labelFontSize: ast.arrowFontSize ?? 13, labelBeside: true,
    ...(ast.arrowTextColor ? { labelColor: ast.arrowTextColor } : {}), ...(ast.centered ? { labelCentered: true } : {}),
    ...(ast.arrowColor ? { markerColor: ast.arrowColor } : {}),
  };
  const opts = { componentStyle: ast.componentStyle, hideStereotypes: ast.hideStereotypes, wrapWidth: ast.wrapWidth };

  // Flatten the tree; elements with children become clusters.
  const items: Array<{ id: string; parentId?: string | undefined }> = [];
  const clusters: Array<{ node: ContainerNode; parentId?: string | undefined }> = [];
  const notes: ContainerNode[] = [];
  // A note joined to elements by explicit lines takes part in the layout.
  const joinedNote = (n: ContainerNode): boolean => n.anchorId === undefined && n.anchorLink === undefined
    && ast.relationships.some((r) => r.source === n.id || r.target === n.id);
  const elements = new Map<string, Element>();
  const usecases = new Set<string>();
  const order: string[] = [];
  const parentOf = new Map<string, string | undefined>();
  const visit = (nodes: ContainerNode[], parentId: string | undefined): void => {
    for (const node of nodes) {
      parentOf.set(node.id, parentId);
      order.push(node.children.length > 0 ? packageKey(node.id) : node.id);
      if (node.nodeKind === 'note' && joinedNote(node)) {
        const box = buildNote(node.text ?? node.name, node.fill);
        items.push({ id: node.id, parentId });
        elements.set(node.id, { size: { w: box.w, h: box.h }, draw: ({ x, y }) => box.draw(x, y) });
      } else if (node.nodeKind === 'note') notes.push(node);
      else if (node.children.length > 0) {
        clusters.push({ node, parentId });
        visit(node.children, node.id);
      } else {
        items.push({ id: node.id, parentId });
        elements.set(node.id, buildElement(node, opts));
        if (node.nodeKind === 'usecase') usecases.add(node.id);
      }
    }
  };
  visit(ast.nodes, undefined);

  const clusterIds = new Set(clusters.map((c) => c.node.id));
  const noteIds = new Set(notes.map((n) => n.id));
  const keyOf = (id: string): string => (clusterIds.has(id) ? packageKey(id) : id);
  const isLinkToNote = (r: ContainerRelationship): boolean => noteIds.has(r.source) || noteIds.has(r.target);
  const rels = ast.relationships.map((r): ClassRelationship => ({
    sourceMult: '', targetMult: '', kind: 'association', labelDirection: 'none', ...r,
    source: keyOf(r.source), target: keyOf(r.target),
  }));
  const drawn = rels.filter((_, i) => !isLinkToNote(ast.relationships[i]!));
  const loops = drawn.filter((r) => r.source === r.target);

  // Self-loops hang off the right edge; give them room.
  const roomy = new Map([...elements].map(([id, e]) => [id, e.size]));
  for (const r of loops) {
    const size = elements.get(r.source)?.size;
    if (size) roomy.set(r.source, { ...size, w: size.w + SELF_LOOP_OUT + 28 });
  }

  const attached = notes.map((n) => toNote(n, ast.relationships, keyOf));
  /** Whether an element is the end `key` of an edge, or in it. */
  const within = (id: string, key: string): boolean => {
    for (let at: string | undefined = id; at !== undefined; at = parentOf.get(at)) if (at === key || packageKey(at) === key) return true;
    return false;
  };
  const level = layoutClusters({
    order,
    margins: noteMargins(attached),
    items,
    clusters: clusters.map(({ node, parentId }) => ({ id: node.id, parentId, frame: linkedFrame(elementFrame(node, opts), node.link) })),
    sizes: roomy,
    rels: drawn.filter((r) => r.source !== r.target),
    pagePad: PAGE_PAD,
    layoutLevel: (ids, sizes, levelRels, hints) =>
      layoutLevel(ids, sizes, levelRels, ast.direction ?? 'TB', hints),
  });
  const title = richText(ast.title, 14, true);
  const top = ast.title ? title.h + 10 : 0;
  translateShapes(level.frames, 0, top);
  const placed = shiftLevel(level, top);
  const { positions } = placed;
  const sizes = new Map<string, BoxSize>([...level.sizes, ...[...elements].map(([id, e]) => [id, e.size] as const)]);

  snapPorts(ast.nodes, positions, sizes, placed.centers!);

  const shapes: Shape[] = [...level.frames];
  const drawable = level.drawable;
  const placedLabels: Rect[] = [];
  const offsets = computeLateralOffsets(drawable);
  const solid = [...elements.keys()].map((id): [string, Rect] => [id, { ...positions.get(id)!, ...sizes.get(id)! }]);
  for (const edge of drawable) {
    shapes.push(...linked(drawLayeredEdge({
      ...edge, positions, sizes, centers: placed.centers!, style: edgeStyle, lateralOffset: offsets.get(edge) ?? 0,
      curve: 'bezier', placedLabels, ellipses: usecases,
      obstacles: solid.filter(([id]) => !within(id, edge.fromId) && !within(id, edge.toId)).map(([, r]) => r), lr: ast.direction === 'LR',
    }), edge.rel.link));
  }
  for (const r of loops) {
    const pos = positions.get(r.source);
    const size = sizes.get(r.source);
    if (pos && size) shapes.push(...linked(drawLayeredSelfLoop(r, pos, size, edgeStyle), r.link));
  }
  for (const [id, element] of elements) shapes.push(...element.draw(positions.get(id)!));

  const boxes = new Map([...positions].map(([id, p]) => [id, { ...p, ...sizes.get(id)! }]));
  let canvas = placeNotes(
    shapes, { width: placed.width, height: placed.height }, boxes,
    attached, rels, PAGE_PAD);
  canvas = fitCanvas(shapes, canvas.width, canvas.height, PAGE_PAD);

  const footer = ast.footer ? richText(ast.footer.replace(/\\n/g, '\n'), 12) : null;
  const width = Math.max(canvas.width, title.w + PAGE_PAD * 2, (footer?.w ?? 0) + PAGE_PAD * 2);
  translateShapes(shapes, (width - canvas.width) / 2, 0);
  if (ast.title) shapes.push(...title.drawCentered(width / 2, PAGE_PAD + title.h / 2));
  if (footer) {
    for (const s of footer.draw(width / 2, canvas.height + footer.h / 2, 'middle')) {
      shapes.push(s.type === 'text' ? { ...s, font: { ...s.font!, color: '#888' } } : s);
    }
    canvas.height += footer.h + 8;
  }
  return decoratePage(
    { width, height: canvas.height, background: ast.background ?? '#fff', children: expandTextShapes(shapes) }, ast.page);
}

function toNote(n: ContainerNode, rels: ContainerRelationship[], keyOf: (id: string) => string): DiagramNote {
  const connections = rels.flatMap((r) => (r.source === n.id ? [r.target] : r.target === n.id ? [r.source] : []));
  const note: DiagramNote = { text: n.text ?? n.name, side: n.anchorSide ?? 'right', connections: connections.map(keyOf) };
  if (n.anchorId !== undefined) note.target = keyOf(n.anchorId);
  else if (n.anchorLink !== undefined) note.link = n.anchorLink;
  if (n.fill) note.color = n.fill;
  return note;
}

/** Move ports onto the border of the element that owns them. */
function snapPorts(
  nodes: ContainerNode[], positions: Map<string, Position>, sizes: Map<string, BoxSize>,
  centers: Map<string, { cx: number; cy: number }>,
): void {
  for (const node of nodes) {
    snapPorts(node.children, positions, sizes, centers);
    const ports = node.children.filter(isPort);
    if (ports.length === 0) continue;
    const owner = { ...positions.get(packageKey(node.id))!, ...sizes.get(packageKey(node.id))! };
    const ids = (bottom: boolean): string[] =>
      ports.filter((p) => (p.nodeKind === 'portout') === bottom).map((p) => p.id);
    snapToBorder(ids(false), owner, 'top', { positions, sizes, centers });
    snapToBorder(ids(true), owner, 'bottom', { positions, sizes, centers });
  }
}

function emptyScene(kind: ContainerAst['kind']): Scene {
  return {
    width: 220,
    height: 60,
    background: '#fff',
    children: [{
      type: 'text', x: 110, y: 30, text: `(empty ${kind} diagram)`, anchor: 'middle', baseline: 'middle',
      font: { family: 'sans-serif', size: 12, color: '#999' },
    }],
  };
}
