/** Colours, fonts and lines as Graphviz names them. */
import type { DotAttrs } from '../../ast/dot.js';
import type { FontStyle, Shape, Style, TextAnchor } from '../../scene/types.js';
import { formatGradient } from '../../scene/paint.js';
import { measureText } from '../sequence/measure.js';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Font extends Required<Pick<FontStyle, 'size' | 'color' | 'family'>> {
  bold: boolean;
  italic: boolean;
}

export const str = (attrs: DotAttrs, name: string): string | undefined => {
  const v = attrs[name];
  return typeof v === 'string' && v !== '' ? v : undefined;
};
export const num = (attrs: DotAttrs, name: string, fallback: number): number => {
  const v = parseFloat(str(attrs, name) ?? '');
  return Number.isFinite(v) ? v : fallback;
};
export const flag = (attrs: DotAttrs, name: string, fallback = false): boolean => {
  const v = str(attrs, name);
  return v === undefined ? fallback : !/^(?:false|no|0)$/i.test(v);
};
/** Entries of `style="rounded,filled"`. */
export const styles = (attrs: DotAttrs): Set<string> =>
  new Set((str(attrs, 'style') ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));

/** The first of the four shades (`red1` … `red4`) of the X11 colours. */
const SHADES = new Map((
  'snow fffafa seashell fff5ee antiquewhite ffefdb bisque ffe4c4 peachpuff ffdab9 navajowhite ffdead lemonchiffon fffacd '
  + 'cornsilk fff8dc ivory fffff0 honeydew f0fff0 lavenderblush fff0f5 mistyrose ffe4e1 azure f0ffff slateblue 836fff '
  + 'royalblue 4876ff blue 0000ff dodgerblue 1e90ff steelblue 63b8ff deepskyblue 00bfff skyblue 87ceff lightskyblue b0e2ff '
  + 'slategray c6e2ff lightsteelblue cae1ff lightblue bfefff lightcyan e0ffff paleturquoise bbffff cadetblue 98f5ff '
  + 'turquoise 00f5ff cyan 00ffff darkslategray 97ffff aquamarine 7fffd4 darkseagreen c1ffc1 seagreen 54ff9f palegreen 9aff9a '
  + 'springgreen 00ff7f green 00ff00 chartreuse 7fff00 olivedrab c0ff3e darkolivegreen caff70 khaki fff68f '
  + 'lightgoldenrod ffec8b lightyellow ffffe0 yellow ffff00 gold ffd700 goldenrod ffc125 darkgoldenrod ffb90f rosybrown ffc1c1 '
  + 'indianred ff6a6a sienna ff8247 burlywood ffd39b wheat ffe7ba tan ffa54f chocolate ff7f24 firebrick ff3030 brown ff4040 '
  + 'salmon ff8c69 lightsalmon ffa07a orange ffa500 darkorange ff7f00 coral ff7256 tomato ff6347 orangered ff4500 red ff0000 '
  + 'deeppink ff1493 hotpink ff6eb4 pink ffb5c5 lightpink ffaeb9 palevioletred ff82ab maroon ff34b3 violetred ff3e96 '
  + 'magenta ff00ff orchid ff83fa plum ffbbff mediumorchid e066ff darkorchid bf3eff purple 9b30ff mediumpurple ab82ff thistle ffe1ff'
).match(/\w+ \w+/g)!.map((pair) => pair.split(' ') as [string, string]));
const SHADE = [1, 0.932, 0.804, 0.545];
/** Names that mean something else in CSS. */
const OTHER: Record<string, string> = {
  gray: '#c0c0c0', grey: '#c0c0c0', purple: '#a020f0', maroon: '#b03060', transparent: 'none', none: 'none',
  lightgoldenrod: '#eedd82', lightslateblue: '#8470ff', violetred: '#d02090', navyblue: '#000080',
};
const hex = (rgb: number[]): string => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

export function colorOf(raw: string): string {
  const name = raw.trim().toLowerCase().replace(/;[\d.]+$/, '').replace(/^\/(?:x11|svg)?\//, '');
  if (/^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/.test(name)) return name;
  if (OTHER[name]) return OTHER[name]!;
  const gray = /^gr[ae]y(\d{1,3})$/.exec(name);
  if (gray) return hex(Array(3).fill(Number(gray[1]) * 2.55));
  const shade = /^([a-z]+)([1-4])$/.exec(name.replace('grey', 'gray'));
  const base = shade && SHADES.get(shade[1]!);
  if (base) return hex([0, 2, 4].map((i) => parseInt(base.slice(i, i + 2), 16) * SHADE[Number(shade[2]) - 1]!));
  // Hue, saturation and value between 0 and 1.
  const hsv = /^([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)$/.exec(name);
  if (hsv) {
    const [h, s, v] = hsv.slice(1).map(Number) as [number, number, number];
    return hex([5, 3, 1].map((n) => {
      const k = (n + h * 6) % 6;
      return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
    }));
  }
  return /^[a-z]+$/.test(name) ? name : '#000';
}

/** A fill, `red:blue` being a gradient. */
export function fillOf(raw: string): string {
  const [from, to] = raw.split(':');
  return to ? formatGradient({ dir: '|', from: colorOf(from!), to: colorOf(to) }) : colorOf(from!);
}

/** Line of a node, edge or cluster. */
export function penOf(attrs: DotAttrs, color = colorOf((str(attrs, 'color') ?? 'black').split(':')[0]!)): Style {
  const s = styles(attrs);
  const old = /setlinewidth\(([\d.]+)\)/.exec(str(attrs, 'style') ?? '');
  const width = num(attrs, 'penwidth', old ? Number(old[1]) : s.has('bold') ? 2 : 1);
  if (width === 0) return { stroke: 'none' };
  return {
    stroke: color, strokeWidth: width,
    ...(s.has('dashed') ? { strokeDasharray: '5,2' } : s.has('dotted') ? { strokeDasharray: '1,5' } : {}),
  };
}

export function fontOf(attrs: DotAttrs, name = str(attrs, 'fontname') ?? 'Times'): Font {
  const plain = name.split(',')[0]!.replace(/[- ]*(?:roman|regular|bold|italic|oblique)\b/gi, '').replace(/[^\p{L}\p{N} _-]/gu, '').trim();
  const generic = /cour|mono|consol|menlo/i.test(name) ? 'monospace' : /times|serif$|georgia|garamond|palatino/i.test(name) && !/sans/i.test(name) ? 'serif' : 'sans-serif';
  return {
    size: Math.max(1, num(attrs, 'fontsize', 14)), color: colorOf(str(attrs, 'fontcolor') ?? 'black'),
    family: !plain || plain.toLowerCase() === generic ? generic : `${plain},${generic}`,
    bold: /bold/i.test(name), italic: /italic|oblique/i.test(name),
  };
}

/** Widths relative to the sans-serif ones that are measured. */
export function widthOf(text: string, font: Font): number {
  if (font.family.endsWith('monospace')) return [...text].length * font.size * 0.602;
  return measureText(text, font.size).width * (font.family.endsWith(',serif') || font.family === 'serif' ? 0.87 : 0.94) * (font.bold ? 1.05 : 1);
}

export const lineHeight = (font: Font): number => font.size * 1.2;

export function textShape(text: string, x: number, y: number, font: Font, anchor: TextAnchor = 'start'): Shape {
  return {
    // eslint-disable-next-line no-control-regex
    type: 'text', x, y, text: text.replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ').replace(/^ | $| (?= )/g, '\u00a0'), anchor, baseline: 'middle',
    font: {
      family: font.family, size: font.size, color: font.color,
      ...(font.bold ? { weight: 'bold' } : {}), ...(font.italic ? { style: 'italic' } : {}),
    },
  };
}
