import { describe, it, expect } from 'vitest';
import { compile, parse, preprocess } from '../src/index.js';
import type { ContainerAst } from '../src/ast/container.js';
import type { Scene, Shape } from '../src/scene/types.js';

const uml = (...lines: string[]): string => ['@startuml', ...lines, '@enduml'].join('\n');
const flat = (shapes: Shape[]): Shape[] => shapes.flatMap((s) => (s.type === 'group' ? flat(s.children) : [s]));
type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
const all = <T extends Shape['type']>(scene: Scene, type: T): Array<Of<T>> => flat(scene.children).filter((s): s is Of<T> => s.type === type);
const texts = (scene: Scene): string[] => all(scene, 'text').map((t) => t.text);

describe('C4', () => {
  it.each(['Context', 'Container', 'Component', 'Deployment', 'Dynamic', 'Sequence'])('comes with C4_%s', (name) => {
    const r = preprocess(uml(`!include <C4/C4_${name}>`, 'Person(a, "Ann")', 'System(b, "Sys")', 'Rel(a, b, "Uses")'));
    expect(r.warnings).toEqual([]);
    expect(r.source).not.toContain('Person(');
    expect(r.source).toMatch(/== Ann/);
  });

  it.each([
    'https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/C4_Container.puml',
    'https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/v2.4.0/C4_Container.puml',
  ])('knows %s', (url) => expect(preprocess(uml(`!include ${url}`)).warnings).toEqual([]));

  it('leaves the choice to the includes given', () => {
    const includes = { '<C4/C4_Context>': 'class Mine' };
    expect(preprocess(uml('!include <C4/C4_Context>'), { includes }).source).toContain('class Mine');
    expect(preprocess(uml('!include https://example.org/C4_Context.puml')).warnings).toHaveLength(1);
  });

  it('draws elements, boundaries, relations and the legend', () => {
    const scene = compile(uml(
      '!include <C4/C4_Container>', 'Person(u, "User")', 'System_Boundary(s, "Shop") {', 'Container(w, "Web", "JS", "Sells")', '}',
      'Rel(u, w, "Uses", "HTTPS")', 'SHOW_LEGEND()'));
    expect(texts(scene)).toEqual(expect.arrayContaining(['User', 'Shop', '[system]', 'Web', '[JS]', 'Sells', 'Uses', '[HTTPS]']));
    expect(texts(scene).join('|')).toMatch(/Legend.*person.*container.*system boundary/);
    expect(all(scene, 'rect').some((r) => r.style?.fill === '#08427B')).toBe(true);
    expect(all(scene, 'rect').some((r) => r.style?.strokeDasharray)).toBe(true);
    // The picture of a person is as white as the text.
    expect(all(scene, 'path').some((p) => p.style?.fill === '#FFFFFF')).toBe(true);
    expect(all(scene, 'text').find((t) => t.text === 'Uses')?.font?.color).toBe('#666666');
  });

  it('applies tags to elements and relations', () => {
    const ast = parse(uml(
      '!include <C4/C4_Container>', 'AddElementTag("x", $bgColor="green", $shape=RoundedBoxShape())', 'AddElementTag("y", $shape=EightSidedShape())',
      'AddRelTag("async", $textColor="orange", $lineColor="orange", $lineStyle=DashedLine())',
      'Container(a, "A", $tags="x")', 'Container(b, "B", $tags="y")', 'Rel(a, b, "calls", $tags="async")')) as ContainerAst;
    expect(ast.nodes[0]).toMatchObject({ fill: 'green', round: 12.5 });
    expect(ast.nodes[1]).toMatchObject({ diagonal: 18 });
    expect(ast.relationships[0]).toMatchObject({ lineColor: 'orange', textColor: 'orange', lineStyle: 'dashed', targetMarker: 'arrow-closed' });
  });
});

describe('what C4 relies on', () => {
  const kinds: Array<[string, string]> = [
    ['sequence', 'A -> B'], ['class', 'class A'], ['component', '[A]'], ['deployment', 'node A'], ['object', 'object A'], ['usecase', '(A)'],
    ['state', '[*] --> A'], ['activity', 'start\n:a;\nstop'],
  ];
  it.each(kinds)('text around a %s diagram', (kind, body) => {
    const source = uml('title Ttt', 'header Hhh', 'footer Fff', 'caption Ccc', 'legend right', '| class | x |', 'end legend', body);
    expect(parse(source).kind).toBe(kind);
    expect(texts(compile(source))).toEqual(expect.arrayContaining(['Ttt', 'Hhh', 'Fff', 'Ccc', 'class']));
  });

  it('keeps fields called title and header', () => {
    const ast = parse(uml('class A {', 'title : String', 'header : int', '}', 'title Real'));
    expect(ast).toMatchObject({ title: 'Real', classes: [{ members: [{ name: 'title' }, { name: 'header' }] }] });
  });

  it('colours a legend', () => {
    const scene = compile(uml('skinparam LegendBackgroundColor transparent', 'skinparam LegendFontColor red', 'legend', 'text', 'end legend', '[A]'));
    expect(all(scene, 'text').find((t) => t.text === 'text')?.font?.color).toBe('red');
  });

  it('breaks long names at wrapWidth', () => {
    const name = 'one two three four five six seven eight nine ten';
    expect(texts(compile(uml(`rectangle "${name}" as A`)))).toContain(name);
    const wrapped = texts(compile(uml('skinparam wrapWidth 100', `rectangle "${name}" as A`)));
    expect(wrapped.length).toBeGreaterThan(2);
    expect(wrapped.join(' ')).toBe(name);
  });

  it('draws tables in names', () => {
    const scene = compile(uml('rectangle "Top\\n|= a |= b |\\n| 1 | 2 |" as A'));
    expect(texts(scene)).toEqual(expect.arrayContaining(['Top', 'a', 'b', '1', '2']));
  });

  it('leads a line round an element', () => {
    const scene = compile(uml('rectangle R {', '[A]', '[B]', '}', '[C]', 'A --> B', 'A --> C'));
    expect(all(scene, 'path').some((p) => /C/.test(p.d) && p.style?.fill === 'none')).toBe(true);
  });
});

describe('preprocessor details', () => {
  const run = (body: string): string => preprocess(uml(body)).source.split('\n').slice(1, -1).join('\n');
  it('takes a bare word in a comparison as text', () => {
    expect(run('!if (type != "")\nyes\n!endif')).toBe('yes');
    expect(run('!if FOO\nyes\n!else\nno\n!endif')).toBe('no');
  });
  it('knows its own functions and all colour names', () => {
    expect(run('%function_exists("%is_dark") %is_dark("khaki") %is_dark("#indigo")')).toBe('1 0 1');
  });
});
