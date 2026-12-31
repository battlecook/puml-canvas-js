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
  lineWidth?: number;
  round?: number;
  header?: string;
  /** `ArrowColor` set inside an element block. */
  arrow?: string;
  fontFamily?: string;
  fontSize?: number;
  fontStyle?: string;
}

interface Rule {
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
  'stack|storage|usecase|arrow|note|class|state';
const KIND_PREFIX = new RegExp(`^(${KINDS})(?=[A-Z]|$|<<)`, 'i');
const PROPERTY = /^(background|headerbackground|arrow|line|border|font|text)?(color|style|thickness)$/i;

const color = (v: string): string | undefined =>
  (/^(?:transparent|none)$/i.test(v.replace(/^#/, '')) ? 'none' : cssColor(v.replace(/^#(?=#)/, '')) || undefined);

function property(name: string, value: string): SkinProps | null {
  const v = value.trim();
  if (/^round\s*corner$/i.test(name)) return { round: Number(v) || 0 };
  const font = /^font(name|size|style)$/i.exec(name)?.[1]?.toLowerCase();
  if (font === 'name') return { fontFamily: v.replace(/["<>]/g, '') };
  if (font === 'size') return Number(v) > 0 ? { fontSize: Number(v) } : null;
  if (font === 'style') return { fontStyle: v.toLowerCase() };
  const m = PROPERTY.exec(name);
  if (!m) return null;
  const what = (m[1] ?? '').toLowerCase();
  const how = m[2]!.toLowerCase();
  if (how === 'color') {
    const c = color(v);
    if (!c) return null;
    if (what === 'background') return { fill: c };
    if (what === 'headerbackground') return { header: c };
    if (what === 'arrow') return { arrow: c };
    if (what === 'line' || what === 'border') return { stroke: c };
    return what === 'font' || what === 'text' ? { text: c } : null;
  }
  if (what !== 'line' && what !== 'border') return null;
  if (how === 'thickness') return { lineWidth: Number(v) || 1 };
  const style = v.toLowerCase();
  // `<style>` writes dashes as a length: `LineStyle 5`.
  if (/^\d/.test(style)) return { lineStyle: parseFloat(style) > 0 ? 'dashed' : 'solid' };
  return ['solid', 'dashed', 'dotted', 'bold'].includes(style)
    ? { lineStyle: style as NonNullable<SkinProps['lineStyle']> } : null;
}

export function readSkin(source: string): Skin {
  const skin: Skin = { rules: [], globals: new Map() };
  const add = (kind: string | undefined, stereotype: string | undefined, props: SkinProps | null): void => {
    if (!props) return;
    const rule: Rule = { props };
    if (kind) rule.kind = kind.toLowerCase();
    if (stereotype) rule.stereotype = stereotype.trim().replace(/^\$/, '').toLowerCase();
    skin.rules.push(rule);
  };

  // `skinparam` one-liners and blocks.
  let scope: { kind?: string | undefined; stereotype?: string | undefined } | null = null;
  for (const raw of source.replace(/<style>[\s\S]*?<\/style>/gi, '').split(/\r\n|\r|\n/)) {
    let text = raw.trim();
    if (scope && text.startsWith('}')) {
      scope = null;
      continue;
    }
    if (!scope) {
      const open = /^skinparam\s*([^{]*)\{$/i.exec(text);
      if (open) {
        const stereo = /<<\s*([^>]+?)\s*>>/.exec(open[1]!);
        scope = { kind: open[1]!.replace(/<<.*/, '').trim() || undefined, stereotype: stereo?.[1] };
        continue;
      }
      const one = /^skinparam\s+(.*)$/i.exec(text);
      if (!one) continue;
      text = one[1]!;
    }
    const m = /^(\w+)\s*(?:<<\s*([^>]+?)\s*>>)?\s*(\w+)?\s+(\S.*)$/.exec(text)
      ?? /^(\w+)\s*(?:<<\s*([^>]+?)\s*>>)?()\s*(\S.*)$/.exec(text);
    if (!m) continue;
    let name = m[1]!;
    let value = m[4]!;
    // `rectangle<<x>>FontColor red` puts the property after the stereotype.
    if (m[2] && m[3]) name += m[3];
    else if (m[3]) value = `${m[3]} ${value}`;
    const stereotype = m[2] ?? scope?.stereotype;
    let kind = scope?.kind;
    const prefix = kind ? null : KIND_PREFIX.exec(name);
    if (prefix && prefix[1]!.length < name.length) {
      kind = prefix[1]!;
      name = name.slice(kind.length);
    }
    const isElement = kind !== undefined || stereotype !== undefined || /^round/i.test(name);
    if (isElement) add(kind, stereotype, property(name, value));
    else skin.globals.set(name.toLowerCase(), value);
  }

  // `<style>` blocks: the innermost selector decides what a rule applies to.
  for (const block of source.matchAll(/<style>([\s\S]*?)<\/style>/gi)) {
    const path: string[] = [];
    for (const line of block[1]!.split(/\r\n|\r|\n|;/)) {
      const text = line.trim();
      const open = /^([^{]+)\{$/.exec(text);
      if (open) path.push(open[1]!.trim());
      else if (text.startsWith('}')) path.pop();
      else {
        const m = /^(\w+)\s*:?\s+(\S.*)$/.exec(text) ?? /^(\w+):(\S.*)$/.exec(text);
        const selector = path[path.length - 1];
        if (!m || !selector || /^(?:document|title|header|footer|legend|caption|root|group)$/i.test(selector)) continue;
        // `.warning { state { … } }` styles states with that stereotype.
        const scope = path.slice(0, -1).reverse().find((p) => p.startsWith('.'))?.slice(1);
        for (const sel of selector.split(',').map((s) => s.trim())) {
          const props = property(m[1]!, m[2]!);
          if (sel.startsWith('.')) add(undefined, sel.slice(1), props);
          else if (/diagram$|^element$/i.test(sel)) {
            add(undefined, undefined, props);
            if (props?.fill && /diagram$/i.test(sel) && !skin.globals.has('backgroundcolor')) {
              skin.globals.set('backgroundcolor', m[2]!);
            }
          } else add(sel, scope, props);
        }
      }
    }
  }
  return skin;
}

/** Combined style of one element; stereotype rules win over kind rules. */
export function resolveSkin(skin: Skin, kind: string, stereotypes: string[]): SkinProps {
  const names = stereotypes.map((s) => s.trim().toLowerCase());
  const weight = (r: Rule): number => (r.stereotype ? 2 : 0) + (r.kind ? 1 : 0);
  return Object.assign({}, ...skin.rules
    .filter((r) => (!r.kind || r.kind === kind) && (!r.stereotype || names.includes(r.stereotype)))
    .sort((a, b) => weight(a) - weight(b))
    .map((r) => r.props)) as SkinProps;
}
