/**
 * `!option handwritten true`: every line of a finished drawing is drawn again
 * with an unsteady hand. The same diagram always comes out the same.
 */
import { IDENTITY, transformPath } from '../../scene/path.js';
import type { Scene, Shape, Style } from '../../scene/types.js';

type Point = [number, number];
interface Stroke { points: Point[]; closed: boolean }

/** Distance between two bends of the hand. */
const STEP = 10;
const MIN_STEPS = 5;

export function sketch(scene: Scene): Scene {
  let seed = 424242;
  /** Evenly spread between -1 and 1. */
  const shake = (): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 0x3fffffff - 1;
  };

  /** A straight line; its ends stay where they are. */
  const straight = (a: Point, b: Point): Point[] => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy);
    if (length < 4) return [b];
    const n = Math.max(MIN_STEPS, Math.round(length / STEP));
    const reach = Math.min(1.5, 0.15 + length / 90);
    const out: Point[] = [];
    for (let i = 1; i < n; i++) {
      const off = shake() * reach;
      out.push([a[0] + (dx * i) / n - (dy / length) * off, a[1] + (dy * i) / n + (dx / length) * off]);
    }
    return [...out, b];
  };
  const wobble = ({ points, closed }: Stroke): string => {
    const ring = closed ? [...points, points[0]!] : points;
    const drawn = ring.slice(1).flatMap((p, i) => straight(ring[i]!, p));
    return `M ${xy(ring[0]!)} ${(closed ? drawn.slice(0, -1) : drawn).map((p) => `L ${xy(p)}`).join(' ')}${closed ? ' Z' : ''}`;
  };
  const oval = (cx: number, cy: number, rx: number, ry: number): string => {
    const n = Math.max(14, Math.min(60, Math.round((rx + ry) * Math.PI / STEP)));
    const slack = Math.min(0.06, 2.2 / Math.max(rx, ry));
    return `${Array.from({ length: n }, (_, i) => {
      const [angle, k] = [(2 * Math.PI * i) / n, 1 + shake() * slack];
      return `${i === 0 ? 'M' : 'L'} ${xy([cx + rx * k * Math.cos(angle), cy + ry * k * Math.sin(angle)])}`;
    }).join(' ')} Z`;
  };

  const redraw = (s: Shape): Shape => {
    if (s.type === 'text' || s.type === 'image') return s;
    if (s.type === 'group') return { ...s, children: s.children.map(redraw) };
    // Letters, icons and tinted areas have no outline.
    if (s.type !== 'line' && s.type !== 'polyline' && (!s.style?.stroke || s.style.stroke === 'none')) return s;
    const lines = s.type === 'line' || s.type === 'polyline' || s.type === 'path';
    const style: Style = { ...s.style, ...(lines ? { fill: s.style?.fill ?? 'none', stroke: s.style?.stroke ?? '#000' } : {}) };
    if (s.type === 'line') style.fill = 'none';
    const path = (d: string): Shape => ({ type: 'path', d, style, ...(s.link ? { link: s.link } : {}) });
    switch (s.type) {
      case 'circle': return path(oval(s.cx, s.cy, s.r, s.r));
      case 'ellipse': return path(oval(s.cx, s.cy, s.rx, s.ry));
      case 'line': return path(wobble({ points: [[s.x1, s.y1], [s.x2, s.y2]], closed: false }));
      case 'polyline': return s.points.length > 1 ? path(wobble({ points: s.points, closed: false })) : s;
      case 'polygon': return s.points.length > 1 ? path(wobble({ points: s.points, closed: true })) : s;
      case 'rect': return path(wobble({ points: corners(s), closed: true }));
      case 'path': return path(strokes(s.d).filter((k) => k.points.length > 1).map(wobble).join(' ') || s.d);
    }
  };
  return { ...scene, children: scene.children.map(redraw) };
}

const round = (n: number): number => Math.round(n * 1000) / 1000;
const xy = ([x, y]: Point): string => `${round(x)} ${round(y)}`;

/** A quarter of an ellipse around `(cx, cy)`, from `start` on. */
const quarter = (cx: number, cy: number, rx: number, ry: number, start: number): Point[] =>
  [0, 1, 2, 3].map((i): Point => {
    const a = start + (i * Math.PI) / 6;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });

function corners(s: { x: number; y: number; w: number; h: number; rx?: number; ry?: number }): Point[] {
  const { x, y, w, h } = s;
  const [rx, ry] = [Math.min(s.rx ?? 0, w / 2), Math.min(s.ry ?? s.rx ?? 0, h / 2)];
  if (rx <= 0 || ry <= 0) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  return [
    ...quarter(x + w - rx, y + ry, rx, ry, -Math.PI / 2), ...quarter(x + w - rx, y + h - ry, rx, ry, 0),
    ...quarter(x + rx, y + h - ry, rx, ry, Math.PI / 2), ...quarter(x + rx, y + ry, rx, ry, Math.PI),
  ];
}

/** The lines of a path, its curves as short straight pieces. */
function strokes(d: string): Stroke[] {
  const out: Stroke[] = [];
  let at: Stroke | undefined;
  for (const m of transformPath(d, IDENTITY).matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const n = (m[2]!.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number);
    if (m[1] === 'M') out.push(at = { points: [[n[0]!, n[1]!]], closed: false });
    else if (!at) continue;
    else if (m[1] === 'L') at.points.push([n[0]!, n[1]!]);
    else if (m[1] === 'Z') at.closed = true;
    else {
      const p = at.points[at.points.length - 1]!;
      const [x1, y1, x2, y2, x, y] = n as [number, number, number, number, number, number];
      const length = Math.hypot(x1 - p[0], y1 - p[1]) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x - x2, y - y2);
      const steps = Math.max(3, Math.min(40, Math.ceil(length / 12)));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        const mix = (a: number, b: number, c: number, e: number): number =>
          u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * e;
        at.points.push([mix(p[0], x1, x2, x), mix(p[1], y1, y2, y)]);
      }
    }
  }
  return out;
}
