/**
 * `sprite` definitions: grey-level pixel rows, compressed pixels and inline SVG.
 */
import { archimateIcon } from '../../icons/archimate.js';
import { apply, IDENTITY, multiply, transformPath, type Matrix } from '../../scene/path.js';
import type { Sprite } from '../../scene/sprite.js';
import type { Shape, Style } from '../../scene/types.js';
import { inflateRaw } from './inflate.js';

const HEADER = /^\s*sprite\s+\$?([\w./-]+)\s*(?:\[\s*(\d+)x(\d+)\s*\/\s*(\d+)\s*(z)?\s*\])?\s*(.*)$/i;
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
/** Larger sprites are ignored: nothing sensible is that big. */
const MAX_PIXELS = 1 << 20;

function decode64(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 4) {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => Math.max(0, ALPHABET.indexOf(text[i + k] || '0'))) as [number, number, number, number];
    out.push(((a << 2) | (b >> 4)) & 255, ((b << 4) | (c >> 2)) & 255, ((c << 6) | d) & 255);
  }
  return out;
}

function compressed(text: string, w: number, h: number, levels: number): Sprite | null {
  if (w * h > MAX_PIXELS) return null;
  try {
    const bytes = inflateRaw(decode64(text), w * h);
    // One pixel per byte, or two when they fit.
    const packed = bytes.length < w * h;
    const row = Math.ceil(w / 2);
    const at = (x: number, y: number): number => (packed
      ? ((bytes[y * row + (x >> 1)] ?? 0) >> (x % 2 ? 0 : 4)) & 15 : bytes[y * w + x] ?? 0);
    return {
      w, h, pixels: Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => Math.min(1, at(x, y) / (levels - 1)))),
    };
  } catch {
    return null;
  }
}

function hexRows(rows: string[], levels: number): Sprite | null {
  const digits = rows.map((r) => r.trim()).filter((r) => /^[0-9a-f]+$/i.test(r));
  if (digits.length === 0) return null;
  const w = Math.max(...digits.map((r) => r.length));
  return {
    w, h: digits.length,
    pixels: digits.map((r) => Array.from({ length: w }, (_, x) => Math.min(1, parseInt(r[x] ?? '0', 16) / (levels - 1)))),
  };
}

function transformOf(text: string | undefined): Matrix {
  let m = IDENTITY;
  for (const [, name, args] of (text ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = (args!.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const angle = ((n[0] ?? 0) * Math.PI) / 180;
    if (name === 'translate') m = multiply(m, [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]);
    else if (name === 'scale') m = multiply(m, [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]);
    else if (name === 'matrix' && n.length === 6) m = multiply(m, n as unknown as Matrix);
    else if (name === 'rotate') {
      const [cx, cy] = [n[1] ?? 0, n[2] ?? 0];
      m = multiply(m, [1, 0, 0, 1, cx, cy]);
      m = multiply(m, [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]);
      m = multiply(m, [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return m;
}

/** Path data of a basic SVG element. */
function outline(tag: string, get: (name: string) => string | undefined): string {
  const n = (name: string): number => parseFloat(get(name) ?? '') || 0;
  const oval = (rx: number, ry: number): string => (rx > 0 && ry > 0
    ? `M${n('cx') - rx} ${n('cy')}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z` : '');
  switch (tag) {
    case 'path': return get('d') ?? '';
    case 'rect': return `M${n('x')} ${n('y')}h${n('width')}v${n('height')}h${-n('width')}z`;
    case 'circle': return oval(n('r'), n('r'));
    case 'ellipse': return oval(n('rx'), n('ry'));
    case 'line': return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    case 'polygon': return `M${get('points') ?? ''}z`;
    case 'polyline': return `M${get('points') ?? ''}`;
    default: return '';
  }
}

type Paint = Record<string, string>;
const PAINT = ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity'];

/** The shapes of a small SVG document; whatever is not a plain shape is skipped. */
function svgSprite(svg: string): Sprite | null {
  const stack: Array<{ m: Matrix; paint: Paint }> = [{ m: IDENTITY, paint: {} }];
  const shapes: Shape[] = [];
  let size: [number, number] | null = null;
  const body = svg.replace(/<!--[\s\S]*?-->/g, '').replace(/<(defs|style|metadata|clipPath|mask|title)\b[\s\S]*?<\/\1>/gi, '');
  for (const [, close, tag, rest, empty] of body.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    if (close) {
      if ((tag === 'g' || tag === 'svg') && stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [, k, a, b] of rest!.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[k!] = a ?? b ?? '';
    for (const [, k, v] of (attrs['style'] ?? '').matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) attrs[k!] = v!.trim();
    const top = stack[stack.length - 1]!;
    const paint = { ...top.paint };
    for (const k of PAINT) if (attrs[k] !== undefined) paint[k] = attrs[k]!;
    let m = multiply(top.m, transformOf(attrs['transform']));
    if (tag === 'svg' && !size) {
      const box = (attrs['viewBox'] ?? '').trim().split(/[\s,]+/).map(Number);
      const valid = box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0;
      size = [parseFloat(attrs['width'] ?? '') || (valid ? box[2]! : 0), parseFloat(attrs['height'] ?? '') || (valid ? box[3]! : 0)];
      if (!(size[0] > 0 && size[1] > 0)) return null;
      if (valid) {
        const k = Math.min(size[0] / box[2]!, size[1] / box[3]!);
        m = [k, 0, 0, k, -box[0]! * k, -box[1]! * k];
      }
    }
    if ((tag === 'g' || tag === 'svg') && !empty) {
      stack.push({ m, paint });
      continue;
    }
    const d = transformPath(outline(tag!, (k) => attrs[k]), m);
    if (!d) continue;
    const plain = (v: string | undefined, otherwise: string): string => (!v || /^(?:url|inherit)/.test(v) ? otherwise : v);
    const stroke = plain(paint['stroke'], 'none');
    const opacity = (parseFloat(paint['opacity'] ?? '1')) * parseFloat(paint['fill-opacity'] ?? '1');
    const scale = Math.hypot(...apply([m[0], m[1], m[2], m[3], 0, 0], Math.SQRT1_2, Math.SQRT1_2));
    const style: Style = {
      fill: tag === 'line' ? 'none' : plain(paint['fill'], 'currentColor'), stroke,
      ...(stroke !== 'none' ? { strokeWidth: (parseFloat(paint['stroke-width'] ?? '1') || 1) * scale } : {}),
      ...(opacity >= 0 && opacity < 1 ? { opacity } : {}),
    };
    shapes.push({ type: 'path', d, style });
  }
  return size ? { w: size[0], h: size[1], shapes } : null;
}

/** Take the `sprite` definitions out of a source. */
export function extractSprites(source: string): { source: string; sprites: Record<string, Sprite> } {
  const sprites: Record<string, Sprite> = {};
  if (!/^\s*sprite\s/im.test(source)) return { source, sprites };
  const lines = source.split(/\r\n|\r|\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = HEADER.exec(lines[i]!);
    if (!m) {
      out.push(lines[i]!);
      continue;
    }
    const [, name, w, h, levelText, z] = m;
    let rest = m[6]!.trim();
    const levels = Math.max(2, Number(levelText ?? 16));
    /** Everything up to the line that ends the definition. */
    const upTo = (end: RegExp): string[] => {
      const body = [rest];
      while (!end.test(body[body.length - 1]!) && i + 1 < lines.length && !/^\s*@end/i.test(lines[i + 1]!)) body.push(lines[++i]!);
      return body;
    };
    let sprite: Sprite | null = null;
    const jar = /^jar:archimate\/([\w-]+)$/i.exec(rest);
    if (jar) sprite = archimateIcon(jar[1]!) ?? null;
    else if (/^<svg\b/i.test(rest)) sprite = svgSprite(upTo(/<\/svg>\s*$/i).join('\n'));
    else if (rest.startsWith('{')) {
      const body = upTo(/\}\s*$/).join('\n').replace(/^\{|\}\s*$/g, '');
      sprite = z ? compressed(body.replace(/\s/g, ''), Number(w), Number(h), levels) : hexRows(body.split('\n'), levels);
    } else if (z) sprite = compressed(rest, Number(w), Number(h), levels);
    else if (levelText && /^[0-9a-f]+$/i.test(rest)) {
      rest = rest.replace(new RegExp(`.{${Number(w) || 1}}`, 'g'), '$&\n');
      sprite = hexRows(rest.split('\n'), levels);
    }
    if (sprite) sprites[name!.toLowerCase()] = sprite;
  }
  return { source: out.join('\n'), sprites };
}
