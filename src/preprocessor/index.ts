import { isDitaa } from '../parser/ditaa/index.js';
import { bundled } from '../stdlib/index.js';
import { isTheme } from '../theme/index.js';
import { builtin, NEWLINE, type Host } from './builtins.js';
import {
  ExpressionError, NAME, evaluate, readArguments, toBool, toText, access,
  type Env, type Value,
} from './expression.js';

export type IncludeResolver =
  | Readonly<Record<string, string>>
  | ((path: string) => string | undefined);

export interface PreprocessOptions {
  /**
   * Sources for `!include`, either a map from path to text or a synchronous
   * lookup. C4-PlantUML comes along. Nothing is ever fetched: another path that is not provided is reported
   * as a warning and skipped. Paths appear as written, e.g. `common.puml`,
   * `<C4/C4_Container>` or a full URL.
   */
  includes?: IncludeResolver;
  /** Variables defined up front, like PlantUML's `-Dname=value`. */
  variables?: Readonly<Record<string, Value>>;
  /** Clock for `%date()` / `%now()`. */
  now?: Date;
}

export interface PreprocessResult {
  source: string;
  /** Directives that could not be honoured, for display. */
  warnings: string[];
}

/** Bounds so that a diagram cannot hang the page or exhaust memory. */
const MAX_STEPS = 200_000;
const MAX_DEPTH = 60;
const MAX_OUTPUT = 2_000_000;

class Limit extends Error {}
class Exit extends Error {}
class Return {
  constructor(readonly value: Value) {}
}

type Node =
  | { type: 'line'; text: string }
  | { type: 'if'; branches: Array<{ test: string | null; body: Node[] }> }
  | { type: 'while'; test: string; body: Node[] }
  | { type: 'foreach'; name: string; list: string; body: Node[] }
  | { type: 'define'; callable: Callable };

interface Param {
  name: string;
  fallback?: string;
}

interface Callable {
  name: string;
  /** `macro` is `!define` / `!definelong`: plain textual substitution. */
  kind: 'function' | 'procedure' | 'macro';
  unquoted: boolean;
  params: Param[] | null;
  body: Node[];
}

const DIRECTIVE = /^\s*!/;
const COMMENT = /^\s*'/;
const ELSE = /^!else/i;
const ELSEIF = /^!else\s*if\b/i;
const IF_OPEN = /^!if(?:n?def)?\b/i;

/** Cheap test for sources that need no preprocessing at all. */
function needsWork(source: string, options: PreprocessOptions): boolean {
  return /^\s*!/m.test(source) || /%[a-z_]\w*\s*\(/i.test(source) || options.variables !== undefined;
}

export function preprocess(source: string, options: PreprocessOptions = {}): PreprocessResult {
  // Every character counts in a drawing.
  if (isDitaa(source) || !needsWork(source, options)) return { source, warnings: [] };
  return new Preprocessor(options).run(source);
}

// --- block structure ---------------------------------------------------------

function testOf(line: string): string {
  const m = /^!(?:else\s*)?if(n?def)?\b\s*(.*)$/i.exec(line)!;
  const mode = m[1]?.toLowerCase();
  if (!mode) return m[2]!;
  // `!ifdef A && B` — each name is tested for existence.
  const names = m[2]!.replace(NAME_GLOBAL, (n) => `%variable_exists("${n}")`);
  return mode === 'ndef' ? `!(${names})` : names;
}
const NAME_GLOBAL = new RegExp(NAME.source, 'gu');

function parseBlocks(source: string): Node[] {
  // A block comment opens at a word boundary; `</size>//'` in a string does not.
  const lines = source.replace(/(^|[ \t])\/'[\s\S]*?'\//gm, '$1').split(/\r\n|\r|\n/);
  let i = 0;

  const block = (stop: RegExp | null): Node[] => {
    const out: Node[] = [];
    while (i < lines.length) {
      const raw = lines[i]!;
      const line = raw.trim();
      if (stop?.test(line)) return out;
      i++;
      if (!DIRECTIVE.test(raw)) {
        out.push({ type: 'line', text: raw });
        continue;
      }
      let m: RegExpExecArray | null;
      if (IF_OPEN.test(line)) {
        const branches = [{ test: testOf(line) as string | null, body: block(/^!(?:else|endif)/i) }];
        while (i < lines.length && ELSE.test(lines[i]!.trim())) {
          const head = lines[i++]!.trim();
          branches.push({ test: ELSEIF.test(head) ? testOf(head) : null, body: block(/^!(?:else|endif)/i) });
        }
        i++;
        out.push({ type: 'if', branches });
      } else if ((m = /^!while\b\s*(.*)$/i.exec(line))) {
        const body = block(/^!endwhile\b/i);
        i++;
        out.push({ type: 'while', test: m[1]!, body });
      } else if ((m = /^!foreach\s+(\$?[\p{L}_][\p{L}\p{N}_]*)\s+in\s+(.*)$/iu.exec(line))) {
        const body = block(/^!endfor\b/i);
        i++;
        out.push({ type: 'foreach', name: m[1]!, list: m[2]!, body });
      } else {
        const callable = definition(line);
        if (callable) out.push({ type: 'define', callable });
        else out.push({ type: 'line', text: raw });
      }
    }
    return out;
  };

  const definition = (line: string): Callable | null => {
    const m = /^!((?:(?:unquoted|final|private)\s+)*)(procedure|function|definelong|define)\s+([$%]?[\p{L}_][\p{L}\p{N}_]*)/iu.exec(line);
    if (!m) return null;
    const keyword = m[2]!.toLowerCase();
    const isMacro = keyword.startsWith('define');
    let rest = line.slice(m[0].length);
    let params: Param[] | null = null;
    if (/^\s*\(/.test(rest)) {
      const open = rest.indexOf('(');
      const list = readArguments(rest, open);
      if (list) {
        params = list.args.map((a) => {
          const eq = a.indexOf('=');
          return eq === -1 ? { name: a } : { name: a.slice(0, eq).trim(), fallback: a.slice(eq + 1).trim() };
        });
        rest = rest.slice(list.end);
      }
    }
    const tail = rest.trim();
    let body: Node[];
    if (keyword === 'define') {
      body = [{ type: 'line', text: tail }];
    } else if (keyword === 'function' && /^!?return\b/i.test(tail)) {
      body = [{ type: 'line', text: tail.startsWith('!') ? tail : `!${tail}` }];
    } else {
      body = block(new RegExp(`^!end\\s*${keyword}\\b`, 'i'));
      i++;
    }
    return {
      name: m[3]!,
      kind: isMacro ? 'macro' : (keyword as 'function' | 'procedure'),
      unquoted: isMacro || /unquoted/i.test(m[1]!),
      params: isMacro ? params : params ?? [],
      body,
    };
  };

  const out: Node[] = [];
  while (i < lines.length) {
    out.push(...block(null));
    i++;
  }
  return out;
}

// --- execution ---------------------------------------------------------------

class Preprocessor implements Env, Host {
  readonly now: Date;
  private out: string[] = [];
  private outSize = 0;
  private steps = 0;
  private depth = 0;
  private readonly warnings = new Set<string>();
  private readonly globals = new Map<string, Value>();
  private readonly frames: Array<Map<string, Value>> = [];
  /** Same-named callables may coexist when their parameter counts differ. */
  private readonly callables = new Map<string, Callable[]>();
  private readonly included = new Set<string>();
  /** Directory of the file being processed, for relative includes. */
  private dir = '';

  constructor(private readonly options: PreprocessOptions) {
    this.now = options.now ?? new Date();
    for (const [k, v] of Object.entries(options.variables ?? {})) this.globals.set(k, v);
  }

  run(source: string): PreprocessResult {
    try {
      this.exec(parseBlocks(source));
    } catch (e) {
      if (e instanceof Limit) this.warnings.add(e.message);
      else if (!(e instanceof Exit)) throw e;
      // Keep whatever was produced; close the diagram so it still parses.
      const open = this.out.map((l) => /^\s*@start(\w+)/i.exec(l)).find(Boolean);
      if (open) this.out.push(`@end${open[1]}`);
    }
    return {
      source: this.out.join('\n').split(NEWLINE).join('\\n'),
      warnings: [...this.warnings],
    };
  }

  private exec(nodes: Node[]): void {
    for (const node of nodes) {
      this.tick();
      switch (node.type) {
        case 'line': this.line(node.text); break;
        case 'define': this.define(node.callable); break;
        case 'if': {
          const hit = node.branches.find((b) => b.test === null || this.test(b.test));
          if (hit) this.exec(hit.body);
          break;
        }
        case 'while':
          while (this.test(node.test)) {
            this.tick();
            this.exec(node.body);
          }
          break;
        case 'foreach': {
          const list = this.eval(node.list);
          const items = Array.isArray(list) ? list
            : list !== null && typeof list === 'object' ? Object.keys(list) : [];
          for (const item of items) {
            this.tick();
            this.assign(node.name, item);
            this.exec(node.body);
          }
          break;
        }
      }
    }
  }

  private define(c: Callable): void {
    const others = (this.callables.get(c.name) ?? []).filter((o) =>
      o.params && c.params && o.params.length !== c.params.length);
    this.callables.set(c.name, [...others, c]);
  }

  /** The overload that fits `count` arguments most tightly. */
  private overload(name: string, count: number): Callable | undefined {
    const all = this.callables.get(name);
    if (!all || all.length === 1) return all?.[0];
    const size = (c: Callable): number => c.params?.length ?? 0;
    const sorted = [...all].sort((a, b) => size(a) - size(b));
    return sorted.find((c) => size(c) >= count) ?? sorted[sorted.length - 1];
  }

  private tick(): void {
    if (++this.steps > MAX_STEPS) throw new Limit('too many steps');
  }

  private emit(text: string): void {
    this.outSize += text.length + 1;
    if (this.outSize > MAX_OUTPUT) throw new Limit('output too large');
    this.out.push(text);
  }

  private line(raw: string): void {
    if (COMMENT.test(raw)) {
      // Comments inside a body are not part of what the call produces.
      if (this.frames.length === 0) this.emit(raw);
      return;
    }
    if (DIRECTIVE.test(raw)) {
      this.directive(raw);
      return;
    }
    const text = this.expand(raw);
    // A line that was only a call (or only void output) leaves nothing behind.
    if (text.trim() === '' && raw.trim() !== '') return;
    // In generated styling a `%newline()` separates lines; in labels it stays
    // an escape so the label is not torn apart.
    const styling = /^\s*(?:skinparam\b|<style>)/i.test(text);
    for (const l of text.split(styling ? /\n|\uE100/ : '\n')) this.emit(l);
  }

  private directive(raw: string): void {
    const line = raw.trim();
    let m: RegExpExecArray | null;
    if ((m = /^!(?:(global|local)\s+)?([$]?[\p{L}_][\p{L}\p{N}_]*)\s*(\?)?=(?!=)\s*(.*)$/iu.exec(line))) {
      if (m[3] && this.getVariable(m[2]!) !== undefined) return;
      this.assign(m[2]!, this.eval(m[4]!), m[1]?.toLowerCase());
    } else if ((m = /^!return\b\s*(.*)$/i.exec(line))) {
      throw new Return(this.eval(m[1]!));
    } else if ((m = /^!undef\s+(\S+)/i.exec(line))) {
      this.callables.delete(m[1]!);
      this.globals.delete(m[1]!);
    } else if ((m = /^!includesub\s+(.+?)!([\w-]+)\s*$/i.exec(line))) {
      this.include(this.expand(m[1]!).trim(), { sub: m[2]! });
    } else if ((m = /^!(include|include_many|include_once|includeurl|import)\s+(.+)$/i.exec(line))) {
      let path = this.expand(m[2]!).trim().replace(/^"(.*)"$/, '$1');
      let block: string | undefined;
      const id = /^(.+)!([\w-]+)$/.exec(path);
      if (id) [, path, block] = id as unknown as [string, string, string];
      this.include(path, { block, many: m[1]!.toLowerCase() === 'include_many' });
    } else if ((m = /^!assert\b\s*(.*?)(?:\s+:\s*(.*))?$/i.exec(line))) {
      if (!this.test(m[1]!)) this.warnings.add(`!assert failed${m[2] ? `: ${m[2]}` : ''}`);
    } else if (/^!exit\b/i.test(line)) {
      throw new Exit();
    } else if ((m = /^!theme\b\s*(\S*)(?:\s+from\s+(\S+))?/i.exec(line))) {
      const name = this.expand(m[1]!);
      const file = m[2] && `${this.expand(m[2]).replace(/^(<.*)>$|\/$/, '$1')}/puml-theme-${name}${m[2].endsWith('>') ? '>' : '.puml'}`;
      if (file && this.readFile(file) !== undefined) return this.include(file, {});
      if (isTheme(name)) this.emit(`!theme ${name}`); // applied by the parser and the layout
      else this.warnings.add(`!theme ${name}`.trim());
    } else if (/^!(?:pragma|option)\b/i.test(line)) {
      this.emit(raw); // consumed by individual diagram parsers
    } else if (!/^!(?:log|dump_memory|startsub|endsub|end\w*|else)\b/i.test(line)) {
      // `!$proc()` / `!%set_variable_value(...)`: evaluate for effect.
      if (/^![$%\p{L}_][\p{L}\p{N}_]*\s*\(/u.test(line)) this.eval(line.slice(1));
      else this.warnings.add(line.split(/\s/)[0]!);
    }
  }

  // --- includes ---

  readFile(path: string): string | undefined {
    const { includes } = this.options;
    const get = (p: string): string | undefined => {
      if (!includes) return undefined;
      if (typeof includes === 'function') return includes(p);
      return Object.prototype.hasOwnProperty.call(includes, p) ? includes[p] : undefined;
    };
    return (this.dir ? get(join(this.dir, path)) : undefined) ?? get(path) ?? bundled(path);
  }

  private include(path: string, how: { sub?: string; block?: string | undefined; many?: boolean }): void {
    const text = this.readFile(path);
    if (text === undefined) {
      this.warnings.add(`!include ${path}`);
      return;
    }
    const key = join(this.dir, path) + (how.block ?? '');
    if (!how.sub && !how.many) {
      if (this.included.has(key)) return;
      this.included.add(key);
    }
    const body = how.sub ? subBlock(text, how.sub) : diagramBody(text, how.block);
    const outer = this.dir;
    if (!/^<|^\w+:\/\//.test(path)) this.dir = dirname(join(outer, path));
    else if (/^\w+:\/\//.test(path)) this.dir = dirname(path);
    else this.dir = '';
    try {
      this.nested(() => this.exec(parseBlocks(body)));
    } finally {
      this.dir = outer;
    }
  }

  private nested<T>(run: () => T): T {
    if (++this.depth > MAX_DEPTH) throw new Limit('nested too deeply');
    try {
      return run();
    } finally {
      this.depth--;
    }
  }

  // --- variables ---

  getVariable(name: string): Value | undefined {
    const frame = this.frames[this.frames.length - 1];
    const value = frame?.get(name) ?? this.globals.get(name);
    if (value !== undefined) return value;
    const macro = this.callables.get(name)?.[0];
    if (macro?.kind === 'macro' && !macro.params) return this.macroText(macro, []);
    return undefined;
  }

  variable(name: string): Value | undefined {
    return this.getVariable(name);
  }

  setVariable(name: string, value: Value): void {
    this.globals.set(name, value);
  }

  private assign(name: string, value: Value, scope?: string): void {
    const frame = this.frames[this.frames.length - 1];
    const local = frame && scope !== 'global' &&
      (scope === 'local' || frame.has(name) || !this.globals.has(name));
    (local ? frame : this.globals).set(name, value);
  }

  // --- expressions ---

  private eval(source: string): Value {
    try {
      return evaluate(source.trim(), this);
    } catch (e) {
      if (!(e instanceof ExpressionError)) throw e;
      // Legacy style: an unquoted right-hand side is literal text.
      return this.expand(source.trim());
    }
  }

  private test(source: string): boolean {
    try {
      return toBool(evaluate(source.trim(), this));
    } catch (e) {
      if (!(e instanceof ExpressionError)) throw e;
      return false; // unknown names are falsy
    }
  }

  // --- calls ---

  isCallable(name: string): boolean {
    return builtin(name) !== undefined || this.callableExists(name);
  }

  callableExists(name: string): boolean {
    return this.callables.get(name)?.some((c) => c.params !== null) ?? false;
  }

  invoke(name: string, args: Value[]): Value {
    const c = this.overload(name, args.length);
    if (!c) return '';
    const bound = new Map<string, Value>();
    (c.params ?? []).forEach((p, i) => bound.set(p.name, args[i] ?? (p.fallback ? this.eval(p.fallback) : '')));
    return this.runCallable(c, bound);
  }

  call(name: string, args: string[]): Value {
    args = args.map(unguard);
    const native = builtin(name);
    if (native) return native(args.map((a) => this.eval(a)), this);
    const c = this.overload(name, args.length)!;
    const params = c.params ?? [];
    const read = (arg: string): Value => {
      if (!c.unquoted) return this.eval(arg);
      const quoted = /^"([^"]*)"$/.exec(arg) ?? /^'([^']*)'$/.exec(arg);
      return this.expand(quoted ? quoted[1]! : arg);
    };
    const bound = new Map<string, Value>();
    let position = 0;
    for (const arg of args) {
      // `$name = value` passes by keyword when it names a parameter.
      const kw = c.kind === 'macro' ? null : /^(\$?[\p{L}_][\p{L}\p{N}_]*)\s*=(?!=)\s*([\s\S]*)$/u.exec(arg);
      if (kw && params.some((p) => p.name === kw[1])) {
        bound.set(kw[1]!, read(kw[2]!));
      } else {
        const p = params[position++];
        if (p) bound.set(p.name, read(arg));
      }
    }
    for (const p of params) {
      if (!bound.has(p.name)) bound.set(p.name, p.fallback === undefined ? '' : this.eval(p.fallback));
    }
    return this.runCallable(c, bound);
  }

  private runCallable(c: Callable, args: Map<string, Value>): Value {
    return this.nested(() => {
      if (c.kind === 'macro') return this.macroText(c, [...args]);
      const saved = { out: this.out, size: this.outSize };
      this.out = [];
      this.frames.push(args);
      try {
        this.exec(c.body);
      } catch (e) {
        if (e instanceof Return) return e.value;
        throw e;
      } finally {
        this.frames.pop();
        const produced = this.out;
        this.out = saved.out;
        this.outSize = saved.size;
        args.set('\0out', produced.join('\n'));
      }
      return c.kind === 'procedure' ? args.get('\0out')! : '';
    });
  }

  /** The text of `!define` with `args` put in; their commas and brackets do not split further calls. */
  private macroText(c: Callable, args: Array<[string, Value]>): string {
    const map = new Map(args);
    return unguard(this.nested(() => c.body
      .map((n) => (n.type === 'line' ? n.text : ''))
      .join('\n')
      .replace(NAME_GLOBAL, (n) => {
        if (map.has(n)) return guard(toText(map.get(n)!));
        // `$name` holds the parameter `name` too, as in `<$sprite>`.
        const bare = n.startsWith('$') ? n.slice(1) : n;
        return map.has(bare) ? `$${guard(toText(map.get(bare)!))}` : n;
      })
      .replace(/##/g, '')
      .split('\n')
      .map((l) => this.expand(l, c.name))
      .join('\n')));
  }

  /** Substitute variables, macros and calls in ordinary diagram text. */
  private expand(text: string, except?: string): string {
    this.tick();
    let out = '';
    let i = 0;
    while (i < text.length) {
      NAME.lastIndex = i;
      const m = NAME.exec(text);
      if (!m) {
        // Skip digits together with following letters: `1a` is not a name.
        const run = /^[\p{N}][\p{L}\p{N}_]*/u.exec(text.slice(i, i + 64));
        out += run ? run[0] : text[i]!;
        i += run ? run[0].length : 1;
        continue;
      }
      const name = m[0];
      let end = i + name.length;
      let value: string | undefined;
      if (name !== except) {
        const open = /^\s*\(/.exec(text.slice(end));
        const args = open && this.isCallable(name) ? readArguments(text, end + open[0].length - 1) : null;
        if (args) {
          value = toText(this.call(name, args.args));
          end = args.end;
        } else {
          const v = this.getVariable(name);
          if (v !== undefined) [value, end] = this.path(v, text, end);
        }
      }
      if (value === undefined) {
        out += name;
      } else {
        // `##` glues a substitution to its neighbours.
        if (out.endsWith('##')) out = out.slice(0, -2);
        if (text.startsWith('##', end)) end += 2;
        out += value;
        if (out.length > MAX_OUTPUT) throw new Limit('output too large');
      }
      i = end;
    }
    return out;
  }

  /** Follow `.key` / `[index]` after a JSON variable in plain text. */
  private path(value: Value, text: string, start: number): [string, number] {
    let v = value;
    let end = start;
    while (v !== null && typeof v === 'object') {
      const key = /^\.([\p{L}_][\p{L}\p{N}_]*)/u.exec(text.slice(end));
      if (key) {
        v = access(v, key[1]!);
        end += key[0].length;
        continue;
      }
      const index = text[end] === '[' ? readArguments(text, end) : null;
      if (!index) break;
      v = access(v, this.eval(index.args[0] ?? '0'));
      end = index.end;
    }
    return [toText(v), end];
  }
}

// --- macro arguments -----------------------------------------------------------

const GUARDED = ',()';
const guard = (text: string): string => text.replace(/[,()]/g, (c) => String.fromCharCode(0xe100 + GUARDED.indexOf(c)));
const unguard = (text: string): string => text.replace(/[\ue100-\ue102]/g, (c) => GUARDED[c.charCodeAt(0) - 0xe100]!);

// --- files -------------------------------------------------------------------

function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? '' : path.slice(0, i);
}

function join(dir: string, path: string): string {
  if (!dir || /^(?:\/|<|\w+:\/\/)/.test(path)) return path;
  const scheme = /^\w+:\/\/[^/]*/.exec(dir)?.[0] ?? '';
  const parts = dir.slice(scheme.length).split('/').filter(Boolean);
  for (const p of path.split('/')) {
    if (p === '..' && parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
    else if (p !== '.' && p !== '') parts.push(p);
  }
  return (scheme || dir.startsWith('/') ? `${scheme}/` : '') + parts.join('/');
}

/** Contents of an included file without its `@start…`/`@end…` wrapper. */
function diagramBody(text: string, block?: string): string {
  const blocks = [...text.matchAll(/^[ \t]*@start\w+(.*)$([\s\S]*?)^[ \t]*@end\w+.*$/gim)];
  if (blocks.length === 0) return text;
  const chosen = block === undefined ? blocks[0]
    : /^\d+$/.test(block) ? blocks[Number(block)]
      : blocks.find((b) => new RegExp(`\\bid\\s*=\\s*"?${block}\\b`).test(b[1]!) || b[1]!.trim() === block);
  return chosen?.[2] ?? '';
}

function subBlock(text: string, name: string): string {
  const out: string[] = [];
  let active = false;
  for (const line of text.split(/\r\n|\r|\n/)) {
    const m = /^\s*!(start|end)sub(?:\s+"?([\w-]+)"?)?/i.exec(line);
    if (m) active = m[1]!.toLowerCase() === 'start' && m[2] === name;
    else if (active) out.push(line);
  }
  return out.join('\n');
}
