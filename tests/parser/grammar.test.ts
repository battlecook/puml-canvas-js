import { describe, it, expect } from 'vitest';
import type { GrammarExpr } from '../../src/ast/grammar.js';
import { parseEbnf } from '../../src/parser/grammar/ebnf.js';
import { parseRegex } from '../../src/parser/grammar/regex.js';

/** An expression as a short text, to compare with. */
function show(e: GrammarExpr | undefined): string {
  switch (e?.type) {
    case undefined: return 'error';
    case 'literal': return `'${e.text}'`;
    case 'name': return e.text;
    case 'special': return `?${e.text}?`;
    case 'chars': return `[${e.negated ? '^' : ''}${e.items.join(' ')}]`;
    case 'seq': return `(${e.items.map(show).join(', ')})`;
    case 'alt': return `(${e.items.map(show).join(' | ')})`;
    case 'opt': return `opt ${show(e.body)}`;
    case 'rep': return `rep${e.label ?? ''} ${show(e.body)}`;
    case 'not': return `not ${show(e.body)}`;
    case 'group': return `<${e.label}>${show(e.body)}`;
    case 'note': return `${show(e.body)}#${e.text.trim()}`;
    case 'empty': return '-';
  }
}
const ebnf = (body: string): string => show(parseEbnf(`@startebnf\nx = ${body};\n@endebnf`).rules[0]!.expr);
const regex = (pattern: string): string => show(parseRegex(`@startregex\n${pattern}\n@endregex`).expr);

describe('EBNF parser', () => {
  it.each([
    ['"a" | b, ?c d?', "('a' | (b, ?c d?))"],
    ['[a], {b}, {c}-', '(opt a, opt rep b, rep c)'],
    ['(a | b), c', '((a | b), c)'],
    ['(a, b), c', '(a, b, c)'],
    ['3 * a, 2 * [b, c]', '(rep3× a, rep2× opt (b, c))'],
    ['a - b, c', '(a, not b, c)'],
    ['{a} - b', '(opt rep a, not b)'],
    [`"it's", 'say "x"', ";"`, `('it's', 'say "x"', ';')`],
    ['a b "c"', "(a, b, 'c')"],
    ['été | h-tab | a / b', '(été | h-tab | a | b)'],
    ['a (* one *), [b (* two *)] (* three *)', '(a#one, opt b#two#three)'],
    ['(* first *) a', 'a#first'],
    ['', '-'],
  ])('reads %s', (body, expected) => expect(ebnf(body)).toBe(expected));

  it.each(['a, ', '(a', 'a)', '[a}', '| a', 'a . b'])('reports %s', (body) => expect(ebnf(body)).toBe('error'));

  it('goes on after a rule that cannot be read', () => {
    const { rules } = parseEbnf('@startebnf\na = (b, c;\nd = e;\n@endebnf');
    expect(rules.map((r) => [r.name, show(r.expr)])).toEqual([['a', 'error'], ['d', 'e']]);
  });

  it('keeps comments between rules in their place', () => {
    const { items } = parseEbnf('@startebnf\n(* one\n  two *)\na = b,\n  c; d := e; (* three *)\n@endebnf');
    expect(items.map((i) => (i.kind === 'note' ? i.text : `${i.name}: ${i.body}`))).toEqual(['one\ntwo', 'a: b,\n  c', 'd: e', 'three']);
  });

  it('tells a title from a rule called title', () => {
    const ast = parseEbnf('@startebnf\ntitle My = title\ntitle = "x"\n | header | y;\n@endebnf');
    expect(ast.title).toBe('My = title');
    expect(ast.rules.map((r) => show(r.expr))).toEqual(["('x' | header | y)"]);
  });
});

describe('regex parser', () => {
  it.each([
    ['abc', "'abc'"],
    ['ab+', "('a', rep 'b')"],
    ['a?b*c+?', "(opt 'a', opt rep 'b', rep 'c')"],
    ['a{2}b{1,2}c{3,}', "(rep{2} 'a', rep{1,2} 'b', rep{3,} 'c')"],
    ['a{0,1}b{0,}c{,4}', "(opt 'a', opt rep 'b', rep{,4} 'c')"],
    ['a{b}', "'a{b}'"],
    ['^a.$', "(^, 'a', ., $)"],
    ['a|b(c|d)', "('a' | ('b', ('c' | 'd')))"],
    ['a||b', "('a' | - | 'b')"],
    [String.raw`\d\w+\.\*\bx`, String.raw`(\d, rep \w, '.*', \b, 'x')`],
    [String.raw`\Qa.b\E+`, String.raw`rep (\Q, 'a.b', \E)`],
    [String.raw`\p{Lu}\x41\x{1F600}\u0041\cA\0377\1`, String.raw`(\p{Lu}, \x41, \x{1F600}, \u0041, \cA, \0377, \1)`],
    ['[a-z0-9_]', '[a-z 0-9 _]'],
    [String.raw`[^\]\d-]`, String.raw`[^] \d -]`],
    ['[]a]', '[] a]'],
    ['[[:alpha:]x]', '[[:alpha:] x]'],
    ['(?:ab)*', "opt rep 'ab'"],
    ['(?<year>a)(?P<m>b)', "(<year>'a', <m>'b')"],
    ['a(?=b)(?<!c)', "('a', <?=>'b', <?<!>'c')"],
    ['(?i)a(?i:b)(?#note)', "((?i), 'a', <?i>'b')"],
    ['é😀+', "('é', rep '😀')"],
  ])('reads %s', (pattern, expected) => expect(regex(pattern)).toBe(expected));

  it.each(['a(b', 'a)', '*a', '[a', 'a\\', '(?', 'a**'])('reports %s', (pattern) => {
    const ast = parseRegex(`@startregex\n${pattern}\n@endregex`);
    expect(ast.expr).toBeUndefined();
    expect(ast.parseError).not.toBe('');
  });

  it('reads the options for names', () => {
    expect(parseRegex('@startregex\n!option language de\n!option useDescriptiveNames true\n\\d\n@endregex').names).toBe('de');
    expect(parseRegex('@startregex\n!option useDescriptiveNames false\n\\d\n@endregex').names).toBeUndefined();
  });

  it('joins lines to one pattern', () => expect(regex('ab\ncd')).toBe("'abcd'"));
});
