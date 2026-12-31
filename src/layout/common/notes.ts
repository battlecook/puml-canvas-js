import type { Margin } from './types.js';
import type { Shape } from '../../scene/types.js';
import type { DiagramNote, NoteSide } from '../../parser/common/source.js';
import { drawLabelSpans, measureSpansWidth, parseLabelMarkup, type LabelSpan } from '../sequence/markup.js';
import { fitCanvas, pathPoints, shapeBounds, type Rect } from './shapes.js';

const FONT = 12;
const LINE_H = 16;
const RULE_H = 8;
const PAD_X = 8;
const PAD_Y = 6;
const FOLD = 9;
const FILL = '#FEFFDD';
const STROKE = '#A0A088';
const GAP = 20;
const CLEARANCE = 6;
/** Beyond this distance a dashed line reads better than a long spike. */
const MAX_SPIKE = 70;

type Row = { rule: 1 | 2 } | { spans: LabelSpan[]; height: number };

export interface NoteBox {
  w: number;
  h: number;
  draw(x: number, y: number, tip?: { x: number; y: number }): Shape[];
}

/** Measure a note and return a drawer; `tip` adds the callout spike. */
export function buildNote(text: string, color?: string): NoteBox {
  const rows: Row[] = text.split('\n').map((line) => {
    if (/^\s*(?:-{4,}|\.{4,}|_{4,})\s*$/.test(line)) return { rule: 1 };
    if (/^\s*={4,}\s*$/.test(line)) return { rule: 2 };
    const spans = parseLabelMarkup(line.replace(/^\s*\*+\s+/, '• '));
    const size = spans.reduce((mx, s) => Math.max(mx, s.size ?? FONT), FONT);
    return { spans, height: Math.max(LINE_H, size * 1.3) };
  });
  let w = 40;
  let h = PAD_Y * 2;
  for (const r of rows) {
    if ('rule' in r) h += RULE_H;
    else {
      w = Math.max(w, measureSpansWidth(r.spans, FONT) + PAD_X * 2 + FOLD);
      h += r.height;
    }
  }
  const style = { fill: color ?? FILL, stroke: STROKE, strokeWidth: 1 };

  return {
    w,
    h,
    draw(x, y, tip) {
      const shapes: Shape[] = [
        { type: 'polygon', points: outline(x, y, w, h, tip), style },
        {
          type: 'polyline',
          points: [[x + w - FOLD, y], [x + w - FOLD, y + FOLD], [x + w, y + FOLD]],
          style: { stroke: STROKE, strokeWidth: 1, fill: 'none' },
        },
      ];
      let cy = y + PAD_Y;
      for (const r of rows) {
        if ('rule' in r) {
          const ys = r.rule === 1 ? [cy + RULE_H / 2] : [cy + RULE_H / 2 - 1, cy + RULE_H / 2 + 1];
          for (const ly of ys) {
            shapes.push({
              type: 'line', x1: x, y1: ly, x2: x + w, y2: ly,
              style: { stroke: STROKE, strokeWidth: 1 },
            });
          }
          cy += RULE_H;
        } else {
          shapes.push(...drawLabelSpans(r.spans, x + PAD_X, cy + r.height / 2, 'start', 'middle', FONT));
          cy += r.height;
        }
      }
      return shapes;
    },
  };
}

function outline(
  x: number, y: number, w: number, h: number,
  tip?: { x: number; y: number },
): Array<[number, number]> {
  const r = x + w;
  const b = y + h;
  const onV = tip ? Math.min(Math.max(tip.y, y + FOLD + 4), b - 4) : 0;
  const onH = tip ? Math.min(Math.max(tip.x, x + 4), r - FOLD - 4) : 0;
  const pts: Array<[number, number]> = [[x, y]];
  if (tip && tip.y < y) pts.push([onH - 4, y], [tip.x, tip.y], [onH + 4, y]);
  pts.push([r - FOLD, y], [r, y + FOLD]);
  const vertical = tip && tip.y >= y && tip.y <= b;
  if (vertical && tip.x > r) pts.push([r, onV - 4], [tip.x, tip.y], [r, onV + 4]);
  pts.push([r, b]);
  if (tip && tip.y > b) pts.push([onH + 4, b], [tip.x, tip.y], [onH - 4, b]);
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

  for (const note of notes) {
    const box = buildNote(note.text, note.color);
    const linkEnds = note.link !== undefined ? links[note.link] : undefined;
    const center = (r: Rect): { x: number; y: number } => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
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
        .flatMap((a) => sides.map((side) => slide(a, box, side, linkEnds ? 8 : GAP, (r) => free(r, a))))
        .reduce((best, r) => (cost(r) < cost(best) ? r : best))
      : slide({ x: canvas.width - pad, y: pad, w: 0, h: box.h }, box, 'right', 0, (r) => free(r));

    let spot = first;
    if (note.target && anchor && distance(first, anchor) > MAX_SPIKE) {
      // The requested side is crowded; another side may be right next to it.
      const a = anchor;
      for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        const r = slide(a, box, side, GAP, (c) => free(c, a));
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
