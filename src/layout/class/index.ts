import type { ClassAst, ClassRelationship } from '../../ast/class.js';
import type { Scene, Shape } from '../../scene/types.js';
import {
  SELF_LOOP_OUT, computeLateralOffsets, drawLayeredEdge, drawLayeredSelfLoop, drawMemberEdge,
} from '../common/edges.js';
import { decoratePage } from '../common/page.js';
import { linked } from '../common/links.js';
import { amount, edgeLook, isOn } from '../common/looks.js';
import { fitCanvas, type Rect } from '../common/shapes.js';
import { buildNote, noteMargins, placeNotes } from '../common/notes.js';
import { expandTextShapes } from '../common/text.js';
import { layoutClusters, linkedFrame } from '../common/clusters.js';
import { PAGE_MARGIN, PAGE_PAD, layoutLevel } from '../common/levels.js';
import { plainLink } from '../../parser/class/relationships.js';
import { buildClassBox, isBox, symbolOutline, visibilityIcon } from './box.js';
import { packageFrame } from './packages.js';

const LOOP_ROOM = SELF_LOOP_OUT + 28;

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

  // A note joined to classes by explicit lines takes part in the layout.
  const joined = new Map((ast.notes ?? []).filter((n) => n.alias && n.connections.length > 0)
    .map((n) => [`note:${n.alias}`, { note: n, box: buildNote(n.text, n.color) }]));
  const noteLinks = [...joined].flatMap(([id, { note }]) => note.connections.map((c) =>
    (note.below?.includes(c) ? plainLink(id, c, '..') : plainLink(c, id, '..'))));

  const loops = ast.relationships.filter((r) => r.source === r.target);
  // Self-loops hang off the right edge; give them room.
  const roomy = new Map([...boxes].map(([id, b]) => [id, b.size]));
  for (const [id, { box }] of joined) roomy.set(id, { w: box.w, h: box.h });
  for (const r of loops) {
    const size = boxes.get(r.source)?.size;
    if (size) roomy.set(r.source, { ...size, w: size.w + LOOP_ROOM });
  }

  const level = layoutClusters({
    margins: noteMargins(ast.notes ?? []),
    items: [
      ...ast.classes.map((c) => ({ id: c.id, parentId: c.packageId })),
      ...[...joined.keys()].map((id) => ({ id })),
    ],
    clusters: ast.packages.map((p) => ({ id: p.id, parentId: p.parentId, frame: linkedFrame(packageFrame(p), p.link) })),
    sizes: roomy,
    rels: [...ast.relationships.filter((r) => r.source !== r.target), ...noteLinks],
    pagePad: PAGE_PAD,
    layoutLevel: (ids, sizes, rels, hints) => layoutLevel(ids, sizes, rels, direction, hints),
  });

  // Edges end on the symbol of a circle, not on the name below it.
  const positions = new Map(level.positions);
  const sizes = new Map(level.sizes);
  for (const c of ast.classes) {
    const outline = symbolOutline(c, level.positions.get(c.id)!, boxes.get(c.id)!.size);
    positions.set(c.id, outline.pos);
    sizes.set(c.id, outline.size);
  }
  const rectOf = (id: string): Rect => ({ ...positions.get(id)!, ...sizes.get(id)! });
  const rowRect = (id: string, member: string | undefined): Rect | undefined => {
    const y = member === undefined ? undefined : boxes.get(id)?.rowOf(member);
    const r = rectOf(id);
    return y === undefined ? undefined : { x: r.x, y: r.y + y - 1, w: r.w, h: 2 };
  };

  const shapes: Shape[] = [...level.frames];
  const visible = (r: ClassRelationship): boolean => !hidden.has(r.source) && !hidden.has(r.target);
  const byMember = level.drawable.filter((e) =>
    rowRect(e.rel.source, e.rel.sourceMember) ?? rowRect(e.rel.target, e.rel.targetMember));
  byMember.filter((e) => visible(e.rel)).forEach((e, i) => {
    const { rel } = e;
    shapes.push(...linked(drawMemberEdge(rel, {
      from: rowRect(rel.source, rel.sourceMember) ?? rectOf(rel.source),
      to: rowRect(rel.target, rel.targetMember) ?? rectOf(rel.target),
      index: i, style,
    }), rel.link));
  });
  const drawable = level.drawable.filter((e) => !byMember.includes(e) && visible(e.rel));
  const placedLabels: Rect[] = [];
  const offsets = computeLateralOffsets(drawable);
  for (const edge of drawable) {
    const drawn = drawLayeredEdge({
      ...edge, positions, sizes, centers: level.centers, style, lateralOffset: offsets.get(edge) ?? 0, curve: 'bezier',
      placedLabels, lr: direction === 'LR',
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
  for (const r of loops) {
    if (visible(r)) shapes.push(...linked(drawLayeredSelfLoop(r, positions.get(r.source)!, sizes.get(r.source)!, style), r.link));
  }
  for (const [id, box] of boxes) if (!hidden.has(id)) shapes.push(...box.draw(level.positions.get(id)!));

  for (const [id, { box }] of joined) {
    const p = level.positions.get(id)!;
    shapes.push(...box.draw(p.x, p.y));
  }

  const anchors = new Map<string, Rect>([...level.positions].map(([id, p]) => [id, { ...p, ...level.sizes.get(id)! }]));
  for (const [id, b] of boxes) anchors.set(id, { ...level.positions.get(id)!, ...b.size });
  const notes = (ast.notes ?? []).filter((n) => !joined.has(`note:${n.alias}`) && !(n.target && hidden.has(n.target))).map((n) => {
    const row = n.target ? rowRect(n.target, n.member) : undefined;
    if (!row) return n;
    const key = `${n.target}::${n.member}`;
    anchors.set(key, row);
    return { ...n, target: key };
  });
  let canvas = placeNotes(
    shapes, { width: level.width, height: level.height }, anchors, notes, ast.relationships, PAGE_PAD);
  canvas = fitCanvas(shapes, canvas.width, canvas.height, PAGE_PAD);
  canvas = { width: canvas.width + PAGE_MARGIN.after, height: canvas.height + PAGE_MARGIN.after };

  return decoratePage(
    { ...canvas, background: ast.background ?? '#fff', children: expandTextShapes(shapes) },
    { ...ast.page, ...(ast.title ? { title: { text: ast.title } } : {}) }, PAGE_MARGIN);
}
