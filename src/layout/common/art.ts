/** Pictures inside a line of text: `<&icon>` and `<$sprite>`. */
import { OPEN_ICONIC } from '../../icons/open-iconic.js';
import { archimateIcon } from '../../icons/archimate.js';
import { mathArt } from '../math/index.js';
import { translateShapes } from './shapes.js';
import { transformPath } from '../../scene/path.js';
import type { Sprite, Sprites } from '../../scene/sprite.js';
import type { Shape } from '../../scene/types.js';

export interface Art {
  w: number;
  h: number;
  draw(x: number, y: number, color: string): Shape[];
}

/** An icon of the Open Iconic set, or `null` when there is none of that name. */
export function iconArt(name: string, fontSize: number, scale = 1): Art | null {
  const entry = Object.prototype.hasOwnProperty.call(OPEN_ICONIC, name) ? OPEN_ICONIC[name]! : '';
  if (!entry) return null;
  const [d, move = ''] = entry.split('|') as [string, string?];
  const [dx = 0, dy = 0] = move.split(' ').map(Number);
  const k = (fontSize / 12) * scale;
  return {
    // A pixel of air on both sides.
    w: 8 * k + 2, h: 8 * k,
    draw: (x, y, color) => [{
      type: 'path', d: transformPath(d, [k, 0, 0, k, x + 1 + dx * k, y + dy * k]), style: { fill: color, stroke: 'none' },
    }],
  };
}

/** Horizontal runs of equal grey, as one path per level. */
function pixelShapes(rows: number[][], x0: number, y0: number, k: number, color: string): Shape[] {
  const levels = new Map<number, string>();
  const at = (n: number): number => Math.round(n * 100) / 100;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const level = row[x]!;
      let end = x + 1;
      while (end < row.length && row[end] === level) end++;
      if (level > 0) {
        const [l, r, t, b] = [at(x0 + x * k), at(x0 + end * k), at(y0 + y * k), at(y0 + (y + 1) * k)];
        levels.set(level, `${levels.get(level) ?? ''}M${l} ${t}L${r} ${t}L${r} ${b}L${l} ${b}Z`);
      }
      x = end;
    }
  });
  return [...levels].map(([level, d]): Shape => ({
    type: 'path', d, style: { fill: color, stroke: 'none', ...(level < 1 ? { opacity: Math.round(level * 100) / 100 } : {}) },
  }));
}

let current: Sprites = {};

/** Make the sprites of a diagram available to every label drawn by `run`. */
export function withSprites<T>(sprites: Sprites | undefined, run: () => T): T {
  const before = current;
  current = sprites ?? {};
  try {
    return run();
  } finally {
    current = before;
  }
}

const lookup = (name: string): Sprite | undefined => {
  const key = name.toLowerCase();
  return Object.prototype.hasOwnProperty.call(current, key) ? current[key]
    : key.startsWith('archimate/') ? archimateIcon(key.slice(10)) : undefined;
};

/** With `fontSize` it grows with the text; at 13 px it has its own size. */
export function spriteArt(name: string, scale = 1, fontSize = 13): Art | null {
  const sprite = lookup(name);
  if (!sprite) return null;
  if (sprite.math) return mathArt(sprite.math, scale);
  // Diagrams inside of labels stay as they are.
  if (sprite.pixels || sprite.shapes?.every((s) => s.type === 'path')) scale *= fontSize / 13;
  return {
    w: sprite.w * scale, h: sprite.h * scale,
    draw(x, y, color) {
      if (scale === 1 && sprite.shapes?.some((s) => s.type !== 'path')) {
        const shapes = structuredClone(sprite.shapes);
        translateShapes(shapes, x, y);
        return shapes;
      }
      if (sprite.pixels) return pixelShapes(sprite.pixels, x, y, scale, color);
      const paint = (c: string | undefined): string => (!c || c === 'currentColor' ? color : c);
      return (sprite.shapes ?? []).map((s): Shape => (s.type !== 'path' ? s : {
        ...s, d: transformPath(s.d, [scale, 0, 0, scale, x, y]),
        style: {
          ...s.style, fill: paint(s.style?.fill), stroke: paint(s.style?.stroke),
          ...(s.style?.strokeWidth ? { strokeWidth: s.style.strokeWidth * scale } : {}),
        },
      }));
    },
  };
}

/** `*2`, `{scale=2,color=red}` or `,color=red` behind the name of an icon or sprite. */
export function artOptions(text: string): { scale: number; color?: string } {
  const scale = Number(/^\*\s*([\d.]+)/.exec(text)?.[1] ?? /scale\s*=\s*([\d.]+)/i.exec(text)?.[1] ?? 1);
  const color = /color\s*[=:]\s*(#?\w+)/i.exec(text)?.[1];
  return { scale: scale > 0 ? Math.min(scale, 50) : 1, ...(color ? { color } : {}) };
}
