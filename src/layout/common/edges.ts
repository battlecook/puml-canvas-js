import type { EndMarker } from '../../ast/class.js';
import type { Shape, Style } from '../../scene/types.js';
import { around } from './route.js';
import type { Rect } from './shapes.js';
import { withoutLinks } from './links.js';
import { setting } from './looks.js';
import { richText } from './text.js';
import { labelBlock } from './labels.js';
import { measureText } from '../sequence/measure.js';
import { drawMarker, drawMiddle, markerLength, shortenPolyline, type Vec } from '../class/markers.js';
import type {
  BoxSize,
  EdgeAttrs,
  EdgeStyle,
  Margin,
  NodeCenter,
  Position,
} from './types.js';

const SELF_LOOP_OUT = 35;

export function drawLayeredEdge(
  params: {
    fromId: string;
    toId: string;
    waypoints: string[];
    rel: EdgeAttrs;
    positions: Map<string, Position>;
    sizes: Map<string, BoxSize>;
    centers: Map<string, NodeCenter>;
    style: EdgeStyle;
    lateralOffset?: number;
    lane?: { index: number; count: number };
    /** Waypoint with room for the label on its right. */
    labelPoint?: string;
    /** Where an end aims if not at the middle of its box. */
    aims?: { from?: NodeCenter; to?: NodeCenter };
    /**
     * Visual treatment of the edge path:
     *
     * - `'straight'` (default): the polyline through `[start, ...waypoints, end]`
     *   is drawn as-is (a `<line>` for 2 points, `<polyline>` for more).
     * - `'bezier'`: the same control points are smoothed into a single cubic
     *   Bezier `<path>` and the end-markers are oriented along the curve's
     *   tangent at its endpoints. Only takes effect when there is at least one
     *   waypoint (otherwise a 2-point straight edge has nothing to smooth).
     */
    curve?: 'straight' | 'bezier';
    /**
     * Labels placed so far. A label beside its line slides along it until it
     * is clear of these, and is then added to the list.
     */
    placedLabels?: Rect[];
    /** Elements drawn as ellipses; edges end on the curve. */
    ellipses?: ReadonlySet<string>;
    diamonds?: ReadonlySet<string>;
    /** Boxes the line has to go round; `lr` if it mostly runs to the right. */
    obstacles?: Rect[];
    lr?: boolean;
  },
): Shape[] {
  const { fromId, toId, waypoints, rel, positions, sizes, centers, style } = params;
  if (rel.lineStyle === 'hidden') return [];
  const lateralOffset = params.lane ? 0 : params.lateralOffset ?? 0;
  const curve = params.curve ?? 'straight';

  const sPos = positions.get(fromId);
  const tPos = positions.get(toId);
  if (!sPos || !tPos) return [];
  const sSize = sizes.get(fromId);
  const tSize = sizes.get(toId);
  if (!sSize || !tSize) return [];

  const { cx: sCx, cy: sCy } = params.aims?.from ?? { cx: sPos.x + sSize.w / 2, cy: sPos.y + sSize.h / 2 };
  const { cx: tCx, cy: tCy } = params.aims?.to ?? { cx: tPos.x + tSize.w / 2, cy: tPos.y + tSize.h / 2 };

  const wpVec: Vec[] = waypoints
    .map((id) => centers.get(id))
    .filter((c): c is NodeCenter => c !== undefined)
    .map((c) => ({ x: c.cx, y: c.cy }));
  if (alongLine({ x: sCx, y: sCy }, wpVec, { x: tCx, y: tCy })) wpVec.length = 0;
  // To a box whose neighbours are in the way it goes to the nearest corner.
  const corner = (own: Rect, from: Vec, to: Vec): Vec | undefined => {
    const apart = from.y < own.y - 10 || from.y > own.y + own.h + 10;
    const aside = from.x < own.x || from.x > own.x + own.w;
    if (params.lr || !apart || !aside || wpVec.length > 0 || setting('linetype') === 'ortho') return undefined;
    const beside = (params.obstacles ?? []).filter((o) => o.y < own.y + own.h && own.y < o.y + o.h);
    if (around([from, to], beside, false).length === 2) return undefined;
    return { x: from.x < own.x ? own.x + 1 : own.x + own.w - 1, y: from.y < own.y ? own.y + 3 : own.y + own.h - 3 };
  };
  const [sAim, tAim] = [{ x: sCx, y: sCy }, { x: tCx, y: tCy }];
  const sCorner = params.aims?.from ? undefined : corner({ ...sPos, ...sSize }, tAim, sAim);
  const tCorner = params.aims?.to ? undefined : corner({ ...tPos, ...tSize }, sAim, tAim);
  const cornered = sCorner !== undefined || tCorner !== undefined;
  // A line with bends of its own was led round them already.
  if (params.obstacles && wpVec.length === 0 && !cornered) wpVec.splice(0, Infinity, ...around([{ x: sCx, y: sCy }, ...wpVec, { x: tCx, y: tCy }], params.obstacles, params.lr ?? false).slice(1, -1));

  const clip = (id: string): typeof rectClip => (params.ellipses?.has(id) ? ellipseClip
    : params.diamonds?.has(id) ? diamondClip : rectClip);
  /** Where the line leaves a box, or the frame around the point it aims at. */
  const leave = (id: string, own: boolean, box: Rect, aim: Vec, via: Vec[]): Position => {
    if (!own) return clip(id)(aim.x, aim.y, box.w, box.h, via[0]!.x, via[0]!.y);
    let from = aim;
    while (via.length > 1 && via[0]!.x > box.x && via[0]!.x < box.x + box.w && via[0]!.y > box.y && via[0]!.y < box.y + box.h) from = via.shift()!;
    const [dx, dy] = [via[0]!.x - from.x, via[0]!.y - from.y];
    const t = Math.min(
      dx > 0 ? (box.x + box.w - from.x) / dx : dx < 0 ? (box.x - from.x) / dx : 1, dy > 0 ? (box.y + box.h - from.y) / dy : dy < 0 ? (box.y - from.y) / dy : 1, 1);
    return { x: from.x + dx * t, y: from.y + dy * t };
  };
  const onward = [...wpVec, { x: tCx, y: tCy }];
  const rawStart = sCorner ?? leave(fromId, params.aims?.from !== undefined, { ...sPos, ...sSize }, { x: sCx, y: sCy }, onward);
  wpVec.splice(0, wpVec.length + 1 - onward.length);
  const back = [...wpVec.slice().reverse(), { x: sCx, y: sCy }];
  const rawEnd = tCorner ?? leave(toId, params.aims?.to !== undefined, { ...tPos, ...tSize }, { x: tCx, y: tCy }, back);
  wpVec.length = back.length - 1;

  // F2b — multi-edge spline separation. For a single edge (`lateralOffset === 0`)
  // the start/end stay exactly on the node boundary and the interior is just
  // the waypoint polyline, so the output is byte-identical to before this pass.
  //
  // For one of N≥2 parallel/bidirectional edges (`lateralOffset !== 0`) we keep
  // the endpoints ANCHORED on the node boundary (so arrowheads still land on
  // the rect) and instead bow the INTERIOR out perpendicular to the baseline by
  // `lateralOffset`. `separatedSplinePoints` inserts the bowed control point(s)
  // and the path is rendered as a smooth cubic Bezier (see `bowed` below), so
  // two edges of the same node pair become visually distinct curves. Because
  // `computeLateralOffsets` assigns the bidirectional pair opposite-signed
  // offsets, the two curves bow to opposite sides.
  const lines = setting('linetype');
  const route = lines === 'ortho' ? orthogonal(
    { ...sPos, ...sSize }, { ...tPos, ...tSize }, wpVec,
    [!params.ellipses?.has(fromId) && !params.diamonds?.has(fromId), !params.ellipses?.has(toId) && !params.diamonds?.has(toId)],
    lateralOffset) : [];
  const laned = params.lane && waypoints.length === 0 && route.length === 0
    ? lanePoints(params.lane, Boolean(rel.label || rel.note), [
      [sPos, sSize, params.diamonds?.has(fromId) ?? false], [tPos, tSize, params.diamonds?.has(toId) ?? false],
    ]) : undefined;
  const bowed = (lateralOffset !== 0 || laned !== undefined) && route.length === 0;
  const start = route[0] ?? laned?.[0] ?? rawStart;
  const end = route[route.length - 1] ?? laned?.[laned.length - 1] ?? rawEnd;
  const qualifiers = [
    drawQualifier(fromId === rel.source ? rel.sourceQualifier : rel.targetQualifier, start, sPos, sSize, style),
    drawQualifier(fromId === rel.source ? rel.targetQualifier : rel.sourceQualifier, end, tPos, tSize, style),
  ].flat();

  const original: Vec[] = route.length > 0 ? route : laned ? [start, ...laned.slice(1, -1), end] : bowed
    ? separatedSplinePoints([start, ...wpVec, end], lateralOffset)
    : [start, ...wpVec, end];

  const startMarker = fromId === rel.source ? rel.sourceMarker : rel.targetMarker;
  const endMarker = fromId === rel.source ? rel.targetMarker : rel.sourceMarker;
  const startMult = fromId === rel.source ? rel.sourceMult : rel.targetMult;
  const endMult = fromId === rel.source ? rel.targetMult : rel.sourceMult;

  // Per-edge override (`rel.lineColor` / `rel.lineStyle` / `rel.textColor`)
  // comes from PlantUML's inline `#<styleBlock>` (`#line:red;line.bold;text:red`).
  // When absent we fall back to the diagram-wide `EdgeStyle` and the
  // structural `rel.style` classification.
  const strokeColor = rel.lineColor ?? style.color;
  const markerColor = rel.lineColor ?? style.markerColor;
  const lineStyle: Style = resolveLineStyle(rel, strokeColor, style);

  // Bezier rendering kicks in when EITHER:
  //   * the engine flagged this edge for smoothing AND there's at least one
  //     interior bend point (`curve === 'bezier'`), OR
  //   * this is a separated parallel/bidirectional edge (`bowed`) — its
  //     interior control point bows off the baseline, so a smooth curve reads
  //     much better than a kinked polyline.
  // A 2-point edge with no bow has nothing meaningful to smooth, so it stays a
  // straight `<line>`. We use the *shortened* polyline as the Bezier's control
  // hull so the marker (which sits ahead of the shortened endpoint) lines up
  // with the curve's tip without overshooting the node rect.
  const useBezier = route.length === 0 && ((curve === 'bezier' && lines !== 'polyline') || bowed) && original.length >= 3;
  const last = original.length - 1;
  const startTangentRef = useBezier ? curveHandles(original, 0)[0] : original[1]!;
  const endTangentRef = useBezier ? curveHandles(original, last - 1)[1] : original[last - 1]!;
  const trim = (at: Vec, to: Vec, by: number): Vec => shortenPolyline([at, to], by, 0)[0]!;
  /** Bends under a marker would turn the line back. */
  const clear = (p: Vec): boolean => Math.hypot(p.x - original[0]!.x, p.y - original[0]!.y) > markerLength(startMarker) + 2
    && Math.hypot(p.x - original[last]!.x, p.y - original[last]!.y) > markerLength(endMarker) + 2;
  const shortened = useBezier
    ? [trim(original[0]!, startTangentRef, markerLength(startMarker)), ...original.slice(1, -1).filter(clear), trim(original[last]!, endTangentRef, markerLength(endMarker))]
    : shortenPolyline(original, markerLength(startMarker), markerLength(endMarker));

  const shapes: Shape[] = [
    useBezier ? makeBezierPath(shortened, lineStyle) : makeLine(shortened, lineStyle),
    ...(rel.moreColors ?? []).map((stroke, i): Shape => {
      const beside = shortened.map((v) => ({ x: v.x + 2 * (i + 1), y: v.y + 2 * (i + 1) }));
      return useBezier ? makeBezierPath(beside, { ...lineStyle, stroke }) : makeLine(beside, { ...lineStyle, stroke });
    }),
    ...qualifiers,
  ];

  const thick = rel.lineWidth ? { ...style, lineWidth: rel.lineWidth } : style;
  const startMarkerShape = marker(startMarker, original[0]!, startTangentRef, markerColor, thick);
  if (startMarkerShape) shapes.push(startMarkerShape);
  const endMarkerShape = marker(endMarker, original[original.length - 1]!, endTangentRef, markerColor, thick);
  if (endMarkerShape) shapes.push(endMarkerShape);

  const pointsArr: Array<[number, number]> = original.map((v) => [v.x, v.y]);
  const mid = midpoint(pointsArr);

  if (rel.middle) {
    const next = pointsArr.find((_, i) => i > 0 && dist(pointsArr[0]!, pointsArr[i]!) > dist(pointsArr[0]!, [mid.x, mid.y])) ?? pointsArr[pointsArr.length - 1]!;
    // Marks are drawn from the first element to the second.
    const flip = fromId !== rel.source && rel.middle !== 'ring' && rel.middle !== 'sockets';
    const kind = !flip ? rel.middle : rel.middle === 'socket-start' ? 'socket-end' : 'socket-start';
    shapes.push(...drawMiddle(kind, { ...mid }, { x: next[0], y: next[1] }, markerColor));
  }

  const block = labelBlock(rel, style.labelFontSize);
  if (block) {
    const labelPlacement = computeLabelPlacement(
      mid,
      original,
      lateralOffset,
    );
    // Multi-line labels (real `\n` characters) split into stacked text shapes,
    // vertically centered on the original placement point so the visual midpoint
    // of the block still sits at the edge midpoint. Single-line labels keep
    // their previous y to preserve baseline-compatible positioning.
    const lines = rel.label.split('\n');
    if (style.labelBeside && (lateralOffset === 0 || rel.note)) {
      const [a, b] = [original[0]!, original[original.length - 1]!];
      const flat = params.labelPoint ? params.lr ?? false : Math.abs(b.y - a.y) < Math.abs(b.x - a.x) * 0.2;
      if (!flat && params.placedLabels && !params.labelPoint) {
        const [w, h] = [measureText(withoutLinks(rel.label), style.labelFontSize).width + 8, lines.length * style.labelFontSize * 1.2];
        const spots = [0.5, 0.62, 0.38, 0.74, 0.26].map((t) => pointAt(pointsArr, t));
        const rectAt = (p: Position): Rect => ({ x: p.x + 5, y: p.y - h / 2, w, h });
        const clash = (p: Position): number => params.placedLabels!.filter((o) => rectsOverlap(o, rectAt(p))).length;
        Object.assign(mid, spots.reduce((best, p) => (clash(p) < clash(best) ? p : best)));
        params.placedLabels.push(rectAt(mid));
      }
      const point = params.labelPoint ? centers.get(params.labelPoint) : undefined;
      if (point && route.length > 0) Object.assign(mid, { x: point.cx, y: point.cy });
      else if (point) Object.assign(mid, params.lr
        ? { x: point.cx, y: alongCurve(original, point.cx, useBezier, true) } : { x: alongCurve(original, point.cy, useBezier, false), y: point.cy });
      labelPlacement.x = flat ? mid.x : mid.x + 1;
      labelPlacement.y = flat ? mid.y - (lines.length * style.labelFontSize * 1.2) / 2 - 3 : mid.y;
      labelPlacement.anchor = flat ? 'middle' : 'start';
      if (rel.note) {
        // A label and a note share the place next to the line.
        const [x, y] = flat ? [mid.x - block.w / 2, mid.y - block.h - 3] : [mid.x, mid.y - block.h / 2];
        shapes.push(...rel.note.draw(x + block.note.x, y + block.note.y));
        Object.assign(labelPlacement, { x: x + block.text.x, y: y + block.text.y, anchor: 'middle' });
      }
    }
    const labelColor = rel.textColor ?? style.labelColor ?? '#000';
    if (lines.length > 1) {
      const lineHeight = style.labelFontSize * 1.2;
      const totalH = lineHeight * lines.length;
      const startY = labelPlacement.y - totalH / 2 + lineHeight / 2;
      if (labelPlacement.anchor === 'start') {
        labelPlacement.anchor = 'middle';
        labelPlacement.x += Math.max(...lines.map((l) => richText(l, style.labelFontSize).w)) / 2;
      }
      for (let i = 0; i < lines.length; i++) {
        shapes.push({
          type: 'text',
          x: labelPlacement.x,
          y: startY + i * lineHeight,
          text: lines[i]!,
          anchor: labelPlacement.anchor,
          baseline: 'middle',
          font: { family: style.fontFamily, size: style.labelFontSize, color: labelColor },
        });
      }
    } else if (rel.label) {
      shapes.push({
        type: 'text',
        x: labelPlacement.x,
        y: labelPlacement.y,
        text: rel.label,
        anchor: labelPlacement.anchor,
        baseline: 'middle',
        font: { family: style.fontFamily, size: style.labelFontSize, color: labelColor },
      });
    }
    const triangle = computeLabelDirectionTriangle(
      labelPlacement,
      rel,
      original,
      fromId,
      style.labelFontSize,
    );
    if (triangle) shapes.push(triangle);
  }

  if (startMult) {
    shapes.push(...multLabels(startMult, original[0]!, original[1]!, 0.18, style));
  }
  if (endMult) {
    shapes.push(...multLabels(endMult, original[original.length - 1]!, original[original.length - 2]!, 0.18, style));
  }

  return shapes;
}

/** A box and, when the line belongs to a row of it, that row. */
export interface MemberEnd { box: Rect; row?: Rect | undefined }

/** Where a line has its label, or passes between the ranks. */
export function viaOf(edge: { labelPoint?: string; waypoints: string[] }, centers: ReadonlyMap<string, NodeCenter>): Vec | undefined {
  const at = centers.get(edge.labelPoint ?? edge.waypoints[0] ?? '');
  return at && { x: at.cx, y: at.cy };
}

/**
 * Edge between rows (`Foo::a --> Bar::b`): it leaves a row sideways, and a box
 * like any other line. Between boxes above each other it goes round on the
 * right, or on the side where the other box is.
 */
export function drawMemberEdge(
  rel: EdgeAttrs, at: {
    from: MemberEnd; to: MemberEnd; style: EdgeStyle;
    /** Where the line passes between the ranks, with its label. */
    via?: Vec | undefined;
  },
): Shape[] {
  if (rel.lineStyle === 'hidden') return [];
  const { style } = at;
  const mids = [at.from, at.to].map(({ box }) => box.x + box.w / 2) as [number, number];
  // Lines to a row prefer the right, lines from one the side they go to.
  // What passes on one side of both boxes goes round on that side.
  const passed = at.via === undefined ? 0 : Math.sign(at.via.x - mids[0]);
  const upright = Math.abs(mids[1] - mids[0]) < 8 && (!at.from.row || at.to.row !== undefined);
  const last = ({ box, row }: MemberEnd): boolean => row !== undefined && row.y + row.h > box.y + box.h - 2;
  const bend = (own: MemberEnd, other: MemberEnd): { at: Vec; via: Vec } => {
    const [a, b] = [own.box, other.box];
    const middle = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const over = b.x + b.w / 2 - middle.x;
    const beside = b.x >= a.x + a.w || b.x + b.w <= a.x;
    const level = beside && b.y < a.y + a.h && a.y < b.y + b.h;
    const aside = passed !== 0 && !level && Math.abs(over) < (own.row && other.row ? Infinity : 8);
    const side = aside ? passed : upright || (own.row && other.row && !level) ? 1 : Math.sign(over) || (own === at.from ? -1 : 1);
    const edge = side > 0 ? a.x + a.w : a.x;
    if (level) {
      const y = own.row ? own.row.y + own.row.h / 2 : middle.y + (Math.abs(other.row!.y + other.row!.h / 2 - middle.y) < 1 ? 0 : a.h / 3);
      const room = side > 0 ? b.x - edge : edge - b.x - b.w;
      return { at: { x: edge, y }, via: { x: edge + side * room / 3, y } };
    }
    const down = Math.sign(b.y + b.h / 2 - middle.y) || 1;
    if (own.row) {
      // The last row can be left downwards as well.
      if (last(own) && down > 0 && own === at.from && Math.abs(over) < a.w / 2) {
        const y = a.y + a.h;
        return { at: { x: middle.x, y }, via: { x: middle.x, y: y + Math.abs(b.y - y) * (other.row ? 0.8 : 1 / 3) } };
      }
      const y = own.row.y + own.row.h / 2;
      const out = other.row ? (last(other) && down < 0 ? 55 : 30) : Math.abs(over) > a.w / 2 ? 33 : 46;
      return { at: { x: edge, y }, via: { x: edge + side * out, y } };
    }
    const y = down > 0 ? a.y + a.h : a.y;
    // Seen from the row, the line comes back from its bulge.
    const near = Math.abs(over) < b.w / 2;
    const straight = near && at.from === other && last(other) && down < 0;
    const lean = straight ? 0 : upright || aside ? 1 : -1;
    const span = Math.abs(down > 0 ? b.y - y : y - b.y - b.h);
    const shift = straight ? b.x + b.w / 2 - middle.x : lean * side * Math.min(near ? 12 : 5, a.w / 4);
    const start = { x: middle.x + shift, y };
    return { at: start, via: { x: start.x + lean * side * (near ? 23 : 7), y: y + down * span / 3 } };
  };
  const { at: start, via: c1 } = bend(at.from, at.to);
  const { at: end, via: c2 } = bend(at.to, at.from);
  if (at.via && start.y === c1.y && Math.abs(start.y - end.y) > 1) {
    // Out as far as its label is.
    const out = Math.sign(c1.x - start.x);
    const need = (8 * at.via.x - start.x - end.x - 3 * (end.y === c2.y ? 0 : c2.x)) / (end.y === c2.y ? 6 : 3);
    if ((need - c1.x) * out > 0) {
      c1.x = need;
      if (end.y === c2.y) c2.x = need;
    }
  }
  const [a] = shortenPolyline([start, c1], markerLength(rel.sourceMarker), 0);
  const [b] = shortenPolyline([end, c2], markerLength(rel.targetMarker), 0);
  const color = rel.lineColor ?? style.markerColor;
  const mid = { x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8, y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8 };
  const markers = [marker(rel.sourceMarker, start, c1, color, style), marker(rel.targetMarker, end, c2, color, style)];
  return [
    {
      type: 'path',
      d: `M ${fmt(a!.x)} ${fmt(a!.y)} C ${fmt(c1.x)} ${fmt(c1.y)}, ${fmt(c2.x)} ${fmt(c2.y)}, ${fmt(b!.x)} ${fmt(b!.y)}`,
      style: resolveLineStyle(rel, rel.lineColor ?? style.color, style),
    },
    ...markers.filter((m): m is Shape => m !== null),
    ...(rel.label ? [{
      type: 'text', x: mid.x + 1, y: at.via?.y ?? mid.y, text: rel.label, anchor: 'start', baseline: 'middle',
      font: { family: style.fontFamily, size: style.labelFontSize, color: rel.textColor ?? style.labelColor ?? '#000' },
    } satisfies Shape] : []),
  ];
}

/**
 * Lines from an element to itself go round on its right, the later ones around
 * the earlier ones and their labels.
 */
export function drawLayeredSelfLoops(
  rels: EdgeAttrs[], pos: Position, sz: BoxSize, style: EdgeStyle, draw: (rel: EdgeAttrs, shapes: Shape[]) => void,
): void {
  const edge = pos.x + sz.w;
  const middle = pos.y + sz.h / 2;
  let out = edge;
  rels.forEach((rel, i) => {
    const before = i > 0 ? rels[i - 1]!.label : '';
    out += Math.max(SELF_LOOP_OUT, before ? richText(before, style.labelFontSize).w + 12 : 0);
    if (rel.lineStyle === 'hidden') return;
    const reach = Math.min(sz.h / 6, 30) * (2 * (i + 1)) / (rels.length + 1);
    const [start, end] = [{ x: edge, y: middle - reach }, { x: edge, y: middle + reach }];
    // The curve comes back to the box at a slant.
    const [from, to] = [start, end].map((p, k): Vec => ({ x: p.x + (out - edge) / 2, y: p.y + (k === 0 ? -1 : 1) * reach * 0.35 })) as [Vec, Vec];
    const [a] = shortenPolyline([start, from], markerLength(rel.sourceMarker), 0);
    const [b] = shortenPolyline([end, to], markerLength(rel.targetMarker), 0);
    const bulge = (p: Vec): string => `${fmt(out)} ${fmt(p.y)}`;
    const color = rel.lineColor ?? style.markerColor;
    const shapes: Shape[] = [{
      type: 'path', style: resolveLineStyle(rel, rel.lineColor ?? style.color, style),
      d: `M ${fmt(a!.x)} ${fmt(a!.y)} C ${fmt(from.x)} ${fmt(from.y)}, ${bulge(from)}, ${fmt(out)} ${fmt(middle)} `
        + `C ${bulge(to)}, ${fmt(to.x)} ${fmt(to.y)}, ${fmt(b!.x)} ${fmt(b!.y)}`,
    }];
    for (const m of [marker(rel.sourceMarker, start, from, color, style), marker(rel.targetMarker, end, to, color, style)]) if (m) shapes.push(m);
    const lines = rel.label ? rel.label.split('\n') : [];
    lines.forEach((text, k) => shapes.push({
      type: 'text', x: out + 6, y: middle + (k - (lines.length - 1) / 2) * style.labelFontSize * 1.2, text, anchor: 'start', baseline: 'middle',
      font: { family: style.fontFamily, size: style.labelFontSize, color: rel.textColor ?? style.labelColor ?? '#000' },
    }));
    draw(rel, shapes);
  });
}

/** Room on the right of an element for the lines to itself. */
export function loopMargins(loops: EdgeAttrs[], size: number, margins: Map<string, Margin>): void {
  for (const r of loops) {
    const m = margins.get(r.source) ?? { left: 0, right: 0, height: 0 };
    margins.set(r.source, { ...m, right: m.right + (r.label ? richText(r.label, size).w + 29 : SELF_LOOP_OUT) });
  }
}

/**
 * Compute the SVG `Style` for a relationship line, honouring an optional
 * per-edge `rel.lineStyle` override (from PlantUML's inline `#<styleBlock>`):
 *
 * - `'bold'`   — solid stroke of width 2.
 * - `'dotted'` — short-dash dasharray (`1,3`), width 1.
 * - `'dashed'` — long-dash dasharray (`7,7`), width 1.
 * - `'solid'`  — plain stroke of width 1.
 *
 * When no override is set, falls back to the structural `rel.style`
 * (`'dashed'` ↔ long-dash, anything else ↔ solid) so existing diagrams render
 * identically.
 */
function resolveLineStyle(rel: EdgeAttrs, stroke: string, common: EdgeStyle): Style {
  const style = baseLineStyle(rel, stroke);
  const width = rel.lineWidth ?? (rel.lineStyle === 'bold' ? undefined : common.lineWidth);
  return width ? { ...style, strokeWidth: width } : style;
}

/** The end of an edge, its outline as thick as the line. */
function marker(kind: EndMarker, at: Vec, from: Vec, color: string | undefined, style: EdgeStyle): Shape | null {
  const shape = drawMarker(kind, at, from, color);
  if (!shape || style.lineWidth === undefined || shape.type === 'group' || shape.type === 'text' || shape.type === 'image') return shape;
  return { ...shape, style: { ...shape.style, strokeWidth: style.lineWidth } };
}

/**
 * `skinparam linetype ortho`: from box to box in level and upright pieces, by
 * way of `via`. An end that is not a box is met in its middle.
 */
function orthogonal(from: Rect, to: Rect, via: Vec[], square: [boolean, boolean], shift: number): Vec[] {
  const upright = from.y + from.h <= to.y || to.y + to.h <= from.y;
  if (!upright) {
    const flip = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w });
    if (from.x + from.w > to.x && to.x + to.w > from.x) return [];
    return orthogonal(flip(from), flip(to), via.map((v) => ({ x: v.y, y: v.x })), square, shift).map((v) => ({ x: v.y, y: v.x }));
  }
  const down = from.y < to.y;
  const span = (r: Rect, free: boolean): [number, number] =>
    (free && r.w > 16 ? [r.x + 8, r.x + r.w - 8] : [r.x + r.w / 2, r.x + r.w / 2]);
  const [a, b] = [span(from, square[0]), span(to, square[1])];
  const clamp = (v: number, [lo, hi]: [number, number]): number => Math.min(Math.max(v, lo), hi);
  const [lo, hi] = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
  const middle = (r: Rect): number => r.x + r.w / 2;
  let [x0, x1] = [middle(from) + shift, middle(to) + shift];
  if (via.length > 0) [x0, x1] = [clamp(via[0]!.x, a), clamp(via[via.length - 1]!.x, b)];
  else if (lo <= hi) {
    // Straight, and out of the middle of the smaller box if possible.
    x0 = x1 = clamp(middle(from.w < to.w ? from : to) + shift, [lo, hi]);
  }
  const stops: Vec[] = [
    { x: x0, y: down ? from.y + from.h : from.y }, ...via, { x: x1, y: down ? to.y : to.y + to.h },
  ];
  const out: Vec[] = [stops[0]!];
  for (let i = 1; i < stops.length; i++) {
    const [p, q] = [stops[i - 1]!, stops[i]!];
    if (Math.abs(p.x - q.x) > 0.5) out.push({ x: p.x, y: (p.y + q.y) / 2 }, { x: q.x, y: (p.y + q.y) / 2 });
  }
  return [...out, stops[stops.length - 1]!];
}

function baseLineStyle(rel: EdgeAttrs, stroke: string): Style {
  const variant = rel.lineStyle ?? (rel.style === 'dashed' ? 'dashed' : 'solid');
  switch (variant) {
    case 'bold':
      return { stroke, strokeWidth: 2, fill: 'none' };
    case 'dotted':
      return { stroke, strokeWidth: 1, strokeDasharray: '1,3', fill: 'none' };
    case 'dashed':
      return { stroke, strokeWidth: 1, strokeDasharray: '7,7', fill: 'none' };
    case 'solid':
    default:
      return { stroke, strokeWidth: 1, fill: 'none' };
  }
}

const dist = (a: [number, number], b: [number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const LABEL_PERP_GAP = 8;

function computeLabelPlacement(
  mid: Position,
  points: Vec[],
  lateralOffset: number,
): { x: number; y: number; anchor: 'start' | 'middle' | 'end' } {
  if (lateralOffset === 0 || points.length < 2) {
    return { x: mid.x, y: mid.y - 4, anchor: 'middle' };
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: mid.x, y: mid.y - 4, anchor: 'middle' };
  const px = -dy / len;
  const py = dx / len;
  const sign = lateralOffset > 0 ? 1 : -1;
  const x = mid.x + px * sign * LABEL_PERP_GAP;
  const y = mid.y + py * sign * LABEL_PERP_GAP;
  let anchor: 'start' | 'middle' | 'end' = 'middle';
  if (px * sign > 0.3) anchor = 'start';
  else if (px * sign < -0.3) anchor = 'end';
  return { x, y, anchor };
}

/** Edges with routing points already have a course of their own. */
export function computeLateralOffsets<E extends { fromId: string; toId: string; waypoints?: string[] }>(
  edges: E[],
  magnitude = 18,
): Map<E, number> {
  const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const groups = new Map<string, E[]>();
  const out = new Map<E, number>();
  for (const e of edges) {
    if (e.waypoints && e.waypoints.length > 0) {
      out.set(e, 0);
      continue;
    }
    const key = pairKey(e.fromId, e.toId);
    let g = groups.get(key);
    if (!g) {
      g = [];
      groups.set(key, g);
    }
    g.push(e);
  }
  for (const g of groups.values()) {
    if (g.length === 1) {
      out.set(g[0]!, 0);
      continue;
    }
    const half = (g.length - 1) / 2;
    for (let i = 0; i < g.length; i++) {
      // Opposite directions bow to the same side for the same sign.
      const flip = g[i]!.fromId === g[0]!.fromId ? 1 : -1;
      out.set(g[i]!, (i - half) * magnitude * flip);
    }
  }
  return out;
}

/** Several lines between neighbours within a rank, one above the other. */
const LANES = { unnamed: 31, named: 14.7 };

function lanePoints(
  { index, count }: { index: number; count: number }, named: boolean, ends: Array<[Position, BoxSize, boolean]>,
): Vec[] {
  // Without labels they share the height from the bottom up, with labels the first is straight.
  const way = named ? (index % 2 === 1 ? 1 : -1) * Math.ceil(index / 2) * LANES.named : LANES.unnamed * (0.5 - index / (count - 1));
  const leftFirst = ends[0]![0].x < ends[1]![0].x;
  const [start, end] = ends.map(([pos, size, diamond], k) => {
    const off = Math.sign(way) * Math.min(Math.abs(way), size.h * (diamond ? 0.2 : 0.33));
    const reach = size.w / 2 * (diamond ? 1 - Math.abs(off) / (size.h / 2) : 1);
    return { x: pos.x + size.w / 2 + ((k === 0) === leftFirst ? reach : -reach), y: pos.y + size.h / 2 + off };
  }) as [Vec, Vec];
  if (Math.abs(way) < 0.5) return [start, end];
  return [start, { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 + Math.sign(way) * (named ? 5.5 : 3) }, end];
}

/**
 * F2b — build a *separated spline* control polyline for one edge of a parallel
 * (or bidirectional) group.
 *
 * Given the edge's baseline control points `[start, ...waypoints, end]` and a
 * signed perpendicular `displacement` (the edge's lateral offset within its
 * group), this returns a new control polyline whose ENDPOINTS are unchanged
 * (so arrowheads still land on the node boundary) but whose INTERIOR bows out
 * perpendicular to the start→end baseline by `displacement`. When fed to
 * `makeBezierPath` the result is a smooth curve that bows to one side of the
 * baseline; the bidirectional mate, which receives the opposite-signed
 * displacement from `computeLateralOffsets`, bows to the other side.
 *
 * - `displacement === 0` returns the input unchanged (single-edge case).
 * - A 2-point baseline (no waypoints) gains a single bowed midpoint control
 *   point, turning the straight segment into a gentle arc.
 * - A baseline that already has interior waypoints has each interior point
 *   shifted perpendicular by `displacement` (endpoints pinned), so multi-bend
 *   routed edges separate too.
 */
export function separatedSplinePoints(points: Vec[], displacement: number): Vec[] {
  if (displacement === 0 || points.length < 2) return points;
  const start = points[0]!;
  const end = points[points.length - 1]!;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return points;
  // Perpendicular unit vector to the baseline.
  const px = -dy / len;
  const py = dx / len;

  if (points.length === 2) {
    // Insert a single bowed midpoint between the two anchored endpoints.
    const mx = (start.x + end.x) / 2 + px * displacement;
    const my = (start.y + end.y) / 2 + py * displacement;
    return [start, { x: mx, y: my }, end];
  }

  // Shift each interior waypoint perpendicular by `displacement`, leaving the
  // endpoints pinned on their node boundaries.
  const out: Vec[] = [start];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    out.push({ x: p.x + px * displacement, y: p.y + py * displacement });
  }
  out.push(end);
  return out;
}

/** The place on a line at a height `at`, or its height at the place `at` with `lr`. */
function alongCurve(points: Vec[], at: number, smooth: boolean, lr: boolean): number {
  const [m, n] = lr ? ['x', 'y'] as const : ['y', 'x'] as const;
  let before = points[0]!;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    const [c, d] = curveHandles(points, i);
    for (let k = 1; k <= 8; k++) {
      const t = k / 8;
      const mix = (key: 'x' | 'y'): number => {
        if (!smooth) return a[key] + (b[key] - a[key]) * t;
        return (1 - t) ** 3 * a[key] + 3 * (1 - t) ** 2 * t * c[key] + 3 * (1 - t) * t * t * d[key] + t ** 3 * b[key];
      };
      const now = { x: mix('x'), y: mix('y') };
      if ((before[m] - at) * (now[m] - at) <= 0) {
        const share = now[m] === before[m] ? 0 : (at - before[m]) / (now[m] - before[m]);
        return before[n] + (now[n] - before[n]) * share;
      }
      before = now;
    }
  }
  return before[n];
}

function makeLine(points: Vec[], style: Style): Shape {
  if (points.length === 2) {
    return {
      type: 'line',
      x1: points[0]!.x,
      y1: points[0]!.y,
      x2: points[1]!.x,
      y2: points[1]!.y,
      style,
    };
  }
  return {
    type: 'polyline',
    points: points.map<[number, number]>((p) => [p.x, p.y]),
    style,
  };
}

/**
 * Control points of the piece from point `i` to the next one on a smooth curve
 * through all points. At a bend the curve runs parallel to the line between the
 * points around it; handles are as long as a third of their own piece.
 */
export function curveHandles(points: Vec[], i: number): [Vec, Vec] {
  const [a, b] = [points[i]!, points[i + 1]!];
  const third = Math.hypot(b.x - a.x, b.y - a.y) / 3;
  const handle = (from: Vec, before: Vec, after: Vec, sign: 1 | -1): Vec => {
    const far = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    return { x: from.x + sign * third * (after.x - before.x) / far, y: from.y + sign * third * (after.y - before.y) / far };
  };
  const [before, after] = [points[i - 1], points[i + 2]];
  const [c, d] = [before && handle(a, before, b, 1), after && handle(b, a, after, -1)];
  // The first and the last piece are bent like a bow.
  const towards = (from: Vec, to: Vec): Vec => ({ x: from.x + (to.x - from.x) / 2, y: from.y + (to.y - from.y) / 2 });
  return [c ?? towards(a, d ?? b), d ?? towards(b, c ?? a)];
}

/** Smooth `<path>` through all points. */
function makeBezierPath(points: Vec[], style: Style): Shape {
  const n = points.length;
  // Defensive: callers gate on `points.length >= 3`, but keep the math safe.
  if (n < 2) {
    return {
      type: 'path',
      d: n === 1 ? `M ${points[0]!.x} ${points[0]!.y}` : '',
      style,
    };
  }
  if (n === 2) {
    const a = points[0]!;
    const b = points[1]!;
    return { type: 'path', d: `M ${a.x} ${a.y} L ${b.x} ${b.y}`, style };
  }

  const parts: string[] = [`M ${fmt(points[0]!.x)} ${fmt(points[0]!.y)}`];
  for (let i = 0; i < n - 1; i++) {
    const [c, d] = curveHandles(points, i);
    const p = points[i + 1]!;
    parts.push(`C ${fmt(c.x)} ${fmt(c.y)}, ${fmt(d.x)} ${fmt(d.y)}, ${fmt(p.x)} ${fmt(p.y)}`);
  }
  return { type: 'path', d: parts.join(' '), style };
}

/** Trim trailing zeros so path strings stay readable in golden diffs. */
function fmt(n: number): string {
  // Round to 6 decimals to avoid float noise in serialized goldens.
  const r = Math.round(n * 1e6) / 1e6;
  return String(r);
}

export function rectClip(
  cx: number,
  cy: number,
  w: number,
  h: number,
  tx: number,
  ty: number,
): Position {
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const sx = w / 2;
  const sy = h / 2;
  const tRatioX = Math.abs(dx) > 0 ? sx / Math.abs(dx) : Infinity;
  const tRatioY = Math.abs(dy) > 0 ? sy / Math.abs(dy) : Infinity;
  const t = Math.min(tRatioX, tRatioY, 1);
  return { x: cx + dx * t, y: cy + dy * t };
}

/** Whether routing points add nothing to the straight line from `a` to `b`. */
function alongLine(a: Vec, points: Vec[], b: Vec): boolean {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const len = Math.hypot(dx, dy) || 1;
  return points.every((p) => Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len < 1);
}

function diamondClip(cx: number, cy: number, w: number, h: number, tx: number, ty: number): Position {
  const [dx, dy] = [tx - cx, ty - cy];
  const len = Math.abs(dx) / (w / 2) + Math.abs(dy) / (h / 2);
  return len <= 1 ? { x: cx, y: cy } : { x: cx + dx / len, y: cy + dy / len };
}

function ellipseClip(cx: number, cy: number, w: number, h: number, tx: number, ty: number): Position {
  const [dx, dy] = [tx - cx, ty - cy];
  const len = Math.hypot(dx / (w / 2), dy / (h / 2));
  return len <= 1 ? { x: cx, y: cy } : { x: cx + dx / len, y: cy + dy / len };
}

const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const midpoint = (points: Array<[number, number]>): Position => pointAt(points, 0.5);

/** Point at fraction `t` of a polyline's length. */
function pointAt(points: Array<[number, number]>, t: number): Position {
  if (points.length < 2) return { x: 0, y: 0 };
  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i]![0] - points[i - 1]![0];
    const dy = points[i]![1] - points[i - 1]![1];
    const len = Math.sqrt(dx * dx + dy * dy);
    segLengths.push(len);
    total += len;
  }
  let target = total * t;
  for (let i = 0; i < segLengths.length; i++) {
    if (target <= segLengths[i]!) {
      const f = segLengths[i]! === 0 ? 0 : target / segLengths[i]!;
      return {
        x: points[i]![0] + (points[i + 1]![0] - points[i]![0]) * f,
        y: points[i]![1] + (points[i + 1]![1] - points[i]![1]) * f,
      };
    }
    target -= segLengths[i]!;
  }
  return { x: points[points.length - 1]![0], y: points[points.length - 1]![1] };
}

/**
 * Builds a small filled triangle next to the label whose apex points along the
 * edge in the reading direction the user specified.
 *
 * Reading direction comes from PlantUML's `< label` (backward) or `label >`
 * (forward) markers. Forward means "read source → target in source-text order".
 * Layout may flip which end is drawn on top, so we always compute the screen
 * vector for rel.source → rel.target and invert when fromId is the target.
 */
function computeLabelDirectionTriangle(
  labelPlacement: { x: number; y: number; anchor: 'start' | 'middle' | 'end' },
  rel: EdgeAttrs,
  original: Vec[],
  fromId: string,
  fontSize: number,
): Shape | null {
  const dir = rel.labelDirection;
  if (dir !== 'forward' && dir !== 'backward') return null;
  if (original.length < 2) return null;

  const first = original[0]!;
  const last = original[original.length - 1]!;
  let dx = last.x - first.x;
  let dy = last.y - first.y;
  if (fromId !== rel.source) {
    dx = -dx;
    dy = -dy;
  }
  if (dir === 'backward') {
    dx = -dx;
    dy = -dy;
  }
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  const ux = dx / len;
  const uy = dy / len;

  const labelW = (rel.label?.length ?? 0) * fontSize * 0.55;
  let labelLeftX: number;
  switch (labelPlacement.anchor) {
    case 'start':  labelLeftX = labelPlacement.x; break;
    case 'end':    labelLeftX = labelPlacement.x - labelW; break;
    case 'middle':
    default:       labelLeftX = labelPlacement.x - labelW / 2; break;
  }

  const SIZE = 7;
  const GAP = 3;
  const cx = labelLeftX - GAP - SIZE / 2;
  const cy = labelPlacement.y;
  const apex: [number, number] = [cx + ux * (SIZE / 2), cy + uy * (SIZE / 2)];
  const baseCx = cx - ux * (SIZE / 2);
  const baseCy = cy - uy * (SIZE / 2);
  const px = -uy;
  const py = ux;
  const half = SIZE * 0.45;
  const b1: [number, number] = [baseCx + px * half, baseCy + py * half];
  const b2: [number, number] = [baseCx - px * half, baseCy - py * half];

  return {
    type: 'polygon',
    points: [apex, b1, b2],
    style: { fill: '#000', stroke: '#000', strokeWidth: 1 },
  };
}

/**
 * Draw a qualifier box against the border `at` lies on and move `at` to the
 * far side of it, so the line starts there.
 */
function drawQualifier(text: string | undefined, at: Vec, pos: Position, size: BoxSize, style: EdgeStyle): Shape[] {
  if (!text) return [];
  const w = measureText(text, 14).width + 4;
  const h = 18;
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5;
  let x = at.x - w / 2;
  let y = at.y - h / 2;
  if (near(at.x, pos.x)) at.x = x = pos.x - w;
  else if (near(at.x, pos.x + size.w)) {
    x = pos.x + size.w;
    at.x = x + w;
  } else if (at.y > pos.y + size.h / 2) {
    y = pos.y + size.h;
    at.y = y + h;
  } else at.y = y = pos.y - h;
  return [
    { type: 'rect', x, y, w, h, style: { fill: '#F1F1F1', stroke: '#181818', strokeWidth: 0.5 } },
    {
      type: 'text', x: x + w / 2, y: y + h / 2, text, anchor: 'middle', baseline: 'middle',
      font: { family: style.fontFamily, size: 14, color: '#000' },
    },
  ];
}

/** A name and a number (`"owner"/1`) stand on both sides of the line. */
function multLabels(text: string, near: Vec, far: Vec, t: number, style: EdgeStyle): Shape[] {
  const [first, second, more] = text.split('\n');
  const own = multLabel(text, near, far, t, style);
  if (!style.labelBeside || second === undefined || more !== undefined || own.type !== 'text') return [own];
  const flat = own.baseline === 'alphabetic';
  return [
    { ...own, y: flat ? own.y : near.y + Math.sign(far.y - near.y) * 14, text: first! },
    flat ? { ...own, y: near.y + 15, text: second }
      : { ...own, x: near.x + 2, y: near.y + Math.sign(far.y - near.y) * 14, text: second, anchor: 'start' },
  ];
}

function multLabel(text: string, near: Vec, far: Vec, t: number, style: EdgeStyle): Shape {
  const dx = far.x - near.x;
  const dy = far.y - near.y;
  if (Math.abs(dy) < Math.abs(dx) * 0.2) {
    // Along a flat edge the label reads outward from its own box.
    return {
      type: 'text',
      x: near.x + Math.sign(dx) * 6,
      y: near.y - 5,
      text,
      anchor: dx > 0 ? 'start' : 'end',
      baseline: 'alphabetic',
      font: { family: style.fontFamily, size: style.labelFontSize, color: style.labelColor ?? '#000' },
    };
  }
  if (style.labelBeside) {
    // On the other side of the line from the relationship label, clear of the marker.
    const lines = text.split('\n').length;
    const inward = Math.sign(dy);
    const cy = near.y + inward * (14 + (lines - 1) * style.labelFontSize * 0.6);
    const x = near.x + (dx / (dy || 1)) * (cy - near.y);
    return {
      type: 'text', x: x - 6, y: cy, text, anchor: 'end', baseline: 'middle',
      font: { family: style.fontFamily, size: style.labelFontSize, color: style.labelColor ?? '#000' },
    };
  }
  return {
    type: 'text',
    x: near.x + dx * t,
    y: near.y + dy * t - 4,
    text,
    anchor: 'middle',
    baseline: 'alphabetic',
    font: { family: style.fontFamily, size: style.labelFontSize, color: style.labelColor ?? '#000' },
  };
}
