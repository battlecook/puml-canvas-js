/** `<style>` blocks as plain declarations per selector. */
import { cssColor } from './source.js';

export interface BlockStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  dash?: string;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  padding?: number;
  margin?: number;
  /** Radius of the corners as given, twice what is drawn. */
  round?: number;
  maxWidth?: number;
}

function apply(style: BlockStyle, name: string, value: string): void {
  const color = /^#?(?:transparent|none)$/i.test(value) ? 'none' : cssColor(value);
  const n = parseFloat(value);
  switch (name.toLowerCase()) {
    case 'backgroundcolor': style.fill = color; break;
    case 'linecolor': style.stroke = color; break;
    case 'fontcolor': style.text = color; break;
    case 'linethickness': if (n >= 0) style.strokeWidth = n; break;
    case 'linestyle':
      // `LineStyle 2-1` is a dash and a gap, `LineStyle 5` both at once.
      if (/^[\d.]+(?:[-;,][\d.]+)?$/.test(value)) {
        if (n > 0) style.dash = value.includes('-') ? value.replace('-', ',') : value.replace(';', ',');
      } else if (/dash/i.test(value)) style.dash = '7,7';
      else if (/dot/i.test(value)) style.dash = '1,3';
      break;
    case 'fontsize': if (n > 0) style.fontSize = n; break;
    case 'fontname': style.fontFamily = /^mono|courier/i.test(value) ? 'monospace' : value.replace(/["<>]/g, ''); break;
    case 'fontstyle': style.bold = /bold/i.test(value); style.italic = /italic/i.test(value); break;
    case 'horizontalalignment': style.align = /center/i.test(value) ? 'center' : /right/i.test(value) ? 'right' : 'left'; break;
    case 'padding': if (n >= 0) style.padding = n; break;
    case 'margin': if (n >= 0) style.margin = n; break;
    case 'roundcorner': if (n >= 0) style.round = n; break;
    case 'maximumwidth': if (n > 0) style.maxWidth = n; break;
  }
}

/** Before the name of another declaration. */
const SEVERAL = /\s+(?=(?:(?:background|line|font)color|line(?:thickness|style)|font(?:size|name|style)|horizontalalignment|padding|margin|roundcorner|maximumwidth)\s+\S)/i;

/** Every declaration with the selectors around it, outermost first. */
function* declarations(source: string): Generator<{ path: string[]; name: string; value: string }> {
  for (const block of source.matchAll(/<style>([\s\S]*?)<\/style>/gi)) {
    const path: string[] = [];
    const css = block[1]!.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(?:'|\/\/).*$/gm, '')
      .replace(/([{}])/g, '\n$1\n').replace(/([^\n{}]+)\n\s*\{/g, '$1 {');
    for (const line of css.split(/\r\n|\r|\n|;(?!\d)/)) {
      const text = line.trim();
      if (text.endsWith('{')) path.push(text.slice(0, -1).trim().toLowerCase());
      else if (text === '}') path.pop();
      else {
        const m = /^(\w+)\s*(?::|\s)\s*(\S.*)$/.exec(text);
        if (!m) continue;
        // Several declarations may share a line: `FontColor red FontStyle bold`.
        const parts = `${m[1]!} ${m[2]!}`.split(SEVERAL);
        for (const part of parts) {
          const cut = part.search(/\s/);
          if (cut > 0) yield { path: [...path], name: part.slice(0, cut), value: part.slice(cut).trim() };
        }
      }
    }
  }
}

/**
 * Declarations keyed by the innermost selector, lower-cased (`network`,
 * `.red`). Declarations directly inside `xxxDiagram` or `root` are under `''`.
 */
export function readStyleBlocks(source: string): Map<string, BlockStyle> {
  const styles = new Map<string, BlockStyle>();
  for (const { path, name, value } of declarations(source)) {
    for (const raw of (path[path.length - 1] ?? '').split(',')) {
      const key = raw.trim().replace(/^(?:\w*diagram|root|element)$/, '');
      const style = styles.get(key) ?? {};
      apply(style, name, value);
      styles.set(key, style);
    }
  }
  return styles;
}

/** A declaration block; every selector must match for it to apply. */
export interface StyleRule {
  selectors: string[];
  style: BlockStyle;
}

/** The style blocks as rules, in source order. */
export function readStyleRules(source: string): StyleRule[] {
  return [...declarations(source)].flatMap(({ path, name, value }) => {
    const style: BlockStyle = {};
    apply(style, name, value);
    // `a, b { c { … } }` stands for `a { c { … } }` and `b { c { … } }`.
    return path.reduce<string[][]>((all, level) =>
      all.flatMap((before) => level.split(',').map((one) => [...before, ...one.trim().split(/\s+/)])), [[]])
      .map((selectors) => ({ selectors, style }));
  });
}

/** What a rule is matched against. */
export interface StyleSubject {
  /** `node`, `arrow`, `rootnode`, …, and the name of the diagram (`wbsdiagram`). */
  tags: string[];
  depth?: number;
  classes?: string[];
  /** Classes of the elements this one belongs to, reached with `.name *`. */
  inherited?: string[];
}

/** The style of an element. Classes count more than depths, those more than names. */
export function resolveStyle(rules: StyleRule[], subject: StyleSubject): BlockStyle {
  const hits = rules.flatMap(({ selectors, style }) => {
    let weight = 0;
    const deep = selectors.includes('*');
    for (const s of selectors) {
      if (s === '*' || s === 'root' || s === 'element') continue;
      const depth = /^(\w*):depth\((\d+)\)$/.exec(s);
      if (depth && Number(depth[2]) === subject.depth && (!depth[1] || subject.tags.includes(depth[1]))) weight += 100;
      else if (s.startsWith('.') && (subject.classes?.includes(s.slice(1)) || (deep && subject.inherited?.includes(s.slice(1))))) weight += 1000;
      // The name of the diagram is only where a rule is written.
      else if (subject.tags.includes(s)) weight += s.endsWith('diagram') ? 0 : 1;
      else return [];
    }
    return [{ weight, style }];
  });
  return Object.assign({}, ...hits.sort((a, b) => a.weight - b.weight).map((h) => h.style)) as BlockStyle;
}
