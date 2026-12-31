import type { Shape, Style } from '../../scene/types.js';
import { withoutLinks } from './links.js';
import { measureText } from '../sequence/measure.js';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NUM = /-?\d*\.?\d+(?:e-?\d+)?/gi;

/** Shift shapes in place. Paths must use absolute M/L/C commands only. */
export function translateShapes(shapes: Shape[], dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  for (const s of shapes) {
    switch (s.type) {
      case 'rect':
      case 'text':
      case 'image':
        s.x += dx;
        s.y += dy;
        break;
      case 'line':
        s.x1 += dx;
        s.y1 += dy;
        s.x2 += dx;
        s.y2 += dy;
        break;
      case 'circle':
      case 'ellipse':
        s.cx += dx;
        s.cy += dy;
        break;
      case 'polygon':
      case 'polyline':
        s.points = s.points.map(([x, y]) => [x + dx, y + dy]);
        break;
      case 'path': {
        let i = 0;
        s.d = s.d.replace(NUM, (tok) => {
          const v = Number(tok) + (i++ % 2 === 0 ? dx : dy);
          return String(Math.round(v * 100) / 100);
        });
        break;
      }
      case 'group':
        translateShapes(s.children, dx, dy);
        break;
    }
  }
}

function pointsRect(pts: Array<[number, number]>): Rect | null {
  if (pts.length === 0) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Absolute coordinate pairs of a path (control points included). */
export function pathPoints(d: string): Array<[number, number]> {
  const n = (d.match(NUM) ?? []).map(Number);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i]!, n[i + 1]!]);
  return pts;
}

/** Bounding box of a shape; text extents use the shared width heuristic. */
export function shapeBounds(s: Shape): Rect | null {
  switch (s.type) {
    case 'rect':
    case 'image':
      return { x: s.x, y: s.y, w: s.w, h: s.h };
    case 'circle':
      return { x: s.cx - s.r, y: s.cy - s.r, w: s.r * 2, h: s.r * 2 };
    case 'ellipse':
      return { x: s.cx - s.rx, y: s.cy - s.ry, w: s.rx * 2, h: s.ry * 2 };
    case 'line':
      return pointsRect([[s.x1, s.y1], [s.x2, s.y2]]);
    case 'polyline':
    case 'polygon':
      return pointsRect(s.points);
    case 'path':
      return pointsRect(pathPoints(s.d));
    case 'text': {
      const m = measureText(withoutLinks(s.text), s.font?.size ?? 12, { bold: s.font?.weight === 'bold', mono: /mono|courier/i.test(s.font?.family ?? '') });
      const x = s.anchor === 'middle' ? s.x - m.width / 2 : s.anchor === 'end' ? s.x - m.width : s.x;
      const y = s.baseline === 'middle' ? s.y - m.height / 2 : s.baseline === 'hanging' ? s.y : s.y - m.height * 0.8;
      return { x, y, w: m.width, h: m.height };
    }
    case 'group': {
      const pts: Array<[number, number]> = [];
      for (const c of s.children) {
        const b = shapeBounds(c);
        if (b) pts.push([b.x, b.y], [b.x + b.w, b.y + b.h]);
      }
      return pointsRect(pts);
    }
  }
}

/**
 * Grow a canvas so every shape is inside it, shifting the drawing when
 * something spills past the top/left edge. Never shrinks the canvas.
 */
export function fitCanvas(
  shapes: Shape[],
  width: number,
  height: number,
  pad: number,
): { width: number; height: number } {
  let minX = pad;
  let minY = pad;
  let maxX = width - pad;
  let maxY = height - pad;
  for (const s of shapes) {
    const b = shapeBounds(s);
    if (!b) continue;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  const dx = pad - minX;
  const dy = pad - minY;
  translateShapes(shapes, dx, dy);
  return { width: maxX + dx + pad, height: maxY + dy + pad };
}

/** A polygon with the corners in `corners` rounded. */
export function roundedPolygon(
  points: Array<[number, number]>, corners: Array<[number, number]>, round: number, style: Style,
): Shape {
  if (round <= 0) return { type: 'polygon', points, style };
  const toward = (from: [number, number], to: [number, number]): string => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const r = Math.min(round, len / 2) / len;
    return `${from[0] + (to[0] - from[0]) * r} ${from[1] + (to[1] - from[1]) * r}`;
  };
  const d = points.map((p, i) => {
    if (!corners.some((c) => c[0] === p[0] && c[1] === p[1])) return `${i === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`;
    const before = toward(p, points[(i + points.length - 1) % points.length]!);
    return `${i === 0 ? 'M' : 'L'} ${before} Q ${p[0]} ${p[1]} ${toward(p, points[(i + 1) % points.length]!)}`;
  });
  return { type: 'path', d: `${d.join(' ')} Z`, style };
}
