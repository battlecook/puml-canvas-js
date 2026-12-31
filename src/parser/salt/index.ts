import type { SaltAst, SaltFrame, SaltGrid, SaltWidget } from '../../ast/salt.js';
import { extractPage } from '../common/page.js';
import { stripNonContent } from '../common/source.js';

const WRAPPER = /^@(?:start|end)\w+|^salt$/i;
const SETTING = /^(?:skinparam|scale|hide|show)\b/i;
const OPEN = /^\{(?:(T[!\-+#]?|S[I-]?)(?=\s|$)|([+^#!\-*/]))?\s*/;
const FRAMES: Record<string, SaltFrame> = {
  '+': 'box', '^': 'group', '#': 'cells', '!': 'columns', '-': 'rows', '*': 'menu', '/': 'tabs',
  S: 'scroll', SI: 'scroll-vertical', 'S-': 'scroll-horizontal',
  T: 'tree', 'T+': 'tree-box', 'T#': 'tree-cells', 'T!': 'tree-columns', 'T-': 'tree-rows',
};
const RULES = { '-': 'single', '=': 'double', '.': 'dotted', '~': 'thick' } as const;

/**
 * PlantUML Salt. A `{ … }` is a grid: `|` separates its cells, the end of a line
 * its rows, and a cell may be another grid. A line that ends with `|` goes on in
 * the next one.
 */
export function parseSalt(source: string): SaltAst {
  const all = stripNonContent(source).split(/\r\n|\r|\n/);
  // Texts of the form `title …` inside the drawing belong to it.
  const first = all.findIndex((l) => /^\s*\{/.test(l));
  const closing = all.reduce((found, l, i) => (/\}\s*$/.test(l) ? i : found), -1);
  // Without an end everything belongs to the drawing.
  const last = closing >= first ? closing : all.length - 1;
  const { page, source: outside } = extractPage(all.map((l, i) => (first >= 0 && i >= first && i <= last ? '' : l)).join('\n'));
  const lines = first >= 0 ? all.slice(first, last + 1) : outside.split('\n');

  const root: SaltGrid = { kind: 'grid', frame: 'none', rows: [] };
  const pictures: Record<string, string[]> = {};
  /** Grids that are open, with the row being filled. */
  const stack: Array<{ grid: SaltGrid; row: SaltWidget[] }> = [{ grid: root, row: [] }];
  const top = () => stack[stack.length - 1]!;
  const add = (w: SaltWidget): void => {
    const { grid, row } = top();
    if (row.length === 0) grid.rows.push(row);
    row.push(w);
  };

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!.trim();
    if (!text || text.startsWith("'") || WRAPPER.test(text) || (stack.length === 1 && SETTING.test(text))) continue;
    const cells = splitCells(text);
    for (const [c, cell] of cells.entries()) {
      let rest = cell.trim();
      if (!rest) {
        // A bar at either end of a line only separates.
        if (c > 0 && c < cells.length - 1) add({ kind: 'empty' });
        continue;
      }
      for (let m: RegExpExecArray | null; (m = OPEN.exec(rest));) {
        const mark = m[1] ?? m[2] ?? '';
        const grid: SaltGrid = { kind: 'grid', frame: FRAMES[mark] ?? 'none', rows: [] };
        add(grid);
        stack.push({ grid, row: [] });
        rest = rest.slice(m[0].length);
        if (mark === '^') {
          const title = /^"([^"]*)"\s*(.*)$/.exec(rest);
          grid.title = title ? title[1]! : rest;
          rest = title ? title[2]! : '';
        }
        // Tabs that start on a line of their own are stacked.
        if (mark === '/' && !rest && cells.length === 1) grid.frame = 'tabs-vertical';
      }
      let closed = 0;
      while (rest.endsWith('}') && closed < stack.length - 1) {
        rest = rest.slice(0, -1).trimEnd();
        closed++;
      }
      const picture = /^<<\s*([\w.-]+)$/.exec(rest);
      const end = picture ? lines.findIndex((l, j) => j > i && l.trim().startsWith('>>')) : -1;
      if (picture && end > 0) {
        pictures[picture[1]!.toLowerCase()] = lines.slice(i + 1, end).map((l) => l.trim());
        add({ kind: 'picture', name: picture[1]!.toLowerCase() });
        // What follows `>>` goes on in the same row.
        const tail = lines[end]!.trim().slice(2).replace(/^\s*\|/, '');
        for (const more of tail.trim() ? splitCells(tail) : []) add(widget(more.trim()));
        i = end;
      } else if (rest && rest !== '}') add(widget(rest));
      for (; closed > 0; closed--) stack.pop();
    }
    if (cells.length === 1 || cells[cells.length - 1]!.trim()) top().row = [];
  }

  const only = root.rows.length === 1 && root.rows[0]!.length === 1 ? root.rows[0]![0]! : undefined;
  return { kind: 'salt', grid: only?.kind === 'grid' ? only : root, pictures, page };
}

/** Split at `|`, except inside a quoted text. */
function splitCells(text: string): string[] {
  return text.replace(/(^|\|)(\s*"[^"]*")/g, (_, bar: string, quoted: string) => bar + quoted.replace(/\|/g, '\0'))
    .split('|').map((cell) => cell.replace(/\0/g, '|'));
}

function widget(text: string): SaltWidget {
  let m: RegExpExecArray | null;
  if (text === '.') return { kind: 'empty' };
  if (text === '*') return { kind: 'span' };
  if ((m = /^(--|==|\.\.|~~)(?:[-=.~]*|(.+)\1)$/.exec(text)) && (m[2] || new Set(text).size === 1)) {
    return { kind: 'rule', style: RULES[text[0] as keyof typeof RULES], ...(m[2] ? { label: m[2].trim() } : {}) };
  }
  if ((m = /^"(.*)"$/.exec(text))) return { kind: 'textfield', text: m[1]! };
  if ((m = /^\^(.*?)\^+$/.exec(text))) {
    const [label = '', ...items] = m[1]!.split('^^');
    return { kind: 'droplist', label, items: items.filter(Boolean) };
  }
  if ((m = /^\(\s*(x?)\s*\)\s*(.*)$/i.exec(text))) return { kind: 'radio', checked: m[1] !== '', label: m[2]! };
  if ((m = /^\[\s*(x?)\s*\]\s*(.*)$/i.exec(text))) return { kind: 'checkbox', checked: m[1] !== '', label: m[2]! };
  if ((m = /^\[(.*)\]$/.exec(text))) return { kind: 'button', label: m[1]! };
  if ((m = /^<<\s*([\w.-]+)\s*>>$/.exec(text))) return { kind: 'picture', name: m[1]!.toLowerCase() };
  return { kind: 'text', text };
}
