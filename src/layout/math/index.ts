/** Sets formulas after the rules of TeX, with a font like Times. */
import type { MathAst, MathClass, MathFont, MathNode } from '../../ast/math.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { cssColor } from '../../parser/common/source.js';
import type { Art } from '../common/art.js';
import { bigSize, drawBig, drawFence, fenceWidth } from './glyphs.js';
import { charHeight, charWidth, styled } from './metrics.js';

/** Font size of formulas, in labels too. */
const SIZE = 20;
const SERIF = "'STIX Two Text','Times New Roman',Times,serif";
const FAMILY: Partial<Record<MathFont, string>> = { sf: 'sans-serif', tt: 'monospace' };
/** Height of the middle of `+` and of fraction bars, in em. */
const AXIS = 0.25;
const RULE = 0.045;
const X_HEIGHT = 0.45;

interface Look {
  size: number;
  /** 0 on a line of its own, 1 within text, 2 and 3 in scripts. */
  level: 0 | 1 | 2 | 3;
  color: string;
  font?: MathFont;
  base: number;
}

interface Box {
  w: number;
  /** Heights above and below the line of writing. */
  a: number;
  d: number;
  cls: MathClass;
  /** How far the top leans over the right side. */
  lean?: number;
  draw(x: number, y: number): Shape[];
}

const EMPTY: Box = { w: 0, a: 0, d: 0, cls: 'ord', draw: () => [] };
const at = (look: Look, level: Look['level']): Look => ({ ...look, level, size: look.base * ([1, 1, 0.7, 0.5] as const)[level] });
const script = (look: Look): Look => at(look, look.level < 2 ? 2 : 3);
const line = (x1: number, y1: number, x2: number, y2: number, color: string, width: number): Shape =>
  ({ type: 'line', x1, y1, x2, y2, style: { stroke: color, strokeWidth: Math.round(width * 100) / 100 } });

/** Space between neighbours in steps of TeX: 1 thin, 2 medium, 3 thick; none in scripts if below zero. */
const ORDER: MathClass[] = ['ord', 'op', 'bin', 'rel', 'open', 'close', 'punct', 'inner'];
const SPACING = [
  [0, 1, -2, -3, 0, 0, 0, -1], [1, 1, 0, -3, 0, 0, 0, -1], [-2, -2, 0, 0, -2, 0, 0, -2], [-3, -3, 0, 0, -3, 0, 0, -3],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, -2, -3, 0, 0, 0, -1], [-1, -1, 0, -1, -1, -1, -1, -1], [-1, 1, -2, -3, -1, 0, -1, -1],
];
const STEPS = [0, 0.167, 0.222, 0.278];

function glyphs(text: string, font: MathFont, look: Look, cls: MathClass): Box {
  const shown = [...styled(text, font)];
  const heights = shown.map(charHeight);
  const { size } = look;
  const w = shown.reduce((s, c) => s + charWidth(c, font), 0) * size;
  const style: { weight?: 'bold'; style?: 'italic' } = {
    ...(font === 'bf' || font === 'bi' ? { weight: 'bold' } : {}), ...(font === 'it' || font === 'bi' ? { style: 'italic' } : {}),
  };
  return {
    w, cls, a: Math.max(0, ...heights.map((h) => h[0])) * size, d: Math.max(0, ...heights.map((h) => h[1])) * size,
    lean: (font === 'it' || font === 'bi') && /[A-Zdl]$/.test(text) ? size * 0.08 : 0,
    // In the middle of its place, so that another font does no harm.
    draw: (x, y) => (text.trim() === '' ? [] : [{
      type: 'text', x: x + w / 2, y, text: shown.join('').replace(/^ | $/g, '\u00a0'), anchor: 'middle', baseline: 'alphabetic',
      font: { family: FAMILY[font] ?? SERIF, size: Math.round(size * 100) / 100, color: look.color, ...style },
    }]),
  };
}

function rowOf(items: MathNode[], look: Look): Box {
  // A style or colour in the middle does not end the row.
  const boxes = items.map((n) => ({ box: build(n, look), space: n.type === 'space' }));
  const solid = boxes.filter((b) => !b.space);
  // A sign without something on both sides is no operation: `-1`, `(+)`.
  solid.forEach((b, i) => {
    if (b.box.cls !== 'bin') return;
    const [before, after] = [solid[i - 1]?.box.cls, solid[i + 1]?.box.cls];
    if (!before || /^(?:bin|op|rel|open|punct)$/.test(before) || !after || /^(?:rel|close|punct)$/.test(after)) b.box = { ...b.box, cls: 'ord' };
  });
  let w = 0;
  let last: Box | undefined;
  const places = boxes.map(({ box, space }) => {
    if (!space) {
      if (last) {
        const step = SPACING[ORDER.indexOf(last.cls)]![ORDER.indexOf(box.cls)]!;
        if (step > 0 || look.level < 2) w += STEPS[Math.abs(step)]! * look.size;
      }
      last = box;
    }
    const x = w;
    w += box.w;
    return x;
  });
  return {
    w, a: Math.max(0, ...boxes.map((b) => b.box.a)), d: Math.max(0, ...boxes.map((b) => b.box.d)),
    cls: solid.length === 1 ? solid[0]!.box.cls : 'ord', lean: last?.lean ?? 0,
    draw: (x, y) => boxes.flatMap(({ box }, i) => box.draw(x + places[i]!, y)),
  };
}

function fraction(n: Extract<MathNode, { type: 'fraction' }>, given: Look): Box {
  const look = n.display === undefined ? given : at(given, n.display ? 0 : 1);
  const { size } = look;
  const inner = look.level === 0 ? at(look, 1) : script(look);
  const [top, bottom] = [build(n.top, inner), build(n.bottom, inner)];
  const axis = AXIS * size;
  const rule = RULE * size;
  const clear = (look.level === 0 ? 3 : 1.5) * rule + (n.bar ? rule / 2 : rule);
  const up = Math.max((look.level === 0 ? 0.68 : 0.4) * size, axis + clear + top.d);
  const down = Math.max((look.level === 0 ? 0.69 : 0.35) * size, bottom.a + clear - axis);
  const pad = 0.12 * size;
  const w = Math.max(top.w, bottom.w) + pad * 2;
  return {
    w, a: up + top.a, d: down + bottom.d, cls: 'inner',
    draw: (x, y) => [
      ...top.draw(x + (w - top.w) / 2, y - up), ...bottom.draw(x + (w - bottom.w) / 2, y + down),
      ...(n.bar ? [line(x + pad * 0.6, y - axis, x + w - pad * 0.6, y - axis, look.color, rule)] : []),
    ],
  };
}

function root(n: Extract<MathNode, { type: 'root' }>, look: Look): Box {
  const { size, color } = look;
  const body = build(n.body, look);
  const rule = RULE * size;
  const a = Math.max(body.a, 0.6 * size) + rule * 3 + (look.level === 0 ? 0.06 * size : 0);
  const d = Math.max(body.d, 0.05 * size) + 0.04 * size;
  const sign = 0.75 * size;
  const index = n.index && build(n.index, at(look, 3));
  const lead = index ? Math.max(0, index.w - sign * 0.45) : 0;
  const lift = index ? (a + d) * 0.45 - d + index.d + 0.05 * size : 0;
  const w = lead + sign + body.w + 0.08 * size;
  return {
    w, a: Math.max(a + rule, index ? lift + index.a : 0), d, cls: 'ord',
    draw: (x, y) => {
      const s = x + lead;
      const p = (px: number, py: number): [number, number] => [s + px * sign, py];
      const h = a + d;
      return [
        { type: 'polyline', points: [p(0.08, y + d - h * 0.42), p(0.26, y + d - h * 0.5), p(0.55, y + d)], style: { stroke: color, strokeWidth: rule * 1.6, fill: 'none' } },
        { type: 'polyline', points: [p(0.55, y + d), p(0.96, y - a), [x + w, y - a]], style: { stroke: color, strokeWidth: rule, fill: 'none' } },
        ...(index ? index.draw(x + lead + sign * 0.45 - index.w, y - lift) : []), ...body.draw(s + sign, y),
      ];
    },
  };
}

/** One thing above and one below another. */
function stacked(base: Box, over: Box | undefined, under: Box | undefined, size: number, cls: MathClass): Box {
  const w = Math.max(base.w, over?.w ?? 0, under?.w ?? 0);
  const [up, down] = [over ? base.a + 0.14 * size + over.d : 0, under ? base.d + 0.16 * size + under.a : 0];
  return {
    w, cls, a: over ? up + over.a : base.a, d: under ? down + under.d : base.d,
    draw: (x, y) => [
      ...base.draw(x + (w - base.w) / 2, y), ...(over?.draw(x + (w - over.w) / 2, y - up) ?? []), ...(under?.draw(x + (w - under.w) / 2, y + down) ?? []),
    ],
  };
}

function scripts(n: Extract<MathNode, { type: 'script' }>, look: Look): Box {
  const base = build(n.base, look);
  const small = script(look);
  const [sub, sup] = [n.sub && build(n.sub, small), n.sup && build(n.sup, small)];
  const { size } = look;
  const brace = n.base.type === 'accent' && /brace$/.test(n.base.kind);
  if (brace || (n.base.type === 'operator' && n.base.limits && look.level === 0)) return stacked(base, sup, sub, size, brace ? 'ord' : 'op');
  const single = n.base.type === 'symbol' || n.base.type === 'font' || n.base.type === 'row' && n.base.items.length === 0;
  let up = Math.max(look.level === 0 ? 0.41 * size : 0.36 * size, single ? 0 : base.a - 0.27 * size, (sup?.d ?? 0) + X_HEIGHT * size * 0.25);
  let down = Math.max((sup ? 0.22 : 0.16) * size, single ? 0 : base.d + 0.05 * size, (sub?.a ?? 0) - X_HEIGHT * size * 0.8);
  if (sub && sup) {
    const gap = up - sup.d + down - sub.a;
    if (gap < 0.16 * size) down += 0.16 * size - gap;
  }
  if (!sup) up = 0;
  if (!sub) down = 0;
  const integral = n.base.type === 'operator' && n.base.big && !n.base.limits;
  // The lower limit of an integral goes under its lean.
  const [supX, subX] = [base.w + (base.lean ?? 0), base.w - (integral ? size * (look.level === 0 ? 0.35 : 0.2) : 0)];
  const w = Math.max(base.w, sup ? supX + sup.w : 0, sub ? subX + sub.w : 0) + 0.05 * size;
  return {
    w, a: Math.max(base.a, sup ? up + sup.a : 0), d: Math.max(base.d, sub ? down + sub.d : 0), cls: base.cls,
    draw: (x, y) => [...base.draw(x, y), ...(sup?.draw(x + supX, y - up) ?? []), ...(sub?.draw(x + subX, y + down) ?? [])],
  };
}

function fence(n: Extract<MathNode, { type: 'fence' }>, look: Look): Box {
  const { size } = look;
  const body = build(n.body, look);
  const axis = AXIS * size;
  const reach = Math.max(body.a - axis, body.d + axis);
  const h = n.size ? n.size * size : Math.max(reach * 2 * 0.95, reach * 2 - 0.25 * size);
  // Up to the height of a line the brackets of the font are fine.
  const plain = h <= size * 1.02;
  const side = (c: string): Box => {
    if (c === '') return n.size || (n.open === '' && n.close === '') ? EMPTY : { ...EMPTY, w: 0.12 * size };
    if (plain) return glyphs(c, 'rm', look, 'ord');
    return { w: fenceWidth(c, h, size), a: h / 2 + axis, d: h / 2 - axis, cls: 'ord', draw: (x, y) => drawFence(c, x, y - axis - h / 2, h, size, look.color) };
  };
  const [open, close] = [side(n.open), side(n.close)];
  return {
    w: open.w + body.w + close.w, a: Math.max(body.a, open.a, close.a), d: Math.max(body.d, open.d, close.d),
    cls: n.cls ?? (n.open === '' && n.close === '' ? body.cls : 'inner'),
    draw: (x, y) => [...open.draw(x, y), ...body.draw(x + open.w, y), ...close.draw(x + open.w + body.w, y)],
  };
}

function table(n: Extract<MathNode, { type: 'table' }>, look: Look): Box {
  const { size } = look;
  const inner = n.tight ? look : at(look, look.level === 0 ? 1 : look.level);
  const cells = n.rows.map((r) => r.map((c) => build(c, inner)));
  const count = Math.max(...cells.map((r) => r.length));
  const wide = Array.from({ length: count }, (_, c) => Math.max(0, ...cells.map((r) => r[c]?.w ?? 0)));
  const align = (c: number): string => n.align[c] ?? 'c';
  // Equations meet at their `&`, pairs of them are far apart.
  const gap = (c: number): number => (c === 0 ? 0 : !n.tight ? size : c % 2 ? size * 0.28 : size * 1.5);
  const starts: number[] = [];
  let w = 0;
  for (let c = 0; c < count; c++) {
    w += gap(c);
    starts.push(w);
    w += wide[c]!;
  }
  const lines = cells.map((r) => ({ a: Math.max(0.75 * size, ...r.map((c) => c.a)), d: Math.max(0.3 * size, ...r.map((c) => c.d)) }));
  const between = (n.tight ? 0.3 : 0.15) * size;
  const h = lines.reduce((s, l) => s + l.a + l.d, 0) + between * (lines.length - 1);
  const axis = AXIS * size;
  return {
    w, a: h / 2 + axis, d: h / 2 - axis, cls: 'inner',
    draw: (x, y) => {
      let top = y - axis - h / 2;
      return cells.flatMap((r, i) => {
        const base = top + lines[i]!.a;
        top = base + lines[i]!.d + between;
        return r.flatMap((c, k) => c.draw(x + starts[k]! + (align(k) === 'l' ? 0 : (wide[k]! - c.w) * (align(k) === 'r' ? 1 : 0.5)), base));
      });
    },
  };
}

function accent(n: Extract<MathNode, { type: 'accent' }>, look: Look): Box {
  const { size, color } = look;
  const body = build(n.body, look);
  const rule = RULE * size;
  const ink: Style = { stroke: color, strokeWidth: rule * 1.1, fill: 'none' };
  const lean = n.body.type === 'symbol' && !n.body.font && /[a-zA-Z]/.test(n.body.text) ? 0.06 * size : 0;
  const extra = (up: number, down: number, draw: (x: number, y: number) => Shape[], pad = 0): Box => ({
    w: body.w + pad * 2, a: body.a + up, d: body.d + down, cls: 'ord', draw: (x, y) => [...body.draw(x + pad, y), ...draw(x, y)],
  });
  const poly = (...points: Array<[number, number]>): Shape => ({ type: 'polyline', points, style: ink });
  const dot = (cx: number, cy: number): Shape => ({ type: 'circle', cx, cy, r: 0.06 * size, style: { fill: color, stroke: 'none' } });
  const path = (d: string): Shape => ({ type: 'path', d: d.replace(/-?\d+\.\d{3,}/g, (v) => Number(v).toFixed(2)), style: ink });
  const half = /^(?:wide|over)/.test(n.kind) ? body.w / 2 : Math.min(0.22 * size, Math.max(body.w / 2, 0.15 * size));
  const mark = (h: number, draw: (cx: number, base: number) => Shape[]): Box => extra(h + 0.08 * size, 0, (x, y) => draw(x + body.w / 2 + lean, y - body.a - 0.08 * size));
  const arrow = (dir: 1 | -1) => (cx: number, b: number): Shape[] => {
    const [m, t, k] = [b - 0.1 * size, cx + dir * half, 0.1 * size];
    return [poly([cx - half, m], [cx + half, m]), poly([t - dir * k * 1.2, m - k], [t, m], [t - dir * k * 1.2, m + k])];
  };
  const high = 0.18 * size;
  switch (n.kind) {
    case 'hat': case 'widehat': return mark(high, (cx, b) => [poly([cx - half, b], [cx, b - high], [cx + half, b])]);
    case 'check': return mark(high, (cx, b) => [poly([cx - half, b - high], [cx, b], [cx + half, b - high])]);
    case 'tilde': case 'widetilde':
      return mark(high, (cx, b) => [path(`M${cx - half},${b - 0.04 * size} C${cx - half * 0.5},${b - high * 1.4} ${cx + half * 0.5},${b + high * 0.4} ${cx + half},${b - high * 0.9}`)]);
    case 'breve': return mark(high, (cx, b) => [path(`M${cx - half},${b - high} C${cx - half * 0.6},${b + 0.02 * size} ${cx + half * 0.6},${b + 0.02 * size} ${cx + half},${b - high}`)]);
    case 'overarc': return mark(high, (cx, b) => [path(`M${cx - body.w / 2},${b} C${cx - body.w / 4},${b - high * 1.4} ${cx + body.w / 4},${b - high * 1.4} ${cx + body.w / 2},${b}`)]);
    case 'acute': return mark(high, (cx, b) => [poly([cx - half * 0.3, b], [cx + half * 0.5, b - high])]);
    case 'grave': return mark(high, (cx, b) => [poly([cx - half * 0.5, b - high], [cx + half * 0.3, b])]);
    case 'mathring': return mark(high, (cx, b) => [{ type: 'circle', cx, cy: b - high / 2, r: high / 2, style: ink }]);
    case 'bar': return mark(0.06 * size, (cx, b) => [poly([cx - half, b - 0.03 * size], [cx + half, b - 0.03 * size])]);
    case 'overline': return extra(0.16 * size, 0, (x, y) => [poly([x, y - body.a - 0.12 * size], [x + body.w, y - body.a - 0.12 * size])]);
    case 'underline': return extra(0, 0.16 * size, (x, y) => [poly([x, y + body.d + 0.12 * size], [x + body.w, y + body.d + 0.12 * size])]);
    case 'vec': case 'overrightarrow': return mark(0.2 * size, arrow(1));
    case 'overleftarrow': return mark(0.2 * size, arrow(-1));
    case 'dot': return mark(0.12 * size, (cx, b) => [dot(cx, b - 0.06 * size)]);
    case 'ddot': return mark(0.12 * size, (cx, b) => [dot(cx - 0.12 * size, b - 0.06 * size), dot(cx + 0.12 * size, b - 0.06 * size)]);
    case 'overbrace': case 'underbrace': {
      const [k, dir] = [Math.min(0.2 * size, body.w / 5), n.kind === 'overbrace' ? -1 : 1];
      return extra(dir < 0 ? 0.42 * size : 0, dir > 0 ? 0.42 * size : 0, (x, y) => {
        const from = dir < 0 ? y - body.a - 0.08 * size : y + body.d + 0.08 * size;
        const [mid, tip, cx, to] = [from + dir * 0.15 * size, from + dir * 0.32 * size, x + body.w / 2, x + body.w];
        return [path(`M${x},${from} Q${x},${mid} ${x + k},${mid} L${cx - k},${mid} Q${cx},${mid} ${cx},${tip} Q${cx},${mid} ${cx + k},${mid} L${to - k},${mid} Q${to},${mid} ${to},${from}`)];
      });
    }
    case 'boxed': {
      const pad = 0.2 * size;
      return extra(pad, pad, (x, y) => [{ type: 'rect', x, y: y - body.a - pad, w: body.w + pad * 2, h: body.a + body.d + pad * 2, style: ink }], pad);
    }
    default: {
      const up = (x: number, y: number): Shape => line(x, y + body.d, x + body.w, y - body.a, color, rule);
      const down = (x: number, y: number): Shape => line(x, y - body.a, x + body.w, y + body.d, color, rule);
      return extra(0, 0, (x, y) => (n.kind === 'cancel' ? [up(x, y)] : n.kind === 'bcancel' ? [down(x, y)] : [up(x, y), down(x, y)]));
    }
  }
}

function build(n: MathNode, look: Look): Box {
  const { size } = look;
  switch (n.type) {
    case 'row': return rowOf(n.items, look);
    case 'symbol': {
      // Letters are slanted, except for capital Greek ones.
      const own = n.font ?? (/^[a-zA-Zα-ωϵϑϖϱϕı]$/u.test(n.text) ? 'it' : 'rm');
      return glyphs(n.text, look.font && /^[\p{L}\p{N}.]+$/u.test(n.text) ? look.font : own, look, n.cls);
    }
    case 'text': return glyphs(n.text, n.font, look, 'ord');
    case 'unknown': return glyphs(n.text, 'tt', { ...look, color: '#A00', size: size * 0.8 }, 'ord');
    case 'space': return { ...EMPTY, w: n.em * size };
    case 'operator': {
      if (!n.big) return glyphs(n.text, 'rm', look, 'op');
      const [w, h] = bigSize(n.text, look.level === 0).map((v) => v * size) as [number, number];
      const axis = AXIS * size;
      return { w, a: h / 2 + axis, d: h / 2 - axis, cls: 'op', draw: (x, y) => drawBig(n.text, x, y - axis - h / 2, w, h, size, look.color) };
    }
    case 'fraction': return fraction(n, look);
    case 'root': return root(n, look);
    case 'script': return scripts(n, look);
    case 'fence': return fence(n, look);
    case 'accent': return accent(n, look);
    case 'table': return table(n, look);
    case 'stack': {
      const base = build(n.base, look);
      return stacked(base, n.over && build(n.over, script(look)), n.under && build(n.under, script(look)), size, n.over || n.under ? base.cls : 'ord');
    }
    case 'font': return build(n.body, { ...look, font: n.font });
    case 'color': return build(n.body, { ...look, color: cssColor(n.color) });
    case 'display': return build(n.body, at(look, n.on ? 0 : 1));
  }
}

function boxOf(formula: MathNode, color: string): Box {
  return build(formula, { size: SIZE, base: SIZE, level: 0, color });
}

/** A formula as a picture in a line of text. */
export function mathArt(formula: MathNode, scale = 1): Art {
  const look = { size: SIZE * scale, base: SIZE * scale, level: 0 as const };
  const box = build(formula, { ...look, color: '#000' });
  const pad = 3 * scale;
  return {
    w: box.w + pad * 2, h: box.a + box.d + pad * 2,
    draw: (x, y, color) => build(formula, { ...look, color }).draw(x + pad, y + pad + box.a),
  };
}

export function layoutMath(ast: MathAst): Scene {
  const box = boxOf(ast.formula, ast.color ?? '#000');
  const pad = 5;
  return {
    width: Math.max(box.w, 1) + pad * 2, height: Math.max(box.a + box.d, 1) + pad * 2, background: ast.background ?? '#fff',
    children: box.draw(pad, pad + box.a),
  };
}
