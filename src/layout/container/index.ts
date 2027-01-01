import { isOrtho, orthoRoutes } from '../common/routes.js';
import type { ClassRelationship } from '../../ast/class.js';
import type { ContainerAst, ContainerNode, ContainerRelationship } from '../../ast/container.js';
import type { DiagramNote } from '../../parser/common/source.js';
import { cssColor } from '../../parser/common/source.js';
import type { Scene, Shape } from '../../scene/types.js';
import { TOGETHER, layoutClusters, linkedFrame, packageKey, type ClusterFrame } from '../common/clusters.js';
import { computeLateralOffsets, drawLayeredEdge, drawLayeredSelfLoops, loopMargins, drawMemberEdge, viaOf, type MemberEnd } from '../common/edges.js';
import { PAGE_MARGIN, PAGE_PAD } from '../common/levels.js';
import { drawNoteNodes, noteMargins, noteNodes, placeNotes, withLineNotes } from '../common/notes.js';
import { linked } from '../common/links.js';
import { edgeLook, setting } from '../common/looks.js';
import { decoratePage } from '../common/page.js';
import { snapToBorder } from '../common/ports.js';
import { fitCanvas, type Rect } from '../common/shapes.js';
import { expandTextShapes } from '../common/text.js';
import type { BoxSize, EdgeStyle, Position } from '../common/types.js';
import { PORT_ROOM, PORT_SIZE, buildElement, elementFrame, isPort, type Element } from './elements.js';

/** Component, deployment and object diagrams. */
export function layoutContainer(ast: ContainerAst): Scene {
  if (ast.nodes.length === 0) return emptyScene(ast.kind);
  const common = edgeLook(ast.arrowColor);
  const edgeStyle: EdgeStyle = {
    ...common, labelFontSize: ast.arrowFontSize ?? common.labelFontSize,
    ...(ast.arrowTextColor ? { labelColor: ast.arrowTextColor } : {}),
  };
  const opts = { componentStyle: ast.componentStyle, hideStereotypes: ast.hideStereotypes, wrapWidth: ast.wrapWidth };

  // Flatten the tree; elements with children become clusters.
  const items: Array<{ id: string; parentId?: string | undefined }> = [];
  const clusters: Array<{ node: ContainerNode; parentId?: string | undefined }> = [];
  const notes: ContainerNode[] = [];
  const elements = new Map<string, Element>();
  const groups = new Set<string>();
  const round = new Set<string>();
  const order: string[] = [];
  const parentOf = new Map<string, string | undefined>();
  const pins = new Map<string, 'first' | 'last'>();
  const groupsOf = new Map<string, string | undefined>();
  const visit = (nodes: ContainerNode[], parentId: string | undefined): void => {
    for (const node of nodes) {
      let home = parentId;
      for (const group of node.nodeKind === 'note' ? [] : node.together ?? []) {
        if (!groupsOf.has(group)) {
          groupsOf.set(group, home);
          order.push(packageKey(group));
        }
        home = group;
      }
      if (parentId !== undefined && isPort(node)) pins.set(node.id, node.nodeKind === 'portout' ? 'last' : 'first');
      parentOf.set(node.id, parentId);
      order.push(node.children.length > 0 ? packageKey(node.id) : node.id);
if (node.nodeKind === 'note') notes.push(node);
      else if (node.children.length > 0) {
        clusters.push({ node, parentId: home });
        visit(node.children, node.id);
      } else {
        items.push({ id: node.id, parentId: home });
        elements.set(node.id, buildElement(node, opts));
        if (node.group) groups.add(node.id);
        if (node.nodeKind === 'usecase') round.add(node.id);
      }
    }
  };
  visit(ast.nodes, undefined);

  const clusterIds = new Set(clusters.map((c) => c.node.id));
  const clusterKeys = new Set([...clusterIds].map(packageKey));
  const noteIds = new Set(notes.map((n) => n.id));
  const keyOf = (id: string): string => (clusterIds.has(id) ? packageKey(id) : id);
  const isLinkToNote = (r: ContainerRelationship): boolean => noteIds.has(r.source) || noteIds.has(r.target);
  const rels = ast.relationships.map((r): ClassRelationship => ({
    sourceMult: '', targetMult: '', kind: 'association', labelDirection: 'none', ...r,
    source: keyOf(r.source), target: keyOf(r.target),
  }));
  const loops = rels.filter((r) => r.source === r.target);

  const roomy = new Map([...elements].map(([id, e]) => [id, e.size]));

  const { rels: drawn, notes: unplaced } = withLineNotes(
    rels, notes.map((n) => toNote(n, ast.relationships, keyOf)), () => true);
  const noted = noteNodes(
    unplaced, (id) => elements.has(id) || noteIds.has(id) || clusterKeys.has(id), (n) => parentOf.get(n.id!), ast.direction ?? 'TB',
    (n, end) => rels.find((r) => (r.source === n.id && r.target === end) || (r.target === n.id && r.source === end)));
  for (const { id, box, parentId } of noted.nodes) {
    items.push({ id, parentId });
    roomy.set(id, { w: box.w, h: box.h });
  }
  /** Whether an element is the end `key` of an edge, or in it. */
  const within = (id: string, key: string): boolean => {
    for (let at: string | undefined = id; at !== undefined; at = parentOf.get(at)) if (at === key || packageKey(at) === key) return true;
    return false;
  };
  // Elements with empty braces are not put into rows either.
  for (const [id, size] of roomy) {
    if (groups.has(id) && !size.inset) roomy.set(id, { ...size, inset: { left: 0, top: 0, right: 0, bottom: 0 } });
  }
  const margins = noteMargins(noted.rest);
  loopMargins(loops, edgeStyle.labelFontSize, margins);
  const level = layoutClusters({
    order,
    margins,
    items,
    clusters: [...[...groupsOf].map(([id, parentId]) => ({ id, parentId, frame: TOGETHER })), ...clusters.map(({ node, parentId }) => ({ id: node.id, parentId, frame: linkedFrame(portFrame(node, elementFrame(node, opts)), node.link) }))],
    sizes: roomy,
    rels: [
      ...drawn.filter((r, i) => r.source !== r.target && !isLinkToNote(ast.relationships[i]!)), ...noted.rels,
    ],
    pagePad: PAGE_PAD,
    direction: ast.direction ?? 'TB', pins,
  });
  const { positions } = level;
  const sizes = new Map<string, BoxSize>([...level.sizes, ...[...elements].map(([id, e]) => [id, e.size] as const)]);

  snapPorts(ast.nodes, positions, sizes, level.centers);

  const shapes: Shape[] = [...level.frames];
  // Edges end on the circle of an interface, not on its name.
  const [endAt, endSize] = [new Map(positions), new Map(sizes)];
  for (const [id, { core }] of elements) {
    if (!core) continue;
    const p = positions.get(id)!;
    endAt.set(id, { x: p.x + core.x, y: p.y + core.y });
    endSize.set(id, core);
    if (core.w !== PORT_SIZE) round.add(id);
  }
  const rowRect = (id: string, member: string | undefined): Rect | undefined => {
    const row = member === undefined ? undefined : elements.get(id)?.rowOf?.(member);
    const pos = positions.get(id);
    return row && pos && { ...row, x: pos.x, y: pos.y + row.y };
  };
  const byRow = new Set(level.drawable.filter(({ rel }) => rowRect(rel.source, rel.sourceMember) ?? rowRect(rel.target, rel.targetMember)));
  for (const e of byRow) {
    const { rel } = e;
    const end = (id: string, member: string | undefined): MemberEnd => ({ box: { ...positions.get(id)!, ...sizes.get(id)! }, row: rowRect(id, member) });
    shapes.push(...linked(drawMemberEdge(rel, {
      from: end(rel.source, rel.sourceMember), to: end(rel.target, rel.targetMember), style: edgeStyle, via: viaOf(e, level.centers),
    }), rel.link));
  }
  const notesDrawn = drawNoteNodes(
    noted.nodes, level.drawable, (id) => ({ ...endAt.get(id)!, ...endSize.get(id)! }), (id) => clusterKeys.has(id) || noteIds.has(id));
  const drawable = level.drawable.filter((e) => !notesDrawn.tips.has(e) && !byRow.has(e));
  const placedLabels: Rect[] = [];
  const offsets = computeLateralOffsets(drawable);
  const at = (id: string): Rect | undefined => (endAt.has(id) ? { ...endSize.get(id)!, ...endAt.get(id)! } : undefined);
  const routes = isOrtho() ? orthoRoutes(
    drawable, loops, new Map([...elements.keys(), ...noteIds].flatMap((id) => (at(id) ? [[id, at(id)!]] : []))), at, level.tabs, edgeStyle.labelFontSize, ast.direction === 'LR') : undefined;
  const solid = [...elements.keys()].map((id): [string, Rect] => [id, { ...positions.get(id)!, ...sizes.get(id)! }]);
  for (const edge of drawable) {
    shapes.push(...linked(drawLayeredEdge({
      ...edge, positions: endAt, sizes: endSize, centers: level.centers, style: edgeStyle, lateralOffset: offsets.get(edge) ?? 0,
      curve: 'bezier', placedLabels, ellipses: round, route: routes?.get(edge), tabs: level.tabs,
      obstacles: solid.filter(([id]) => !within(id, edge.fromId) && !within(id, edge.toId)).map(([, r]) => r), lr: ast.direction === 'LR',
    }), edge.rel.link));
  }
  for (const rel of routes ? loops : []) {
    shapes.push(...linked(drawLayeredEdge({
      fromId: rel.source, toId: rel.source, waypoints: [], rel, positions: endAt, sizes: endSize, centers: level.centers, style: edgeStyle, ellipses: round, route: routes!.get(rel),
    }), rel.link));
  }
  for (const id of new Set(routes ? [] : loops.map((r) => r.source))) {
    const [pos, size] = [positions.get(id), sizes.get(id)];
    const own = loops.filter((r) => r.source === id);
    if (pos && size) drawLayeredSelfLoops(own, pos, size, edgeStyle, (r, drawn) => shapes.push(...linked(drawn, own.find((o) => o === r)?.link)));
  }
  for (const [id, element] of elements) shapes.push(...element.draw(positions.get(id)!));

  shapes.push(...notesDrawn.shapes);

  const boxes = new Map([...positions].map(([id, p]) => [id, { ...p, ...sizes.get(id)! }]));
  let canvas = placeNotes(
    shapes, { width: level.width, height: level.height }, boxes,
    noted.rest, rels, PAGE_PAD);
  canvas = fitCanvas(shapes, canvas.width, canvas.height, PAGE_PAD);
  canvas = { width: canvas.width + PAGE_MARGIN.after, height: canvas.height + PAGE_MARGIN.after };

  const ground = setting('backgroundColor');
  return decoratePage(
    { ...canvas, background: ast.background ?? (ground ? cssColor(ground) : '#fff'), children: expandTextShapes(shapes) },
    {
      ...ast.page, ...(ast.title ? { title: { text: ast.title } } : {}),
      ...(ast.footer ? { footer: { text: ast.footer.replace(/\\n/g, '\n') } } : {}),
    }, PAGE_MARGIN);
}

function toNote(n: ContainerNode, rels: ContainerRelationship[], keyOf: (id: string) => string): DiagramNote {
  const connections = rels.flatMap((r) => (r.source === n.id ? [r.target] : r.target === n.id ? [r.source] : []));
  const note: DiagramNote = { id: n.id, text: n.text ?? n.name, side: n.anchorSide ?? (n.anchorLink === undefined ? 'right' : 'bottom'), connections: connections.map(keyOf) };
  if (n.anchorId !== undefined) note.target = keyOf(n.anchorId);
  else if (n.anchorLink !== undefined) note.link = n.anchorLink;
  if (n.fill) note.color = n.fill;
  return note;
}

/** How far inside the area of an element its borders run, so that they cross its ports. */
function portTrim(node: ContainerNode): { top: number; bottom: number } {
  const has = (out: boolean): boolean => node.children.some((c) => isPort(c) && (c.nodeKind === 'portout') === out);
  return { top: has(false) ? PORT_ROOM / 2 + 16 : 0, bottom: has(true) ? PORT_ROOM / 2 + 16 : 0 };
}

/** The title goes between the ports and what is in the element. */
function portFrame(node: ContainerNode, frame: ClusterFrame): ClusterFrame {
  const { top, bottom } = portTrim(node);
  if (top + bottom === 0) return frame;
  return {
    ...frame, header: 0,
    draw: (pos, size) => frame.draw({ x: pos.x, y: pos.y + top }, { ...size, h: size.h - top - bottom }),
  };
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
    const { top, bottom } = portTrim(node);
    const [pos, size] = [positions.get(packageKey(node.id))!, sizes.get(packageKey(node.id))!];
    const owner = { x: pos.x, y: pos.y + top, w: size.w, h: size.h - top - bottom };
    positions.set(packageKey(node.id), { x: owner.x, y: owner.y });
    sizes.set(packageKey(node.id), { w: owner.w, h: owner.h });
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
