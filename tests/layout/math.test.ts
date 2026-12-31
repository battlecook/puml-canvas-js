import { describe, it, expect } from 'vitest';
import { compile, parse } from '../../src/index.js';
import type { MathAst, MathNode } from '../../src/ast/math.js';
import { parseFormula } from '../../src/parser/math/index.js';
import type { Scene, Shape } from '../../src/scene/types.js';

const ascii = (s: string): MathNode => parseFormula(s, 'math');
const latex = (s: string): MathNode => parseFormula(s, 'latex');
type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
const flat = (shapes: Shape[]): Shape[] => shapes.flatMap((s) => (s.type === 'group' ? flat(s.children) : [s]));
const texts = (scene: Scene): Array<Of<'text'>> => flat(scene.children).filter((s): s is Of<'text'> => s.type === 'text');
const find = (scene: Scene, text: string): Of<'text'> => texts(scene).find((t) => t.text === text)!;
const math = (s: string): Scene => compile(`@startmath\n${s}\n@endmath`);
const tex = (s: string): Scene => compile(`@startlatex\n${s}\n@endlatex`);

/** Short form of a formula, to compare the structure. */
function show(n: MathNode | undefined): string {
  if (!n) return '';
  switch (n.type) {
    case 'symbol': case 'text': case 'operator': case 'unknown': return n.text;
    case 'row': return n.items.map(show).join('');
    case 'fraction': return `<${show(n.top)}/${show(n.bottom)}>`;
    case 'root': return `root[${show(n.index)}](${show(n.body)})`;
    case 'script': return `${show(n.base)}_[${show(n.sub)}]^[${show(n.sup)}]`;
    case 'fence': return `${n.open || '.'}${show(n.body)}${n.close || '.'}`;
    case 'accent': return `${n.kind}(${show(n.body)})`;
    case 'table': return n.rows.map((r) => r.map(show).join('&')).join(';');
    case 'stack': return `stack[${show(n.under)}][${show(n.over)}](${show(n.base)})`;
    case 'space': return ' ';
    case 'font': return `${n.font}(${show(n.body)})`;
    case 'color': return `${n.color}(${show(n.body)})`;
    case 'display': return show(n.body);
  }
}

describe('AsciiMath', () => {
  it.each([
    ['(a+b)/(2a)', '<a+b/2a>'], ['a_0/2', '<a_[0]^[]/2>'], ['x_12^34', 'x_[12]^[34]'], ['x^(n+1)', 'x_[]^[n+1]'], ['(x)(y)', '(x)(y)'],
    ['sum_(n=1)^oo', '∑_[n=1]^[∞]'], ['npit', 'nπt'], ['d/dx f', '<d/dx>f'], ['-b+-sqrt(b)', '−b±root[](b)'], ['root(3)(x)', 'root[3](x)'],
    ['a<=b', 'a≤b'], ['h->0', 'h→0'], ['bb"x"', 'x'], ['RR', 'ℝ'], ['text(a b)c', 'a bc'], ['"a (b"', 'a (b'], ['P(y|x)', 'P(y|x)'], ['|x|+1', '|x|+1'],
    ['abs(x/2)', '|<x/2>|'], ['[[a,b],[c,d]]', '[a&b;c&d]'], ['{(x,1),(y,2):}', '{x&1;y&2.'], ['(a,b)', '(a,b)'], ['hat(ab)', 'widehat(ab)'], ['vec x', 'vec(x)'],
    ['stackrel(a)(=)', 'stack[][a](=)'], ['color(red)(x)', 'red(x)'], ['f(x', 'f(x'], ['x)', 'x)'],
  ])('reads %s', (source, expected) => expect(show(ascii(source))).toBe(expected));
});

describe('LaTeX', () => {
  it.each([
    ['\\frac{a}{b}', '<a/b>'], ['\\frac12', '<1/2>'], ['x_i^2', 'x_[i]^[2]'], ['x^12', 'x_[]^[1]2'], ["f''^2", 'f_[]^[′′2]'], ['\\sqrt[3]{x}', 'root[3](x)'],
    ['\\left( a \\right]', '(a]'], ['\\left. a \\right|', '.a|'], ['\\binom nk', '(<n/k>)'], ['a \\over b', '<a/b>'], ['\\mathbf{x}', 'bf(x)'], ['\\text{ or $x$}', ' or x'],
    ['\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}', '(1&0;0&1)'], ['\\begin{cases}a&b\\\\c&d\\\\\\end{cases}', '{a&b;c&d.'], ['a\\\\b', 'a;b'], ['\\not=', '≠'],
    ['\\overset{a}{b}', 'stack[][a](b)'], ['\\foo x', '\\foox'], ['a % rest', 'a'], ['\\{a\\}', '{a}'], ['\\constructor', '\\constructor'], ['\\begin{toString}a\\end{toString}', 'a'],
  ])('reads %s', (source, expected) => expect(show(latex(source))).toBe(expected));

  it('gives up on formulas nested without end', () => {
    for (const s of ['{', '\\hat', 'x^', '\\left(']) expect(() => tex(s.repeat(3000))).not.toThrow();
    for (const s of ['(', '|(', 'sqrt ', '[[']) expect(() => math(s.repeat(3000))).not.toThrow();
  });
});

describe('formula layout', () => {
  it('puts limits above and below, other scripts beside', () => {
    const scene = tex('\\sum_{i}^{n} x_j');
    const sum = flat(scene.children).find((s): s is Of<'path'> => s.type === 'path')!;
    expect(sum).toBeDefined();
    expect(find(scene, 'i').y).toBeGreaterThan(find(scene, 'n').y + 20);
    expect(find(scene, 'i').x).toBeLessThan(find(scene, 'x').x);
    expect(find(scene, 'j').y).toBeGreaterThan(find(scene, 'x').y);
    expect(find(scene, 'j').font!.size).toBe(14);
  });

  it('sets a fraction around its line', () => {
    const scene = math('a/b');
    const bar = flat(scene.children).find((s): s is Of<'line'> => s.type === 'line')!;
    expect(find(scene, 'a').y).toBeLessThan(bar.y1);
    expect(find(scene, 'b').y).toBeGreaterThan(bar.y1 + 5);
    expect(find(scene, 'a').x).toBeCloseTo(find(scene, 'b').x, 1);
  });

  it('leaves space around operations but not after a sign', () => {
    const gap = (s: string): number => find(tex(s), 'b').x - find(tex(s), '−').x;
    expect(gap('a-b')).toBeGreaterThan(gap('-b') + 3);
  });

  it('aligns equations at their &', () => {
    const signs = texts(tex('\\begin{aligned}a+b&=c\\\\d&=e\\end{aligned}')).filter((t) => t.text === '=');
    expect(signs[0]!.x).toBeCloseTo(signs[1]!.x, 5);
  });

  it('reads colours and leaves other settings out', () => {
    expect(parse('@startlatex\nscale 2\ncolor blue\nbackgroundcolor #ffe\nx\n@endlatex')).toMatchObject({ kind: 'math', color: 'blue', scale: { factor: 2 } });
    const ast = parse('@startmath\nscale 2\nx\n@endmath') as MathAst;
    expect(show(ast.formula)).toBe('x');
  });

  it('stays within the picture', () => {
    const scene = math('((n),(k)) sum_(i=0)^n sqrt(x/(y/z))');
    for (const t of texts(scene)) {
      expect(t.x).toBeGreaterThan(0);
      expect(t.x).toBeLessThan(scene.width);
      expect(t.y).toBeLessThan(scene.height);
    }
  });
});

describe('formulas in labels', () => {
  it.each([
    ['sequence', 'A -> B : see <math>x|y:z</math>'], ['class', 'class A {\n <math>y/z</math>\n}'], ['activity', ':<latex>\\frac{y}{z}; y</latex>;'],
    ['sequence', 'A -> B\nnote right\n<latex>\ny \\\\ z\n</latex>\nend note'],
  ])('draws them in %s diagrams', (kind, body) => {
    const source = `@startuml\n${body}\n@enduml`;
    expect(parse(source).kind).toBe(kind);
    const shown = texts(compile(source));
    expect(shown.find((t) => t.text === 'y')?.font?.family).toMatch(/Times/);
    expect(shown.some((t) => /math|latex/.test(t.text))).toBe(false);
  });

  it('takes the colour of the text', () => {
    expect(find(compile('@startuml\nA -> B : <color:red><math>q</math>\n@enduml'), 'q').font!.color).toBe('red');
  });
});

it('does not take the text of a note for statements', () => {
  expect(parse('@startuml\nA -> B : go\nnote over A\n|= a |= b |\n| 1 | 2 |\nend note\n@enduml').kind).toBe('sequence');
  expect(parse('@startuml\nA -> B : go\nnote over A\nclass X\nendnote\n@enduml').kind).toBe('sequence');
  expect(parse('@startuml\nnote "x" as N\nclass A\n@enduml').kind).toBe('class');
});
