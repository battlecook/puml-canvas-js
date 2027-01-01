/**
 * Element styling from `skinparam` and `<style>`, reduced to the handful of
 * properties the layouts can draw.
 */
import { cssColor } from './source.js';

export interface SkinProps {
  fill?: string;
  stroke?: string;
  text?: string;
  lineStyle?: 'solid' | 'dashed' | 'dotted' | 'bold';
  /** Dash pattern of a numeric `LineStyle 1-4`. */
  dash?: string;
  lineWidth?: number;
  round?: number;
  header?: string;
  headerText?: string;
  /** `ArrowColor` set inside an element block. */
  arrow?: string;
  /** `actorStyle awesome` / `hollow`. */
  figure?: 'awesome' | 'hollow';
  fontFamily?: string;
  fontSize?: number;
  fontStyle?: string;
  stereoColor?: string;
  stereoSize?: number;
  stereoFamily?: string;
  stereoStyle?: string;
  /** Font style of the rows below the name: `ClassAttributeFontStyle`. */
  attrStyle?: string;
  /** What only the name of a class has: `ClassFontColor` and the others of its font. */
  nameText?: string;
  nameFamily?: string;
  nameSize?: number;
  nameStyle?: string;
  /** Room beside and above the text, both sides together: `Inset 20*10`, which only themes have. */
  inset?: [number, number];
  /** `SequenceGroupBodyBackgroundColor`. */
  body?: string;
  /** `SequenceGroupHeaderFontName` and `…FontSize`. */
  headerFamily?: string;
  headerSize?: number;
  /** `ActivityStartColor`, `ActivityStopColor`, `ActivityEndColor` and `ActivityBarColor`. */
  startColor?: string;
  stopColor?: string;
  endColor?: string;
  barColor?: string;
  diagonal?: number;
  /** Room for the text of an element, at least and at most. */
  minWidth?: number;
  maxWidth?: number;
  /** `HorizontalAlignment` of the text, which only shows with a `MinimumWidth`. */
  align?: 'left' | 'center' | 'right';
  shadow?: boolean;
  /** `HorizontalAlignment` of the stereotype. */
  stereoAlign?: 'left' | 'center' | 'right';
}

interface Rule {
  /** About the titles of groups of every kind: the font of `partition`. */
  titles?: boolean;
  /** Set for every element in a way that counts as much as one for its kind. */
  broad?: boolean;
  /** Element keyword (`rectangle`), or undefined for every element. */
  kind?: string;
  stereotype?: string;
  props: SkinProps;
}

export interface Skin {
  rules: Rule[];
  /** `skinparam` settings that are not about one element kind, lower-cased. */
  globals: Map<string, string>;
}

const KINDS = 'actor|agent|artifact|boundary|card|circle|cloud|collections|component|control|database|entity|' +
  'file|folder|frame|hexagon|interface|label|map|node|object|package|person|port|process|action|queue|rectangle|' +
  'sequencebox|legend|stack|storage|usecase|arrow|note|class|state|participant|lifeline|delay|reference|divider|box|group|diamond|' +
  'activitydiamond|activity|stop|partition|swimlane|title|header|footer|caption';
/** Texts around a diagram, which `<style>` has at the top or right in the diagram. */
const PAGE = /^(?:title|header|footer|legend|caption)$/i;
const KIND_PREFIX = new RegExp(`^(${KINDS})(?=[A-Z]|$|<<)`, 'i');
const PROPERTY = /^(background|headerbackground|bodybackground|headerfont|arrow|line|border|font|text)?(color|style|thickness)$/i;

const color = (v: string): string | undefined =>
  (/^(?:transparent|none)$/i.test(v.replace(/^#/, '')) ? 'none' : cssColor(v.replace(/^#(?=#)/, '')) || undefined);

function property(name: string, value: string): SkinProps | null {
  const v = value.trim();
  // `Color orange;text:red;line.dashed` says it all at once.
  if (/^color$/i.test(name) && v.includes(';')) {
    return Object.assign({}, ...v.split(';').map((part) => {
      const line = /^line\.(\w+)$/i.exec(part);
      const text = /^text:(.+)$/i.exec(part);
      return (line ? property('LineStyle', line[1]!) : text ? property('FontColor', text[1]!) : part ? property('Color', part.replace(/^line:/i, '')) : null) ?? {};
    })) as SkinProps;
  }
  if (/^round\s*corner$/i.test(name)) return { round: Number(v) || 0 };
  if (/^diagonal\s*corner$/i.test(name)) return { diagonal: Number(v) || 0 };
  if (/^horizontalalignment$/i.test(name)) return /^(?:left|center|right)$/i.test(v) ? { align: v.toLowerCase() as 'left' } : null;
  if (/^shadowing$/i.test(name)) return { shadow: /^true$/i.test(v) || Number(v) > 0 };
  const room = /^(min|max)imum\s*width$/i.exec(name)?.[1]?.toLowerCase();
  if (room) return Number(v) > 0 ? { [room === 'min' ? 'minWidth' : 'maxWidth']: Number(v) } : null;
  const font = /^font(name|size|style)$/i.exec(name)?.[1]?.toLowerCase();
  if (font === 'name') return { fontFamily: v.replace(/["<>]/g, '') };
  if (font === 'size') return Number(v) > 0 ? { fontSize: Number(v) } : null;
  if (font === 'style') return { fontStyle: v.toLowerCase() };
  const part = /^(attribute|header)font(color|name|size|style)$/i.exec(name);
  if (part && !/^headerfontcolor$/i.test(name)) {
    const inner = property(`Font${part[2]!}`, v);
    if (!inner) return null;
    const { text, fontFamily, fontSize, fontStyle } = inner;
    if (part[1]!.toLowerCase() === 'header') {
      return { ...(fontFamily ? { headerFamily: fontFamily } : {}), ...(fontSize ? { headerSize: fontSize } : {}) };
    }
    // Name and rows share everything but the style; what is set last counts.
    return {
      ...(text ? { text } : {}), ...(fontFamily ? { fontFamily } : {}),
      ...(fontSize ? { fontSize } : {}), ...(fontStyle ? { attrStyle: fontStyle } : {}),
    };
  }
  const dot = /^(start|stop|end|bar)color$/i.exec(name)?.[1]?.toLowerCase() as 'start' | 'stop' | 'end' | 'bar' | undefined;
  if (dot) {
    const c = color(v);
    return c ? { [`${dot}Color`]: c } : null;
  }
  const inset = /^inset$/i.test(name) && /^(\d+)\*(\d+)$/.exec(v);
  if (inset) return { inset: [Number(inset[1]), Number(inset[2])] };
  const stereo = /^stereotypefont(color|size|name|style)$/i.exec(name)?.[1]?.toLowerCase();
  if (stereo === 'name') return { stereoFamily: v.replace(/["<>]/g, '') };
  if (stereo === 'style') return { stereoStyle: v.toLowerCase() };
  if (stereo === 'color') {
    const c = color(v);
    return c ? { stereoColor: c } : null;
  }
  if (stereo === 'size') return Number(v) > 0 ? { stereoSize: Number(v) } : null;
  const m = PROPERTY.exec(name);
  if (!m) return null;
  const what = (m[1] ?? '').toLowerCase();
  const how = m[2]!.toLowerCase();
  if (how === 'color') {
    const c = color(v);
    if (!c) return null;
    if (what === 'background') return { fill: c };
    if (what === 'headerbackground') return { header: c };
    if (what === 'bodybackground') return { body: c };
    if (what === 'headerfont') return { headerText: c };
    if (what === 'arrow') return { arrow: c };
    // `ArrowColor` arrives here as the `Color` of kind `arrow`.
    if (what === 'line' || what === 'border' || !what) return { stroke: c };
    return what === 'font' || what === 'text' ? { text: c } : null;
  }
  if (how === 'style' && /^(?:awesome|hollow)$/i.test(v)) return { figure: v.toLowerCase() as 'awesome' };
  if (what && what !== 'line' && what !== 'border' && what !== 'arrow') return null;
  if (how === 'thickness') return { lineWidth: Number(v) || 1 };
  const style = v.toLowerCase();
  // `<style>` writes dashes as a length: `LineStyle 5`.
  if (/^\d/.test(style)) {
    if (!(parseFloat(style) > 0)) return { lineStyle: 'solid' };
    return { lineStyle: 'dashed', dash: style.includes('-') ? style.replace(/-/g, ',') : style.replace(/;/g, ',') };
  }
  return ['solid', 'dashed', 'dotted', 'bold'].includes(style)
    ? { lineStyle: style as NonNullable<SkinProps['lineStyle']> } : null;
}

/** The font in `props` as that of a name. */
function nameOnly({ text, fontFamily, fontSize, fontStyle, attrStyle: _, ...rest }: SkinProps): SkinProps {
  return {
    ...rest, ...(text ? { nameText: text } : {}), ...(fontFamily ? { nameFamily: fontFamily } : {}),
    ...(fontSize ? { nameSize: fontSize } : {}), ...(fontStyle ? { nameStyle: fontStyle } : {}),
  };
}

/** What `stereotype { … }` inside an element says, as properties of that element. */
function stereotypeProperty(name: string, value: string): SkinProps | null {
  const side = /^horizontalalignment$/i.test(name) && /^(?:left|center|right)$/i.exec(value.trim())?.[0];
  if (side) return { stereoAlign: side.toLowerCase() as 'left' };
  const font = /^font(?:color|size|name)$/i.test(name) ? property(`Stereotype${name}`, value) : null;
  return font;
}

export function readSkin(source: string): Skin {
  const skin: Skin = { rules: [], globals: new Map() };
  /** What is said later counts, whether as `skinparam` or as a style. */
  const places = new Map<Rule, number>();
  let place = 0;
  const add = (kind: string | undefined, stereotype: string | undefined, props: SkinProps | null, broad = false): Rule | undefined => {
    if (!props) return undefined;
    const rule: Rule = broad ? { props, broad } : { props };
    // ArchiMate elements are rectangles here.
    if (kind) rule.kind = kind.toLowerCase().replace(/^archimate$/, 'rectangle');
    if (stereotype) rule.stereotype = stereotype.trim().replace(/^\$/, '').toLowerCase();
    places.set(rule, place);
    skin.rules.push(rule);
    return rule;
  };

  // `skinparam` one-liners and blocks.
  let scope: { kind?: string | undefined; stereotype?: string | undefined; sequence?: boolean } | null = null;
  for (const raw of source.replace(/<style>[\s\S]*?<\/style>/gi, (block) => block.replace(/[^\n]/g, '')).split('\n')) {
    place++;
    let text = raw.trim();
    if (scope && text.startsWith('}')) {
      scope = null;
      continue;
    }
    if (!scope) {
      const open = /^skinparam\s*([^{]*)\{$/i.exec(text);
      if (open) {
        const stereo = /<<\s*([^>]+?)\s*>>/.exec(open[1]!);
        const kind = open[1]!.replace(/<<.*/, '').trim();
        scope = { kind: /^sequence$/i.test(kind) ? undefined : kind || undefined, stereotype: stereo?.[1], sequence: /^sequence$/i.test(kind) };
        continue;
      }
      const one = /^skinparam\s+(.*)$/i.exec(text);
      if (!one) continue;
      text = one[1]!;
    }
    const m = /^(\w+)\s*(?:<<\s*([^>]+?)\s*>>)?\s*(\w+)?\s+(\S.*)$/.exec(text)
      ?? /^(\w+)\s*(?:<<\s*([^>]+?)\s*>>)?()\s*(\S.*)$/.exec(text);
    if (!m) continue;
    // Sequence settings may carry the diagram's name: `sequenceArrowColor`.
    let name = m[1]!.replace(/^[sS]equence(?=[A-Z])/, '');
    let value = m[4]!;
    // `rectangle<<x>>FontColor red` puts the property after the stereotype.
    if (m[2] && m[3]) name += m[3];
    else if (m[3]) value = `${m[3]} ${value}`;
    const stereotype = m[2] ?? scope?.stereotype;
    let kind = scope?.kind;
    const full = `${kind ?? ''}${name}`.toLowerCase();
    const prefix = kind ? null : KIND_PREFIX.exec(name);
    if (prefix && prefix[1]!.length < name.length) {
      kind = prefix[1]!;
      name = name.slice(kind.length);
    }
    const isElement = kind !== undefined || stereotype !== undefined || /^round/i.test(name);
    // Only arrows have a thickness without saying of what.
    if (/^thickness$/i.test(name) && kind && !/^arrow$/i.test(kind)) continue;
    // `ArrowColor` inside an element block is about the arrows after all.
    const arrows = scope?.kind && /^arrow(?=.)/i.test(name) ? name.slice(5) : '';
    if (arrows) add('arrow', stereotype, property(arrows, value));
    const props = property(name, value);
    // A default counts for everything set before it, except around the diagram and by stereotype.
    const usual = /^defaultfont(color|name|size)$/.exec(full)?.[1];
    if (usual) {
      const gone: Array<keyof SkinProps> = usual === 'color' ? ['text', 'nameText'] : usual === 'name' ? ['fontFamily', 'nameFamily'] : ['fontSize', 'nameSize'];
      for (const r of skin.rules) if (r.kind && !r.stereotype && !PAGE.test(r.kind)) for (const key of gone) delete r.props[key];
    }
    const font = /^(attribute)?font/i.exec(name);
    if (isElement && /^class$/i.test(kind ?? '') && font && props) {
      // The font of a class is that of its name, the one of the attributes that of all of it.
      const style = props.attrStyle;
      add(kind, stereotype, font[1] ? { ...props, ...(style ? { fontStyle: style } : {}) } : nameOnly(props));
    } else if (isElement) {
      const rule = add(kind, stereotype, props);
      if (rule && /^partition$/i.test(kind ?? '') && font) rule.titles = true;
    }
    // The ground of sequence diagrams is not that of every page.
    if (!stereotype && !(scope?.sequence && full === 'backgroundcolor')) skin.globals.set(full, value);
  }

  // `<style>` blocks: the innermost selector decides what a rule applies to.
  for (const block of source.matchAll(/<style>([\s\S]*?)<\/style>/gi)) {
    const path: string[] = [];
    place = source.slice(0, block.index).split('\n').length;
    for (const line of block[1]!.replace(/\{/g, '{\n').replace(/\}/g, '\n}\n').split(/\r\n|\r|\n|;/)) {
      const text = line.trim();
      const open = /^([^{]+)\{$/.exec(text);
      if (open) path.push(open[1]!.trim());
      else if (text.startsWith('}')) path.pop();
      else {
        const m = /^(\w+)\s*:?\s+(\S.*)$/.exec(text) ?? /^(\w+):(\S.*)$/.exec(text);
        // `rectangle { stereotype { … } }` is about a part of the rectangle.
        const inner = path.length > 1 && /^stereotype$/i.test(path[path.length - 1]!);
        const way = inner ? path.slice(0, -1) : path;
        const selector = way[way.length - 1];
        if (!m || !selector) continue;
        if (/^document$/i.test(selector) && /^BackgroundColor$/i.test(m[1]!)) skin.globals.set('backgroundcolor', m[2]!);
        // What everything is filled with unless it says otherwise.
        if (/^root$/i.test(selector) && /^BackgroundColor$/i.test(m[1]!)) add(undefined, undefined, property(m[1]!, m[2]!));
        // Lines have a `LineColor` here, not a `BorderColor`.
        if (/^(?:document|root|group)$/i.test(selector) || /^BorderColor$/i.test(m[1]!)) continue;
        if (/^header$/i.test(selector) && /^class$/i.test(path[path.length - 2] ?? '')) {
          const props = property(m[1]!, m[2]!);
          if (props && /^font/i.test(m[1]!)) add('class', undefined, nameOnly(props));
          continue;
        }
        // `header` is also a part of some elements.
        if (PAGE.test(selector) && !path.slice(0, -1).every((p) => /^document$|diagram$/i.test(p))) continue;
        // `.warning { state { … } }` styles states with that stereotype.
        const scope = way.slice(0, -1).reverse().find((p) => p.startsWith('.'))?.slice(1);
        for (const sel of selector.split(',').map((s) => s.trim())) {
          const props = inner ? stereotypeProperty(m[1]!, m[2]!) : property(m[1]!, m[2]!);
          if (sel.startsWith('.')) add(undefined, sel.slice(1), props);
          else if (/diagram$|^element$/i.test(sel)) {
            add(undefined, undefined, props, /^element$/i.test(sel));
            if (props?.fill && /diagram$/i.test(sel) && !skin.globals.has('backgroundcolor')) {
              skin.globals.set('backgroundcolor', m[2]!);
            }
          } else add(/^diamond$/i.test(sel) && path.some((p) => /^activityDiagram$/i.test(p)) ? 'activitydiamond' : sel, scope, props);
        }
      }
    }
  }
  skin.rules.sort((a, b) => places.get(a)! - places.get(b)!);
  return skin;
}

/** Combined style of one element; stereotype rules win over kind rules. `titled` are elements around others. */
export function resolveSkin(skin: Skin, kind: string, stereotypes: string[], titled = false): SkinProps {
  const names = stereotypes.map((s) => s.trim().toLowerCase());
  const weight = (r: Rule): number => (r.stereotype ? 2 : 0) + (r.kind || r.broad ? 1 : 0);
  return Object.assign({}, ...skin.rules
    .filter((r) => (!r.kind || r.kind === kind || titled && r.titles) && (!r.stereotype || names.includes(r.stereotype)))
    // `element` is about what is drawn, not about the texts around it.
    .filter((r) => !r.broad || !PAGE.test(kind))
    .sort((a, b) => weight(a) - weight(b))
    .map((r) => (kind === 'class' && !Object.keys(r.props).some((k) => k.startsWith('name')) ? { ...r.props, ...nameOnly(r.props) } : r.props))) as SkinProps;
}
