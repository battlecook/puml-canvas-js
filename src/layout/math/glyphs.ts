/** Signs that grow with what they belong to, drawn as lines. */
import type { Shape, Style } from '../../scene/types.js';

const r = (v: number): number => Math.round(v * 100) / 100;
type P = [number, number];

/** Points in a box from (0,0) to (1,1), as a path. */
const path = (d: string, x: number, y: number, w: number, h: number): string =>
  d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, a: string, b: string) => `${r(x + Number(a) * w)},${r(y + Number(b) * h)}`);
const stroke = (color: string, width: number): Style => ({ stroke: color, strokeWidth: r(width), fill: 'none' });

/** Width of a stretched bracket of height `h`, in units of the font size. */
export function fenceWidth(c: string, h: number, size: number): number {
  const tall = Math.min(1, h / size / 4);
  if (c === '') return 0;
  if ('|∣'.includes(c)) return size * 0.28;
  if (c === '‖') return size * 0.42;
  return size * ({ '{': 0.5, '}': 0.5, '/': 0.5, '\\': 0.5 }[c] ?? 0.36) + size * tall * 0.25;
}

export function drawFence(c: string, x: number, top: number, h: number, size: number, color: string): Shape[] {
  const w = fenceWidth(c, h, size);
  const [l, rt, m] = [x + w * 0.22, x + w * 0.78, x + w / 2];
  const thin = stroke(color, size * 0.05);
  const line = (...p: P[]): Shape => ({ type: 'polyline', points: p.map(([a, b]): P => [r(a), r(b)]), style: thin });
  const bottom = top + h;
  switch (c) {
    case '(': case ')': {
      // Two arcs of different depth, thicker in the middle.
      const [from, to] = c === '(' ? [rt, l] : [l, rt];
      const [far, near] = [to + (to - from) * 0.3, to + (to - from) * 0.12];
      const at = (px: number, py: number): string => `${r(px)},${r(py)}`;
      return [{
        type: 'path', style: { fill: color, stroke: color, strokeWidth: r(size * 0.02) },
        d: `M${at(from, top)} C${at(far, top + h * 0.28)} ${at(far, top + h * 0.72)} ${at(from, bottom)} C${at(near, top + h * 0.7)} ${at(near, top + h * 0.3)} ${at(from, top)} Z`,
      }];
    }
    case '[': return [line([rt, top], [l, top], [l, bottom], [rt, bottom])];
    case ']': return [line([l, top], [rt, top], [rt, bottom], [l, bottom])];
    case '⌊': return [line([l, top], [l, bottom], [rt, bottom])];
    case '⌋': return [line([rt, top], [rt, bottom], [l, bottom])];
    case '⌈': return [line([rt, top], [l, top], [l, bottom])];
    case '⌉': return [line([l, top], [rt, top], [rt, bottom])];
    case '⟨': return [line([rt, top], [l, top + h / 2], [rt, bottom])];
    case '⟩': return [line([l, top], [rt, top + h / 2], [l, bottom])];
    case '/': return [line([rt, top], [l, bottom])];
    case '\\': return [line([l, top], [rt, bottom])];
    case '{': case '}': {
      const [a, b] = c === '{' ? [rt, l] : [l, rt];
      const k = Math.min(size * 0.45, h / 4);
      const mid = top + h / 2;
      const at = (px: number, py: number): string => `${r(px)},${r(py)}`;
      return [{
        type: 'path', style: stroke(color, size * 0.06),
        d: `M${at(a, top)} Q${at(m, top)} ${at(m, top + k)} L${at(m, mid - k)} Q${at(m, mid)} ${at(b, mid)} Q${at(m, mid)} ${at(m, mid + k)} L${at(m, bottom - k)} Q${at(m, bottom)} ${at(a, bottom)}`,
      }];
    }
    case '‖': case '∥': return [line([x + w * 0.32, top], [x + w * 0.32, bottom]), line([x + w * 0.68, top], [x + w * 0.68, bottom])];
    case '|': case '∣': return [line([m, top], [m, bottom])];
    default: return [];
  }
}

/** Width and height in em of the large operators, next to others and on a line of their own. */
export function bigSize(c: string, display: boolean): [number, number] {
  if (/[∫∮]/.test(c)) return display ? [0.8, 2.2] : [0.55, 1.15];
  if (c === '∬') return display ? [1.25, 2.2] : [0.85, 1.15];
  if (c === '∭') return display ? [1.7, 2.2] : [1.15, 1.15];
  return display ? [1.3, 1.4] : [0.95, 1];
}

const LINES: Record<string, string> = {
  '⋃': 'M0.1,0.02 L0.1,0.6 C0.1,1.1 0.9,1.1 0.9,0.6 L0.9,0.02', '⋂': 'M0.1,0.98 L0.1,0.4 C0.1,-0.1 0.9,-0.1 0.9,0.4 L0.9,0.98',
  '⋁': 'M0.08,0.02 L0.5,0.98 L0.92,0.02', '⋀': 'M0.08,0.98 L0.5,0.02 L0.92,0.98', '⨆': 'M0.1,0.02 L0.1,0.98 L0.9,0.98 L0.9,0.02',
  '⨄': 'M0.1,0.02 L0.1,0.6 C0.1,1.1 0.9,1.1 0.9,0.6 L0.9,0.02 M0.5,0.2 L0.5,0.7 M0.28,0.45 L0.72,0.45',
};
const FILLED: Record<string, string> = {
  '∑': 'M0.04,0 L0.9,0 L0.94,0.24 L0.9,0.24 C0.86,0.09 0.8,0.06 0.66,0.06 L0.24,0.06 L0.56,0.47 L0.2,0.92 L0.68,0.92 C0.84,0.92 0.88,0.88 0.93,0.74 L0.97,0.74 L0.91,1 L0.04,1 L0.04,0.97 L0.44,0.51 L0.04,0.03 Z',
  '∏': 'M0.03,0 L0.97,0 L0.97,0.04 L0.88,0.06 L0.88,0.94 L0.97,0.96 L0.97,1 L0.65,1 L0.65,0.96 L0.75,0.94 L0.75,0.06 L0.25,0.06 L0.25,0.94 L0.35,0.96 L0.35,1 L0.03,1 L0.03,0.96 L0.12,0.94 L0.12,0.06 L0.03,0.04 Z',
};
FILLED['∐'] = FILLED['∏']!.replace(/,([\d.]+)/g, (_, y: string) => `,${r(1 - Number(y))}`);
const INTEGRAL = 'M0.05,0.93 C0.1,1.02 0.32,1.03 0.4,0.8 C0.46,0.62 0.54,0.38 0.6,0.2 C0.68,-0.03 0.9,-0.02 0.95,0.07';

export function drawBig(c: string, x: number, top: number, w: number, h: number, size: number, color: string): Shape[] {
  if (FILLED[c]) return [{ type: 'path', d: path(FILLED[c]!, x, top, w, h), style: { fill: color, stroke: 'none' } }];
  if (LINES[c]) return [{ type: 'path', d: path(LINES[c]!, x, top, w, h), style: stroke(color, size * 0.08) }];
  const many = c === '∬' ? 2 : c === '∭' ? 3 : 1;
  const [cx, cy] = [x + w / 2, top + h / 2];
  if (/[∫∬∭∮]/.test(c)) {
    const step = many === 1 ? 0 : (w - w / (1 + (many - 1) * 0.56)) / (many - 1);
    const one = w - step * (many - 1);
    const dot = size * 0.055;
    return [
      ...Array.from({ length: many }, (_, i): Shape[] => {
        const at = x + i * step;
        return [
          { type: 'path', d: path(INTEGRAL, at, top, one, h), style: stroke(color, size * 0.07) },
          { type: 'circle', cx: r(at + one * 0.07), cy: r(top + h * 0.925), r: r(dot), style: { fill: color, stroke: 'none' } },
          { type: 'circle', cx: r(at + one * 0.93), cy: r(top + h * 0.075), r: r(dot), style: { fill: color, stroke: 'none' } },
        ];
      }).flat(),
      ...(c === '∮' ? [{ type: 'circle', cx: r(cx), cy: r(cy), r: r(w * 0.36), style: stroke(color, size * 0.05) } satisfies Shape] : []),
    ];
  }
  // A circle with a sign in it.
  const rad = Math.min(w, h) * 0.46;
  const style = stroke(color, size * 0.06);
  const k = c === '⨂' ? rad * Math.SQRT1_2 : rad;
  const cross: Array<[P, P]> = c === '⨂' ? [[[-k, -k], [k, k]], [[-k, k], [k, -k]]] : c === '⨁' ? [[[-k, 0], [k, 0]], [[0, -k], [0, k]]] : [];
  return [
    { type: 'circle', cx: r(cx), cy: r(cy), r: r(rad), style },
    ...cross.map(([a, b]): Shape => ({ type: 'line', x1: r(cx + a[0]), y1: r(cy + a[1]), x2: r(cx + b[0]), y2: r(cy + b[1]), style })),
    ...(c === '⨀' ? [{ type: 'circle', cx: r(cx), cy: r(cy), r: r(size * 0.08), style: { fill: color, stroke: 'none' } } satisfies Shape] : []),
  ];
}
