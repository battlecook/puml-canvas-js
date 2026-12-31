import type { DataNode } from '../../ast/data.js';
import type { YamlAst } from '../../ast/yaml.js';
import { parseData, scalar } from '../common/data.js';

interface PreLine {
  text: string;
  indent: number;
  content: string;
}

interface State {
  lines: PreLine[];
  pos: number;
  anchors: Map<string, DataNode>;
}

type Entry = { key: string; value: DataNode };

const nothing = (): DataNode => scalar('', 'null');

/** `styling` is where styles are read from, when `source` had them removed. */
export function parseYaml(source: string, styling = source): YamlAst {
  return { kind: 'yaml', ...parseData(source, styling, readYaml) };
}

function readYaml(body: string): DataNode {
  const lines = preprocess(body.split('\n'));
  if (lines.length === 0) throw new Error('no data');
  const state: State = { lines, pos: 0, anchors: new Map() };
  const only = lines[0]!.content;
  // A document may be a single value.
  if (lines.length === 1 && !isSequenceStart(only) && findMapColon(only) === -1) {
    state.pos = 1;
    return parseInlineValue(state, only, 0);
  }
  const root = parseValueBlock(state, lines[0]!.indent);
  const rest = state.lines[state.pos];
  if (rest) throw new Error(`unexpected line: ${rest.content}`);
  return root;
}

function preprocess(lines: string[]): PreLine[] {
  const out: PreLine[] = [];
  for (const raw of lines) {
    const stripped = stripComment(raw);
    const content = stripped.replace(/\s+$/, '');
    if (content.trim() === '') continue;
    const indent = leadingSpaces(content);
    out.push({ text: content, indent, content: content.slice(indent) });
  }
  return out;
}

function stripComment(line: string): string {
  let inQ: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '\\' && inQ === '"') { i++; continue; }
      if (c === inQ) inQ = null;
    } else {
      if (c === '"' || c === "'") inQ = c;
      else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]!))) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

function leadingSpaces(line: string): number {
  let n = 0;
  while (n < line.length && line[n] === ' ') n++;
  return n;
}

function parseValueBlock(state: State, minIndent: number): DataNode {
  const line = state.lines[state.pos];
  if (!line || line.indent < minIndent) return nothing();
  if (isSequenceStart(line.content)) {
    return parseSequenceBlock(state, line.indent);
  }
  return parseMappingBlock(state, line.indent);
}

function isSequenceStart(content: string): boolean {
  return content === '-' || content.startsWith('- ');
}

function parseMappingBlock(state: State, indent: number): DataNode {
  const own: Entry[] = [];
  while (state.pos < state.lines.length) {
    const line = state.lines[state.pos]!;
    if (line.indent !== indent || isSequenceStart(line.content)) break;
    own.push(parseMapEntry(state, line, indent));
  }
  return merged(own);
}

/** `<<: *a` brings in the entries of `a` that are not given; they come first. */
function merged(own: Entry[]): DataNode {
  const sources = own.filter((e) => e.key === '<<')
    .flatMap(({ value }) => (value.kind === 'array' ? value.items : [value]))
    .flatMap((v) => (v.kind === 'object' ? v.entries : []));
  const entries = own.filter((e) => e.key !== '<<');
  if (sources.length === 0) return { kind: 'object', entries };
  const all = new Map<string, DataNode>();
  for (const e of sources) if (!all.has(e.key)) all.set(e.key, e.value);
  for (const e of entries) all.set(e.key, e.value);
  return { kind: 'object', entries: [...all].map(([key, value]) => ({ key, value })) };
}

function parseMapEntry(
  state: State,
  line: PreLine,
  indent: number,
): Entry {
  const colonIdx = findMapColon(line.content);
  if (colonIdx === -1) {
    throw new Error(`expected 'key: value' at line starting with: ${line.content}`);
  }
  const keyRaw = line.content.slice(0, colonIdx).trim();
  const rest = line.content.slice(colonIdx + 1).trim();
  const key = unquoteScalar(keyRaw);
  state.pos++;

  if (rest === '') {
    if (state.pos < state.lines.length) {
      const next = state.lines[state.pos]!;
      // A list may stand below its key without being indented.
      if (next.indent > indent || (next.indent === indent && isSequenceStart(next.content))) {
        return { key, value: parseValueBlock(state, next.indent) };
      }
    }
    return { key, value: nothing() };
  }

  const value = parseInlineValue(state, rest, indent);
  return { key, value };
}

function parseSequenceBlock(state: State, indent: number): DataNode {
  const items: DataNode[] = [];
  while (state.pos < state.lines.length) {
    const line = state.lines[state.pos]!;
    if (line.indent !== indent || !isSequenceStart(line.content)) break;
    const after = line.content.slice(1);
    const text = after.trimStart();
    if (text === '') {
      state.pos++;
      items.push(parseValueBlock(state, indent + 1));
    } else if (isSequenceStart(text) || (!/^[[{|>]/.test(text) && findMapColon(text) !== -1)) {
      // `- a: 1` and `- - 1` start a block at the place of their text.
      const at = indent + 1 + after.length - text.length;
      state.lines[state.pos] = { text, indent: at, content: text };
      items.push(parseValueBlock(state, at));
    } else {
      state.pos++;
      items.push(parseInlineValue(state, text, indent));
    }
  }
  return { kind: 'array', items };
}

function parseInlineValue(state: State, text: string, currentIndent: number): DataNode {
  let t = text.trim();
  let anchorName: string | undefined;

  if (t.startsWith('&')) {
    const m = /^&(\S+)\s*(.*)$/.exec(t);
    if (m) {
      anchorName = m[1]!;
      t = (m[2] ?? '').trim();
    }
  }

  let value: DataNode;
  if (t === '') {
    if (state.pos < state.lines.length) {
      const next = state.lines[state.pos]!;
      if (next.indent > currentIndent) {
        value = parseValueBlock(state, next.indent);
      } else {
        value = nothing();
      }
    } else {
      value = nothing();
    }
  } else if (t.startsWith('*')) {
    const name = t.slice(1).trim();
    value = state.anchors.get(name) ?? scalar(`*${name}`);
  } else if (t.startsWith('[')) {
    value = parseFlow(t);
  } else if (t.startsWith('{')) {
    value = parseFlow(t);
  } else if (t.startsWith('|') || t.startsWith('>')) {
    value = scalar(readBlockScalar(state, currentIndent, t[0] as '|' | '>'));
  } else {
    value = parseScalar(t);
  }

  if (anchorName !== undefined) state.anchors.set(anchorName, value);
  return value;
}

function readBlockScalar(state: State, parentIndent: number, kind: '|' | '>'): string {
  const out: string[] = [];
  while (state.pos < state.lines.length) {
    const ln = state.lines[state.pos]!;
    if (ln.indent <= parentIndent) break;
    out.push(ln.content);
    state.pos++;
  }
  return kind === '|' ? out.join('\n') : out.join(' ');
}

function findMapColon(s: string): number {
  let inQ: '"' | "'" | null = null;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '\\' && inQ === '"') { i++; continue; }
      if (c === inQ) inQ = null;
      continue;
    }
    if (c === '"' || c === "'") { inQ = c; continue; }
    if (c === '[' || c === '{') { depth++; continue; }
    if (c === ']' || c === '}') { depth--; continue; }
    if (depth === 0 && c === ':') {
      const next = s[i + 1];
      if (next === undefined || next === ' ' || next === '\t') return i;
    }
  }
  return -1;
}

function unquoteScalar(raw: string): string {
  if (raw.length >= 2) {
    if (raw.startsWith('"') && raw.endsWith('"')) {
      return raw.slice(1, -1).replace(/\\(.)/g, (_, c) => {
        if (c === 'n') return '\n';
        if (c === 't') return '\t';
        if (c === 'r') return '\r';
        return c;
      });
    }
    if (raw.startsWith("'") && raw.endsWith("'")) {
      return raw.slice(1, -1).replace(/''/g, "'");
    }
  }
  return raw;
}

function parseScalar(text: string): DataNode {
  const t = text.trim();
  if (/^["']/.test(t)) return scalar(unquoteScalar(t));
  if (/^(?:~|null|Null|NULL|)$/.test(t)) return scalar(t, 'null');
  if (/^(?:true|True|TRUE|false|False|FALSE)$/.test(t)) return scalar(t, 'boolean');
  return scalar(t, /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(t) ? 'number' : 'string');
}

function parseFlow(text: string): DataNode {
  return parseFlowNode(tokenizeFlow(text), 0).value;
}

type FlowTok =
  | { kind: '['; }
  | { kind: ']'; }
  | { kind: '{'; }
  | { kind: '}'; }
  | { kind: ','; }
  | { kind: ':'; }
  | { kind: 'scalar'; text: string };

function tokenizeFlow(s: string): FlowTok[] {
  const out: FlowTok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '[' || c === ']' || c === '{' || c === '}' || c === ',') {
      out.push({ kind: c as '[' | ']' | '{' | '}' | ',' });
      i++;
      continue;
    }
    if (c === ':' && (s[i + 1] === undefined || /[\s,\]}]/.test(s[i + 1]!))) {
      out.push({ kind: ':' });
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c;
      const start = i;
      i++;
      while (i < s.length) {
        if (s[i] === '\\' && q === '"') { i += 2; continue; }
        if (s[i] === q) { i++; break; }
        i++;
      }
      out.push({ kind: 'scalar', text: s.slice(start, i) });
      continue;
    }
    let j = i;
    while (j < s.length && !/[\[\]{},]/.test(s[j]!) && !(s[j] === ':' && /[\s,\]}]/.test(s[j + 1] ?? ' '))) j++;
    if (j > i) {
      out.push({ kind: 'scalar', text: s.slice(i, j).trim() });
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

function parseFlowNode(tokens: FlowTok[], idx: number): { value: DataNode; idx: number } {
  const t = tokens[idx];
  if (!t) return { value: nothing(), idx };
  if (t.kind === '[') {
    const items: DataNode[] = [];
    idx++;
    while (idx < tokens.length && tokens[idx]!.kind !== ']') {
      const sub = parseFlowNode(tokens, idx);
      items.push(sub.value);
      idx = sub.idx;
      if (tokens[idx]?.kind === ',') idx++;
    }
    if (tokens[idx]?.kind === ']') idx++;
    return { value: { kind: 'array', items }, idx };
  }
  if (t.kind === '{') {
    const entries: Entry[] = [];
    idx++;
    while (idx < tokens.length && tokens[idx]!.kind !== '}') {
      const keyTok = tokens[idx];
      if (!keyTok || keyTok.kind !== 'scalar') { idx++; continue; }
      const key = unquoteScalar(keyTok.text);
      idx++;
      if (tokens[idx]?.kind === ':') idx++;
      const sub = parseFlowNode(tokens, idx);
      entries.push({ key, value: sub.value });
      idx = sub.idx;
      if (tokens[idx]?.kind === ',') idx++;
    }
    if (tokens[idx]?.kind === '}') idx++;
    return { value: merged(entries), idx };
  }
  if (t.kind === 'scalar') {
    return { value: parseScalar(t.text), idx: idx + 1 };
  }
  return { value: nothing(), idx: idx + 1 };
}
