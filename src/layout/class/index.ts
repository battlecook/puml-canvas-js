import { isOrtho, orthoRoutes } from '../common/routes.js';
import type { ClassAst, ClassRelationship } from '../../ast/class.js';
import type { Scene, Shape } from '../../scene/types.js';
import {
  computeLateralOffsets, drawLayeredEdge, drawLayeredSelfLoops, drawMemberEdge, viaOf, loopMargins,
} from '../common/edges.js';
import { decoratePage } from '../common/page.js';
import { linked } from '../common/links.js';
import { amount, edgeLook, isOn } from '../common/looks.js';
import { fitCanvas, type Rect } from '../common/shapes.js';
import { drawNoteNodes, noteMargins, noteNodes, placeNotes, withLineNotes } from '../common/notes.js';
import { expandTextShapes } from '../common/text.js';
import { TOGETHER, packageKey, layoutClusters, linkedFrame } from '../common/clusters.js';
import { PAGE_MARGIN, PAGE_PAD } from '../common/levels.js';
import { buildClassBox, isBox, symbolOutline, visibilityIcon } from './box.js';
import { packageFrame } from './packages.js';


const EMPTY: Scene = {
  width: 220, height: 60, background: '#fff',
  children: [{
    type: 'text', x: 110, y: 30, text: '(empty class diagram)', anchor: 'middle', baseline: 'middle',
    font: { family: 'sans-serif', size: 12, color: '#999' },
  }],
};

export function layoutClass(ast: ClassAst): Scene {
  if (ast.classes.length === 0 && ast.packages.length === 0) return EMPTY;
  const direction = ast.direction ?? 'TB';
  const style = edgeLook(ast.arrowColor);
  const boxOptions = { hideEmptyMembers: ast.hideEmptyMembers, textVisibility: ast.textVisibility ?? false, minWidth: amount('minClassWidth') ?? 0 };
  let boxes = new Map(ast.classes.map((c) => [c.id, buildClassBox(c, boxOptions)]));
  if (isOn('sameClassWidth')) {
    const minWidth = Math.max(0, ...ast.classes.filter(isBox).map((c) => boxes.get(c.id)!.size.w));
    boxes = new Map(ast.classes.map((c) => [c.id, buildClassBox(c, { ...boxOptions, minWidth })]));
  }
  const hidden = new Set(ast.classes.filter((c) => c.hidden).map((c) => c.id));

  const byMemberRow = (r: ClassRelationship): boolean => r.sourceMember !== undefined || r.targetMember !== undefined;
  const { rels: relationships, notes: unplaced } = withLineNotes(
    ast.relationships, (ast.notes ?? []).filter((n) => !(n.target && hidden.has(n.target))), (r) => !byMemberRow(r));
  const packages = new Set(ast.packages.map((p) => p.id));
  const named = unplaced.map((n) => (n.target !== undefined && !boxes.has(n.target) && packages.has(n.target) ? { ...n, target: packageKey(n.target) } : n));
  const noted = noteNodes(
    named, (id) => boxes.has(id) || packages.has(id.replace(/^package:/, '')), (n) => n.scope, direction);

  const loops = relationships.filter((r) => r.source === r.target);
  const roomy = new Map([...boxes].map(([id, b]) => [id, b.size]));
  for (const { id, box } of noted.nodes) roomy.set(id, { w: box.w, h: box.h });

  const margins = noteMargins(noted.rest);
  loopMargins(loops, style.labelFontSize, margins);
  // `together` groups are clusters without a frame.
  const groups = new Map<string, string | undefined>();
  const homeOf = (together: string[] | undefined, owner: string | undefined): string | undefined => {
    let home = owner;
    for (const group of together ?? []) {
      if (!groups.has(group)) groups.set(group, home);
      home = group;
    }
    return home;
  };
  const items = ast.classes.map((c) => ({ id: c.id, parentId: homeOf(c.together, c.packageId) }));
  const packageHomes = new Map(ast.packages.map((p) => [p.id, homeOf(p.together, p.parentId)]));
  const level = layoutClusters({
    margins,
    items: [
      ...items,
      ...noted.nodes.map(({ id, parentId }) => ({ id, parentId })),
    ],
    clusters: [
      ...[...groups].map(([id, parentId]) => ({ id, parentId, frame: TOGETHER })),
      ...ast.packages.map((p) => ({ id: p.id, parentId: packageHomes.get(p.id), frame: linkedFrame(packageFrame(p), p.link) })),
    ],
    sizes: roomy,
    rels: [...relationships.filter((r) => r.source !== r.target), ...noted.rels],
    pagePad: PAGE_PAD,
    direction,
  });

  // Edges end on the symbol of a circle, not on the name below it.
  const positions = new Map(level.positions);
  const sizes = new Map(level.sizes);
  for (const c of ast.classes) {
    const outline = symbolOutline(c, level.positions.get(c.id)!, boxes.get(c.id)!.size);
    positions.set(c.id, outline.pos);
    sizes.set(c.id, outline.size);
  }
  const rectOf = (id: string): Rect => ({ ...sizes.get(id)!, ...positions.get(id)! });
  const rowRect = (id: string, member: string | undefined): Rect | undefined => {
    const row = member === undefined ? undefined : boxes.get(id)?.rowOf(member);
    const r = rectOf(id);
    return row && { x: r.x, y: r.y + row.y, w: r.w, h: row.h };
  };
  const textRect = (id: string, member: string): Rect | undefined => {
    const row = boxes.get(id)?.rowOf(member);
    const r = rectOf(id);
    return row && { ...row, x: r.x + row.x, y: r.y + row.y };
  };

  const shapes: Shape[] = [...level.frames];
  const visible = (r: ClassRelationship): boolean => !hidden.has(r.source) && !hidden.has(r.target);
  const byMember = level.drawable.filter((e) =>
    rowRect(e.rel.source, e.rel.sourceMember) ?? rowRect(e.rel.target, e.rel.targetMember));
  byMember.filter((e) => visible(e.rel)).forEach((e) => {
    const { rel } = e;
    shapes.push(...linked(drawMemberEdge(rel, {
      from: { box: rectOf(rel.source), row: rowRect(rel.source, rel.sourceMember) },
      to: { box: rectOf(rel.target), row: rowRect(rel.target, rel.targetMember) }, style, via: viaOf(e, level.centers),
    }), rel.link));
  });
  const notesDrawn = drawNoteNodes(
    noted.nodes, level.drawable, (id) => ({ ...(positions.get(id) ?? level.positions.get(id))!, ...(sizes.get(id) ?? level.sizes.get(id))! }), (id) => !roomy.has(id), textRect);
  const drawable = level.drawable.filter((e) => !notesDrawn.tips.has(e) && !byMember.includes(e) && visible(e.rel));
  const placedLabels: Rect[] = [];
  const offsets = computeLateralOffsets(drawable);
  const solids = [...ast.classes.map((c) => c.id), ...noted.nodes.map((n) => n.id)].filter((id) => positions.has(id)).map((id): [string, Rect] => [id, rectOf(id)]);
  const routes = isOrtho() ? orthoRoutes(
    drawable, loops.filter(visible), new Map(solids), (id) => (positions.has(id) ? rectOf(id) : undefined), level.tabs, style.labelFontSize, direction === 'LR') : undefined;
  for (const edge of drawable) {
    const drawn = drawLayeredEdge({
      ...edge, positions, sizes, centers: level.centers, style, lateralOffset: offsets.get(edge) ?? 0, curve: 'bezier',
      placedLabels, lr: direction === 'LR', route: routes?.get(edge), tabs: level.tabs,
      obstacles: ast.classes.filter((c) => c.id !== edge.fromId && c.id !== edge.toId).map((c) => rectOf(c.id)),
    });
    if (edge.rel.labelVisibility) {
      const label = drawn.find((s) => s.type === 'text' && s.text === edge.rel.label);
      if (label?.type === 'text') {
        drawn.push(...visibilityIcon(edge.rel.labelVisibility, false, label.x + 4, label.y));
        label.x += 12;
      }
    }
    shapes.push(...linked(drawn, edge.rel.link));
  }
  for (const rel of routes ? loops.filter(visible) : []) {
    shapes.push(...linked(drawLayeredEdge({
      fromId: rel.source, toId: rel.source, waypoints: [], rel, positions, sizes, centers: level.centers, style, route: routes!.get(rel),
    }), rel.link));
  }
  for (const id of new Set(routes ? [] : loops.filter(visible).map((r) => r.source))) {
    const own = loops.filter((r) => r.source === id);
    drawLayeredSelfLoops(own, positions.get(id)!, sizes.get(id)!, style, (r, drawn) => shapes.push(...linked(drawn, own.find((o) => o === r)?.link)));
  }
  for (const [id, box] of boxes) if (!hidden.has(id)) shapes.push(...box.draw(level.positions.get(id)!));

  shapes.push(...notesDrawn.shapes);

  const anchors = new Map<string, Rect>([...level.positions].map(([id, p]) => [id, { ...p, ...level.sizes.get(id)! }]));
  for (const [id, b] of boxes) anchors.set(id, { ...level.positions.get(id)!, ...b.size });
  const notes = noted.rest.map((n) => {
    const row = n.target ? rowRect(n.target, n.member) : undefined;
    if (!row) return n;
    const key = `${n.target}::${n.member}`;
    anchors.set(key, row);
    return { ...n, target: key };
  });
  let canvas = placeNotes(
    shapes, { width: level.width, height: level.height }, anchors, notes, relationships, PAGE_PAD);
  canvas = fitCanvas(shapes, canvas.width, canvas.height, PAGE_PAD);
  canvas = { width: canvas.width + PAGE_MARGIN.after, height: canvas.height + PAGE_MARGIN.after };

  return decoratePage(
    { ...canvas, background: ast.background ?? '#fff', children: expandTextShapes(shapes) },
    { ...ast.page, ...(ast.title ? { title: { text: ast.title } } : {}) }, PAGE_MARGIN);
}
