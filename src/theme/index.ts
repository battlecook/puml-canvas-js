/**
 * `!theme`: a palette reaches a diagram in two ways. Kinds of elements get
 * `skinparam` lines in front of the source, so that the settings of the source
 * still win; whatever a layout draws in its standard colours is repainted.
 */
import { cssColor } from '../parser/common/source.js';
import { NAMED_COLORS } from '../scene/colors.js';
import { flatPaint } from '../scene/paint.js';
import type { FontStyle, Scene, Shape, Style } from '../scene/types.js';
import { pathPoints } from '../layout/common/shapes.js';
import { PALETTES } from './palettes.js';

interface Slot { fill: string; stroke: string; width: number; text: string; round: number }

interface Palette {
  background: string;
  title: string;
  titleInk: string;
  /** `text` as given; it is only checked against what it is written on. */
  arrow: { stroke: string; width: number; text: string };
  lifeline: { stroke: string; fill: string };
  dot: { fill: string; stroke: string };
  spots: string[];
  boxes: Map<string, string[]>;
  /** That of a class, where it is not that of the rest of it. */
  header?: string;
  /** The tab of a reference has no fill. */
  bare: boolean;
  bar?: string;
  /** Of the letters in circles. */
  letterInk?: string;
  stop?: string;
  sizes: Map<string, string>;
  ink: Map<string, string>;
  font?: string;
  slots: Map<string, Slot>;
}

export const THEMES: readonly string[] = ['_none_', ...Object.keys(PALETTES)];

export const isTheme = (name: string): boolean => THEMES.includes(name.toLowerCase());

const paint = (token: string | undefined): string => (!token || token === '-' ? 'none' : cssColor(token));

function luminance(color: string): number | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(flatPaint(color))?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(full.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** What `automatic` stands for: black or white, whichever shows better on `ground`. */
export const inkOn = (ground: string): string => {
  const [color, named] = [cssColor(ground), NAMED_COLORS.get(cssColor(ground))];
  return (luminance(named ? `#${named}` : color) ?? 1) > 0.3 ? '#000' : '#FFF';
};

/** `text`, unless it would be invisible on `ground`. */
function readable(text: string, ground: string): string {
  const [a, b] = [luminance(text), luminance(ground)];
  if (a === null || b === null) return text;
  const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  return contrast >= 2 ? text : b > 0.3 ? 'black' : 'white';
}

function readPalette(name: string): Palette | null {
  const line = Object.prototype.hasOwnProperty.call(PALETTES, name) ? PALETTES[name]! : '';
  if (!line) return null;
  const entries = new Map(line.split('; ').map((e) => {
    const [key, ...values] = e.split(' ');
    return [key!, values] as const;
  }));
  const get = (key: string): string[] => entries.get(key) ?? [];
  const background = paint(get('bg')[0]);
  const slots = new Map<string, Slot>();
  for (const [key, v] of entries) {
    if (v.length !== 5) continue;
    const [fill, stroke] = [paint(v[0]), paint(v[1])];
    slots.set(key, {
      fill, stroke, width: Number(v[2]),
      // These have their text beside them.
      text: readable(paint(v[3]), fill === 'none' || key === 'actor' || key === 'interface' ? background : fill), round: Number(v[4]),
    });
  }
  const [titleText, titleFill] = get('title');
  const visible = readable(paint(titleText), background);
  return {
    background, slots,
    titleInk: paint(titleText),
    title: visible === paint(titleText) || !titleFill || titleFill === '-' ? visible : readable(paint(titleFill), background),
    arrow: { stroke: paint(get('arrow')[0]), width: Number(get('arrow')[1]), text: paint(get('arrow')[2]) },
    lifeline: { stroke: paint(get('lifeline')[0]), fill: paint(get('lifeline')[1]) },
    dot: { fill: paint(get('dot')[0]), stroke: paint(get('dot')[1]) },
    spots: get('spots'),
    boxes: new Map([['title', get('titleBox')], ['legend', get('legendBox')]]),
    bare: entries.has('referenceTab'), ...(entries.has('classHeader') ? { header: paint(get('classHeader')[0]) } : {}),
    ...(entries.has('letterInk') ? { letterInk: get('letterInk')[0]! } : {}),
    ...(entries.has('bar') ? { bar: paint(get('bar')[0]) } : {}), ...(entries.has('stop') ? { stop: paint(get('stop')[0]) } : {}),
    ink: new Map(get('ink').map((e) => e.split(':') as [string, string])),
    sizes: new Map(get('sizes').map((e) => e.split(':') as [string, string])),
    ...(entries.has('font') ? { font: get('font').join(' ') } : {}),
  };
}

/** Element kinds and the palette entry they look like. */
const LIKE: Record<string, string> = {
  participant: 'participant', collections: 'participant', queue: 'database', database: 'database',
  actor: 'actor', person: 'rectangle', boundary: 'actor', control: 'actor', entity: 'actor',
  usecase: 'usecase', interface: 'interface', circle: 'interface', cloud: 'cloud', folder: 'folder', artifact: 'artifact', file: 'artifact',
  node: 'node', frame: 'node', stack: 'node', storage: 'node', package: 'package', rectangle: 'rectangle', card: 'rectangle',
  agent: 'agent', component: 'component', hexagon: 'element', label: 'element', action: 'element', process: 'element',
  class: 'class', object: 'class', map: 'class', state: 'state', diamond: 'diamond',
  activity: 'activity', activityDiamond: 'activityDiamond', partition: 'partition',
  box: 'box', group: 'group', divider: 'divider', reference: 'reference',
};

/** What `elements` in the sizes of a palette means. */
const STYLED = [
  'classAttribute', 'state', 'node', 'component', 'rectangle', 'actor', 'usecase', 'database', 'cloud', 'interface', 'queue', 'boundary', 'control',
  'entity', 'participant', 'collections', 'activity', 'activityDiamond', 'arrow', 'note',
];

/** A slot colour as a `skinparam` value. */
const token = (color: string): string => {
  const g = /^gradient\((\S) (\S+) (\S+)\)$/.exec(color);
  if (g) return `${g[2]}${g[1]}${g[3]!.replace('#', '')}`;
  // Spelled out, so that it is not taken for the standard black.
  return color === 'none' ? 'transparent' : /^#0{3,6}$/.test(color) ? 'black' : color;
};

/** The settings of a theme for the diagrams that read `skinparam`. */
export function themeSkinparams(name: string): string {
  const p = readPalette(name.toLowerCase());
  if (!p) return '';
  const element = p.slots.get('element')!;
  const tab = p.slots.get('tab');
  const size = (kind: string, n: string | undefined): string[] => (n ? [`skinparam ${kind}FontSize ${n}`] : []);
  const out = [
    ...(p.sizes.get('dpi') ? [`skinparam dpi ${p.sizes.get('dpi')}`] : []),
    ...size('default', p.sizes.get('default')), ...size('title', p.sizes.get('title')),
    ...size('classAttribute', p.sizes.get('class')), ...size('state', p.sizes.get('state')),
    ...STYLED.flatMap((kind) => size(kind, p.sizes.get('elements'))),
    ...[...STYLED, 'object'].flatMap((kind) => size(`${kind}Stereotype`, p.sizes.get('stereotype'))),
    `skinparam BackgroundColor ${token(p.background)}`,
    `skinparam ArrowColor ${token(p.arrow.stroke)}`,
    `skinparam ArrowThickness ${p.arrow.width}`,
    'skinparam lifeline {', `BorderColor ${token(p.lifeline.stroke)}`, `BackgroundColor ${token(p.lifeline.fill)}`, '}',
  ];
  const groundOf = (kind: string): string => {
    const fill = kind === 'title' || kind === 'legend' ? paint(p.boxes.get(kind)?.[0]) : /Header$/.test(kind) && tab ? tab.fill : p.slots.get(LIKE[kind] ?? kind)?.fill;
    return fill && fill !== 'none' && !/^(?:partition|group|reference|package|database|actor)$/.test(kind) ? fill : p.background;
  };
  const ink = (kind: string, color: string): void => {
    for (const k of kind === 'header' ? ['header', 'footer'] : kind === 'class' ? ['classAttribute'] : [kind]) out.push(`skinparam ${k}FontColor ${token(readable(paint(color), groundOf(kind)))}`);
  };
  // That of a partition would count for the titles of everything else, too.
  const partition = p.ink.get('partition');
  if (partition) ink('partition', partition);
  for (const kind of ['title', 'legend']) {
    const [fill, stroke, width, round] = p.boxes.get(kind) ?? [];
    if (stroke) out.push(`skinparam ${kind} {`, `BackgroundColor ${token(paint(fill))}`, `BorderColor ${token(paint(stroke))}`, `BorderThickness ${width}`, `RoundCorner ${round}`, '}');
  }
  out.push(`skinparam titleFontColor ${token(p.boxes.get('title')?.[1] ? readable(p.titleInk, groundOf('title')) : p.title)}`);
  const inset = (kind: string, n: string | undefined): void => {
    if (n) out.push(`skinparam ${kind}Inset ${n}`);
  };
  for (const kind of ['header', 'caption', 'footer']) inset(kind, p.sizes.get('band'));
  inset('title', p.sizes.get('titleBox'));
  inset('legend', p.sizes.get('legendBox'));
  inset('participant', p.sizes.get('participant'));
  inset('activity', p.sizes.get('activity'));
  if (p.sizes.get('letter')) out.push(`skinparam circledCharacterRadius ${p.sizes.get('letter')}`);
  if (p.sizes.get('note')) out.push(`skinparam noteBorderThickness ${p.sizes.get('note')}`);
  if (p.sizes.get('page')) out.push(`skinparam pageMargin ${p.sizes.get('page')}`);
  if (p.letterInk) out.push(`skinparam letterInk ${p.letterInk}`);
  if (p.bar) out.push(`skinparam activityBarColor ${token(p.bar)}`);
  if (p.stop) out.push(`skinparam stopBackgroundColor ${token(p.stop)}`);
  for (const [kind, like] of Object.entries(LIKE)) {
    if (kind === like && !p.slots.has(kind)) continue;
    const s = p.slots.get(like) ?? element;
    out.push(`skinparam ${kind} {`, `BackgroundColor ${token(s.fill)}`, `BorderColor ${token(s.stroke === 'none' ? s.fill : s.stroke)}`,
      // The font of a partition is that of other titles, too.
      ...(kind === 'partition' ? [] : [`FontColor ${token(s.text)}`]));
    if (kind === 'class' && p.header) out.push(`HeaderBackgroundColor ${token(p.header)}`);
    if (kind === 'class') out.push(`AttributeFontColor ${token(s.text)}`);
    if (s.width > 0) out.push(`BorderThickness ${s.width}`);
    if (!/usecase|interface|circle|actor|diamond|cloud/i.test(kind)) out.push(`RoundCorner ${s.round}`);
    if (tab && (kind === 'group' || kind === 'reference')) out.push(`HeaderBackgroundColor ${token(kind === 'reference' && p.bare ? 'none' : tab.fill)}`, `HeaderFontColor ${token(tab.text)}`);
    out.push('}');
  }
  for (const [kind, color] of p.ink) if (kind !== 'partition') ink(kind, color);
  p.spots.forEach((c, i) => {
    if (c !== '-') out.push(`skinparam stereotype${'CIE'[i]}BackgroundColor ${token(cssColor(c))}`);
  });
  return out.join('\n');
}

const BLACK = /^#(?:000|000000)$/;
/** Standard fills of the layouts. */
const FILLS: Record<string, string> = {
  '#F1F1F1': 'element', '#E2E2F0': 'element', '#FEFFDD': 'note', '#EEEEEE': 'tab', '#EEE': 'tab', '#DDDDDD': 'tab',
};
/** Greys and near-blacks the layouts draw lines with. */
const LINES = /^#(?:000|000000|181818|222|222222|333|333333|444|555|555555|666|666666|888|888888|999)$/i;

interface Area { box: [number, number, number, number]; text: string }

/** Repaint a scene; colours that come from the source are left alone. */
export function applyPalette(scene: Scene, name: string, kind: string, title = ''): Scene {
  const p = readPalette(name.toLowerCase());
  if (!p) return scene;
  const element = p.slots.get('element')!;
  const slotOf = (fill: string): Slot | undefined => {
    const key = FILLS[fill.toUpperCase()];
    if (!key) return undefined;
    return p.slots.get(key === 'element' && kind === 'activity' ? 'activity' : key) ?? element;
  };
  const ground = scene.background;
  // These take their background from the settings, the theme's included.
  const settled = ['sequence', 'class', 'usecase', 'state', 'component', 'deployment', 'object'].includes(kind);
  const drawn = settled || kind === 'activity';
  const own = ground !== undefined && (settled || !/^(?:#fff(?:fff)?|white)$/i.test(ground));
  /** Colour of text that is not on anything. */
  const free = readable(p.arrow.text, own ? ground : p.background);
  const titles = new Set(title.split('\n').map((l) => l.trim()).filter(Boolean));
  const areas: Area[] = [];
  const cover = (shape: Shape, fill: string, text?: string): void => {
    const box = boxOf(shape);
    if (box) areas.push({ box, text: text ?? readable(p.arrow.text, fill) });
  };
  // What the settings of the theme have coloured already.
  const mine = new Set((PALETTES[name.toLowerCase()] ?? '').match(/#\w+|-[\dA-F]{3,6}\b/g)?.map((c) => cssColor(c.replace('-', '#')).toUpperCase()));
  const line = (style: Style): Style => {
    if (drawn && style.stroke && mine.has(style.stroke.toUpperCase())) return style;
    const next = style.stroke && LINES.test(style.stroke) ? { ...style, stroke: p.arrow.stroke } : style;
    // Sequence arrows have their width from the settings; tables keep theirs.
    return next.stroke === p.arrow.stroke && next.strokeWidth === 1 && !drawn && !['sequence', 'timing', 'json', 'yaml', 'ebnf', 'regex'].includes(kind)
      ? { ...next, strokeWidth: p.arrow.width } : next;
  };

  const font = (f: FontStyle | undefined, x: number, y: number, text: string): FontStyle => {
    const next: FontStyle = { ...f };
    if (p.font && (!f?.family || f.family === 'sans-serif')) next.family = `${/[\s,]/.test(p.font) && !p.font.includes(',') ? `"${p.font}"` : p.font}, sans-serif`;
    const color = f?.color ?? '#000';
    if (BLACK.test(color) || /^#(?:333|181818|888888)$/.test(color)) {
      let ink: string | undefined;
      for (const a of areas) if (x >= a.box[0] && x <= a.box[2] && y >= a.box[1] && y <= a.box[3]) ink = a.text;
      next.color = ink ?? (color === '#888888' ? color : titles.has(text) ? p.title : free);
    }
    return next;
  };

  const repaint = (s: Shape): Shape => {
    switch (s.type) {
      case 'group': return { ...s, children: s.children.map(repaint) };
      case 'image': return s;
      case 'text': {
        const size = s.font?.size ?? 12;
        // A little into the text, so that it is inside its own box.
        return { ...s, font: font(s.font, s.x + (s.anchor === 'end' ? -1 : s.anchor === 'middle' ? 0 : 1), s.baseline === 'middle' ? s.y : s.y - size * 0.3, s.text) };
      }
      case 'line': return s.style ? { ...s, style: line(s.style) } : s;
      default: {
        const style = s.style ?? {};
        const fill = style.fill ?? 'none';
        if (fill === 'none' || fill === 'transparent') return { ...s, style: line(style) };
        // Days off are a tint of the ground.
        if (kind === 'gantt' && fill === '#F1E5E5') return { ...s, style: { ...style, fill: free, opacity: 0.18 } };
        if (drawn && mine.has(fill.toUpperCase())) {
          cover(s, fill);
          return { ...s, style: line(style) };
        }
        const slot = slotOf(fill);
        if (slot) {
          const next = {
            ...style, fill: slot.fill,
            ...(style.stroke && LINES.test(style.stroke) ? { stroke: slot.stroke } : {}),
          };
          cover(s, slot.fill, slot.text);
          return { ...s, style: next } as Shape;
        }
        if (fill === p.arrow.stroke) return { ...s, style: line(style) };
        if (/^#(?:181818|000)$/.test(fill)) return { ...s, style: { ...line(style), fill: p.arrow.stroke } };
        if (/^#(?:222222|555555)$/.test(fill)) {
          return { ...s, style: { ...style, fill: p.dot.fill, ...(p.dot.stroke !== 'none' ? { stroke: p.dot.stroke } : {}) } };
        }
        cover(s, fill);
        return s;
      }
    }
  };
  return { ...scene, background: own ? ground : p.background, children: scene.children.map(repaint) };
}

function boxOf(s: Shape): [number, number, number, number] | null {
  switch (s.type) {
    case 'rect': return [s.x, s.y, s.x + s.w, s.y + s.h];
    case 'circle': return [s.cx - s.r, s.cy - s.r, s.cx + s.r, s.cy + s.r];
    case 'ellipse': return [s.cx - s.rx, s.cy - s.ry, s.cx + s.rx, s.cy + s.ry];
    case 'path': case 'polygon': case 'polyline': {
      const pts = s.type === 'path' ? pathPoints(s.d) : s.points;
      if (pts.length === 0) return null;
      const [xs, ys] = [pts.map((q) => q[0]), pts.map((q) => q[1])];
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    default: return null;
  }
}
