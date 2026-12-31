/** Character drawings, as the original Ditaa renders them. */
import type { DitaaAst } from '../../ast/ditaa.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { measureText } from '../sequence/measure.js';
import { readGrid, type Grid } from './grid.js';
import { trace, type Corner, type Outline } from './trace.js';

const [W, H] = [10, 14];
/** Cells around the drawing. */
const MARGIN = 2;
/** Between shapes with a side in common. */
const APART = 2;
const FONT = 14;
const INK = '#000';
const LINE: Style = { stroke: INK, strokeWidth: 1, fill: 'none' };
const DASH = { strokeDasharray: '5,5' };

type Point = { x: number; y: number; round: boolean };
interface Box { x: number; y: number; w: number; h: number }

const cx = (x: number): number => (x + MARGIN + 0.5) * W;
const cy = (y: number): number => (y + MARGIN + 0.5) * H;
const at = (x: number, y: number): string => `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`;
const isDark = (color: string): boolean => {
  const digits = color.slice(1);
  const step = digits.length / 3;
  return [0, 1, 2].every((i) => parseInt(digits.slice(i * step, (i + 1) * step).repeat(3 - step), 16) < 200);
};

/** A line through points, round ones cutting off half a cell. */
function pathOf(points: Point[], closed: boolean): string {
  const n = points.length;
  const part = (p: Point, to: Point): string => {
    const [dx, dy] = [to.x - p.x, to.y - p.y];
    return at(p.x + Math.sign(dx) * Math.min(W / 2, Math.abs(dx) / 2), p.y + Math.sign(dy) * Math.min(H / 2, Math.abs(dy) / 2));
  };
  const out: string[] = [];
  points.forEach((p, i) => {
    const [before, after] = [points[(i + n - 1) % n]!, points[(i + 1) % n]!];
    const inner = closed || (i > 0 && i < n - 1);
    const lead = i === 0 ? 'M' : 'L';
    out.push(p.round && inner ? `${lead}${part(p, before)} Q${at(p.x, p.y)} ${part(p, after)}` : `${lead}${at(p.x, p.y)}`);
  });
  return out.join(' ') + (closed ? ' Z' : '');
}

/** Corner points, sides with a shape behind them moved inwards. */
function placed(o: Outline, ast: DitaaAst, rounds: (c: Corner) => boolean): Point[] {
  const n = o.corners.length;
  return o.corners.map((c, i) => {
    const p = { x: cx(c.x), y: cy(c.y), round: rounds(c) };
    if (!ast.separation) return p;
    for (const side of [(i + n - 1) % n, i]) {
      if (!o.shared[side]) continue;
      const [a, b] = [o.corners[side]!, o.corners[(side + 1) % n]!];
      // Inside is on the right of a side.
      p.x -= Math.sign(b.y - a.y) * APART;
      p.y += Math.sign(b.x - a.x) * APART;
    }
    return p;
  });
}

/** Paths of the shape a tag asks for: the outline, and lines on top of it. */
function tagged(tag: string, { x, y, w, h }: Box): string[] | undefined {
  const [r, b, mx, my] = [x + w, y + h, x + w / 2, y + h / 2];
  const four = (...p: Array<[number, number]>): string[] => [`M${p.map(([px, py]) => at(px, py)).join(' L')} Z`];
  const lean = W / 2;
  switch (tag) {
    case 'c': return four([mx, y], [r, my], [mx, b], [x, my]);
    case 'io': return four([x + lean, y], [r + lean, y], [r - lean, b], [x - lean, b]);
    case 'mo': return four([x - lean, y], [r + lean, y], [r - lean, b], [x + lean, b]);
    case 'tr': return four([x + lean, y], [r - lean, y], [r + lean, b], [x - lean, b]);
    case 'd': return [`M${at(x, y)} L${at(r, y)} L${at(r, b)} Q${at(x + w * 0.75, b - 5.5)} ${at(mx, b)} Q${at(x + w * 0.25, b + 5.5)} ${at(x, b)} Z`];
    case 'o': {
      const [kx, ky] = [w * 0.2761, h * 0.2761];
      return [`M${at(mx, y)} C${at(mx + kx, y)} ${at(r, my - ky)} ${at(r, my)} C${at(r, my + ky)} ${at(mx + kx, b)} ${at(mx, b)} `
        + `C${at(mx - kx, b)} ${at(x, my + ky)} ${at(x, my)} C${at(x, my - ky)} ${at(mx - kx, y)} ${at(mx, y)} Z`];
    }
    case 's': {
      const arc = (from: number, to: number, base: number, by: number): string =>
        `C${at(from + (to - from) * 0.2, base + by)} ${at(from + (to - from) * 0.8, base + by)} ${at(to, base)}`;
      return [`M${at(x, y)} ${arc(x, r, y, -7)} L${at(r, b)} ${arc(r, x, b, 10)} Z`, `M${at(x, y)} ${arc(x, r, y, 7)}`];
    }
    default: return undefined;
  }
}

/** Is the middle of a cell inside of an outline? */
function contains(o: Outline, x: number, y: number): boolean {
  let inside = false;
  o.corners.forEach((a, i) => {
    const b = o.corners[(i + 1) % o.corners.length]!;
    if (a.x === b.x && x < a.x && (a.y > y) !== (b.y > y)) inside = !inside;
  });
  return inside;
}

export function layoutDitaa(ast: DitaaAst): Scene {
  const grid = readGrid(ast.lines);
  const { outlines, lines } = trace(grid);
  const rounds = (c: Corner): boolean => ast.round || /[/\\]/.test(c.char);
  // What is inside of another shape comes later, on top of it.
  outlines.sort((a, b) => b.area - a.area);
  const innermost = (x: number, y: number): Outline | undefined => [...outlines].reverse().find((o) => contains(o, x, y));
  const fills = new Map(grid.colors.map((c) => [innermost(c.x, c.y), c.value]));
  const tags = new Map(grid.tags.map((t) => [innermost(t.x, t.y), t.value]));

  const shapes: Shape[] = [];
  for (const o of outlines) {
    const points = placed(o, ast, rounds);
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    const [d, ...more] = tagged(tags.get(o) ?? '', box) ?? [pathOf(points, true)];
    if (ast.shadows) {
      for (let by = 5; by > 0; by--) shapes.push({ type: 'path', d: shifted(d!, by), style: { fill: '#000', stroke: 'none', opacity: 0.08 } });
    }
    const dash = o.dashed ? DASH : {};
    shapes.push({ type: 'path', d: d!, style: { ...LINE, ...dash, fill: fills.get(o) ?? '#fff' } });
    for (const line of more) shapes.push({ type: 'path', d: line, style: { ...LINE, ...dash } });
  }
  for (const l of lines) {
    shapes.push({
      type: 'path', d: pathOf(l.points.map((c) => ({ x: cx(c.x), y: cy(c.y), round: rounds(c) })), false),
      style: { ...LINE, ...(l.dashed ? DASH : {}) },
    });
  }
  shapes.push(...ends(grid), ...texts(grid, (x, y) => {
    const o = innermost(x, y);
    return { shape: o, color: isDark((o && fills.get(o)) ?? '#fff') ? '#fff' : INK };
  }));
  return {
    width: (grid.w + MARGIN * 2) * W, height: (grid.h + MARGIN * 2) * H, background: ast.transparent ? 'none' : '#fff', children: shapes,
  };
}

const shifted = (d: string, by: number): string =>
  d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x: string, y: string) => at(Number(x) + by, Number(y) + by));

/** Arrow heads fill their cell; `*` is a small circle. */
function ends(grid: Grid): Shape[] {
  const shapes: Shape[] = [];
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      const c = grid.line(x, y);
      const [l, t] = [(x + MARGIN) * W, (y + MARGIN) * H];
      const [r, b, mx, my] = [l + W, t + H, l + W / 2, t + H / 2];
      const head: Array<[number, number]> | undefined = {
        '>': [[r, my], [l, t], [l, b]], '<': [[l, my], [r, t], [r, b]], '^': [[mx, t], [l, b], [r, b]],
        v: [[mx, b], [l, t], [r, t]], V: [[mx, b], [l, t], [r, t]],
      }[c] as Array<[number, number]> | undefined;
      if (head) shapes.push({ type: 'polygon', points: head, style: { fill: INK, stroke: 'none' } });
      if (c === '*') shapes.push({ type: 'circle', cx: mx, cy: my, r: 3.5, style: { ...LINE, fill: '#fff' } });
    }
  }
  return shapes;
}

interface Words { x: number; y: number; end: number; text: string; bullet: boolean; shape: Outline | undefined; color: string }

/** Words with single blanks between them are one text. */
function texts(grid: Grid, inside: (x: number, y: number) => { shape: Outline | undefined; color: string }): Shape[] {
  const words: Words[] = [];
  for (let y = 0; y < grid.h; y++) {
    let x = 0;
    while (x < grid.w) {
      if (grid.text(x, y) === ' ') {
        x++;
        continue;
      }
      let end = x;
      let text = '';
      // The second cell of a wide character has no text of its own.
      while (end < grid.w && (grid.text(end, y) !== ' ' || (grid.line(end, y) === ' ' && grid.text(end + 1, y) !== ' '))) text += grid.text(end++, y);
      const bullet = /^[o*] +\S/.test(text) || (/^[o*]$/.test(text) && end - x === 1 && grid.text(end + 2, y) !== ' ' && grid.line(end, y) === ' ');
      if (bullet) {
        words.push({ x, y, end: x + 1, text: '•', bullet: true, ...inside(x, y) });
        text = text.slice(1).trimStart();
        x = end - [...text].length;
      }
      if (text) words.push({ x, y, end, text, bullet, ...inside(x, y) });
      x = end;
    }
  }
  return words.map((w): Shape => {
    // Lines below each other that start or end together stay aligned.
    const near = words.filter((o) => Math.abs(o.y - w.y) === 1 && o.shape === w.shape && !w.bullet);
    const [starts, stops] = [near.some((o) => o.x === w.x), near.some((o) => o.end === w.end)];
    const room = (w.end - w.x) * W;
    const wide = measureText(w.text, FONT).width * 1.05;
    const [left, right] = [(w.x + MARGIN) * W, (w.end + MARGIN) * W];
    const side = w.text === '•' ? 'middle' : w.bullet || (starts && !stops) ? 'start' : stops && !starts ? 'end' : 'middle';
    return {
      type: 'text', x: side === 'start' ? left : side === 'end' ? right : (left + right) / 2, y: cy(w.y), text: w.text.replace(/ {2,}/g, (s) => '\u00a0'.repeat(s.length)),
      anchor: side, baseline: 'middle',
      font: { family: 'sans-serif', size: w.text === '•' ? FONT : Math.round(Math.min(FONT, (FONT * (room + W / 2)) / wide) * 10) / 10, weight: 'bold', color: w.color },
    };
  });
}
