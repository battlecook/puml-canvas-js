/** Graphs written in DOT, drawn the way Graphviz does. */
import { routeOrtho } from '../common/ortho.js';
import type { ClassRelationship } from '../../ast/class.js';
import type { DotAst, DotAttrs, DotEdge } from '../../ast/dot.js';
import type { Scene, Shape } from '../../scene/types.js';
import type { DrawableEdge } from '../class/sugiyama.js';
import { layoutClusters, packageKey, straightEdge } from '../common/clusters.js';
import { computeLateralOffsets, curveHandles, separatedSplinePoints } from '../common/edges.js';
import { PAGE_PAD } from '../common/levels.js';
import { shapeBounds, translateShapes } from '../common/shapes.js';
import type { Margin } from '../common/types.js';
import { drawHead, headLength, readHead } from './arrow.js';
import { expand, htmlLabel, textLabel, type Label } from './label.js';
import { colorOf, fillOf, flag, fontOf, num, penOf, str, styles, type Rect } from './look.js';
import { buildNode, type Point } from './node.js';
import { around } from '../common/route.js';

type Vec = { x: number; y: number };

const PAD = 4;
const COMPASS: Record<string, Point> = {
  n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5], nw: [0, 0],
};
const LOOP = 20;
const BEND = 14;

const round = (v: number): number => Math.round(v * 100) / 100;
const centre = (r: Rect): Vec => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const corners = (r: Rect): Point[] => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];

/** Where the way from `from` to `to` leaves an outline for the last time. */
function leave(outline: Point[], from: Vec, to: Vec): Vec {
  let best = 0;
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length]!;
    const [ex, ey] = [bx - ax, by - ay];
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) return;
    const t = ((ax - from.x) * ey - (ay - from.y) * ex) / cross;
    const u = ((ax - from.x) * dy - (ay - from.y) * dx) / cross;
    if (t >= 0 && t <= 1 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.max(best, t);
  });
  return { x: from.x + dx * best, y: from.y + dy * best };
}

function labelOf(attrs: DotAttrs, name: string, names: Record<string, string> = {}, font = fontOf(attrs)): Label | undefined {
  const raw = attrs[name];
  if (raw === undefined || raw === '') return undefined;
  return typeof raw === 'string' ? textLabel(expand(raw, names), font) : htmlLabel(raw, font);
}

export function layoutDot(ast: DotAst): Scene {
  if (ast.parseError !== undefined) return message(`Syntax error in DOT. ${ast.parseError}`);
  const { attrs } = ast;
  const rankdir = (str(attrs, 'rankdir') ?? 'TB').toUpperCase();
  const lr = rankdir === 'LR' || rankdir === 'RL';
  const upwards = rankdir === 'BT' || rankdir === 'RL';
  const gaps = { node: Math.max(2, num(attrs, 'nodesep', 0.25) * 72), rank: Math.max(2, num(attrs, 'ranksep', 0.5) * 72) };

  const nodes = new Map(ast.nodes.map((n) => [n.id, buildNode(n, ast, lr)]));
  const cluster = new Map(ast.clusters.map((c) => [c.id, c]));
  const homes = new Map(ast.nodes.map((n) => {
    const home: string[] = [];
    for (let c = n.cluster; c !== undefined; c = cluster.get(c)?.parent) home.push(c);
    return [n.id, home];
  }));
  const compound = flag(attrs, 'compound');
  /** With `compound=true` an edge may end on a cluster. */
  const keyAt = (id: string, name: string | undefined, other: string): string =>
    (compound && name !== undefined && homes.get(id)!.includes(name) && !homes.get(other)!.includes(name) ? packageKey(name) : id);

  const sameRank = new Map<string, number>();
  ast.ranks.forEach((ids, i) => ids.forEach((id) => { if (!sameRank.has(id)) sameRank.set(id, i); }));
  const link = (source: string, target: string, ranks: number, label = ''): ClassRelationship => ({
    source, target, label, sourceMult: '', targetMult: '', arrowToken: '-'.repeat(ranks + 1), kind: 'association', style: 'solid',
    sourceMarker: 'none', targetMarker: 'none', labelDirection: 'none',
  });

  const rels: ClassRelationship[] = [];
  const free: ClassRelationship[] = [];
  const loops = new Map<string, DotEdge[]>();
  const edgeOf = new Map<ClassRelationship, { edge: DotEdge; label: Label | undefined; reversed: boolean }>();
  for (const edge of ast.edges) {
    if (edge.source === edge.target) {
      loops.set(edge.source, [...loops.get(edge.source) ?? [], edge]);
      continue;
    }
    const names = { E: `${edge.source}${ast.directed ? '->' : '--'}${edge.target}`, T: edge.source, H: edge.target, G: ast.name };
    const label = labelOf(edge.attrs, 'label', { ...names, L: '' }) ?? labelOf(edge.attrs, 'xlabel', names);
    const [from, to] = [keyAt(edge.source, str(edge.attrs, 'ltail'), edge.target), keyAt(edge.target, str(edge.attrs, 'lhead'), edge.source)];
    const together = sameRank.has(edge.source) && sameRank.get(edge.source) === sameRank.get(edge.target);
    const ranks = together ? 0 : Math.min(20, Math.max(0, Math.round(num(edge.attrs, 'minlen', 1))));
    // The layout keeps room for as many lines of as many letters.
    const room = label ? Array(Math.max(1, Math.round(label.h / 16))).fill('n'.repeat(Math.max(1, Math.round(label.w / 7.7)))).join('\n') : '';
    const rel = upwards ? link(to, from, ranks, room) : link(from, to, ranks, room);
    edgeOf.set(rel, { edge, label, reversed: upwards });
    (flag(edge.attrs, 'constraint', true) ? rels : free).push(rel);
  }
  // Nodes of one rank are neighbours, unless an edge already says so.
  for (const ids of ast.ranks) {
    for (let i = 1; i < ids.length; i++) {
      const pair = [ids[i - 1]!, ids[i]!];
      if (!rels.some((r) => pair.includes(r.source) && pair.includes(r.target))) rels.push(link(pair[0]!, pair[1]!, 0));
    }
  }

  const margins = new Map<string, Margin>();
  for (const [id, own] of loops) {
    const wide = Math.max(...own.map((e, i) => LOOP + i * 14 + (labelOf(e.attrs, 'label')?.w ?? 0) + 6));
    const high = Math.max(...own.map((e, i) => LOOP + i * 14 + (labelOf(e.attrs, 'label')?.h ?? 0) + 6));
    // Loops are above the node where the edges leave to the side.
    margins.set(id, lr ? { left: 0, right: 0, height: nodes.get(id)!.h + high * 2 } : { left: 0, right: wide, height: 0 });
  }
  const born = new Map(ast.nodes.map((n, i) => [n.id, i]));
  const firstIn = (id: string): number => Math.min(...ast.nodes.filter((n) => homes.get(n.id)!.includes(id)).map((n) => born.get(n.id)!));
  const depth = (id: string): number => { const up = cluster.get(id)?.parent; return up === undefined ? 0 : 1 + depth(up); };
  const order = [
    ...ast.nodes.map((n) => ({ key: n.id, at: born.get(n.id)! })),
    ...ast.clusters.map((c) => ({ key: packageKey(c.id), at: firstIn(c.id) - 1 + depth(c.id) / 1000 })),
  ].sort((a, b) => a.at - b.at).map((o) => o.key);

  const level = layoutClusters({
    items: ast.nodes.map((n) => ({ id: n.id, parentId: n.cluster })),
    clusters: ast.clusters.map((c) => {
      const label = labelOf(c.attrs, 'label', { G: c.id });
      const look = styles(c.attrs);
      const pen = penOf(c.attrs, colorOf(str(c.attrs, 'pencolor') ?? str(c.attrs, 'color') ?? 'black'));
      const fill = look.has('filled') ? str(c.attrs, 'fillcolor') ?? str(c.attrs, 'color') ?? str(c.attrs, 'bgcolor') ?? 'lightgrey' : str(c.attrs, 'bgcolor');
      return {
        id: c.id, parentId: c.parent,
        frame: {
          minWidth: label?.w ?? 0, header: label ? label.h : 0,
          draw: ({ x, y }, { w, h }) => {
            if (look.has('invis')) return [];
            const side = str(c.attrs, 'labeljust');
            const at = side === 'l' ? x + 8 : side === 'r' ? x + w - 8 - (label?.w ?? 0) : x + (w - (label?.w ?? 0)) / 2;
            return [
              {
                type: 'rect', x, y, w, h, ...(look.has('rounded') ? { rx: 12, ry: 12 } : {}),
                style: { ...(num(c.attrs, 'peripheries', 1) === 0 ? { stroke: 'none' } : pen), fill: fill ? fillOf(fill) : 'none' },
              },
              ...(label?.draw({ x: at, y: y + 6, w: label.w, h: label.h }) ?? []),
            ];
          },
        },
      };
    }),
    sizes: new Map([...nodes].map(([id, n]) => [id, { w: n.w, h: n.h }])),
    margins, rels, order, pagePad: PAGE_PAD,
    direction: lr ? 'LR' : 'TB', oneRow: true, gaps,
  });

  const rectOf = (key: string): Rect => ({ ...level.positions.get(key)!, ...level.sizes.get(key)! });
  const shapes: Shape[] = [...level.frames];
  for (const [id, n] of nodes) {
    const at = level.positions.get(id)!;
    shapes.push(...n.draw(at.x, at.y));
  }

  /** Where an edge aims at a box, and what it stops at. */
  const aimAt = (key: string, port: string | undefined): { aim: Vec; outline: Point[] } => {
    const node = nodes.get(key);
    const rect = rectOf(key);
    if (!node) return { aim: centre(rect), outline: corners(rect) };
    const parts = port?.split(':') ?? [];
    const field = parts[0] === undefined ? undefined : node.ports(rect.x, rect.y).get(parts[0]);
    const outline = field ? corners(field) : node.outline(rect.x, rect.y);
    const box = field ?? rect;
    const point = COMPASS[(field ? parts[1] : parts[parts.length - 1])?.toLowerCase() ?? ''];
    if (!point) return { aim: centre(box), outline };
    const aim = leave(outline, centre(box), { x: box.x + box.w * point[0], y: box.y + box.h * point[1] });
    return { aim, outline: [] };
  };

  const splines = (str(attrs, 'splines') ?? 'true').toLowerCase();
  const straight = ['line', 'false', 'no', 'polyline', 'ortho'].includes(splines);
  const labels: Shape[] = [];

  /** Line, heads and the labels at the ends. */
  const drawEdge = (edge: DotEdge, given: Vec[], smooth: boolean): void => {
    const pen = penOf(edge.attrs);
    const size = Math.max(0, num(edge.attrs, 'arrowsize', 1));
    const dir = (str(edge.attrs, 'dir') ?? (ast.directed ? 'forward' : 'none')).toLowerCase();
    const heads = [
      dir === 'back' || dir === 'both' ? readHead(str(edge.attrs, 'arrowtail') ?? 'normal') : [],
      dir === 'forward' || dir === 'both' ? readHead(str(edge.attrs, 'arrowhead') ?? 'normal') : [],
    ];
    const points = given.map((p) => ({ ...p }));
    const tips: Shape[] = [];
    const last = points.length - 1;
    ([[0, 1], [last, last - 1]] as const).forEach(([end, next], i) => {
      const [tip, from] = [{ ...points[end]! }, given[next]!];
      const far = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
      const to = { x: (tip.x - from.x) / far, y: (tip.y - from.y) / far };
      const back = Math.min(headLength(heads[i]!, size), far * 0.95);
      points[end] = { x: tip.x - to.x * back, y: tip.y - to.y * back };
      if (pen.stroke !== 'none') tips.push(...drawHead(heads[i]!, tip, to, size, pen.stroke!, Math.min(pen.strokeWidth!, 2)));
      const text = labelOf(edge.attrs, i === 0 ? 'taillabel' : 'headlabel', {}, fontOf({
        ...edge.attrs, ...(edge.attrs['labelfontsize'] ? { fontsize: edge.attrs['labelfontsize'] } : {}),
        ...(edge.attrs['labelfontcolor'] ? { fontcolor: edge.attrs['labelfontcolor'] } : {}),
      }));
      if (text) {
        const c = { x: tip.x - to.x * 12 + Math.abs(to.y) * (text.w / 2 + 6), y: tip.y - to.y * 12 - Math.abs(to.x) * (text.h / 2 + 3) };
        labels.push(...text.draw({ x: c.x - text.w / 2, y: c.y - text.h / 2, w: text.w, h: text.h }));
      }
    });
    const at = (p: Vec): string => `${round(p.x)},${round(p.y)}`;
    let d = `M${at(points[0]!)}`;
    for (let i = 1; i < points.length; i++) {
      const b = points[i]!;
      if (!smooth) {
        d += ` L${at(b)}`;
        continue;
      }
      const [from, to] = curveHandles(points, i - 1);
      d += ` C${at(from)} ${at(to)} ${at(b)}`;
    }
    shapes.push({ type: 'path', d, style: { ...pen, fill: 'none' } }, ...tips);
  };

  const drawables: DrawableEdge[] = [...level.drawable.filter((d) => edgeOf.has(d.rel)), ...free.map(straightEdge)];
  const offsets = computeLateralOffsets(drawables);
  const routes = new Map<DrawableEdge, Vec[]>();
  if (splines === 'ortho') {
    const ids = [...nodes.keys()].filter((id) => !nodes.get(id)!.hidden);
    const index = new Map(ids.map((id, i) => [id, i]));
    const own = drawables.filter((d) => index.has(d.fromId) && index.has(d.toId));
    const boxes = ids.map(rectOf);
    routeOrtho(boxes, own.map((d) => ({ from: index.get(d.fromId)!, to: index.get(d.toId)! }))).forEach((points, i) => {
      if (points.length < 2) return;
      // From within the nodes, whose outlines need not be boxes.
      const inside = (at: Vec, next: Vec, id: string): Vec => {
        const c = centre(rectOf(id));
        return at.x === next.x ? { x: at.x, y: c.y } : { x: c.x, y: at.y };
      };
      const n = points.length;
      routes.set(own[i]!, [inside(points[0]!, points[1]!, own[i]!.fromId), ...points.slice(1, -1), inside(points[n - 1]!, points[n - 2]!, own[i]!.toId)]);
    });
  }
  for (const d of drawables) {
    const { edge, label, reversed } = edgeOf.get(d.rel)!;
    if (styles(edge.attrs).has('invis')) continue;
    // The ends as the graph has them, whichever way the ranks go.
    const forward = (d.fromId === d.rel.source) !== reversed;
    const [tailKey, headKey] = forward ? [d.fromId, d.toId] : [d.toId, d.fromId];
    const tail = aimAt(tailKey, edge.sourcePort ?? str(edge.attrs, 'tailport'));
    const head = aimAt(headKey, edge.targetPort ?? str(edge.attrs, 'headport'));
    const rects = [rectOf(tailKey), rectOf(headKey)];
    const via = d.waypoints.filter((w) => {
      // A bend right at a node would only be a hook.
      const c = level.centers.get(w);
      return w === d.labelPoint || !c || !rects.some((r) =>
        Math.hypot(Math.max(r.x - c.cx, 0, c.cx - r.x - r.w), Math.max(r.y - c.cy, 0, c.cy - r.y - r.h)) < BEND);
    }).map((w) => level.centers.get(w)).filter((c) => c !== undefined).map((c): Vec => ({ x: c.cx, y: c.cy }));
    if (!forward) via.reverse();
    const atEnd = (id: string): boolean => [id, ...homes.get(id)!.map(packageKey)].some((key) => key === tailKey || key === headKey);
    const others = [...nodes].filter(([id, box]) => !atEnd(id) && !box.hidden).map(([id]) => rectOf(id));
    let points = around([tail.aim, ...via, head.aim], others, lr);
    const square = routes.get(d);
    if (square) points = forward ? square : [...square].reverse();
    const n = points.length;
    const [start, end] = [
      tail.outline.length > 0 ? leave(tail.outline, points[0]!, points[1]!) : points[0]!,
      head.outline.length > 0 ? leave(head.outline, points[n - 1]!, points[n - 2]!) : points[n - 1]!,
    ];
    points[0] = start;
    points[n - 1] = end;
    const offset = square ? 0 : offsets.get(d) ?? 0;
    points = separatedSplinePoints(points, forward ? offset : -offset);
    drawEdge(edge, points, !straight || offset !== 0);
    if (!label) continue;
    const spot = d.labelPoint ? level.centers.get(d.labelPoint) : undefined;
    const middle = points.length % 2 === 1 ? points[(points.length - 1) / 2]!
      : { x: (points[points.length / 2 - 1]!.x + points[points.length / 2]!.x) / 2, y: (points[points.length / 2 - 1]!.y + points[points.length / 2]!.y) / 2 };
    const p = spot ? { x: spot.cx, y: spot.cy } : middle;
    const flat = lr || Math.abs(end.y - start.y) < Math.abs(end.x - start.x) * 0.2;
    // Over a line that rises or falls, a label needs more room.
    const slope = flat ? Math.min(10, Math.abs((end.y - start.y) / (end.x - start.x || 1)) * label.w * 0.3) : 0;
    labels.push(...label.draw(flat
      ? { x: p.x - label.w / 2, y: p.y - label.h - 2 - slope, w: label.w, h: label.h } : { x: p.x + 6, y: p.y - label.h / 2, w: label.w, h: label.h }));
  }

  for (const [id, own] of loops) {
    const [r, outline] = [rectOf(id), nodes.get(id)!.outline(rectOf(id).x, rectOf(id).y)];
    const mid = centre(r);
    own.forEach((edge, i) => {
      if (styles(edge.attrs).has('invis')) return;
      const label = labelOf(edge.attrs, 'label');
      if (lr) {
        const [up, dx] = [r.y - LOOP + 2 - i * 14, Math.min(r.w * 0.25, 14) + i * 2];
        const [from, to] = [-dx, dx].map((v) => leave(outline, { x: mid.x + v, y: mid.y }, { x: mid.x + v, y: up - 10 })) as [Vec, Vec];
        drawEdge(edge, [from, { x: mid.x - dx, y: up + 5 }, { x: mid.x, y: up }, { x: mid.x + dx, y: up + 5 }, to], true);
        if (label) labels.push(...label.draw({ x: mid.x - label.w / 2, y: up - label.h - 2, w: label.w, h: label.h }));
        return;
      }
      const [out, dy] = [r.x + r.w + LOOP - 2 + i * 14, Math.min(r.h * 0.3, 14) + i * 2];
      const [from, to] = [-dy, dy].map((v) => leave(outline, { x: mid.x, y: mid.y + v }, { x: out + 10, y: mid.y + v })) as [Vec, Vec];
      drawEdge(edge, [from, { x: out - 5, y: mid.y - dy }, { x: out, y: mid.y }, { x: out - 5, y: mid.y + dy }, to], true);
      if (label) labels.push(...label.draw({ x: out + 5, y: mid.y - label.h / 2, w: label.w, h: label.h }));
    });
  }
  shapes.push(...labels);

  // Crop to what is drawn; the title of the graph is below unless it says otherwise.
  const bounds = [...shapes.map(shapeBounds), ...[...nodes.keys()].map(rectOf)].filter((b): b is Rect => b !== null);
  const box = bounds.length === 0 ? { x: 0, y: 0, w: 0, h: 0 } : {
    x: Math.min(...bounds.map((b) => b.x)), y: Math.min(...bounds.map((b) => b.y)), w: 0, h: 0,
  };
  for (const b of bounds) {
    box.w = Math.max(box.w, b.x + b.w - box.x);
    box.h = Math.max(box.h, b.y + b.h - box.y);
  }
  const title = labelOf(attrs, 'label', { G: ast.name });
  const onTop = /^t/i.test(str(attrs, 'labelloc') ?? 'b');
  const pad = str(attrs, 'pad') === undefined ? PAD : Math.max(0, num(attrs, 'pad', 0) * 72);
  const room = title ? title.h + 8 : 0;
  const width = Math.max(box.w, title?.w ?? 0);
  translateShapes(shapes, pad - box.x + (width - box.w) / 2, pad - box.y + (onTop ? room : 0));
  if (title) {
    const side = str(attrs, 'labeljust');
    const x = side === 'l' ? pad : side === 'r' ? pad + width - title.w : pad + (width - title.w) / 2;
    shapes.push(...title.draw({ x, y: onTop ? pad : pad + box.h + 8, w: title.w, h: title.h }));
  }
  const paper = str(attrs, 'bgcolor');
  return { width: width + pad * 2, height: box.h + room + pad * 2, background: paper ? fillOf(paper) : '#fff', children: shapes };
}

function message(text: string): Scene {
  const label = textLabel(text.replace(/\\/g, '\\\\'), { size: 14, color: '#A00', family: 'monospace', bold: false, italic: false });
  return { width: label.w + 30, height: label.h + 30, background: '#fff', children: label.draw({ x: 15, y: 15, w: label.w, h: label.h }) };
}
