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
    case 'fontstyle': style.bold = /bold/i.test(value); break;
  }
}

/**
 * Declarations keyed by the innermost selector, lower-cased (`network`,
 * `.red`). Declarations directly inside `xxxDiagram` or `root` are under `''`.
 */
export function readStyleBlocks(source: string): Map<string, BlockStyle> {
  const styles = new Map<string, BlockStyle>();
  for (const block of source.matchAll(/<style>([\s\S]*?)<\/style>/gi)) {
    const path: string[] = [];
    const css = block[1]!.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*'.*$/gm, '')
      .replace(/([{}])/g, '\n$1\n').replace(/([^\n{}]+)\n\s*\{/g, '$1 {');
    for (const line of css.split(/\r\n|\r|\n|;(?!\d)/)) {
      const text = line.trim();
      if (text.endsWith('{')) path.push(text.slice(0, -1).trim().toLowerCase());
      else if (text === '}') path.pop();
      else {
        const m = /^(\w+)\s*(?::|\s)\s*(\S.*)$/.exec(text);
        if (!m) continue;
        for (const raw of (path[path.length - 1] ?? '').split(',')) {
          const key = raw.trim().replace(/^(?:\w*diagram|root|element)$/, '');
          const style = styles.get(key) ?? {};
          apply(style, m[1]!, m[2]!);
          styles.set(key, style);
        }
      }
    }
  }
  return styles;
}
