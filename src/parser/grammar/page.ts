/** The lines around a grammar: title, legend, styles, settings and comments. */
import { extractPage, type PageElements } from '../common/page.js';
import { cssColor } from '../common/source.js';
import { readStyleRules, type StyleRule } from '../common/style-block.js';

export interface GrammarPage {
  title: string;
  page?: PageElements;
  styles?: StyleRule[];
  background?: string;
}

const MARK = '\u0001';

/** `isBody` tells lines of the grammar from others; it is asked in order. */
export function readGrammarPage(
  source: string, styling: string, isBody: (line: string) => boolean,
): { head: GrammarPage; body: string } {
  const blank = (s: string): string => s.replace(/[^\n]/g, '');
  const marked = source
    .replace(/<style>[\s\S]*?<\/style>/gi, blank).replace(/^[ \t]*skinparam\b[^\n{]*\{[^}]*\}/gim, blank)
    .split(/\r\n|\r|\n/).map((l) => (isBody(l.trim()) ? MARK + l : l)).join('\n');
  const { page, source: rest } = extractPage(marked);
  for (const item of Object.values(page) as Array<{ text: string }>) item.text = item.text.split(MARK).join('');
  const lines = rest.split('\n').map((l) =>
    (l.startsWith(MARK) ? l.slice(1) : /^\s*(?:@(?:start|end)\w+|(?:skinparam|hide|show|scale)\s|!|')/i.test(l) ? '' : l));
  const paint = /^\s*skinparam\s+backgroundcolor\s+(\S+)\s*$/im.exec(source)?.[1];
  const styles = readStyleRules(styling);
  return {
    head: {
      title: page.title?.text ?? '',
      ...(Object.keys(page).length > 0 ? { page } : {}), ...(styles.length > 0 ? { styles } : {}),
      ...(paint ? { background: cssColor(paint) } : {}),
    },
    body: lines.join('\n'),
  };
}
