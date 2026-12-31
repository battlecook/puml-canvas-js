/** The part of LaTeX that formulas are written in. */
import type { MathClass, MathFont, MathNode } from '../../ast/math.js';
import { character, DEEPEST, has, named, row } from './symbols.js';

const FONTS: Record<string, MathFont> = {
  mathrm: 'rm', mathbf: 'bf', mathit: 'it', mathsf: 'sf', mathtt: 'tt', mathbb: 'bb', mathcal: 'cal', mathscr: 'cal', mathfrak: 'frak', boldsymbol: 'bi', bm: 'bi',
  rm: 'rm', bf: 'bf', it: 'it', sf: 'sf', tt: 'tt', cal: 'cal',
};
const TEXTS: Record<string, MathFont> = {
  text: 'rm', mbox: 'rm', hbox: 'rm', textrm: 'rm', textnormal: 'rm', textbf: 'bf', textit: 'it', textsf: 'sf', texttt: 'tt',
};
const ACCENTS = new Set(('hat widehat tilde widetilde bar vec dot ddot check breve acute grave mathring overline underline overbrace underbrace '
  + 'overrightarrow overleftarrow cancel bcancel xcancel').split(' '));
const SPACES: Record<string, number> = {
  ',': 0.167, ':': 0.222, '>': 0.222, ';': 0.278, '!': -0.167, ' ': 0.33, quad: 1, qquad: 2, enspace: 0.5, thinspace: 0.167, negthinspace: -0.167,
};
/** Height of `\big(` and its larger relatives. */
const SIZES: Record<string, number> = { big: 1.2, Big: 1.8, bigg: 2.4, Bigg: 3 };
const TABLES: Record<string, [string, string]> = {
  matrix: ['', ''], smallmatrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''], array: ['', ''],
};
const EQUATIONS = /^(?:aligned|align|alignat|split|gathered|gather|eqnarray|equation|multline)\*?$/;
const STYLES = new Set(['displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle']);
const NOTHING = new Set(['nonumber', 'notag', 'hline', 'strut', 'null', 'relax', 'limits', 'nolimits', 'mathstrut', 'left', 'right', 'middle']);
const NOT: Record<string, string> = { '=': '≠', '∈': '∉', '<': '≮', '>': '≯', '≤': '≰', '≥': '≱', '≡': '≢', '∼': '≁', '≈': '≉', '⊂': '⊄', '⊃': '⊅', '⊆': '⊈', '⊇': '⊉', '∃': '∄', '|': '∤', '∥': '∦' };

const TOKEN = /\\(?:[a-zA-Z]+\*?|[\s\S])|%[^\n]*|\s+|[\s\S]/gu;

class Reader {
  private pos = 0;
  private depth = 0;
  private readonly tokens: string[];

  constructor(source: string) {
    this.tokens = (source.match(TOKEN) ?? []).filter((t) => t[0] !== '%');
  }

  private get next(): string | undefined { return this.tokens[this.pos]; }
  private blanks(): void { while (this.next !== undefined && /^\s/.test(this.next)) this.pos++; }
  private take(token: string): boolean {
    this.blanks();
    if (this.next !== token) return false;
    this.pos++;
    return true;
  }

  whole(): MathNode {
    const rows: MathNode[][] = [];
    do {
      const cells: MathNode[] = [];
      do {
        cells.push(this.until(['&', '\\\\', '}', '\\end', '\\right']));
        // Nothing opened these.
        while (this.take('}') || this.take('\\right') || this.take('\\end')) cells.push(this.until(['&', '\\\\', '}', '\\end', '\\right']));
      } while (this.take('&'));
      rows.push(cells);
    } while (this.take('\\\\'));
    if (rows.length === 1) return row(rows[0]!);
    return { type: 'table', rows, align: 'rl'.repeat(Math.ceil(Math.max(...rows.map((r) => r.length)) / 2)).replace(/^rl$/, rows.every((r) => r.length === 1) ? 'l' : 'rl'), tight: true };
  }

  private until(stops: string[]): MathNode {
    const items: MathNode[] = [];
    for (;;) {
      this.blanks();
      const t = this.next;
      if (t === undefined || stops.includes(t)) break;
      const name = t.slice(1);
      if (t[0] === '\\' && STYLES.has(name)) {
        this.pos++;
        items.push({ type: 'display', on: name === 'displaystyle', body: this.until(stops) });
        break;
      }
      // The old forms hold up to the end of the group.
      if (/^\\(?:rm|bf|it|sf|tt|cal)$/.test(t)) {
        this.pos++;
        items.push({ type: 'font', font: FONTS[name]!, body: this.until(stops) });
        break;
      }
      if (t === '\\color') {
        this.pos++;
        const color = this.raw();
        this.blanks();
        items.push({ type: 'color', color, body: this.next === '{' ? this.argument() : this.until(stops) });
        continue;
      }
      if (t === '\\over' || t === '\\choose' || t === '\\atop') {
        this.pos++;
        const bottom = this.until(stops);
        const fraction: MathNode = { type: 'fraction', top: row(items), bottom, bar: t === '\\over' };
        return t === '\\choose' ? { type: 'fence', open: '(', close: ')', body: fraction } : fraction;
      }
      items.push(this.scripted());
    }
    return row(items);
  }

  private scripted(): MathNode {
    let base: MathNode = /^[_^]$/.test(this.next!) ? row([]) : this.atom();
    let sub: MathNode | undefined;
    const above: MathNode[] = [];
    for (;;) {
      this.blanks();
      const t = this.next;
      if (t === '\\limits' || t === '\\nolimits') {
        this.pos++;
        if (base.type === 'operator') base = { ...base, limits: t === '\\limits' };
      } else if (t === "'") {
        this.pos++;
        above.push({ type: 'symbol', text: '′', cls: 'ord' });
      } else if (t === '_' && !sub) {
        this.pos++;
        sub = this.argument();
      } else if (t === '^') {
        this.pos++;
        above.push(this.argument());
      } else break;
    }
    return sub || above.length ? { type: 'script', base, ...(sub ? { sub } : {}), ...(above.length ? { sup: row(above) } : {}) } : base;
  }

  /** A group in braces, or a single symbol. */
  private argument(): MathNode {
    this.blanks();
    if (this.next === undefined || this.next === '}') return row([]);
    // `\frac12` is a half.
    return /^\d$/.test(this.next) ? { type: 'symbol', text: this.tokens[this.pos++]!, cls: 'ord', font: 'rm' } : this.atom();
  }

  private group(): MathNode {
    const body = this.until(['}']);
    this.take('}');
    // Braces make an ordinary symbol of what they hold.
    return body.type === 'symbol' || body.type === 'row' ? body : { type: 'row', items: [body] };
  }

  /** Characters between braces, as they are. */
  private raw(): string {
    if (!this.take('{')) return this.tokens[this.pos++] ?? '';
    let text = '';
    for (let depth = 1; this.pos < this.tokens.length; this.pos++) {
      const t = this.tokens[this.pos]!;
      if (t === '{') depth++;
      if (t === '}' && --depth === 0) break;
      text += t;
    }
    this.pos++;
    return text;
  }

  private delimiter(): string {
    this.blanks();
    const t = this.tokens[this.pos++] ?? '.';
    if (t === '.') return '';
    if (t[0] !== '\\') return { '<': '⟨', '>': '⟩' }[t] ?? t;
    const s = named(t.slice(1));
    return s?.type === 'symbol' ? s.text : '';
  }

  private atom(): MathNode {
    if (++this.depth > DEEPEST) throw new Error('too deep');
    const node = this.read();
    this.depth--;
    return node;
  }

  private read(): MathNode {
    const t = this.tokens[this.pos++]!;
    if (t === '{') return this.group();
    if (t === '~') return { type: 'space', em: 0.33 };
    if (t === '&') return row([]);
    if (/^\d$/.test(t)) {
      let text = t;
      while (/^\d$/.test(this.next ?? '') || (this.next === '.' && /^\d$/.test(this.tokens[this.pos + 1] ?? ''))) text += this.tokens[this.pos++]!;
      return { type: 'symbol', text, cls: 'ord', font: 'rm' };
    }
    return t[0] === '\\' && t.length > 1 ? this.command(t.slice(1)) : character(t);
  }

  private command(name: string): MathNode {
    if (has(SPACES, name)) return { type: 'space', em: SPACES[name]! };
    if (/^\s$/.test(name)) return { type: 'space', em: 0.33 };
    const known = named(name);
    if (known) return known;
    if (has(FONTS, name)) return { type: 'font', font: FONTS[name]!, body: this.argument() };
    if (has(TEXTS, name)) return this.text(TEXTS[name]!);
    if (ACCENTS.has(name)) return { type: 'accent', kind: name, body: this.argument() };
    if (NOTHING.has(name)) {
      if (name === 'left') return this.fence();
      if (name === 'right' || name === 'middle') return { type: 'symbol', text: this.delimiter(), cls: name === 'right' ? 'close' : 'rel' };
      return row([]);
    }
    const size = /^(big|Big|bigg|Bigg)([lrm]?)$/.exec(name);
    if (size) {
      const cls = ({ l: 'open', r: 'close', m: 'rel' } as Record<string, MathClass>)[size[2]!] ?? 'ord';
      return { type: 'fence', open: this.delimiter(), close: '', size: SIZES[size[1]!]!, cls, body: row([]) };
    }
    switch (name) {
      case 'frac': case 'dfrac': case 'tfrac': case 'cfrac':
        return { type: 'fraction', top: this.argument(), bottom: this.argument(), bar: true, ...(name === 'frac' ? {} : { display: name !== 'tfrac' }) };
      case 'binom': case 'dbinom': case 'tbinom':
        return { type: 'fence', open: '(', close: ')', body: { type: 'fraction', top: this.argument(), bottom: this.argument(), bar: false } };
      case 'sqrt': {
        this.blanks();
        let index: MathNode | undefined;
        if (this.next === '[') {
          this.pos++;
          index = this.until([']']);
          this.pos++;
        }
        return { type: 'root', body: this.argument(), ...(index ? { index } : {}) };
      }
      case 'overset': case 'stackrel': return { type: 'stack', over: this.argument(), base: this.argument() };
      case 'underset': return { type: 'stack', under: this.argument(), base: this.argument() };
      case 'xrightarrow': case 'xleftarrow': {
        const over = this.argument();
        return { type: 'stack', over, base: named(name === 'xrightarrow' ? 'longrightarrow' : 'longleftarrow')! };
      }
      case 'substack': {
        this.take('{');
        const rows: MathNode[][] = [];
        do rows.push([this.until(['\\\\', '}'])]); while (this.take('\\\\'));
        this.take('}');
        return { type: 'table', rows, align: 'c', tight: true };
      }
      case 'operatorname': case 'operatorname*': return { type: 'operator', text: this.raw().trim(), big: false, limits: name.endsWith('*') };
      case 'textcolor': return { type: 'color', color: this.raw(), body: this.argument() };
      case 'boxed': case 'fbox': return { type: 'accent', kind: 'boxed', body: this.argument() };
      case 'pmod': return row([{ type: 'space', em: 1 }, { type: 'fence', open: '(', close: ')', body: row([named('mod')!, { type: 'space', em: 0.33 }, this.argument()]) }]);
      case 'bmod': return { type: 'symbol', text: 'mod', cls: 'bin', font: 'rm' };
      case 'not': {
        const s = this.argument();
        return s.type === 'symbol' ? { ...s, text: NOT[s.text] ?? `${s.text}\u0338` } : s;
      }
      case 'phantom': case 'hphantom': case 'vphantom': case 'label': case 'tag': case 'hspace': case 'vspace':
        this.raw();
        return row([]);
      case 'begin': return this.environment(this.raw().trim());
      default: return { type: 'unknown', text: `\\${name}` };
    }
  }

  /** Text may have formulas between dollar signs. */
  private text(font: MathFont): MathNode {
    const parts = this.raw().split('$');
    return row(parts.flatMap((p, i): MathNode[] => (p === '' ? [] : i % 2 ? [new Reader(p).whole()] : [{ type: 'text', text: p.replace(/\\([^a-zA-Z])/g, '$1'), font }])));
  }

  private fence(): MathNode {
    const open = this.delimiter();
    const body = this.until(['\\right']);
    return { type: 'fence', open, close: this.take('\\right') ? this.delimiter() : '', body };
  }

  private environment(name: string): MathNode {
    const columns = name === 'array' ? this.raw() : '';
    if (/^alignat/.test(name)) this.raw();
    const rows: MathNode[][] = [];
    do {
      const cells: MathNode[] = [];
      this.take('\\hline');
      do cells.push(this.until(['&', '\\\\', '\\end'])); while (this.take('&'));
      rows.push(cells);
    } while (this.take('\\\\'));
    if (this.take('\\end')) this.raw();
    // The last line may end with `\\`.
    const last = rows[rows.length - 1]!;
    if (rows.length > 1 && last.length === 1 && last[0]!.type === 'row' && last[0]!.items.length === 0) rows.pop();
    const wide = Math.max(...rows.map((r) => r.length));
    if (EQUATIONS.test(name)) {
      return { type: 'table', rows, align: /^(?:gather|multline)/.test(name) ? 'c'.repeat(wide) : 'rl'.repeat(wide).slice(0, wide), tight: true };
    }
    const given = columns.replace(/[^lcr]/g, '');
    const table: MathNode = { type: 'table', rows, align: given.padEnd(wide, name === 'cases' ? 'l' : 'c') };
    const [open, close] = (has(TABLES, name) ? TABLES[name] : undefined) ?? ['', ''];
    return open || close ? { type: 'fence', open, close, body: table } : table;
  }
}

export const parseLatex = (source: string): MathNode => new Reader(source).whole();
