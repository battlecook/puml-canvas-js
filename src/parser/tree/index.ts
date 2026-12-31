import type { TreeLink, TreeNode } from '../../ast/tree.js';
import { extractPage, type PageElements } from '../common/page.js';
import { cssColor, expandNewlines, stripNonContent } from '../common/source.js';
import { readStyleRules, type StyleRule } from '../common/style-block.js';

/**
 * A marker (`**`, `++-`, `##`), then in any order `_`, `<`, `>`, `[#color]` and
 * `(id)`, then the text. `:` starts a text that ends with `;`.
 */
const NODE = /^([*+\-#]+)((?:_|[<>]|\[#[^\]]+\]|\(\w+\))*)(?:\s*(:)(.*)|\s+(.*)|)$/;
const LINK = /^("[^"]+"|[\w.]+)\s*(<)?([-.]+)(?:\[[^\]]*\])?(?:(?:left|right|up|down|[lrud])?[-.]+)?(>)?\s*("[^"]+"|[\w.]+)((?:\s*(?:<<[^>]+>>|#\w+))*)\s*$/;
const CLASSES = /\s*((?:<<[^<>]+>>\s*)+)$/;

export interface TreeParseResult {
  title: string;
  root: TreeNode | null;
  roots: TreeNode[];
  links: TreeLink[];
  vertical: boolean;
  styles: StyleRule[];
  background?: string;
  page: PageElements;
}

const classNames = (text: string): string[] =>
  [...text.matchAll(/<<([^<>]+)>>/g)].map((m) => m[1]!.trim().toLowerCase());
const unquote = (s: string): string => s.replace(/^"(.*)"$/, '$1');

/** `severalRoots`: another node on the level of the first starts another tree. */
export function parseTree(source: string, severalRoots = false): TreeParseResult {
  const { page, source: text } = extractPage(stripNonContent(source));
  const lines = text.split('\n');
  const roots: TreeNode[] = [];
  const links: TreeLink[] = [];
  /** The nodes the next one may belong to. */
  const stack: Array<{ node: TreeNode; depth: number }> = [];
  let vertical = false;
  let mirrored = false;
  let left = false;
  let background: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.trim();
    if (!line || /^['@!]/.test(line)) continue;

    const m = NODE.exec(line);
    if (!m) {
      const direction = /^(top to bottom|left to right|right to left|bottom to top)\s+direction\b/i.exec(line);
      if (direction) {
        vertical = /top/i.test(direction[1]!);
        mirrored = /^(?:right|bottom)/i.test(direction[1]!);
      }
      const side = /(?:^|\s)(left|right)\s+side$/i.exec(line);
      if (side) {
        left = /left/i.test(side[1]!);
        // Said together with a direction, only the side counts.
        if (direction) vertical = false;
      }
      const paint = /^skinparam\s+backgroundcolor\s+(\S+)$/i.exec(line);
      if (paint) background = cssColor(paint[1]!);
      const link = LINK.exec(line);
      if (link && (link[2] || link[4])) {
        const [from, to] = [unquote(link[1]!), unquote(link[5]!)];
        const color = /#(\w+)\s*$/.exec(link[6]!.replace(/<<[^>]*>>/g, ''))?.[1];
        const classes = classNames(link[6]!);
        links.push({
          ...(link[4] ? { from, to } : { from: to, to: from }),
          ...(color ? { color: cssColor(color) } : {}), ...(classes.length > 0 ? { classes } : {}),
          ...(link[3]!.includes('.') ? { dashed: true } : {}),
        });
      }
      continue;
    }

    const [, marker = '', flags = ''] = m;
    let body = (m[4] ?? m[5] ?? '').trim();
    let classes: string[] = [];
    const takeClasses = (t: string): string => t.replace(CLASSES, (_, names: string) => {
      classes = classNames(names);
      return '';
    });
    if (m[3]) {
      // Up to a line that ends with `;`, with classes possibly behind it.
      const parts = [m[4]!];
      const done = (t: string): boolean => /;\s*(?:<<[^<>]+>>\s*)*$/.test(t);
      while (!done(parts[parts.length - 1]!) && i + 1 < lines.length && !/^@end/i.test(lines[i + 1]!.trim())) parts.push(lines[++i]!);
      const indent = Math.min(...parts.slice(1).filter((p) => p.trim()).map((p) => /^\s*/.exec(p)![0].length));
      body = takeClasses(parts.map((p, k) => (k === 0 ? p.trimStart() : p.slice(Number.isFinite(indent) ? indent : 0))).join('\n').trimEnd())
        .replace(/;\s*$/, '');
    }
    body = expandNewlines(takeClasses(body));
    const named = /^"([^"]*)"\s+as\s+(\w+)$/.exec(body);
    if (named) body = named[1]!;

    // A single marker may show its level by indentation instead.
    const indent = marker.length === 1 ? raw.replace(/\t/g, '    ').search(/\S/) : 0;
    const depth = marker.length + indent / 1000;
    while (stack.length > 0 && stack[stack.length - 1]!.depth >= depth && (severalRoots || stack.length > 1)) stack.pop();
    const parent = stack[stack.length - 1]?.node;

    const node: TreeNode = { text: body, children: [] };
    if (parent) {
      const end = marker[marker.length - 1];
      if (flags.includes('<') || end === '-' || mirrored) node.side = 'left';
      else if (flags.includes('>') || end === '+') node.side = 'right';
      else if (left) node.side = 'left';
      parent.children.push(node);
    } else roots.push(node);
    const color = /\[#([^\]]+)\]/.exec(flags)?.[1];
    const id = named?.[2] ?? /\((\w+)\)/.exec(flags)?.[1];
    if (/_/.test(flags.replace(/\([^)]*\)|\[[^\]]*\]/g, ''))) node.boxless = true;
    if (color) node.color = cssColor(color);
    if (classes.length > 0) node.classes = classes;
    if (id) node.id = id;
    stack.push({ node, depth });
  }
  return {
    title: page.title?.text ?? '', root: roots[0] ?? null, roots, links, vertical, page,
    styles: readStyleRules(source), ...(background ? { background } : {}),
  };
}
