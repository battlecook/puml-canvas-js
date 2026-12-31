/**
 * Text around a diagram: title, header, footer, caption and legend. The same
 * directives work in every diagram type.
 */
import { expandNewlines } from './source.js';

export type HorizontalSide = 'left' | 'center' | 'right';

export interface PageText {
  text: string;
  align?: HorizontalSide;
}

/** `skinparam LegendBackgroundColor` and the like. */
export interface LegendLook {
  fill?: string;
  stroke?: string;
  text?: string;
}

export interface PageElements {
  title?: PageText;
  header?: PageText;
  footer?: PageText;
  caption?: PageText;
  legend?: PageText & { top?: boolean; look?: LegendLook };
  /** Frame around the whole diagram, with this label. */
  mainframe?: PageText;
}

/** Bodies whose rows may start with `title` or `header` themselves. */
const BODY = /^\s*(?:(?:abstract\s+)?(?:class|interface|enum|annotation|entity|struct|record|protocol|exception|metaclass|abstract)|object|map|json|table)\b.*\{\s*$/i;

const TITLE = /^(title|caption|mainframe)(?:\s*:\s*|\s+)(\S.*)$/i;
const EDGE = /^(?:(left|right|center)\s+)?(header|footer)(?:\s*:\s*|\s+)(\S.*)$/i;
const LEGEND = /^legend((?:\s+(?:left|right|center|top|bottom))*)$/i;
const BLOCK = /^(?:(left|right|center)\s+)?(title|header|footer|caption)$/i;

/** Take the page directives out of a source; line count is preserved. */
export function extractPage(source: string): { page: PageElements; source: string } {
  const page: PageElements = {};
  const lines = source.split(/\r\n|\r|\n/);
  const set = (key: string, text: string, align?: string): void => {
    page[key.toLowerCase() as 'title'] = {
      text: expandNewlines(text), ...(align ? { align: align.toLowerCase() as HorizontalSide } : {}),
    };
  };
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!.trim();
    if (BODY.test(text)) {
      for (let depth = 1; depth > 0 && i + 1 < lines.length;) {
        const row = lines[++i]!.trim();
        depth += (row.match(/\{/g) ?? []).length - (row.match(/\}/g) ?? []).length;
      }
      continue;
    }
    const legend = LEGEND.exec(text);
    const block = legend ?? BLOCK.exec(text);
    if (block) {
      const key = legend ? 'legend' : block[2]!;
      const end = new RegExp(String.raw`^end\s*${key}$`, 'i');
      const close = lines.findIndex((l, j) => j > i && end.test(l.trim()));
      // Without its terminator the word is an ordinary name.
      if (close < 0) continue;
      const align = legend ? /left|right|center/i.exec(legend[1]!)?.[0] : block[1];
      set(key, lines.slice(i + 1, close).map((l) => l.trim()).join('\n'), align);
      if (legend && /top/i.test(legend[1]!)) page.legend!.top = true;
      lines.fill('', i, close + 1);
      i = close;
      continue;
    }
    const title = TITLE.exec(text);
    const edge = EDGE.exec(text);
    if (title) set(title[1]!, title[2]!);
    else if (edge) set(edge[2]!, edge[3]!, edge[1]);
    if (title || edge) lines[i] = '';
  }
  return { page, source: lines.join('\n') };
}
