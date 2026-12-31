import { describe, expect, it } from 'vitest';
import { compile, preprocess } from '../src/index.js';
import type { PreprocessOptions } from '../src/index.js';

const run = (src: string, o?: PreprocessOptions): string =>
  preprocess(src, o).source.split('\n').filter((l) => l.trim()).join('\n');
const warn = (src: string, o?: PreprocessOptions): string[] => preprocess(src, o).warnings;

describe('preprocessor: variables and expressions', () => {
  it('leaves sources without directives untouched', () => {
    const src = '@startuml\nA -> B : 100% (sure) $x\n\n@enduml';
    expect(preprocess(src)).toEqual({ source: src, warnings: [] });
  });
  it('substitutes variables, longest name first', () => {
    expect(run('!$a = "x"\n!$ab = "y"\n$a $ab $abc')).toBe('x y $abc');
  });
  it('evaluates arithmetic with precedence', () => {
    expect(run('!$n = 1 + 2 * 3 - (4 / 2)\n$n')).toBe('5');
  });
  it('concatenates strings and honours ?=', () => {
    expect(run('!$a = "x" + 1\n!$a ?= "no"\n!$b ?= "yes"\n$a $b')).toBe('x1 yes');
  });
  it('reads JSON by key and index', () => {
    expect(run('!$j = {"n": "Bob", "l": [1, {"k": "deep"}]}\n$j.n $j.l[1].k')).toBe('Bob deep');
  });
  it('does not touch an email-like or numeric token', () => {
    expect(run('!define A z\n1A A')).toBe('1A z');
  });
  it('accepts predefined variables', () => {
    expect(run('$env', { variables: { $env: 'prod' } })).toBe('prod');
  });
});

describe('preprocessor: control flow', () => {
  it('if / elseif / else', () => {
    const src = (n: number): string => `!$n = ${n}\n!if ($n == 1)\none\n!elseif ($n == 2)\ntwo\n!else\nmany\n!endif`;
    expect([1, 2, 3].map((n) => run(src(n)))).toEqual(['one', 'two', 'many']);
  });
  it('nested if inside a branch not taken', () => {
    expect(run('!if (0)\n!if (1)\na\n!endif\nb\n!else\nc\n!endif')).toBe('c');
  });
  it('ifdef / ifndef', () => {
    expect(run('!define X\n!ifdef X\na\n!endif\n!ifndef X\nb\n!endif\n!ifdef Y\nc\n!endif')).toBe('a');
  });
  it('while and foreach', () => {
    expect(run('!$i = 0\n!while $i < 3\nn$i\n!$i = $i + 1\n!endwhile')).toBe('n0\nn1\nn2');
    expect(run('!foreach $x in ["a", "b"]\nv $x\n!endfor')).toBe('v a\nv b');
  });
});

describe('preprocessor: callables', () => {
  it('procedures with defaults and keyword arguments', () => {
    const def = '!procedure $msg($a, $b="B", $t="hi")\n$a -> $b : $t\n!endprocedure\n';
    expect(run(`${def}$msg("A")\n$msg("A", $t="yo")`)).toBe('A -> B : hi\nA -> B : yo');
  });
  it('unquoted procedures', () => {
    expect(run('!unquoted procedure P($a, $b)\n$a -> $b\n!endprocedure\nP(x, y)')).toBe('x -> y');
  });
  it('functions, one-line and recursive', () => {
    expect(run('!function $d($x) !return $x * 2\nv $d(4)')).toBe('v 8');
    expect(run('!function $f($n)\n!if ($n < 2)\n!return 1\n!endif\n!return $n * $f($n - 1)\n!endfunction\n$f(5)')).toBe('120');
  });
  it('keeps locals local and writes to existing globals', () => {
    expect(run('!$g = 1\n!procedure $p()\n!$g = 2\n!$l = 3\n!endprocedure\n$p()\n$g $l')).toBe('2 $l');
  });
  it('define with and without arguments, and ##', () => {
    expect(run('!define C(n) class n\n!define K foo\nC(K)\nK##_bar')).toBe('class foo\nfoo_bar');
  });
  it('picks an overload by argument count', () => {
    const def = '!unquoted procedure R($a, $b)\n$a--$b\n!endprocedure\n!unquoted procedure R($a, $b, $c)\n$a--$b:$c\n!endprocedure\n';
    expect(run(`${def}R(x, y)\nR(x, y, z)`)).toBe('x--y\nx--y:z');
  });
  it('does not take `//\'` inside a string for a block comment', () => {
    expect(run("!$a = '//x//'\n!$b = 1\n!$c = '/' + '/'\n$b /' gone '/ z")).toBe('1  z');
  });
  it('turns %newline() into real lines in generated skinparam blocks', () => {
    expect(run('!$s = "skinparam node {" + %newline() + "A b" + %newline() + "}"\n$s')).toBe('skinparam node {\nA b\n}');
  });
  it('definelong', () => {
    expect(run('!definelong AB(x)\nclass x\nx --> Z\n!enddefinelong\nAB(q)')).toBe('class q\nq --> Z');
  });
});

describe('preprocessor: builtins', () => {
  it('string, date and colour helpers', () => {
    expect(run('%upper("ab") %strlen("abc") %substr("hello", 1, 3) %splitstr("a,b", ",")')).toBe('AB 3 ell ["a","b"]');
    expect(run('%date("yyyy-MM-dd")', { now: new Date(2024, 1, 3) })).toBe('2024-02-03');
    expect(run('a%newline()b')).toBe('a\\nb');
    expect(run('%lighten("#000000", 10) %reverse_color("#FF0000")')).toMatch(/^#\w{6} #00FFFF$/);
  });
  it('dynamic calls', () => {
    expect(run('!procedure $go($x)\nran $x\n!endprocedure\n%invoke_procedure("$go", "1")')).toBe('ran 1');
  });
});

describe('preprocessor: include', () => {
  it('strips the wrapper and resolves relative to the including file', () => {
    const includes = { 'lib/a.puml': '@startuml\n!include b.puml\nclass A\n@enduml', 'lib/b.puml': 'class B' };
    expect(run('!include lib/a.puml', { includes })).toBe('class B\nclass A');
  });
  it('sub-parts and ids', () => {
    const includes = { 'f.puml': '@startuml(id=ONE)\nx\n!startsub S\ny\n!endsub\n@enduml\n@startuml(id=TWO)\nz\n@enduml' };
    expect(run('!includesub f.puml!S', { includes })).toBe('y');
    expect(run('!include f.puml!TWO', { includes })).toBe('z');
  });
  it('reports what was not supplied, on the diagram too', () => {
    expect(warn('!include <C4/C4_Context>')).toEqual(['!include <C4/C4_Context>']);
    const texts = compile('@startuml\n!include x.puml\nA -> B\n@enduml').children
      .map((s) => (s.type === 'text' ? s.text : ''));
    expect(texts.some((t) => t.includes('!include x.puml'))).toBe(true);
  });
  it('ignores prototype names in the include map', () => {
    expect(warn('!include constructor', { includes: {} })).toEqual(['!include constructor']);
  });
});

describe('preprocessor: hostile input terminates', () => {
  it.each([
    ['endless loop', '!while 1\nx\n!endwhile'],
    ['endless recursion', '!function $f()\n!return $f()\n!endfunction\n$f()'],
    ['include_many cycle', '!include_many a'],
    ['exponential macros', '!define a0 xxxxxxxxxx\n' +
      Array.from({ length: 40 }, (_, i) => `!define a${i + 1} a${i} a${i}`).join('\n') + '\na40'],
  ])('%s', (_, body) => {
    const t = Date.now();
    const r = preprocess(`@startuml\nA -> B\n${body}\n@enduml`, { includes: { a: '!include_many a' } });
    expect(r.warnings).toHaveLength(1);
    expect(r.source).toContain('A -> B');
    expect(r.source).toContain('@enduml');
    expect(Date.now() - t).toBeLessThan(5000);
  });
  it('unterminated blocks do not throw', () => {
    for (const s of ['!if (1)\na', '!procedure $p(\nb', '!endif\nc', '!$x = "abc', '!$x = [1,', '!if ('])
      expect(() => preprocess(`@startuml\n${s}\n@enduml`)).not.toThrow();
  });
});
