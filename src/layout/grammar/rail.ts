/** Railroad diagrams: every expression is a track with room above and below. */
import type { GrammarExpr } from '../../ast/grammar.js';
import type { FontStyle, Shape, Style } from '../../scene/types.js';
import { expandNewlines } from '../../parser/common/source.js';
import { creoleBlock, LINE } from '../common/block.js';
import { measureText } from '../sequence/measure.js';

export interface RailLook {
  stroke: string;
  /** Width of the tracks. */
  width: number;
  text: string;
  /** Fill of the boxes for names. */
  fill: string;
  size: number;
  family?: string;
  note: { fill: string; stroke: string; text: string };
  /** What a name is shown as. */
  nameOf?: (text: string) => string;
}

/** A track runs from `(x, y)` to `(x + w, y)`. */
export interface Track {
  w: number;
  up: number;
  down: number;
  draw(x: number, y: number): Shape[];
}

/** Track between two elements, and beside them where tracks part. */
const GAP = 20;
const SIDE = 24;
const LOOP = 15;
const ROW = 10;
const PAD = 5;
const NOTE_FONT = 13;
const FOLD = 10;
/** Shorter pieces of track have no arrow. */
const ARROW_MIN = 12;

/** Characters that may stand in an SVG; blanks that would be dropped are kept. */
const visible = (text: string): string => text
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '\ufffd').replace(/\s/g, ' ').replace(/^ | $| (?= )/g, '\u00a0') || '\u00a0';

const widthOf = (text: string, size: number): number => measureText(visible(text).replace(/\u00a0/g, ' '), size).width;

export function label(
  text: string, x: number, y: number, look: RailLook, over: Partial<FontStyle> = {}, anchor: 'start' | 'middle' = 'start',
): Shape {
  return {
    type: 'text', x, y, text: visible(text), anchor, baseline: 'middle',
    font: { family: look.family ?? 'sans-serif', size: look.size, color: look.text, ...over },
  };
}

const path = (d: string, style: Style): Shape => ({ type: 'path', d, style: { ...style, fill: 'none' } });
const n = (v: number): number => Math.round(v * 1000) / 1000;

export function buildRail(root: GrammarExpr, look: RailLook): Track {
  const rail: Style = { stroke: look.stroke, strokeWidth: look.width };
  const thin: Style = { stroke: look.stroke, strokeWidth: 0.5 };
  const dashed: Style = { stroke: look.stroke, strokeWidth: 1, strokeDasharray: '5,5' };
  const lineH = look.size * LINE;

  const arrow = (x: number, y: number, dir: 1 | -1): Shape => ({
    type: 'polygon', points: [[n(x), n(y - 3)], [n(x + dir * 6), n(y)], [n(x), n(y + 3)]],
    style: { fill: look.stroke, stroke: 'none' },
  });
  /** `at` is where the arrow is, as a share of the way. */
  const track = (x1: number, x2: number, y: number, at = 0.5, dir: 1 | -1 = 1): Shape[] => {
    const length = x2 - x1;
    if (length < 0.01) return [];
    return [
      { type: 'line', x1, y1: y, x2, y2: y, style: rail },
      ...(at > 0 && length >= ARROW_MIN ? [arrow((dir > 0 ? x1 + length * at : x2 - length * at) - 2, y, dir)] : []),
    ];
  };
  /** From the track at `y` down and out to the one at `y + dy`; `dir` -1 is the way back. */
  const branch = (x: number, y: number, dy: number, dir: 1 | -1): Shape => {
    const [a, h] = [(v: number): number => n(x + v * dir), dy / 2];
    return path(`M${a(0)},${n(y)} C${a(9)},${n(y)} ${a(12)},${n(y + h - 9)} ${a(12)},${n(y + h)} `
      + `C${a(12)},${n(y + h + 9)} ${a(15)},${n(y + dy)} ${a(24)},${n(y + dy)}`, rail);
  };

  const box = (text: string, style: Style, round = 0): Track => {
    const w = widthOf(text, look.size) + PAD * 2;
    const h = lineH + PAD * 2;
    return {
      w, up: h / 2, down: h / 2,
      draw: (x, y) => [
        { type: 'rect', x, y: y - h / 2, w, h, ...(round ? { rx: round, ry: round } : {}), style },
        label(text, x + PAD, y, look),
      ],
    };
  };

  const seq = (items: GrammarExpr[]): Track => {
    const parts = items.map(build);
    return {
      w: parts.reduce((s, p) => s + p.w, 0) + GAP * (parts.length - 1),
      up: Math.max(...parts.map((p) => p.up)), down: Math.max(...parts.map((p) => p.down)),
      draw: (x, y) => parts.flatMap((p, i) => {
        const shapes = [...(i > 0 ? track(x - GAP, x, y, 0) : []), ...p.draw(x, y)];
        x += p.w + GAP;
        return shapes;
      }),
    };
  };

  const alt = (items: GrammarExpr[]): Track => {
    const rows = items.map(build);
    const inner = Math.max(...rows.map((r) => r.w));
    let at = 0;
    const tops = rows.map((r, i) => (i === 0 ? 0 : (at += rows[i - 1]!.down + ROW + r.up)));
    const w = inner + SIDE * 2;
    return {
      w, up: rows[0]!.up, down: at + rows[rows.length - 1]!.down,
      draw: (x, y) => {
        const shapes = [...track(x, x + SIDE, y, 0), ...track(x + w - SIDE, x + w, y, 0)];
        rows.forEach((r, i) => {
          const cy = y + tops[i]!;
          shapes.push(...r.draw(x + SIDE, cy), ...track(x + SIDE + r.w, x + SIDE + inner, cy));
          if (i === 0) return;
          for (const [side, dir] of [[x, 1], [x + w, -1]] as const) {
            const a = (v: number): number => n(side + v * dir);
            shapes.push(path(`M${a(12)},${n(cy - 12)} C${a(12)},${n(cy - 3)} ${a(15)},${n(cy)} ${a(24)},${n(cy)}`, rail));
          }
        });
        const bottom = y + tops[tops.length - 1]! - 12;
        for (const [side, dir] of [[x, 1], [x + w, -1]] as const) {
          const a = (v: number): number => n(side + v * dir);
          shapes.push(
            path(`M${a(0)},${n(y)} C${a(9)},${n(y)} ${a(12)},${n(y + 3)} ${a(12)},${n(y + 12)}`, rail),
            { type: 'line', x1: side + 12 * dir, y1: y + 12, x2: side + 12 * dir, y2: bottom, style: rail },
          );
        }
        return shapes;
      },
    };
  };

  /** The way past the element is on top. */
  const opt = (body: Track): Track => {
    const drop = ROW + body.up;
    const w = body.w + SIDE * 2;
    return {
      w, up: ROW, down: drop + body.down,
      draw: (x, y) => [
        ...track(x, x + w, y, 0.4), branch(x, y, drop, 1), branch(x + w, y, drop, -1), ...body.draw(x + SIDE, y + drop),
      ],
    };
  };

  /** The way back is on top, below what says how often it is taken. */
  const rep = (body: Track, times?: string): Track => {
    const back = body.up + 7;
    const w = Math.max(body.w + LOOP * 2, times ? widthOf(times, 12) : 0);
    const lead = (w - body.w) / 2;
    const up = back + 5 + (times ? 15 + 12 * LINE - 5 : 0);
    return {
      w, up, down: body.down,
      draw: (x, y) => {
        const [l, r, top] = [x + lead, x + lead + body.w, y - back];
        const shapes = [
          ...track(x, l, y, 0), ...track(r, x + w, y, 0), ...track(l, r, top, 0.4, -1),
        ];
        for (const [side, dir] of [[l - LOOP, 1], [r + LOOP, -1]] as const) {
          const a = (v: number): number => n(side + v * dir);
          shapes.push(path(`M${a(16)},${n(y)} C${a(10)},${n(y)} ${a(8)},${n(y - 2)} ${a(8)},${n(y - 8)} L${a(8)},${n(top + 8)} `
            + `C${a(8)},${n(top + 2)} ${a(10)},${n(top)} ${a(16)},${n(top)}`, rail));
        }
        shapes.push(...body.draw(l, y));
        if (times) {
          const [from, to, mid, low] = [x, x + w, x + w / 2, top - 5];
          const q = (x1: number, y1: number, cx: number, cy: number, x2: number, y2: number): string =>
            `M${n(x1)},${n(y1)} Q${n(cx)},${n(cy)} ${n(x2)},${n(y2)}`;
          shapes.push(
            path(`${q(from, low, from, low - 5, from + 5, low - 5)} L${n(mid - 5)},${n(low - 5)} Q${n(mid)},${n(low - 5)} ${n(mid)},${n(low - 10)} `
              + `Q${n(mid)},${n(low - 5)} ${n(mid + 5)},${n(low - 5)} L${n(to - 5)},${n(low - 5)} Q${n(to)},${n(low - 5)} ${n(to)},${n(low)}`, thin),
            label(times, mid, low - 10 - 6.4, look, { size: 12 }, 'middle'),
          );
        }
        return shapes;
      },
    };
  };

  const chars = (items: string[], negated: boolean): Track => {
    const w = Math.max(...items.map((t) => widthOf(t, look.size))) + PAD * 2;
    const h = items.length * lineH;
    const mark = negated ? widthOf('^', look.size) + PAD * 2 : 0;
    return {
      w: w + mark, up: h / 2, down: h / 2,
      draw: (x, y) => [
        ...(negated ? [
          path(`M${n(x + mark)},${n(y - lineH / 2)} L${n(x)},${n(y - lineH / 2)} L${n(x)},${n(y + lineH / 2)} L${n(x + mark)},${n(y + lineH / 2)}`, dashed),
          label('^', x + PAD, y, look),
        ] : []),
        { type: 'rect', x: x + mark, y: y - h / 2, w, h, style: { ...dashed, fill: 'none' } },
        ...items.flatMap((t, i): Shape[] => {
          const top = y - h / 2 + i * lineH;
          return [
            ...(i > 0 ? [{ type: 'line', x1: x + mark, y1: top, x2: x + mark + w, y2: top, style: { stroke: look.stroke, strokeWidth: 0.3 } } satisfies Shape] : []),
            label(t, x + mark + PAD, top + lineH / 2, look),
          ];
        }),
      ],
    };
  };

  const group = (body: Track, name: string, looks: boolean): Track => {
    const text = widthOf(name, look.size);
    if (looks) {
      const lead = text + 8;
      return {
        w: lead + body.w + 8, up: body.up + 6, down: body.down + 6,
        draw: (x, y) => [
          {
            type: 'rect', x, y: y - body.up - 6, w: lead + body.w + 8, h: body.up + body.down + 12, rx: 15, ry: 15,
            style: { fill: 'none', stroke: look.stroke, strokeWidth: 1, strokeDasharray: '2,3' },
          },
          label(name, x + 4, y, look), ...body.draw(x + lead, y),
        ],
      };
    }
    const w = Math.max(body.w + 20, text + 10);
    const top = body.up + 10 + lineH;
    const fill: Style = { fill: '#E8E8FF', stroke: 'none' };
    return {
      w, up: top, down: body.down + 10,
      draw: (x, y) => [
        { type: 'rect', x, y: y - top, w, h: top + body.down + 10, style: fill },
        label(name, x + PAD, y - top + lineH / 2, look),
        ...track(x, x + (w - body.w) / 2, y, 0), ...track(x + (w + body.w) / 2, x + w, y, 0),
        ...body.draw(x + (w - body.w) / 2, y),
      ],
    };
  };

  const noted = (expr: GrammarExpr, text: string): Track => {
    const body = build(expr);
    const sheet = noteBox(text, look);
    const w = Math.max(body.w, sheet.w);
    // Only a single box is pointed at.
    const points = expr.type === 'literal' || expr.type === 'name' || expr.type === 'special';
    const gap = points ? 20 : 10;
    return {
      w, up: body.up, down: body.down + gap + sheet.h,
      draw: (x, y) => {
        const [l, r, top] = [x + (w - body.w) / 2, x + (w + body.w) / 2, y + body.down + gap];
        return [
          ...track(x, l, y), ...body.draw(l, y), ...track(r, x + w, y),
          ...sheet.draw(x + (w - sheet.w) / 2, top, points ? [x + w / 2, y + body.down] : undefined),
        ];
      },
    };
  };

  function build(e: GrammarExpr): Track {
    switch (e.type) {
      case 'literal': return box(e.text, { ...thin, fill: 'none' });
      case 'special': return box(e.text, { ...dashed, fill: 'none' });
      case 'name': return box(look.nameOf?.(e.text) ?? e.text, { fill: look.fill, stroke: look.stroke, strokeWidth: 1.5 }, 5);
      case 'chars': return chars(e.items, e.negated);
      case 'seq': return seq(e.items);
      case 'alt': return alt(e.items);
      case 'opt': return opt(build(e.body));
      case 'rep': return rep(build(e.body), e.label);
      case 'group': return group(build(e.body), e.label, e.look === true);
      case 'note': return noted(e.body, e.text);
      case 'not': {
        const body = build(e.body);
        const lead = widthOf('NOT', look.size) + 8;
        return { ...body, w: body.w + lead, draw: (x, y) => [label('NOT', x + 3, y, look), ...body.draw(x + lead, y)] };
      }
      case 'empty': return { w: 0, up: 8, down: 8, draw: () => [] };
    }
  }
  return build(root);
}

/** A sheet with a folded corner; `tip` is what it points at. */
export function noteBox(text: string, look: RailLook): { w: number; h: number; draw(x: number, y: number, tip?: [number, number]): Shape[] } {
  const block = creoleBlock(expandNewlines(text), {
    size: NOTE_FONT, color: look.note.text, linesOnly: true, ...(look.family ? { family: look.family } : {}),
  });
  const w = block.w + 21;
  const h = block.h + 10;
  return {
    w, h,
    draw: (x, y, tip) => {
      const style: Style = { fill: look.note.fill, stroke: look.note.stroke, strokeWidth: 0.5 };
      const corner = x + w - FOLD;
      const points: Array<[number, number]> = [
        [x, y], [x, y + h], [x + w, y + h], [x + w, y + FOLD], [corner, y],
        ...(tip ? [[tip[0] + 4, y], tip, [tip[0] - 4, y]] as Array<[number, number]> : []),
      ];
      return [
        { type: 'polygon', points, style },
        { type: 'polyline', points: [[corner, y], [corner, y + FOLD], [x + w, y + FOLD]], style: { ...style, fill: 'none' } },
        ...block.draw(x + 6, y + 5),
      ];
    },
  };
}
