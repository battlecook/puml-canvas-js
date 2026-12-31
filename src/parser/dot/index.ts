/** The DOT language of Graphviz. */
import type { DotAst, DotAttrs, DotCluster, DotEdge, DotHtml, DotNode } from '../../ast/dot.js';

interface Token { kind: 'id' | 'sign' | 'end'; text: string; html?: boolean; quoted?: boolean; line: number }

const WORD = /(?:[\p{L}_\u0080-\uffff][\p{L}\p{N}_\u0080-\uffff]*|-?(?:\.\d+|\d+(?:\.\d*)?))/uy;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  let line = 1;
  const push = (kind: Token['kind'], text: string, more: Partial<Token> = {}): void => { tokens.push({ kind, text, line, ...more }); };
  const skip = (to: number): void => {
    for (; at < to; at++) if (source[at] === '\n') line++;
  };
  while (at < source.length) {
    const c = source[at]!;
    const two = source.slice(at, at + 2);
    const lineStart = at === 0 || source[at - 1] === '\n';
    if (/\s/.test(c)) skip(at + 1);
    else if (two === '//' || (c === '#' && lineStart)) skip((source.indexOf('\n', at) + 1 || source.length + 1) - 1);
    else if (two === '/*') skip((source.indexOf('*/', at + 2) + 1 || source.length - 1) + 1);
    else if (c === '"') {
      const m = /"((?:[^"\\]|\\[\s\S])*)"/y;
      m.lastIndex = at;
      const found = m.exec(source);
      if (!found) throw new Error(`Line ${line}: string without end`);
      const text = found[1]!.replace(/\\\r?\n/g, '').replace(/\\"/g, '"');
      const [plus, before] = [tokens[tokens.length - 1], tokens[tokens.length - 2]];
      // `"a" + "b"` is one string.
      if (plus?.text === '+' && plus.kind === 'sign' && before?.quoted) {
        tokens.pop();
        before.text += text;
      } else push('id', text, { quoted: true });
      skip(m.lastIndex);
    } else if (c === '<') {
      let depth = 0;
      let end = at;
      do {
        if (source[end] === '<') depth++;
        else if (source[end] === '>') depth--;
        end++;
      } while (depth > 0 && end < source.length);
      if (depth > 0) throw new Error(`Line ${line}: "<" without end`);
      push('id', source.slice(at + 1, end - 1), { html: true });
      skip(end);
    } else if (two === '->' || two === '--') {
      push('sign', two);
      at += 2;
    } else {
      WORD.lastIndex = at;
      const word = WORD.exec(source)?.[0];
      if (word) push('id', word);
      else if (/[{}[\];,=:+]/.test(c)) push('sign', c);
      else throw new Error(`Line ${line}: unexpected ${c}`);
      at += word?.length ?? 1;
    }
  }
  push('end', '');
  return tokens;
}

/** Defaults and members while inside of a pair of braces. */
interface Scope {
  node: DotAttrs;
  edge: DotAttrs;
  /** Attributes of the graph, subgraph or cluster itself. */
  own: DotAttrs;
  cluster?: string;
  members: Set<string>;
}

class Reader {
  private pos = 0;
  private strict = false;
  private readonly nodes = new Map<string, DotNode>();
  private readonly clusters = new Map<string, DotCluster>();
  private readonly seen = new Map<string, DotEdge>();
  readonly ast: DotAst = {
    kind: 'dot', title: '', name: '', directed: false, attrs: {}, nodes: [], edges: [], clusters: [], ranks: [],
  };

  constructor(private readonly tokens: Token[]) {}

  private get next(): Token { return this.tokens[this.pos]!; }
  private is(text: string): boolean { return this.next.kind === 'sign' && this.next.text === text; }
  private isWord(word: string): boolean {
    return this.next.kind === 'id' && !this.next.quoted && !this.next.html && this.next.text.toLowerCase() === word;
  }
  private take(text: string): boolean {
    if (!this.is(text)) return false;
    this.pos++;
    return true;
  }
  private fail(): never {
    throw new Error(`Line ${this.next.line}: unexpected ${this.next.kind === 'end' ? 'end' : this.next.text}`);
  }
  private id(): Token {
    if (this.next.kind !== 'id') this.fail();
    return this.tokens[this.pos++]!;
  }

  read(): DotAst {
    if (this.isWord('strict')) {
      this.strict = true;
      this.pos++;
    }
    if (!this.isWord('graph') && !this.isWord('digraph')) this.fail();
    this.ast.directed = this.id().text.toLowerCase() === 'digraph';
    if (this.next.kind === 'id') this.ast.name = this.id().text;
    const root: Scope = { node: {}, edge: {}, own: this.ast.attrs, members: new Set() };
    if (!this.take('{')) this.fail();
    this.statements(root);
    this.ast.nodes = [...this.nodes.values()];
    // A cluster without nodes is not drawn.
    const used = new Set<string>();
    for (const n of this.ast.nodes) {
      for (let c = n.cluster; c !== undefined; c = this.clusters.get(c)!.parent) used.add(c);
    }
    this.ast.clusters = [...this.clusters.values()].filter((c) => used.has(c.id));
    return this.ast;
  }

  private statements(scope: Scope): void {
    while (!this.take('}')) {
      if (this.next.kind === 'end') this.fail();
      if (!this.take(';') && !this.take(',')) this.statement(scope);
    }
  }

  private statement(scope: Scope): void {
    for (const what of ['graph', 'node', 'edge'] as const) {
      if (!this.isWord(what) || this.tokens[this.pos + 1]?.text !== '[') continue;
      this.pos++;
      Object.assign(what === 'graph' ? scope.own : scope[what], this.attributes());
      return;
    }
    const after = this.tokens[this.pos + 1];
    if (this.next.kind === 'id' && after?.kind === 'sign' && after.text === '=') {
      const name = this.id().text;
      this.pos++;
      scope.own[name.toLowerCase()] = valueOf(this.id());
      return;
    }
    const ends = [this.end(scope)];
    while (this.take('->') || this.take('--')) ends.push(this.end(scope));
    const attrs = this.is('[') ? this.attributes() : {};
    if (ends.length === 1) {
      const only = ends[0]!;
      if (!only.group) Object.assign(this.nodes.get(only.ids[0]!)!.attrs, attrs);
      return;
    }
    for (let i = 0; i + 1 < ends.length; i++) {
      for (const source of ends[i]!.ids) for (const target of ends[i + 1]!.ids) this.edge(source, target, ends[i]!.port, ends[i + 1]!.port, { ...scope.edge, ...attrs });
    }
  }

  private edge(source: string, target: string, sourcePort: string | undefined, targetPort: string | undefined, attrs: DotAttrs): void {
    const key = JSON.stringify(this.ast.directed ? [source, target] : [source, target].sort());
    const known = this.strict ? this.seen.get(key) : undefined;
    if (known) {
      Object.assign(known.attrs, attrs);
      return;
    }
    const edge: DotEdge = { source, target, attrs, ...(sourcePort ? { sourcePort } : {}), ...(targetPort ? { targetPort } : {}) };
    this.seen.set(key, edge);
    this.ast.edges.push(edge);
  }

  private end(scope: Scope): { ids: string[]; port?: string; group?: boolean } {
    if (this.is('{') || this.isWord('subgraph')) return { ids: this.subgraph(scope), group: true };
    const id = this.id().text;
    const ports: string[] = [];
    while (this.take(':')) ports.push(this.id().text);
    this.node(id, scope);
    return { ids: [id], ...(ports.length > 0 ? { port: ports.join(':') } : {}) };
  }

  private node(id: string, scope: Scope): void {
    scope.members.add(id);
    let node = this.nodes.get(id);
    if (!node) {
      node = { id, attrs: { ...scope.node } };
      this.nodes.set(id, node);
    }
    // A cluster inside the one known so far is more exact.
    if (scope.cluster === undefined || node.cluster === scope.cluster) return;
    let up: string | undefined = scope.cluster;
    while (up !== undefined && up !== node.cluster) up = this.clusters.get(up)!.parent;
    if (node.cluster === undefined || up !== undefined) node.cluster = scope.cluster;
  }

  private subgraph(outer: Scope): string[] {
    let name = '';
    if (this.isWord('subgraph')) {
      this.pos++;
      if (this.next.kind === 'id') name = this.id().text;
    }
    const isCluster = /^cluster/i.test(name);
    let own: DotAttrs = {};
    if (isCluster) {
      let cluster = this.clusters.get(name);
      if (!cluster) {
        const { label: _, ...inherited } = outer.cluster === undefined ? pick(outer.own, FONT) : outer.own;
        cluster = { id: name, attrs: inherited, ...(outer.cluster !== undefined ? { parent: outer.cluster } : {}) };
        this.clusters.set(name, cluster);
      }
      own = cluster.attrs;
    }
    const cluster = isCluster ? name : outer.cluster;
    const scope: Scope = {
      node: { ...outer.node }, edge: { ...outer.edge }, own, members: new Set(), ...(cluster !== undefined ? { cluster } : {}),
    };
    if (this.take('{')) this.statements(scope);
    else if (!isCluster) this.fail();
    const members = [...scope.members];
    if (!isCluster && typeof own['rank'] === 'string' && members.length > 1) this.ast.ranks.push(members);
    for (const m of members) outer.members.add(m);
    return members;
  }

  private attributes(): DotAttrs {
    const attrs: DotAttrs = {};
    while (this.take('[')) {
      while (!this.take(']')) {
        const name = this.id().text.toLowerCase();
        attrs[name] = this.take('=') ? valueOf(this.id()) : 'true';
        if (!this.take(',')) this.take(';');
      }
    }
    return attrs;
  }
}

const FONT = ['fontname', 'fontsize', 'fontcolor'];
const pick = (attrs: DotAttrs, names: string[]): DotAttrs =>
  Object.fromEntries(Object.entries(attrs).filter(([name]) => names.includes(name)));
const valueOf = (t: Token): string | DotHtml => (t.html ? { html: t.text } : t.text);

/** `digraph x {` as the first line also works inside `@startuml`. */
export function isDot(source: string): boolean {
  return /^\s*@startuml\b[^\n]*\n(?:\s|\/\/[^\n]*\n|'[^\n]*\n)*(?:strict\s+)?(?:di)?graph\b[^\n{:]*\{/i.test(source);
}

export function parseDot(source: string): DotAst {
  const body = source.replace(/^[\s\S]*?@start\w+[^\n]*\n?/i, '').replace(/^[ \t]*@end[\s\S]*$/im, '');
  try {
    return new Reader(tokenize(body)).read();
  } catch (e) {
    return { ...new Reader([]).ast, parseError: e instanceof Error ? e.message : String(e) };
  }
}
