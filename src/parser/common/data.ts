/** What JSON and YAML diagrams have in common, and the reader for JSON values. */
import type { DataAst, DataNode } from '../../ast/data.js';
import { extractPage } from './page.js';
import { cssColor, stripNonContent } from './source.js';
import { readStyleRules } from './style-block.js';

type Scalar = Extract<DataNode, { kind: 'scalar' }>;

export const scalar = (text: string, type: Scalar['type'] = 'string'): Scalar => ({ kind: 'scalar', type, text });

/** The value as plain JavaScript. Of repeated keys the last one counts. */
export function plainValue(node: DataNode): unknown {
  if (node.kind === 'array') return node.items.map(plainValue);
  if (node.kind === 'object') return Object.fromEntries(node.entries.map((e) => [e.key, plainValue(e.value)]));
  switch (node.type) {
    case 'number': return Number(node.text);
    case 'boolean': return /^true$/i.test(node.text);
    case 'null': return null;
    default: return node.text;
  }
}

const TOKEN = /\s*(?:([{}[\],:])|("(?:[^"\\]|\\[\s\S])*")|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\w.])|(true|false)\b|(null)\b)/y;

/** Read a JSON text; throws a `SyntaxError` when it is not one. */
export function readJson(text: string): DataNode {
  let pos = 0;
  const fail = (at: number): never => {
    const rest = text.slice(at).trimStart();
    const line = text.slice(0, text.length - rest.length).split('\n').length;
    throw new SyntaxError(rest ? `Unexpected "${rest.split('\n')[0]!.slice(0, 20)}" in line ${line}` : 'Unexpected end of the data');
  };
  const next = (): RegExpExecArray => {
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(text) ?? fail(pos);
    pos = TOKEN.lastIndex;
    return m;
  };
  const string = (quoted: string, at: number): string => {
    try {
      // Line breaks and tabs inside a text are accepted.
      return JSON.parse(quoted.replace(/[\u0000-\u001f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)) as string;
    } catch {
      return fail(at);
    }
  };
  /** Items up to `close`; `item` reads one that starts with the token given. */
  const list = (close: string, item: (first: RegExpExecArray, at: number) => void): void => {
    for (let first = true; ; first = false) {
      let at = pos;
      let m = next();
      if (first && m[1] === close) return;
      if (!first) {
        if (m[1] === close) return;
        if (m[1] !== ',') fail(at);
        at = pos;
        m = next();
      }
      item(m, at);
    }
  };
  const value = (m: RegExpExecArray, at: number): DataNode => {
    if (m[2] !== undefined) return scalar(string(m[2], at));
    if (m[3] !== undefined) return scalar(m[3], 'number');
    if (m[4] !== undefined) return scalar(m[4], 'boolean');
    if (m[5] !== undefined) return scalar(m[5], 'null');
    if (m[1] === '[') {
      const items: DataNode[] = [];
      list(']', (t, a) => items.push(value(t, a)));
      return { kind: 'array', items };
    }
    if (m[1] === '{') {
      const entries: Array<{ key: string; value: DataNode }> = [];
      list('}', (t, a) => {
        if (t[2] === undefined) fail(a);
        const key = string(t[2]!, a);
        const colon = pos;
        if (next()[1] !== ':') fail(colon);
        const from = pos;
        entries.push({ key, value: value(next(), from) });
      });
      return { kind: 'object', entries };
    }
    return fail(at);
  };
  const root = value(next(), 0);
  if (text.slice(pos).trim()) fail(pos);
  return root;
}

/** Everything but the value itself, which `read` makes of the remaining lines. */
export function parseData(source: string, styling: string, read: (body: string) => DataNode): DataAst {
  // `title: x` and indented lines belong to the data.
  const marked = stripNonContent(source).split('\n')
    .map((l) => (/^(?:\s|\w+\s*:)/.test(l) ? `\u0001${l}` : l)).join('\n');
  const { page, source: rest } = extractPage(marked);
  for (const item of Object.values(page) as Array<{ text: string }>) item.text = item.text.replace(/\u0001\s*/g, '');

  const highlights: string[][] = [];
  const highlightClassNames: Array<string | undefined> = [];
  let background = undefined as string | undefined;
  const body = rest.replace(/\u0001/g, '').split('\n').map((raw) => {
    const line = raw.trim();
    if (/^#highlight\b/i.test(line)) {
      const path = [...line.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
      if (path.length > 0) {
        highlights.push(path);
        highlightClassNames.push(/<<\s*([^<>]+?)\s*>>\s*$/.exec(line)?.[1]!.toLowerCase());
      }
      return '';
    }
    const paint = /^skinparam\s+backgroundcolor\s+(\S+)$/i.exec(line);
    if (paint) background = cssColor(paint[1]!);
    return /^(?:@(?:start|end)\w+|skinparam\s|hide\s|show\s|scale\s|!|')/i.test(line) ? '' : raw;
  }).join('\n');

  const styles = readStyleRules(styling);
  const ast: DataAst = {
    title: page.title?.text ?? '', data: null, highlights, highlightClassNames, parseError: '',
    ...(styles.length > 0 ? { styles } : {}), ...(background ? { background } : {}),
    ...(Object.keys(page).length > 0 ? { page } : {}),
  };
  try {
    ast.root = read(body);
    ast.data = plainValue(ast.root);
  } catch (e) {
    ast.parseError = e instanceof Error ? e.message : String(e);
  }
  return ast;
}
