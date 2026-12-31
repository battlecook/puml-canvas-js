import type { NwdiagAst, NwdiagGroup, NwdiagLink, NwdiagNetwork, NwdiagNodeStyle, NwdiagTopNode } from '../../ast/nwdiag.js';
import { extractPage } from '../common/page.js';
import { expandNewlines, stripNonContent } from '../common/source.js';
import { readStyleBlocks } from '../common/style-block.js';

const ID = String.raw`"[^"]+"|[^\s"\[\]{}=;,]+`;
const PROPERTY = /^([\w-]+)\s*=\s*([\s\S]+)$/;
const NODE = new RegExp(String.raw`^(${ID})\s*(?:\[([\s\S]*)\])?$`);
const LINK = new RegExp(String.raw`^(?:${ID})(?:\s*--\s*(?:${ID}))+\s*(?:\[[\s\S]*\])?$`);

const unquote = (s: string): string => s.trim().replace(/^"([\s\S]*)"$/, '$1');

/**
 * Split into statements. `;`, a newline and braces all end one; quotes and
 * `[...]` may span any of them. Opening braces stay with their statement.
 */
function statements(source: string): string[] {
  const out: string[] = [];
  let buf = '';
  let quoted = false;
  let depth = 0;
  const flush = (): void => {
    if (buf.trim()) out.push(buf.trim());
    buf = '';
  };
  for (const c of source) {
    if (c === '"') quoted = !quoted;
    // An unterminated quote must not swallow the rest of the source.
    if (c === '\n' && depth === 0) quoted = false;
    if (!quoted) {
      if (c === '[') depth++;
      else if (c === ']') depth = Math.max(0, depth - 1);
      else if (depth === 0 && (c === '\n' || c === ';')) {
        flush();
        continue;
      } else if (depth === 0 && c === '{') {
        buf += c;
        flush();
        continue;
      } else if (depth === 0 && c === '}') {
        flush();
        out.push('}');
        continue;
      }
    }
    buf += c;
  }
  flush();
  // `network x` with its brace on the next line.
  return out.reduce<string[]>((acc, s) => {
    if (s === '{' && acc.length > 0 && !/[{}]$/.test(acc[acc.length - 1]!)) acc[acc.length - 1] += ' {';
    else acc.push(s);
    return acc;
  }, []);
}

function attributes(text: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of (text ?? '').matchAll(/([\w-]+)\s*=\s*("[^"]*"|[^,\]]+)/g)) out.set(m[1]!.toLowerCase(), unquote(m[2]!));
  return out;
}

export function parseNwdiag(source: string): NwdiagAst {
  const extracted = extractPage(source);
  const body = stripNonContent(extracted.source)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r\n|\r|\n/)
    .filter((l) => !/^\s*(?:'|\/\/|@|#|!|skinparam\b|scale\b|hide\b)/i.test(l))
    // Trailing comments, but not the `//` of a quoted URL.
    .map((l) => l.replace(/^((?:[^"/]|"[^"]*"|\/(?!\/))*)\s\/\/.*$/, '$1'))
    .join('\n');

  const networks: NwdiagNetwork[] = [];
  const nodes: NwdiagTopNode[] = [];
  const links: NwdiagLink[] = [];
  const groups: NwdiagGroup[] = [];
  const order: NonNullable<NwdiagAst['order']> = [];
  const nodeStyles = new Map<string, NwdiagNodeStyle>();
  const stack: Array<{ network?: NwdiagNetwork; group?: NwdiagGroup }> = [];

  const describe = (id: string, attrs: Map<string, string>): void => {
    const style = nodeStyles.get(id) ?? {};
    const shape = attrs.get('shape');
    const description = attrs.get('description') ?? attrs.get('label');
    const color = attrs.get('color');
    if (shape) style.shape = shape.toLowerCase();
    if (description !== undefined) style.description = expandNewlines(description);
    if (color) style.color = color;
    if (Object.keys(style).length > 0) nodeStyles.set(id, style);
  };

  for (const text of statements(body)) {
    if (text === '}') {
      stack.pop();
      continue;
    }
    if (text.endsWith('{')) {
      const [, word, name = ''] = /^(\w*)\s*([\s\S]*?)\s*\{$/.exec(text)!;
      const outer = stack[stack.length - 1];
      if (/^network$/i.test(word!)) {
        const network: NwdiagNetwork = { id: unquote(name) || `auto_${networks.length}`, name: unquote(name), nodes: [] };
        order.push({ network: networks.length });
        networks.push(network);
        stack.push({ network });
      } else if (/^group$/i.test(word!)) {
        const group: NwdiagGroup = { name: unquote(name), nodes: [] };
        groups.push(group);
        // A group inside a network also adds its nodes to that network.
        stack.push({ ...(outer?.network ? { network: outer.network } : {}), group });
      } else stack.push({});
      continue;
    }

    const { network, group } = stack[stack.length - 1] ?? {};
    const property = PROPERTY.exec(text);
    if (property && !text.includes('[')) {
      const value = unquote(property[2]!);
      const key = property[1]!.toLowerCase();
      if (group) {
        if (key === 'color') group.color = value;
        if (key === 'description' || key === 'label') group.description = expandNewlines(value);
      } else if (network) {
        if (key === 'address') network.address = value;
        if (key === 'color') network.color = value;
        if (key === 'description' || key === 'label') network.name = expandNewlines(value);
        if (key === 'width') network.full = value.toLowerCase() === 'full';
      }
      continue;
    }
    if (LINK.test(text)) {
      const ids = text.replace(/\[[\s\S]*\]$/, '').split(/\s*--\s*/).map(unquote);
      for (let i = 1; i < ids.length; i++) {
        order.push({ link: links.length });
        links.push({ from: ids[i - 1]!, to: ids[i]! });
      }
      continue;
    }
    const node = NODE.exec(text);
    if (!node) continue;
    const id = unquote(node[1]!);
    const attrs = attributes(node[2]);
    const address = attrs.get('address');
    describe(id, attrs);
    if (group && !group.nodes.includes(id)) group.nodes.push(id);
    if (network) {
      const known = network.nodes.find((n) => n.id === id);
      if (!known) network.nodes.push({ id, ...(address ? { address } : {}) });
      else if (address) known.address = address;
    } else if (!group) {
      const shape = attrs.get('shape');
      nodes.push({ id, ...(shape ? { shape } : {}), ...(address ? { address } : {}) });
    }
  }

  const styles = readStyleBlocks(source);
  const ast: NwdiagAst = { kind: 'nwdiag', networks, order };
  if (nodes.length > 0) ast.nodes = nodes;
  if (links.length > 0) ast.links = links;
  if (groups.length > 0) ast.groups = groups;
  if (nodeStyles.size > 0) ast.nodeStyles = Object.fromEntries(nodeStyles);
  if (styles.size > 0) ast.styles = Object.fromEntries(styles);
  if (Object.keys(extracted.page).length > 0) ast.page = extracted.page;
  return ast;
}
