import { shapeBounds, type Rect } from '../common/shapes.js';
import type { TimingAst, TimingMeasurement, TimingTrack } from '../../ast/timing.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { buildNote, type NoteBox } from '../common/notes.js';
import { decoratePage } from '../common/page.js';
import { expandTextShapes, richText, type RichText } from '../common/text.js';
import { buildAxis } from './axis.js';
import { INK, buildTrack, type Range, type TrackBody } from './tracks.js';

const PAD = 20;
const INSET = 5;
const NAME_FONT = 14;
const FONT = 12;
const AXIS_FONT = 11;
const ARROW_FONT = 13;
const THIN: Style = { stroke: INK, strokeWidth: 0.5 };
const DASHED: Style = { ...THIN, strokeDasharray: '3,5' };
const MESSAGE = '#00008B';
const CONSTRAINT = '#8B0000';
const HIGHLIGHT = '#EEEEEE';

interface Lane {
  track: TimingTrack;
  body: TrackBody;
  name: RichText;
  headerH: number;
  y: number;
  bodyY: number;
  h: number;
  top: Array<{ x: number; box: NoteBox }>;
  bottom: Array<{ x: number; box: NoteBox }>;
}

const paint = (shapes: Shape[], color: string, family?: string): Shape[] => shapes.map((s) =>
  (s.type === 'text' ? { ...s, font: { ...s.font, color, ...(family ? { family } : {}) } } : s));

export function layoutTiming(ast: TimingAst): Scene {
  if (ast.tracks.length === 0 || ast.events.length === 0) {
    return errorScene(ast.parseError || '(no timing events)');
  }
  const axis = buildAxis(ast);
  const bodies = ast.tracks.map((t) => buildTrack(ast, t));

  // --- horizontal ---
  const labelW = Math.max(...bodies.map((b) => b.labelWidth));
  const xBefore = PAD + INSET + (labelW > 0 ? labelW + 4 : 8);
  const x0 = xBefore + Math.max(0, ...bodies.map((b) => b.before));
  const x = (t: number): number => x0 + (t - axis.start) * axis.pxPerUnit;
  const xEnd = x(axis.end);
  const range: Range = { start: axis.start, end: axis.end, xBefore, xEnd, x };
  const trackOf = (c: TimingMeasurement): string => c.track1 ?? c.track2 ?? ast.tracks[ast.tracks.length - 1]!.id;

  // --- vertical ---
  let y = PAD;
  const lanes = ast.tracks.map((track, i): Lane => {
    const body = bodies[i]!;
    const name = richText(track.unnamed ? '' : track.name, NAME_FONT, true);
    const boxes = (side: 'top' | 'bottom'): Lane['top'] => {
      let free = -Infinity;
      return (ast.notes ?? []).filter((n) => n.trackId === track.id && n.side === side).map((n) => {
        const box = buildNote(n.text, n.color);
        const left = Math.max(x(n.time), free);
        free = left + box.w + 6;
        return { x: left, box };
      });
    };
    const [top, bottom] = [boxes('top'), boxes('bottom')];
    const tall = (list: Lane['top']): number => (list.length > 0 ? Math.max(...list.map((n) => n.box.h)) + 6 : 0);
    // Constraints over a box need a line of their own above it.
    const boxed = track.kind === 'concise' || track.kind === 'rectangle';
    const constraintH = boxed ? Math.max(0, ...(ast.measurements ?? []).filter((c) => trackOf(c) === track.id)
      .map((c) => 12 + richText(c.label ?? '', FONT).h)) : 0;
    const headerH = name.h > 0 ? name.h : 0;
    const bodyY = y + headerH + 8 + tall(top) + Math.max(body.above, 0) + constraintH;
    const h = bodyY + body.height + 8 + tall(bottom) - y;
    const lane: Lane = { track, body, name, headerH, y, bodyY, h, top, bottom };
    y += h;
    return lane;
  });
  const bottom = y;
  const right = Math.max(xEnd + INSET, ...lanes.flatMap((l) => [
    PAD + l.name.w + 20, ...[...l.top, ...l.bottom].map((n) => n.x + n.box.w + INSET)]));
  const laneOf = new Map(lanes.map((l) => [l.track.id, l]));

  // --- drawing, back to front ---
  const shapes: Shape[] = [];
  const captions: Shape[] = [];
  for (const h of ast.highlights ?? []) {
    const [a, b] = [x(Math.min(h.time1, h.time2)), x(Math.max(h.time1, h.time2))];
    const edge: Style = { stroke: h.lineColor ?? '#000', strokeWidth: 1.5, strokeDasharray: '3,3' };
    shapes.push(
      { type: 'rect', x: a, y: PAD, w: b - a, h: bottom - PAD, style: { fill: h.color ?? HIGHLIGHT } },
      { type: 'line', x1: a, y1: PAD, x2: a, y2: bottom, style: edge },
      { type: 'line', x1: b, y1: PAD, x2: b, y2: bottom, style: edge });
    const text = richText(h.caption ?? '', FONT);
    captions.push(...text.draw(a + 3, PAD + 3 + text.h / 2, 'start'));
  }
  for (const vx of [PAD, right]) shapes.push({ type: 'line', x1: vx, y1: PAD, x2: vx, y2: bottom, style: THIN });
  for (const t of axis.ticks) shapes.push({ type: 'line', x1: x(t), y1: PAD, x2: x(t), y2: bottom, style: DASHED });

  for (const lane of lanes) {
    const { track, name, headerH, body, bodyY } = lane;
    if (!track.compact) {
      shapes.push({ type: 'line', x1: PAD, y1: lane.y, x2: right, y2: lane.y, style: THIN });
      if (name.h > 0) {
        const w = name.w + INSET + 1;
        shapes.push({
          type: 'polyline', points: [[PAD, lane.y + headerH], [PAD + w, lane.y + headerH], [PAD + w + 10, lane.y]],
          style: { ...THIN, fill: 'none' },
        });
      }
    }
    shapes.push(...paint(name.draw(PAD + INSET, lane.y + headerH / 2, 'start'), INK));
    shapes.push(...body.draw(bodyY, range));
    const noteY = lane.y + headerH + 6;
    for (const n of lane.top) shapes.push(...n.box.draw(n.x, noteY));
    for (const n of lane.bottom) shapes.push(...n.box.draw(n.x, bodyY + body.height + 6));
  }
  shapes.push(...captions);

  const cs = ast.styles?.['constraintarrow'] ?? {};
  const constraintColor = cs.stroke ?? CONSTRAINT;
  const solid: Style = { stroke: constraintColor, strokeWidth: 1, fill: constraintColor };
  for (const c of ast.measurements ?? []) {
    const lane = laneOf.get(trackOf(c));
    if (!lane) continue;
    const cy = lane.body.constraintY(lane.bodyY, c.time1);
    const [a, b] = [x(Math.min(c.time1, c.time2)), x(Math.max(c.time1, c.time2))];
    const line: Style = { stroke: constraintColor, strokeWidth: cs.strokeWidth ?? 1.5, ...(cs.dash ? { strokeDasharray: cs.dash } : {}) };
    // Too narrow for two heads: point at the interval from outside.
    const outside = b - a < 30;
    const d = outside ? -1 : 1;
    if (outside) {
      shapes.push({ type: 'line', x1: a - 13, y1: cy, x2: a - 5, y2: cy, style: line },
        { type: 'line', x1: b + 5, y1: cy, x2: b + 13, y2: cy, style: line });
    } else shapes.push({ type: 'line', x1: a + 5, y1: cy, x2: b - 5, y2: cy, style: line });
    shapes.push(
      { type: 'polygon', points: [[a, cy], [a + 8 * d, cy - 4], [a + 8 * d, cy + 4]], style: solid },
      { type: 'polygon', points: [[b, cy], [b - 8 * d, cy - 4], [b - 8 * d, cy + 4]], style: solid });
    const label = richText(c.label ?? '', cs.fontSize ?? FONT);
    shapes.push(...paint(label.drawCentered((a + b) / 2, cy - 6 - label.h / 2), cs.text ?? constraintColor));
  }

  const as = ast.styles?.['arrow'] ?? {};
  const arrowColor = as.stroke ?? MESSAGE;
  const labels: Shape[] = [];
  /** Where the labels of earlier messages are. */
  const taken: Rect[] = [];
  const signals = textRects(shapes);
  for (const m of ast.messages ?? []) {
    const [from, to] = [laneOf.get(m.from)!, laneOf.get(m.to)!];
    let best: [number, number] = [0, Infinity];
    // Attach at the pair of levels that are closest to each other.
    for (const a of from.body.anchors(from.bodyY, m.time1)) {
      for (const b of to.body.anchors(to.bodyY, m.time2)) if (Math.abs(a - b) < Math.abs(best[0] - best[1])) best = [a, b];
    }
    const [x1, x2] = [x(m.time1), x(m.time2)];
    const [y1, y2] = best;
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len];
    const [bx, by] = [x2 - ux * 8, y2 - uy * 8];
    shapes.push(
      { type: 'line', x1, y1, x2: bx, y2: by, style: { stroke: arrowColor, strokeWidth: as.strokeWidth ?? 1.5, ...(as.dash ? { strokeDasharray: as.dash } : {}) } },
      { type: 'polygon', points: [[x2, y2], [bx - uy * 3, by + ux * 3], [bx + uy * 3, by - ux * 3]], style: { stroke: arrowColor, strokeWidth: 1, fill: arrowColor } });
    const label = richText(m.label, as.fontSize ?? ARROW_FONT);
    // Beside the line, on the side it leans away from.
    const lean = Math.abs(x2 - x1) < 1 ? 0 : Math.sign((x2 - x1) * (y2 - y1)) * -(label.h / 2);
    // Keep off the signals at either end when the gap allows it.
    const room = Math.max(0, Math.abs(y2 - y1) / 2 - 14 - label.h / 2);
    const middle: Rect = {
      x: (x1 + x2) / 2 + 3, y: (y1 + y2) / 2 + Math.max(-room, Math.min(room, lean)) - label.h / 2, w: label.w, h: label.h,
    };
    const at = label.w > 0 ? freeSpot(middle, [x1, y1, x2, y2], label, taken, signals, right) : middle;
    const drawn = label.draw(at.x, at.y + at.h / 2, 'start');
    taken.push(...textRects(drawn));
    labels.push(...paint(drawn, as.text ?? arrowColor, as.fontFamily));
  }
  shapes.push(...labels);

  let height = bottom;
  if (!ast.hideTimeAxis) {
    const strong: Style = { stroke: INK, strokeWidth: 2 };
    shapes.push({ type: 'line', x1: x0, y1: bottom, x2: xEnd, y2: bottom, style: strong });
    for (const t of axis.ticks) shapes.push({ type: 'line', x1: x(t), y1: bottom, x2: x(t), y2: bottom + 5, style: strong });
    let free = -Infinity;
    for (const t of axis.labelled) {
      const label = richText(axis.format(t), AXIS_FONT);
      if (x(t) - label.w / 2 < free) continue;
      free = x(t) + label.w / 2;
      shapes.push(...paint(label.drawCentered(x(t), bottom + 13), INK));
    }
    height += 20;
  }
  const scene: Scene = {
    width: right + PAD, height: height + PAD / 2,
    background: ast.styles?.['document']?.fill ?? '#fff', children: expandTextShapes(shapes),
  };
  // Text that runs past the last time point still has to fit on the page.
  for (const s of scene.children) {
    if (s.type === 'text' && s.anchor !== 'middle' && s.anchor !== 'end') {
      scene.width = Math.max(scene.width, s.x + richText(s.text, s.font?.size ?? FONT, s.font?.weight === 'bold').w + INSET);
    }
  }
  return decoratePage(scene, { ...ast.page, ...(ast.title ? { title: { text: ast.title } } : {}) }, { before: 10, after: 10 });
}

const overlap = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Where there is text; every line has a box of its own. */
const textRects = (shapes: Shape[]): Rect[] => shapes.flatMap((s) => {
  const b = s.type === 'text' ? shapeBounds(s) : null;
  // Without the leading, which may overlap.
  return b ? [{ ...b, y: b.y + b.h * 0.15, h: b.h * 0.7 }] : [];
});

/**
 * `spot`, or when another label is in the way the place along the message, on
 * either side of it, that covers the least of the labels and the `signals`.
 */
function freeSpot(
  spot: Rect, [x1, y1, x2, y2]: [number, number, number, number], label: RichText, taken: Rect[], signals: Rect[], right: number,
): Rect {
  const covered = (r: Rect, others: Rect[]): number => {
    const own = textRects(label.draw(r.x, r.y + r.h / 2, 'start'));
    return own.reduce((sum, a) => sum + others.reduce((n, b) => n + overlap(a, b), 0), 0);
  };
  if (covered(spot, taken) === 0) return spot;
  const cost = (r: Rect): number => covered(r, taken) * 20 + covered(r, signals);
  let best = spot;
  let least = cost(spot);
  for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
    const [px, py] = [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
    for (const x of [px + 3, px - 3 - spot.w]) {
      if (x < PAD || x + spot.w > Math.max(right, spot.x + spot.w)) continue;
      for (const y of [py - spot.h / 2, py - spot.h, py]) {
        const r = { ...spot, x, y };
        const c = cost(r);
        if (c < least) [best, least] = [r, c];
      }
    }
  }
  return best;
}

function errorScene(message: string): Scene {
  return {
    width: 260, height: 60, background: '#fff',
    children: [{
      type: 'text', x: 130, y: 30, text: message, anchor: 'middle', baseline: 'middle',
      font: { family: 'sans-serif', size: 12, color: '#999' },
    }],
  };
}
