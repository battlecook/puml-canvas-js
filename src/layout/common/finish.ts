/** Settings that change a finished drawing as a whole: default font, shadows, black and white. */
import { resolveSkin, type Skin } from '../../parser/common/skin.js';
import { cssColor } from '../../parser/common/source.js';
import { NAMED_COLORS } from '../../scene/colors.js';
import { formatGradient, parseGradient } from '../../scene/paint.js';
import type { Scene, Shape } from '../../scene/types.js';
import { shapeBounds } from './shapes.js';
import { recolorText } from './text.js';

export function finish(scene: Scene, skin: Skin): Scene {
  const setting = (name: string): string | undefined => skin.globals.get(name)?.trim();
  let next = scene;
  const [text, family] = [setting('defaultfontcolor'), setting('defaultfontname')];
  if (text || family) {
    const look = { ...(text ? { text: cssColor(text) } : {}), ...(family ? { fontFamily: family.replace(/["<>]/g, '') } : {}) };
    next = { ...next, children: next.children.map((s) => within(s, (x) => recolorText([x], look)[0]!)) };
  }
  if (/^true$/i.test(setting('shadowing') ?? '')) {
    const bare = /^false$/i.test(setting('noteshadowing') ?? '') ? resolveSkin(skin, 'note', []).fill ?? '#FEFFDD' : undefined;
    next = { ...next, children: castShadows(next.children, bare) };
  }
  const mono = setting('monochrome')?.toLowerCase();
  if (mono === 'true' || mono === 'reverse') {
    const grey = (c: string): string => toGrey(c, mono === 'reverse');
    next = { ...next, background: grey(next.background ?? '#fff'), children: next.children.map((s) => within(s, (x) => repaint(x, grey))) };
  }
  return next;
}

/** Apply `change` to a shape, or to everything in it if it is a group. */
const within = (s: Shape, change: (s: Shape) => Shape): Shape =>
  (s.type === 'group' ? { ...s, children: s.children.map((c) => within(c, change)) } : change(s));

/** Outlines of elements have a shadow; badges, icons and arrow heads do not. */
function castShadows(shapes: Shape[], bare: string | undefined): Shape[] {
  return shapes.map((s, i): Shape => {
    if (s.type === 'text' || s.type === 'image' || s.type === 'line' || s.type === 'polyline' || s.type === 'group') return s;
    if (s.type === 'ellipse' || !s.style || s.style.shadow === false || s.style.fill === bare) return s;
    if (s.type === 'path' && !/z\s*$/i.test(s.d) && s.style.fill === 'none') return s;
    if ((!s.style.stroke || s.style.stroke === 'none') && s.style.fill !== '#555555') return s;
    const next = shapes[i + 1];
    // A letter in a circle.
    if (s.type === 'circle' && next?.type === 'text' && next.font?.family === 'monospace') return s;
    const box = shapeBounds(s);
    return box && box.w * box.h >= 200 ? { ...s, style: { ...s.style, shadow: true } } : s;
  });
}

function repaint(s: Shape, grey: (c: string) => string): Shape {
  if (s.type === 'text') return { ...s, font: { ...s.font, color: grey(s.font?.color ?? '#000') } };
  if (s.type === 'image' || s.type === 'group') return s;
  const { fill, stroke } = s.style ?? {};
  // What has no paint of its own is black, except lines, which are not filled.
  const open = s.type === 'line' || s.type === 'polyline' || s.type === 'path';
  return {
    ...s,
    style: {
      ...s.style, ...(fill || !open ? { fill: grey(fill ?? '#000') } : {}),
      ...(stroke || open ? { stroke: grey(stroke ?? '#000') } : {}),
    },
  };
}

function toGrey(color: string, reverse: boolean): string {
  const gradient = parseGradient(color);
  if (gradient) return formatGradient({ ...gradient, from: toGrey(gradient.from, reverse), to: toGrey(gradient.to, reverse) });
  const hex = NAMED_COLORS.get(color.toLowerCase()) ?? /^#([0-9a-f]{3,8})$/i.exec(color)?.[1];
  if (!hex) return color;
  const full = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
  const light = Math.floor(0.299 * r + 0.587 * g + 0.114 * b + 1e-6);
  const two = (reverse ? 255 - light : light).toString(16).padStart(2, '0').toUpperCase();
  return `#${two.repeat(3)}${full.slice(6)}`;
}
