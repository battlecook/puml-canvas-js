import type { ClassRelationship } from '../../ast/class.js';
import { plainLink } from '../../parser/class/relationships.js';
import type { DrawableEdge } from '../class/sugiyama.js';
import type { Margin } from './types.js';
import type { Shape } from '../../scene/types.js';
import type { DiagramNote, NoteSide } from '../../parser/common/source.js';
import { LINE_HEIGHT_RATIO } from '../sequence/measure.js';
import { drawLabelSpans, measureSpansWidth, parseLabelMarkup, type LabelSpan } from '../sequence/markup.js';
import { amount, lookOf, radiusOf, setting, sizeOf } from './looks.js';
import { recolorText } from './text.js';
import { fitCanvas, roundedPolygon, pathPoints, shapeBounds, type Rect } from './shapes.js';

const USUAL_FONT = 13;
const USUAL_LINE_H = USUAL_FONT * LINE_HEIGHT_RATIO;
const RULE_H = 8;
const PAD_X = 6;
const PAD_Y = 5;
const FOLD = 10;
const FILL = '#FEFFDD';
const STROKE = '#181818';
const GAP = 35;
const RANK_GAP = 60;
const CLEARANCE = 6;
/** Beyond this distance a dashed line reads better than a long spike. */
const MAX_SPIKE = 70;

interface Point { x: number; y: number }

type Row = { rule: 1 | 2 } | { spans: LabelSpan[]; height: number };

export interface NoteBox {
  w: number;
  h: number;
  /** `width` stretches the box, keeping the text block centred. */
  draw(x: number, y: number, tip?: Point, width?: number, base?: Point): Shape[];
}

export interface NoteLook {
  /** Folded sheet, hexagon (`hnote`) or plain rectangle (`rnote`). */
  shape?: 'note' | 'hnote' | 'rnote';
  stroke?: string;
}

/** Measure a note and return a drawer; `tip` adds the callout spike. */
export function buildNote(text: string, color?: string, look: NoteLook = {}): NoteBox {
  const { shape = 'note' } = look;
  const skin = lookOf('note');
  const stroke = look.stroke ?? skin.stroke ?? STROKE;
  const strokeWidth = skin.lineWidth ?? 0.5;
  const FONT = sizeOf(skin, USUAL_FONT);
  const LINE_H = USUAL_LINE_H * (FONT / USUAL_FONT);
  const round = radiusOf(skin, 0);
  const alignment = setting('noteTextAlignment');
  const more = amount('padding') ?? 0;
  const [padX, padY] = (shape === 'note' ? [PAD_X, PAD_Y] : shape === 'hnote' ? [12, 4] : [4, 4]).map((p) => p + more) as [number, number];
  const fold = shape === 'note' ? FOLD : 0;
  const rows: Row[] = text.split('\n').map((line) => {
    if (/^\s*(?:-{4,}|\.{4,}|_{4,})\s*$/.test(line)) return { rule: 1 };
    if (/^\s*={4,}\s*$/.test(line)) return { rule: 2 };
    const spans = parseLabelMarkup(line.replace(/^\s*\*+\s+/, '• '));
    const size = spans.reduce((mx, s) => Math.max(mx, s.size ?? FONT), FONT);
    return { spans, height: Math.max(LINE_H, size * LINE_HEIGHT_RATIO, ...spans.map((s) => s.art?.(s.size ?? FONT)?.h ?? 0), spans.some((s) => s.imgUrl) ? 44 : 0) };
  });
  // The fold takes one pixel of the padding.
  const fixed = padX * 2 + fold - (fold ? 1 : 0);
  let w = fixed;
  let h = padY * 2;
  for (const r of rows) {
    if ('rule' in r) h += RULE_H;
    else {
      w = Math.max(w, measureSpansWidth(r.spans, FONT) + fixed);
      h += r.height;
    }
  }
  const natural = w;
  const style = { fill: color ?? skin.fill ?? FILL, stroke, strokeWidth };
  const inner = natural - fixed;

  return {
    w,
    h,
    draw(x, y, tip, width = natural, base = tip) {
      const w = Math.max(natural, width);
      const textX = x + padX + (w - natural) / 2;
      const shapes: Shape[] = shape === 'rnote'
        ? [{ type: 'rect', x, y, w, h, ...(round ? { rx: round, ry: round } : {}), style }]
        : shape === 'hnote'
          ? [{
            type: 'polygon', style,
            points: [[x + 10, y], [x + w - 10, y], [x + w, y + h / 2], [x + w - 10, y + h], [x + 10, y + h], [x, y + h / 2]],
          }]
          : [
            roundedPolygon(outline(x, y, w, h, tip, base), [[x, y], [x + w, y + h], [x, y + h]], round, style),
            {
              type: 'polyline',
              points: [[x + w - FOLD, y], [x + w - FOLD, y + FOLD], [x + w, y + FOLD]],
              style: { stroke, strokeWidth, fill: 'none' },
            },
          ];
      let cy = y + padY;
      for (const r of rows) {
        if ('rule' in r) {
          const ys = r.rule === 1 ? [cy + RULE_H / 2] : [cy + RULE_H / 2 - 1, cy + RULE_H / 2 + 1];
          for (const ly of ys) {
            shapes.push({
              type: 'line', x1: x, y1: ly, x2: x + w, y2: ly,
              style: { stroke, strokeWidth },
            });
          }
          cy += RULE_H;
        } else {
          const slack = alignment === 'center' ? (inner - measureSpansWidth(r.spans, FONT)) / 2
            : alignment === 'right' ? inner - measureSpansWidth(r.spans, FONT) : 0;
          shapes.push(...recolorText(
            drawLabelSpans(r.spans, textX + slack, cy + r.height / 2, 'start', 'middle', FONT), skin));
          cy += r.height;
        }
      }
      return shapes;
    },
  };
}

function outline(
  x: number, y: number, w: number, h: number,
  tip?: Point, base = tip,
): Array<[number, number]> {
  const r = x + w;
  const b = y + h;
  // A base beyond the sides asks for a tip from there, however high its end is.
  const beside = base !== undefined && (base.x < x || base.x > r);
  const onV = base ? Math.min(Math.max(base.y, y + (base.x < x ? 4 : FOLD + 4)), b - 4) : 0;
  const onH = base ? Math.min(Math.max(base.x, x + 4), r - FOLD - 4) : 0;
  const pts: Array<[number, number]> = [[x, y]];
  if (tip && !beside && tip.y < y) pts.push([onH - 4, y], [tip.x, tip.y], [onH + 4, y]);
  pts.push([r - FOLD, y], [r, y + FOLD]);
  const vertical = tip && (beside || (tip.y >= y && tip.y <= b));
  if (vertical && tip.x > r) pts.push([r, onV - 4], [tip.x, tip.y], [r, onV + 4]);
  pts.push([r, b]);
  if (tip && !beside && tip.y > b) pts.push([onH + 4, b], [tip.x, tip.y], [onH - 4, b]);
  pts.push([x, b]);
  if (vertical && tip.x < x) pts.push([x, onV + 4], [tip.x, tip.y], [x, onV - 4]);
  return pts;
}

const overlaps = (a: Rect, b: Rect, pad = 0): boolean =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const contains = (o: Rect, i: Rect): boolean =>
  i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;

/** Gap between two rectangles along the axis that separates them most. */
const distance = (a: Rect, b: Rect): number => Math.max(
  a.x - b.x - b.w, b.x - a.x - a.w, a.y - b.y - b.h, b.y - a.y - a.h, 0);

/** Text and edge geometry a note must not cover, as small rectangles. */
function inkObstacles(shapes: Shape[]): Rect[] {
  const out: Rect[] = [];
  for (const s of shapes) {
    if (s.type === 'text') {
      const b = shapeBounds(s);
      if (b) out.push(b);
      continue;
    }
    const pts: Array<[number, number]> =
      s.type === 'line' ? [[s.x1, s.y1], [s.x2, s.y2]]
      : s.type === 'polyline' ? s.points
      : s.type === 'path' ? pathPoints(s.d)
      : [];
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1]!;
      const [x2, y2] = pts[i]!;
      const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 8));
      for (let k = 0; k <= n; k++) {
        out.push({ x: x1 + ((x2 - x1) * k) / n - 1, y: y1 + ((y2 - y1) * k) / n - 1, w: 2, h: 2 });
      }
    }
  }
  return out;
}

/** A note that takes part in the layout like any other element. */
export interface NodeNote {
  id: string;
  note: DiagramNote;
  box: NoteBox;
  parentId: string | undefined;
  /** Its only line; that is drawn as the tip of the note when it can be. */
  tip?: ClassRelationship;
  /** Notes on members of one class, one below the other on the same side. */
  stack?: Array<{ note: DiagramNote; box: NoteBox }>;
}

/** Gap below each note of a stack. */
const STACK_GAP = 10;

export interface NoteNodes {
  nodes: NodeNote[];
  /** Lines between the notes and what they are about. */
  rels: ClassRelationship[];
  /** Notes that are placed when everything else is. */
  rest: DiagramNote[];
}

/**
 * Notes as elements: beside what they are about on the same rank, or on the
 * rank before or after it. `known` tells elements and clusters by their ids.
 */
export function noteNodes(
  notes: DiagramNote[], known: (id: string) => boolean, parentOf: (note: DiagramNote) => string | undefined, direction: 'TB' | 'LR',
  /** The line to `end`, if there is one already. */
  lineOf: (note: DiagramNote, end: string) => ClassRelationship | undefined = () => undefined,
): NoteNodes {
  const out: NoteNodes = { nodes: [], rels: [], rest: [] };
  const before = direction === 'LR' ? 'left' : 'top';
  const [first, second] = direction === 'LR' ? ['top', 'bottom'] : ['left', 'right'];
  notes.forEach((note, i) => {
    const ends = note.target === undefined ? note.connections : [note.target];
    if (note.member !== undefined && note.target !== undefined && note.link === undefined && known(note.target)) {
      const id = `notes:${note.target}:${note.side}`;
      const box = buildNote(note.text, note.color);
      const own = out.nodes.find((n) => n.id === id);
      if (own) {
        own.stack!.push({ note, box });
        own.box = { ...own.box, w: Math.max(own.box.w, box.w), h: own.box.h + box.h + STACK_GAP };
        return;
      }
      const early = note.side === before || note.side === first;
      const arrow = note.side === first || note.side === second ? '.' : '..';
      const tip = early ? plainLink(id, note.target, arrow) : plainLink(note.target, id, arrow);
      out.rels.push(tip);
      out.nodes.push({ id, note, parentId: parentOf(note), box: { ...box, h: box.h + STACK_GAP }, tip, stack: [{ note, box }] });
      return;
    }
    if (note.link !== undefined || note.member !== undefined || !ends.every(known)) {
      out.rest.push(note);
      return;
    }
    const id = note.id ?? `note:${note.alias ?? ''}:${i}`;
    const rels = ends.map((end, k) => {
      const given = lineOf(note, end);
      if (given) return given;
      if (note.target === undefined) {
        const arrow = (note.arrows?.[k]?.match(/[-.=~]/g) ?? ['.', '.']).length === 1 ? '.' : '..';
        return note.below?.includes(end) ? plainLink(id, end, arrow) : plainLink(end, id, arrow);
      }
      const arrow = note.side === first || note.side === second ? '.' : '..';
      return note.side === before || note.side === first ? plainLink(id, end, arrow) : plainLink(end, id, arrow);
    });
    out.rels.push(...rels.filter((r) => !out.rels.includes(r)));
    const parentId = parentOf(note);
    out.nodes.push({ id, note, parentId, box: buildNote(note.text, note.color), ...(rels.length === 1 && !rels[0]!.label ? { tip: rels[0]! } : {}) });
  });
  return out;
}

/** Notes on lines become part of these lines, as far as they have room for one. */
export function withLineNotes(
  rels: ClassRelationship[], notes: DiagramNote[], can: (rel: ClassRelationship) => boolean,
): { rels: ClassRelationship[]; notes: DiagramNote[] } {
  const out = [...rels];
  const rest = notes.filter((note) => {
    const rel = note.link === undefined ? undefined : out[note.link];
    if (!rel || rel.note || rel.source === rel.target || !can(rel)) return true;
    const { w, h, draw } = buildNote(note.text, note.color);
    out[note.link!] = { ...rel, note: { w, h, side: note.side, draw: (x, y) => draw(x, y) } };
    return false;
  });
  return { rels: out, notes: rest };
}

/** Draws the notes; their lines that became tips are in `tips` and need no drawing. */
export function drawNoteNodes(
  nodes: NodeNote[], drawable: DrawableEdge[], rectOf: (id: string) => Rect, isBox: (id: string) => boolean,
  /** Where the text of a member is. */
  memberAt: (id: string, member: string) => Rect | undefined = () => undefined,
): { shapes: Shape[]; tips: Set<DrawableEdge> } {
  const shapes: Shape[] = [];
  const tips = new Set<DrawableEdge>();
  for (const { id, box, tip, stack } of nodes) {
    const own = rectOf(id);
    const edge = tip && drawable.find((e) => e.rel === tip);
    if (stack) {
      if (edge) tips.add(edge);
      let y = own.y;
      for (const { note, box: sheet } of stack) {
        const on = memberAt(note.target!, note.member!) ?? rectOf(note.target!);
        const after = own.x + own.w / 2 > on.x + on.w / 2;
        shapes.push(...sheet.draw(
          own.x, y, { x: after ? on.x + on.w : on.x, y: on.y + on.h / 2 }, undefined,
          { x: after ? own.x - 1 : own.x + sheet.w + 1, y: y + sheet.h / 2 }));
        y += sheet.h + STACK_GAP;
      }
      continue;
    }
    const other = tip && (tip.source === id ? tip.target : tip.source);
    const to = other !== undefined && !isBox(other) ? rectOf(other) : undefined;
    const near = to && edge && edge.waypoints.length === 0
      && (own.y > to.y + to.h || to.y > own.y + own.h || distance(own, to) <= MAX_SPIKE);
    if (!near) {
      shapes.push(...box.draw(own.x, own.y));
      continue;
    }
    tips.add(edge);
    const [a, b] = [center(own), center(to)];
    shapes.push(...box.draw(own.x, own.y, borderPoint(to, a), undefined, borderPoint(own, b)));
  }
  return { shapes, tips };
}

const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Where the line from the middle of `r` to `to` leaves it. */
function borderPoint(r: Rect, to: Point): Point {
  const c = center(r);
  const [dx, dy] = [to.x - c.x, to.y - c.y];
  const t = Math.min(dx === 0 ? Infinity : r.w / 2 / Math.abs(dx), dy === 0 ? Infinity : r.h / 2 / Math.abs(dy));
  return Number.isFinite(t) ? { x: c.x + dx * t, y: c.y + dy * t } : c;
}

/** Room that notes written to the left or right of a box need next to it. */
export function noteMargins(notes: DiagramNote[]): Map<string, Margin> {
  const out = new Map<string, Margin>();
  for (const n of notes) {
    if (!n.target || (n.side !== 'left' && n.side !== 'right')) continue;
    const box = buildNote(n.text, n.color);
    const m = out.get(n.target) ?? { left: 0, right: 0, height: 0 };
    m[n.side] += box.w + GAP;
    m.height = Math.max(m.height, box.h);
    out.set(n.target, m);
  }
  return out;
}

/**
 * Add notes to a finished drawing. Each note starts beside its anchor and
 * slides outward until it covers neither boxes, text nor edges; the canvas
 * grows to fit. Working on the finished drawing keeps this independent of the
 * node-layout algorithm.
 */
export function placeNotes(
  shapes: Shape[],
  canvas: { width: number; height: number },
  boxes: ReadonlyMap<string, Rect>,
  notes: DiagramNote[],
  links: ReadonlyArray<{ source: string; target: string }>,
  pad = 16,
): { width: number; height: number } {
  if (notes.length === 0) return canvas;
  const ink = inkObstacles(shapes);
  const placed: Rect[] = [];
  const all = [...boxes.values()];

  const free = (r: Rect, anchor?: Rect): boolean => {
    for (const b of all) {
      if (!overlaps(r, b, CLEARANCE)) continue;
      const enclosing = anchor && b !== anchor && contains(b, anchor) && contains(b, r);
      if (!enclosing) return false;
    }
    return !placed.some((p) => overlaps(r, p, CLEARANCE)) && !ink.some((p) => overlaps(r, p, 2));
  };

  /** Right end of the first row, beside which a note without a place stands. */
  const corner = (): Rect => {
    const first = [...all].sort((a, b) => a.y - b.y)[0];
    return first ? { ...first, x: canvas.width - pad, w: 0 } : { x: pad - GAP, y: pad, w: 0, h: 0 };
  };

  for (const note of notes) {
    const box = buildNote(note.text, note.color);
    const linkEnds = note.link !== undefined ? links[note.link] : undefined;
    let anchor: Rect | undefined;
    if (linkEnds) {
      const a = boxes.get(linkEnds.source);
      const b = boxes.get(linkEnds.target);
      if (a && b) {
        const p = center(a);
        const q = center(b);
        anchor = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, w: 0, h: 0 };
      }
    } else {
      anchor = boxes.get(note.target ?? note.connections[0] ?? '');
    }

    // An aliased note has no side of its own: pick the one nearest to
    // everything it is connected to.
    const ends = note.connections.flatMap((id) => boxes.get(id) ?? []);
    const cost = (r: Rect): number => ends.reduce((sum, e) => {
      const p = center(r);
      const q = center(e);
      return sum + Math.hypot(p.x - q.x, p.y - q.y);
    }, 0);
    const sides: NoteSide[] = ends.length > 0 && !note.target ? ['right', 'left', 'bottom', 'top'] : [note.side];
    const first = anchor
      ? (sides.length > 1 ? ends : [anchor])
        .flatMap((a) => sides.map((side) => slide(a, box, side, linkEnds ? 8 : side === 'top' || side === 'bottom' ? RANK_GAP : GAP, (r) => free(r, a))))
        .reduce((best, r) => (cost(r) < cost(best) ? r : best))
      : slide(corner(), box, 'right', GAP, (r) => free(r));

    let spot = first;
    if (note.target && anchor && distance(first, anchor) > MAX_SPIKE) {
      // The requested side is crowded; another side may be right next to it.
      const a = anchor;
      for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        const r = slide(a, box, side, side === 'top' || side === 'bottom' ? RANK_GAP : GAP, (c) => free(c, a));
        if (distance(r, a) < distance(spot, a)) spot = r;
      }
    }

    let tip: { x: number; y: number } | undefined;
    const joined: Rect[] = [];
    if (note.target && anchor) {
      tip = anchorPoint(anchor, spot);
      if (distance(spot, anchor) > MAX_SPIKE) {
        tip = undefined;
        joined.push(anchor);
      }
    }
    for (const id of note.connections) {
      const r = boxes.get(id);
      if (r) joined.push(r);
    }
    for (const r of joined) {
      const to = anchorPoint(r, spot);
      const from = anchorPoint(spot, r);
      shapes.push({
        type: 'line', x1: from.x, y1: from.y, x2: to.x, y2: to.y,
        style: { stroke: '#181818', strokeWidth: 1, strokeDasharray: '7,7' },
      });
    }
    shapes.push(...box.draw(spot.x, spot.y, tip));
    placed.push(spot);
  }
  return fitCanvas(shapes, canvas.width, canvas.height, pad);
}

/** Point on `r`'s border facing `other` (straight across when they overlap). */
function anchorPoint(r: Rect, other: Rect): { x: number; y: number } {
  const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
  const ox = other.x + other.w / 2;
  const oy = other.y + other.h / 2;
  if (other.x >= r.x + r.w) return { x: r.x + r.w, y: clamp(oy, r.y + 4, r.y + Math.max(4, r.h - 4)) };
  if (other.x + other.w <= r.x) return { x: r.x, y: clamp(oy, r.y + 4, r.y + Math.max(4, r.h - 4)) };
  const x = clamp(ox, r.x + 4, r.x + Math.max(4, r.w - 4));
  return { x, y: other.y >= r.y + r.h ? r.y + r.h : r.y };
}

function slide(
  a: Rect, box: { w: number; h: number }, side: NoteSide, gap: number,
  ok: (r: Rect) => boolean,
): Rect {
  const cx = a.x + (a.w - box.w) / 2;
  const cy = a.y + (a.h - box.h) / 2;
  const at = (d: number, cross: number): Rect => {
    const size = { w: box.w, h: box.h };
    switch (side) {
      case 'left': return { x: a.x - d - box.w, y: cy + cross, ...size };
      case 'right': return { x: a.x + a.w + d, y: cy + cross, ...size };
      case 'top': return { x: cx + cross, y: a.y - d - box.h, ...size };
      case 'bottom': return { x: cx + cross, y: a.y + a.h + d, ...size };
    }
  };
  for (let d = gap; d < 4000; d += 8) {
    for (const cross of [0, -16, 16, -32, 32]) {
      const r = at(d, cross);
      if (ok(r)) return r;
    }
  }
  return at(gap, 0);
}
