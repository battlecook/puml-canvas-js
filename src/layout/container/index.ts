import type { ClassRelationship } from '../../ast/class.js';
import type { ContainerAst, ContainerNode, ContainerRelationship } from '../../ast/container.js';
import type { DiagramNote } from '../../parser/common/source.js';
import type { Scene, Shape } from '../../scene/types.js';
import { layoutClusters, packageKey, shiftLevel } from '../common/clusters.js';
import { SELF_LOOP_OUT, computeLateralOffsets, drawLayeredEdge, drawLayeredSelfLoop } from '../common/edges.js';
import { PAGE_PAD, layoutLevel } from '../common/levels.js';
import { placeNotes } from '../common/notes.js';
import { fitCanvas, translateShapes } from '../common/shapes.js';
import { expandTextShapes, richText } from '../common/text.js';
import type { BoxSize, EdgeStyle, Position } from '../common/types.js';
import { PORT_SIZE, buildElement, elementFrame, isPort, type Element } from './elements.js';

const EDGE_STYLE: EdgeStyle = { color: '#181818', fontFamily: 'sans-serif', labelFontSize: 13, labelBeside: true };

/** Component, deployment and object diagrams. */
export function layoutContainer(ast: ContainerAst): Scene {
  if (ast.nodes.length === 0) return emptyScene(ast.kind);
  const opts = { componentStyle: ast.componentStyle, hideStereotypes: ast.hideStereotypes };

  // Flatten the tree; elements with children become clusters.
  const items: Array<{ id: string; parentId?: string | undefined }> = [];
  const clusters: Array<{ node: ContainerNode; parentId?: string | undefined }> = [];
  const notes: ContainerNode[] = [];
  const elements = new Map<string, Element>();
  const parentOf = new Map<string, string | undefined>();
  const visit = (nodes: ContainerNode[], parentId: string | undefined): void => {
    for (const node of nodes) {
      parentOf.set(node.id, parentId);
      if (node.nodeKind === 'note') notes.push(node);
      else if (node.children.length > 0) {
        clusters.push({ node, parentId });
        visit(node.children, node.id);
      } else {
        items.push({ id: node.id, parentId });
        elements.set(node.id, buildElement(node, opts));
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

  const level = layoutClusters({
    items,
    clusters: clusters.map(({ node, parentId }) => ({ id: node.id, parentId, frame: elementFrame(node, opts) })),
    sizes: roomy,
    rels: drawn.filter((r) => r.source !== r.target),
    pagePad: PAGE_PAD,
    layoutLevel: (ids, sizes, levelRels) => layoutLevel(ids, sizes, levelRels, ast.direction ?? 'TB'),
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
  const offsets = computeLateralOffsets(drawable);
  for (const edge of drawable) {
    shapes.push(...drawLayeredEdge({
      ...edge, positions, sizes, centers: placed.centers!, style: EDGE_STYLE, lateralOffset: offsets.get(edge) ?? 0,
    }));
  }
  for (const r of loops) {
    const pos = positions.get(r.source);
    const size = sizes.get(r.source);
    if (pos && size) shapes.push(...drawLayeredSelfLoop(r, pos, size, EDGE_STYLE));
  }
  for (const [id, element] of elements) shapes.push(...element.draw(positions.get(id)!));

  const boxes = new Map([...positions].map(([id, p]) => [id, { ...p, ...sizes.get(id)! }]));
  let canvas = placeNotes(
    shapes, { width: placed.width, height: placed.height }, boxes,
    notes.map((n) => toNote(n, ast.relationships, keyOf)), rels, PAGE_PAD);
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
  return { width, height: canvas.height, background: '#fff', children: expandTextShapes(shapes) };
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
    const box = positions.get(packageKey(node.id))!;
    const size = sizes.get(packageKey(node.id))!;
    for (const bottom of [false, true]) {
      const side = ports.filter((p) => (p.nodeKind === 'portout') === bottom)
        .sort((a, b) => positions.get(a.id)!.x - positions.get(b.id)!.x);
      const total = side.reduce((s, p) => s + sizes.get(p.id)!.w, 0);
      const gap = Math.max(8, (size.w - total) / (side.length + 1));
      let x = box.x + gap;
      for (const p of side) {
        const w = sizes.get(p.id)!.w;
        const y = box.y + (bottom ? size.h : 0) - PORT_SIZE / 2;
        positions.set(p.id, { x, y });
        centers.set(p.id, { cx: x + w / 2, cy: y + PORT_SIZE / 2 });
        x += w + gap;
      }
    }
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
