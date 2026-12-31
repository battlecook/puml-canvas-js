/** The AsciiMath notation, see asciimath.org. */
import type { MathFont, MathNode } from '../../ast/math.js';
import { character, DEEPEST, named, row } from './symbols.js';

/** Notation and the LaTeX name of what it means. */
const ALIASES = new Map(([
  ['*', 'cdot'], ['**', 'ast'], ['***', 'star'], ['\\\\', 'backslash'], ['setminus', 'setminus'], ['xx', 'times'], ['-:', 'div'], ['divide', 'div'],
  ['|><', 'ltimes'], ['><|', 'rtimes'], ['|><|', 'bowtie'], ['@', 'circ'], ['o+', 'oplus'], ['ox', 'otimes'], ['o.', 'odot'], ['^^', 'wedge'],
  ['^^^', 'bigwedge'], ['vv', 'vee'], ['vvv', 'bigvee'], ['nn', 'cap'], ['nnn', 'bigcap'], ['uu', 'cup'], ['uuu', 'bigcup'], ['+-', 'pm'], ['-+', 'mp'],
  ['!=', 'ne'], [':=', 'coloneq'], ['<=', 'le'], ['lt=', 'le'], ['>=', 'ge'], ['gt=', 'ge'], ['mlt', 'll'], ['mgt', 'gg'], ['-<', 'prec'], ['-lt', 'prec'], ['>-', 'succ'],
  ['-<=', 'preceq'], ['>-=', 'succeq'], ['!in', 'notin'], ['sub', 'subset'], ['sup', 'supset'], ['sube', 'subseteq'], ['supe', 'supseteq'],
  ['-=', 'equiv'], ['~=', 'cong'], ['~~', 'approx'], ['~', 'sim'], ['prop', 'propto'], ['not', 'neg'], ['=>', 'Rightarrow'], ['<=>', 'Leftrightarrow'],
  ['AA', 'forall'], ['EE', 'exists'], ['_|_', 'bot'], ['TT', 'top'], ['|--', 'vdash'], ['|==', 'models'], ['del', 'partial'], ['grad', 'nabla'],
  ['O/', 'emptyset'], ['oo', 'infty'], ['/_', 'angle'], ['/_\\', 'triangle'], [':.', 'therefore'], [":'", 'because'], ['...', 'ldots'], ['uarr', 'uparrow'],
  ['darr', 'downarrow'], ['rarr', 'rightarrow'], ['->', 'to'], ['>->', 'rightarrowtail'], ['->>', 'twoheadrightarrow'], ['|->', 'mapsto'],
  ['larr', 'leftarrow'], ['harr', 'leftrightarrow'], ['rArr', 'Rightarrow'], ['lArr', 'Leftarrow'], ['hArr', 'Leftrightarrow'],
] as Array<[string, string]>));
const PLAIN = ('alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi varphi chi psi omega '
  + 'Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega sum prod int oint in aleph cdots vdots ddots diamond square lim Lim sin cos tan sec csc cot sinh cosh tanh '
  + 'arcsin arccos arctan log ln exp det dim mod gcd lcm lub glb min max ne le ge lt gt times div cdot ast star circ oplus otimes odot wedge vee cap cup prec succ '
  + 'subset supset subseteq supseteq equiv cong approx sim propto neg forall exists bot top vdash models partial nabla emptyset infty angle therefore because '
  + 'ldots uparrow downarrow rightarrow to mapsto leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow iff implies hbar ell bigwedge bigvee bigcap bigcup pm mp').split(' ');
for (const name of PLAIN) if (!ALIASES.has(name)) ALIASES.set(name, name);

const LETTERS: Record<string, string> = { CC: 'ℂ', NN: 'ℕ', QQ: 'ℚ', RR: 'ℝ', ZZ: 'ℤ' };
const FONTS: Record<string, MathFont> = {
  bb: 'bf', bbb: 'bb', cc: 'cal', tt: 'tt', fr: 'frak', sf: 'sf', mathbf: 'bf', mathbb: 'bb', mathcal: 'cal', mathtt: 'tt', mathfrak: 'frak', mathsf: 'sf', mathrm: 'rm',
};
const ACCENTS: Record<string, string> = {
  hat: 'widehat', bar: 'overline', overline: 'overline', ol: 'overline', vec: 'vec', dot: 'dot', ddot: 'ddot', tilde: 'tilde', ul: 'underline', underline: 'underline',
  ubrace: 'underbrace', underbrace: 'underbrace', obrace: 'overbrace', overbrace: 'overbrace', overarc: 'overarc', cancel: 'cancel',
};
const FENCES: Record<string, [string, string]> = { abs: ['|', '|'], floor: ['⌊', '⌋'], ceil: ['⌈', '⌉'], norm: ['‖', '‖'] };
const BINARY = new Set(['root', 'frac', 'stackrel', 'overset', 'underset', 'color', 'id', 'class']);
const OPEN: Record<string, string> = { '(': '(', '[': '[', '{': '{', '(:': '⟨', '<<': '⟨', langle: '⟨', '{:': '', '|__': '⌊', '|~': '⌈', lfloor: '⌊', lceil: '⌈' };
const CLOSE: Record<string, string> = { ')': ')', ']': ']', '}': '}', ':)': '⟩', '>>': '⟩', rangle: '⟩', ':}': '', '__|': '⌋', '~|': '⌉', rfloor: '⌋', rceil: '⌉' };
const WORDS = new Set(['and', 'or', 'if']);
const DIFFERENTIALS = new Set(['dx', 'dy', 'dz', 'dt']);

const KNOWN = new Set([
  ...ALIASES.keys(), ...Object.keys(LETTERS), ...Object.keys(FONTS), ...Object.keys(ACCENTS), ...Object.keys(FENCES), ...BINARY,
  ...Object.keys(OPEN), ...Object.keys(CLOSE), ...WORDS, ...DIFFERENTIALS, 'sqrt', 'text', 'mbox', 'quad', 'qquad', '\\ ', '//', '|:', ':|',
]);
const LONGEST = Math.max(...[...KNOWN].map((k) => k.length));

type Token = { kind: 'known' | 'number' | 'char' | 'string'; text: string; at: number; to: number };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < source.length) {
    if (/\s/.test(source[at]!)) {
      at++;
      continue;
    }
    const quoted = /^"([^"]*)"/.exec(source.slice(at));
    const number = /^\d+(?:\.\d+)?/.exec(source.slice(at, at + 400));
    let size = Math.min(LONGEST, source.length - at);
    while (size > 0 && !KNOWN.has(source.slice(at, at + size))) size--;
    const c = String.fromCodePoint(source.codePointAt(at)!);
    const [kind, text, length]: [Token['kind'], string, number] = quoted ? ['string', quoted[1]!, quoted[0].length]
      : number ? ['number', number[0], number[0].length] : size > 0 ? ['known', source.slice(at, at + size), size] : ['char', c, c.length];
    tokens.push({ kind, text, at, to: at + length });
    at += length;
  }
  return tokens;
}

class Reader {
  private pos = 0;
  private depth = 0;
  /** Attempts to find the other `|`; there is an end to them. */
  private tries = 2000;
  constructor(private readonly source: string, private readonly tokens: Token[]) {}

  private get next(): Token | undefined { return this.tokens[this.pos]; }
  private is(...texts: string[]): boolean {
    const t = this.next;
    return t !== undefined && t.kind !== 'string' && texts.includes(t.text);
  }
  private closes(): boolean {
    const t = this.next;
    return t?.kind === 'known' && t.text in CLOSE;
  }

  whole(): MathNode {
    const items: MathNode[] = [];
    while (this.next) {
      items.push(this.expression(''));
      // A bracket that nothing opened.
      if (this.next) items.push({ type: 'symbol', text: CLOSE[this.next.text] ?? this.next.text, cls: 'close' });
      this.pos++;
    }
    return row(items);
  }

  /** Up to a closing bracket or one of the characters in `stops`. */
  private expression(stops: string): MathNode {
    const items: MathNode[] = [];
    while (this.next && !this.closes() && !(stops && this.next.kind !== 'string' && this.next.text.length === 1 && stops.includes(this.next.text))) {
      const top = this.scripted(stops);
      if (this.is('/') && this.tokens[this.pos + 1]) {
        this.pos++;
        const bottom = this.closes() ? row([]) : this.scripted(stops);
        items.push({ type: 'fraction', top: bare(top), bottom: bare(bottom), bar: true });
      } else items.push(top);
    }
    return row(items);
  }

  private scripted(stops: string): MathNode {
    const base = this.simple(stops);
    let [sub, sup]: Array<MathNode | undefined> = [undefined, undefined];
    if (this.is('_')) {
      this.pos++;
      sub = bare(this.argument(stops));
    }
    if (this.is('^')) {
      this.pos++;
      sup = bare(this.argument(stops));
    }
    return sub || sup ? { type: 'script', base, ...(sub ? { sub } : {}), ...(sup ? { sup } : {}) } : base;
  }

  private argument(stops: string): MathNode {
    return !this.next || this.closes() ? row([]) : this.simple(stops);
  }

  private simple(stops: string): MathNode {
    if (++this.depth > DEEPEST) throw new Error('too deep');
    const node = this.read(stops);
    this.depth--;
    return node;
  }

  private read(stops: string): MathNode {
    const t = this.tokens[this.pos++]!;
    if (t.kind === 'string') return { type: 'text', text: t.text, font: 'rm' };
    if (t.kind === 'number') return { type: 'symbol', text: t.text, cls: 'ord', font: 'rm' };
    if (t.text === '|') return this.bars(stops);
    if (t.kind === 'char') return character(t.text);
    const name = t.text;
    if (name in OPEN) return this.fence(OPEN[name]!);
    if (WORDS.has(name)) return { type: 'row', items: [{ type: 'space', em: 1 }, { type: 'text', text: name, font: 'rm' }, { type: 'space', em: 1 }] };
    if (DIFFERENTIALS.has(name)) return row([...name].map(character));
    if (name === 'quad' || name === 'qquad') return { type: 'space', em: name === 'quad' ? 1 : 2 };
    if (name === '\\ ') return { type: 'space', em: 0.33 };
    if (name === '//') return character('/');
    if (name === '|:' || name === ':|') return character('|');
    if (name === 'sqrt') return { type: 'root', body: bare(this.argument(stops)) };
    if (name === 'text' || name === 'mbox') return { type: 'text', text: this.raw(), font: 'rm' };
    if (name in FONTS) {
      const body = bare(this.argument(stops));
      return body.type === 'text' ? { ...body, font: FONTS[name]! } : { type: 'font', font: FONTS[name]!, body };
    }
    if (name in ACCENTS) {
      const body = bare(this.argument(stops));
      const narrow = body.type === 'symbol' && body.text.length < 3;
      const kind = ACCENTS[name]!;
      return { type: 'accent', kind: narrow ? { widehat: 'hat', overline: 'bar' }[kind] ?? kind : kind === 'vec' ? 'overrightarrow' : kind, body };
    }
    if (name in FENCES) {
      const [open, close] = FENCES[name]!;
      return { type: 'fence', open, close, body: bare(this.argument(stops)) };
    }
    if (BINARY.has(name)) return this.binary(name, stops);
    if (name in LETTERS) return { type: 'symbol', text: LETTERS[name]!, cls: 'ord', font: 'rm' };
    return named(ALIASES.get(name) ?? '') ?? character(name);
  }

  private binary(name: string, stops: string): MathNode {
    if (name === 'color' || name === 'id' || name === 'class') {
      const value = this.raw();
      const body = bare(this.argument(stops));
      return name === 'color' ? { type: 'color', color: value.trim(), body } : body;
    }
    const [a, b] = [bare(this.argument(stops)), bare(this.argument(stops))];
    switch (name) {
      case 'root': return { type: 'root', index: a, body: b };
      case 'frac': return { type: 'fraction', top: a, bottom: b, bar: true };
      case 'underset': return { type: 'stack', base: b, under: a };
      default: return { type: 'stack', base: b, over: a };
    }
  }

  /** The characters between brackets, as they are. */
  private raw(): string {
    const t = this.next;
    if (!t) return '';
    if (t.kind === 'string' || !'([{'.includes(t.text)) {
      this.pos++;
      return t.text;
    }
    const close = { '(': ')', '[': ']', '{': '}' }[t.text]!;
    const end = this.source.indexOf(close, t.to);
    const to = end < 0 ? this.source.length : end;
    while (this.next && this.next.at < to + 1) this.pos++;
    return this.source.slice(t.to, to);
  }

  private fence(open: string): MathNode {
    const matrix = this.matrix(open);
    if (matrix) return matrix;
    // Commas and bars in brackets have nothing to do with those around.
    const body = this.expression('');
    if (!this.closes()) return row([{ type: 'symbol', text: open, cls: 'open' }, ...(body.type === 'row' ? body.items : [body])]);
    return { type: 'fence', open, close: CLOSE[this.tokens[this.pos++]!.text]!, body };
  }

  /** `[[a, b], [c, d]]`, whatever the brackets around are. */
  private matrix(open: string): MathNode | undefined {
    const inner = this.next?.text;
    if (inner !== '(' && inner !== '[') return undefined;
    // Rows follow each other at once, so most brackets are ruled out here.
    const end = this.partner(this.pos);
    const after = this.tokens[end + 1];
    if (end < 0 || !after || !(after.text === ',' || (after.text in CLOSE && open === '[' && inner === '['))) return undefined;
    const start = this.pos;
    const rows: MathNode[][] = [];
    const close = inner === '(' ? ')' : ']';
    for (;;) {
      if (!this.is(inner)) break;
      this.pos++;
      const cells = [this.expression(',')];
      while (this.is(',')) {
        this.pos++;
        cells.push(this.expression(','));
      }
      if (!this.is(close)) break;
      this.pos++;
      rows.push(cells);
      if (this.is(',')) {
        this.pos++;
        continue;
      }
      if (!this.closes() || rows.some((r) => r.length !== rows[0]!.length) || (rows.length === 1 && cells.length === 1)) break;
      const end = CLOSE[this.tokens[this.pos++]!.text]!;
      const align = (open === '{' && end === '' ? 'l' : 'c').repeat(cells.length);
      return { type: 'fence', open, close: end, body: { type: 'table', rows, align } };
    }
    this.pos = start;
    return undefined;
  }

  /** Index of the bracket that closes the one at `from`. */
  private partner(from: number): number {
    if (this.tries-- <= 0) return -1;
    let depth = 0;
    for (let i = from; i < this.tokens.length; i++) {
      const t = this.tokens[i]!;
      if (t.kind !== 'known') continue;
      if (t.text in OPEN) depth++;
      else if (t.text in CLOSE && --depth === 0) return i;
    }
    return -1;
  }

  /** `|x|`, or a single bar as in `P(a|b)`. */
  private bars(stops: string): MathNode {
    const mid: MathNode = { type: 'symbol', text: '|', cls: 'ord' };
    if (stops.includes('|') || this.tries-- <= 0) return mid;
    let depth = 0;
    let end = this.pos;
    for (; end < this.tokens.length; end++) {
      const t = this.tokens[end]!;
      if (t.kind !== 'string' && t.text === '|' && depth === 0) break;
      if (t.kind !== 'known') continue;
      if (t.text in OPEN) depth++;
      else if (t.text in CLOSE && --depth < 0) return mid;
    }
    if (end >= this.tokens.length || end === this.pos) return mid;
    const body = this.expression('|');
    if (!this.is('|')) return row([mid, body]);
    this.pos++;
    return { type: 'fence', open: '|', close: '|', body };
  }
}

/** Brackets that only hold a part together are not shown. */
function bare(node: MathNode): MathNode {
  return node.type === 'fence' && /^[([{]?$/.test(node.open) && /^[)\]}]?$/.test(node.close) && node.body.type !== 'table' ? node.body : node;
}

export const parseAsciiMath = (source: string): MathNode => new Reader(source, tokenize(source)).whole();
