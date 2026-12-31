import type { GrammarExpr, RegexAst } from '../../ast/grammar.js';
import { readGrammarPage } from './page.js';

/** Escapes that are drawn as they are written. */
const ESCAPE = new RegExp([
  String.raw`\\[pP](?:\{[^}]*\}|\w)`, String.raw`\\x(?:\{[^}]*\}|[\da-fA-F]{1,2})`, String.raw`\\u(?:\{[^}]*\}|[\da-fA-F]{4})`,
  String.raw`\\k(?:<[^>]*>|\{[^}]*\}|'[^']*')`, String.raw`\\c[A-Za-z]`, String.raw`\\0?[0-3][0-7]{2}`, String.raw`\\0[0-7]{1,2}`,
  String.raw`\\\d+`, String.raw`\\[\s\S]`,
].join('|'), 'y');
const GROUP = /\(\?(?:(:)|([idmsuxUJ]*(?:-[idmsux]+)?)([:)])|P?<([\p{L}_][\p{L}\p{N}_]*)>|'(\w+)'|([=!>|]|<[=!])|#([^)]*)\))/uy;
const COUNT = /\{\s*(\d*)\s*(,?)\s*(\d*)\s*\}[?+]?/y;

class Reader {
  pos = 0;
  constructor(private readonly text: string) {}

  private match(re: RegExp): RegExpExecArray | null {
    re.lastIndex = this.pos;
    const m = re.exec(this.text);
    if (m) this.pos = re.lastIndex;
    return m;
  }

  whole(): GrammarExpr {
    const expr = this.choice();
    if (this.pos < this.text.length) throw new Error('Unbalanced parenthesis');
    return expr;
  }

  private choice(): GrammarExpr {
    const items = [this.sequence()];
    while (this.text[this.pos] === '|') {
      this.pos++;
      items.push(this.sequence());
    }
    return items.length === 1 ? items[0]! : { type: 'alt', items };
  }

  private sequence(): GrammarExpr {
    const items: GrammarExpr[] = [];
    // Characters next to each other are one text, but `+` in `ab+` is for `b`.
    let joins = false;
    while (this.pos < this.text.length && !/[|)]/.test(this.text[this.pos]!)) {
      const atom = this.atom();
      const repeated = this.repeated(atom);
      const last = items[items.length - 1];
      if (repeated.type === 'literal' && last?.type === 'literal' && joins) last.text += repeated.text;
      else if (repeated.type === 'seq') items.push(...repeated.items);
      else if (repeated.type !== 'empty') items.push(repeated);
      joins = repeated === atom && atom.type === 'literal';
    }
    return items.length === 0 ? { type: 'empty' } : items.length === 1 ? items[0]! : { type: 'seq', items };
  }

  private repeated(body: GrammarExpr): GrammarExpr {
    const c = this.text[this.pos];
    // Lazy (`*?`) and possessive (`*+`) ones are drawn alike.
    if (c === '*' || c === '+' || c === '?') {
      this.pos++;
      if (/[?+]/.test(this.text[this.pos] ?? '')) this.pos++;
      if (c === '?') return { type: 'opt', body };
      const rep: GrammarExpr = { type: 'rep', body };
      return c === '+' ? rep : { type: 'opt', body: rep };
    }
    const m = c === '{' ? this.match(COUNT) : null;
    if (!m || (!m[1] && !m[3])) {
      if (m) this.pos -= m[0].length;
      return body;
    }
    if (!m[2]) return { type: 'rep', body, label: `{${m[1]}}` };
    if (Number(m[1]) === 0 && m[3] === '1') return { type: 'opt', body };
    if (Number(m[1]) === 0 && !m[3]) return { type: 'opt', body: { type: 'rep', body } };
    return { type: 'rep', body, label: `{${m[1]},${m[3]}}` };
  }

  private atom(): GrammarExpr {
    const c = this.text[this.pos]!;
    if (c === '\\') return this.escape();
    if (c === '[') return this.chars();
    if (c === '(') return this.group();
    if (/[*+?]/.test(c)) throw new Error(`Nothing to repeat before ${c}`);
    const char = String.fromCodePoint(this.text.codePointAt(this.pos)!);
    this.pos += char.length;
    return /[.^$]/.test(char) ? { type: 'name', text: char } : { type: 'literal', text: char };
  }

  private escape(): GrammarExpr {
    if (this.text.startsWith('\\Q', this.pos)) {
      const end = this.text.indexOf('\\E', this.pos);
      const text = this.text.slice(this.pos + 2, end < 0 ? undefined : end);
      this.pos = end < 0 ? this.text.length : end + 2;
      return {
        type: 'seq',
        items: [{ type: 'name', text: '\\Q' }, ...(text ? [{ type: 'literal', text } as const] : []), { type: 'name', text: '\\E' }],
      };
    }
    const text = this.match(ESCAPE)?.[0];
    if (!text) throw new Error('Nothing after \\');
    return /^\\[^\p{L}\p{N}]$/u.test(text) ? { type: 'literal', text: text[1]! } : { type: 'name', text };
  }

  private chars(): GrammarExpr {
    this.pos++;
    const negated = this.text[this.pos] === '^';
    if (negated) this.pos++;
    const items: string[] = [];
    const one = (): string => {
      const named = this.match(/\[[:.=][^\]]*[:.=]\]/y)?.[0];
      if (named) return named;
      const escaped = this.text[this.pos] === '\\' ? this.match(ESCAPE)?.[0] : undefined;
      if (escaped) return /^\\[^\p{L}\p{N}]$/u.test(escaped) ? escaped[1]! : escaped;
      const char = String.fromCodePoint(this.text.codePointAt(this.pos)!);
      this.pos += char.length;
      return char;
    };
    // A `]` in the first place is an ordinary character.
    while (this.text[this.pos] !== ']' || items.length === 0) {
      if (this.pos >= this.text.length) throw new Error('Unbalanced bracket');
      const from = one();
      const next = this.text[this.pos + 1];
      if (this.text[this.pos] === '-' && next !== undefined && next !== ']') {
        this.pos++;
        items.push(`${from}-${one()}`);
      } else items.push(from);
    }
    this.pos++;
    return { type: 'chars', items, negated };
  }

  private group(): GrammarExpr {
    const m = this.match(GROUP);
    if (!m) {
      if (this.text[this.pos + 1] === '?') throw new Error(`Unknown group ${this.text.slice(this.pos, this.pos + 4)}`);
      this.pos++;
    } else if (m[7] !== undefined) return { type: 'empty' };
    else if (m[3] === ')') return { type: 'name', text: m[0] };
    const body = this.choice();
    if (this.text[this.pos] !== ')') throw new Error('Unbalanced parenthesis');
    this.pos++;
    const name = m?.[4] ?? m?.[5];
    if (name) return { type: 'group', body, label: name };
    if (m?.[6]) return { type: 'group', body, label: `?${m[6]}`, look: true };
    return m?.[2] ? { type: 'group', body, label: `?${m[2]}`, look: true } : body;
  }
}

export function parseRegex(source: string, styling = source): RegexAst {
  const option = (name: string): string | undefined =>
    new RegExp(String.raw`^\s*!option\s+${name}\s+(\S+)`, 'im').exec(source)?.[1]?.toLowerCase();
  const { head, body } = readGrammarPage(source, styling, () => false);
  const pattern = body.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
  const ast: RegexAst = {
    kind: 'regex', ...head, pattern, parseError: '',
    ...(option('usedescriptivenames') === 'true' ? { names: option('language') ?? 'en' } : {}),
  };
  try {
    if (!pattern) throw new Error('Empty pattern');
    // Lines are parts of one pattern.
    ast.expr = new Reader(pattern.replace(/\n/g, '')).whole();
  } catch (e) {
    ast.parseError = e instanceof Error ? e.message : String(e);
  }
  return ast;
}
