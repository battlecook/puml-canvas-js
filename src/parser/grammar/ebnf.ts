import type { EbnfAst, EbnfNote, EbnfRule, GrammarExpr } from '../../ast/grammar.js';
import { readGrammarPage } from './page.js';

type Kind = 'name' | 'literal' | 'special' | 'number' | 'comment' | 'sign' | 'bad';
interface Token { kind: Kind; text: string; from: number; to: number }

/** `=` is also written `:=`, `::=` or `:`, and `|` as `/` or `!`. */
const TOKENS: Array<[Kind, RegExp]> = [
  ['comment', /\(\*([\s\S]*?)\*\)/y],
  ['literal', /"([^"]*)"/y],
  ['literal', /'([^']*)'/y],
  ['special', /\?([^?]*)\?/y],
  ['sign', /(?::{0,2}=|:)()/y],
  ['sign', /([,;|/!*{}[\]()-])/y],
  ['number', /(\d+)(?=\s*\*)/y],
  ['name', /<([^<>\n]+)>/y],
  ['name', /([\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)/uy],
  ['bad', /(\S)/y],
];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  for (;;) {
    while (/\s/.test(source[at] ?? '')) at++;
    if (at >= source.length) return tokens;
    for (const [kind, re] of TOKENS) {
      re.lastIndex = at;
      const m = re.exec(source);
      if (!m) continue;
      tokens.push({ kind, text: m[1] || (kind === 'sign' ? '=' : ''), from: at, to: re.lastIndex });
      at = re.lastIndex;
      break;
    }
  }
}

/** Reads what follows `=`; throws where the grammar is not one. */
class Reader {
  pos = 0;
  constructor(private readonly tokens: Token[]) {}

  private is(text: string): boolean {
    const t = this.tokens[this.pos];
    return t?.kind === 'sign' && t.text === text;
  }

  private take(text: string): boolean {
    if (!this.is(text)) return false;
    this.pos++;
    return true;
  }

  whole(): GrammarExpr {
    if (this.tokens.every((t) => t.kind === 'comment')) return this.noted({ type: 'empty' });
    const expr = this.choice();
    if (this.pos < this.tokens.length) throw new Error('unexpected text');
    return expr;
  }

  private choice(): GrammarExpr {
    const items = [this.sequence()];
    while (this.take('|') || this.take('/') || this.take('!')) items.push(this.sequence());
    return items.length === 1 ? items[0]! : { type: 'alt', items };
  }

  private sequence(): GrammarExpr {
    const items: GrammarExpr[] = [];
    do {
      const item = this.factor();
      // What is in parentheses is part of the sequence around it.
      if (item.type === 'seq') items.push(...item.items);
      else items.push(item);
      if (this.take('-')) items.push({ type: 'not', body: this.factor() });
      // The comma may be left out.
    } while (this.take(',') || this.starts());
    return items.length === 1 ? items[0]! : { type: 'seq', items };
  }

  private starts(): boolean {
    const t = this.tokens[this.pos];
    return t !== undefined && (t.kind === 'sign' ? /^[{[(]$/.test(t.text) : t.kind !== 'bad');
  }

  /** The element with the comments behind it. */
  private noted(body: GrammarExpr, before: string[] = []): GrammarExpr {
    const texts = [...before];
    while (this.tokens[this.pos]?.kind === 'comment') texts.push(this.tokens[this.pos++]!.text);
    return texts.length > 0 ? { type: 'note', body, text: texts.join('\n') } : body;
  }

  private factor(): GrammarExpr {
    const before: string[] = [];
    while (this.tokens[this.pos]?.kind === 'comment') before.push(this.tokens[this.pos++]!.text);
    const count = this.tokens[this.pos];
    if (count?.kind === 'number') {
      this.pos++;
      this.take('*');
      const inner = this.factor();
      const times = `${count.text}×`;
      const rep: GrammarExpr = inner.type === 'note'
        ? { type: 'note', body: { type: 'rep', body: inner.body, label: times }, text: inner.text }
        : { type: 'rep', body: inner, label: times };
      return this.noted(rep, before);
    }
    return this.noted(this.primary(), before);
  }

  private primary(): GrammarExpr {
    const t = this.tokens[this.pos++];
    if (t?.kind === 'literal' || t?.kind === 'name' || t?.kind === 'special') return { type: t.kind, text: t.text };
    const close = t?.kind === 'sign' ? { '{': '}', '[': ']', '(': ')' }[t.text] : undefined;
    if (!close) throw new Error('missing element');
    const body = this.choice();
    if (!this.take(close)) throw new Error(`missing ${close}`);
    if (close === ')') return body;
    if (close === ']') return { type: 'opt', body };
    const rep: GrammarExpr = { type: 'rep', body };
    // `{a}-` is at least one; before an element the sign means "except".
    if (this.is('-')) {
      this.pos++;
      if (!this.starts()) return rep;
      this.pos--;
    }
    return { type: 'opt', body: rep };
  }
}

export function parseEbnf(source: string, styling = source): EbnfAst {
  // `title = "x";` is a rule, and so is all up to its `;`.
  let open = false;
  const { head, body } = readGrammarPage(source, styling, (line) => {
    const inside = open || /^(?!(?:title|caption|header|footer|mainframe|left|right|center)\s+[^\s:=])(?:<[^<>]+>|[\p{L}\p{N}_][\p{L}\p{N}_ -]*?)\s*:{0,2}=/u.test(line);
    if (inside) open = !/;\s*(?:\(\*.*\*\)\s*)?$/.test(line);
    return inside && !/^@end/i.test(line);
  });
  const items: Array<EbnfRule | EbnfNote> = [];
  const tokens = tokenize(body);
  let at = 0;
  while (at < tokens.length) {
    if (tokens[at]!.kind === 'comment') {
      const text = tokens[at++]!.text.split('\n').map((l) => l.trim()).join('\n').trim();
      items.push({ kind: 'note', text });
      continue;
    }
    let end = at;
    while (end < tokens.length && !(tokens[end]!.kind === 'sign' && tokens[end]!.text === ';')) end++;
    const part = tokens.slice(at, end);
    at = end + 1;
    const equals = part.findIndex((t) => t.kind === 'sign' && t.text === '=');
    if (part.length === 0) continue;
    const named = part.slice(0, Math.max(equals, 0)).filter((t) => t.kind !== 'comment');
    const rest = part.slice(equals + 1);
    const rule: EbnfRule = {
      kind: 'rule', name: named.map((t) => t.text).join(' '),
      body: rest.length > 0 ? body.slice(rest[0]!.from, rest[rest.length - 1]!.to) : '',
    };
    if (equals > 0 && named.length > 0) {
      try {
        rule.expr = new Reader(rest).whole();
      } catch {
        // Shown as an error in its place.
      }
    }
    items.push(rule);
  }
  return { kind: 'ebnf', ...head, items, rules: items.filter((i): i is EbnfRule => i.kind === 'rule') };
}
