import { describe, expect, it } from 'vitest';
import { compile, parse } from '../../src/index.js';
import { measureText } from '../../src/layout/sequence/measure.js';
import type { Shape } from '../../src/scene/types.js';

/** Sizes and distances as PlantUML draws them. */
const scene = (...lines: string[]) => compile(['@startuml', ...lines, '@enduml'].join('\n'));
const flat = (shapes: Shape[]): Shape[] => shapes.flatMap((s) => (s.type === 'group' ? flat(s.children) : [s]));
const of = <T extends Shape['type']>(shapes: Shape[], type: T) =>
  flat(shapes).filter((s): s is Extract<Shape, { type: T }> => s.type === type);
const texts = (shapes: Shape[]): string[] => of(shapes, 'text').map((t) => t.text);

describe('text', () => {
  it('has the widths of the font PlantUML measures with', () => {
    expect(measureText('server', 12).width).toBeCloseTo(38, 0);
    expect(measureText('action A', 12).width).toBeCloseTo(49, 0);
    expect(measureText('Aa', 14).height).toBeCloseTo(16.3, 1);
    expect(measureText('Aa', 14, { bold: true }).width).toBeGreaterThan(measureText('Aa', 14).width);
  });
});

describe('activity diagrams', () => {
  it('are as large as the original', () => {
    const fork = scene('start', 'fork', ':action 1;', 'fork again', ':action 2;', 'end merge', 'stop');
    expect([fork.width, fork.height]).toEqual([224, 210]);
    const loop = scene('while (check filesize ?) is (not empty)', ':read file;', 'endwhile (empty)', ':close file;');
    expect(Math.abs(loop.height - 202)).toBeLessThan(2);
  });

  it('leaves 20 between steps and 10 around their text', () => {
    const [a, b] = of(scene(':one;', ':two;').children, 'rect');
    expect(a!.h).toBeCloseTo(34, 0);
    expect(b!.y - a!.y - a!.h).toBeCloseTo(20, 5);
  });

  it('goes straight down when only the else branch has steps', () => {
    const { children } = scene('if (a?) then (yes)', 'else (no)', ':b;', 'endif');
    const hex = of(children, 'polygon').find((p) => p.points.length === 6)!;
    const box = of(children, 'rect')[0]!;
    expect(box.x + box.w / 2).toBeCloseTo((hex.points[0]![0] + hex.points[1]![0]) / 2, 5);
  });
});

describe('component and deployment diagrams', () => {
  it('leaves 60 between ranks', () => {
    const [a, b] = of(scene('rectangle A', 'rectangle B', 'A --> B').children, 'rect');
    expect(b!.y - a!.y - a!.h).toBeCloseTo(60, 0);
  });

  it('draws ball and socket in the middle of a line', () => {
    const line = (mark: string) => scene('component A', 'component B', `A -${mark}- B`).children;
    expect(texts(line('(0)'))).toEqual(expect.arrayContaining(['A', 'B']));
    expect(of(line('0'), 'circle').map((c) => c.r)).toEqual([6]);
    expect(of(line('(0)'), 'circle').map((c) => c.r)).toEqual([10, 6]);
  });

  it('takes names without a declaration for interfaces', () => {
    const ast = parse('@startuml\nnode foo\nfoo --> bar\n@enduml');
    expect('nodes' in ast && ast.nodes.map((n) => 'nodeKind' in n && n.nodeKind)).toEqual(['node', 'interface']);
  });

  it('runs the border of an element through its ports', () => {
    const { children } = scene('[c]', 'node N {', 'port p1', 'port p2', 'file f', '}', 'c --> p1', 'c --> p2', 'p1 --> f');
    const ports = of(children, 'rect').filter((r) => r.w === 12 && r.h === 12);
    expect(ports).toHaveLength(2);
    expect(ports[0]!.y).toBeCloseTo(ports[1]!.y, 5);
  });

  it('keeps elements next to use cases', () => {
    const all = texts(scene('(Use) --> [Comp]', ':User: --> (Use)').children);
    expect(all).toEqual(expect.arrayContaining(['Use', 'Comp', 'User']));
  });
});

describe('objects', () => {
  it('reads maps between classes', () => {
    const all = texts(scene('class A', 'map Cities {', 'UK => London', 'USA => Washington', '}', 'A --> Cities').children);
    expect(all).toEqual(expect.arrayContaining(['Cities', 'UK', 'London', 'USA', 'Washington']));
  });

  it('puts dotted names into packages', () => {
    const ast = parse('@startuml\nobject shop.Cart\nobject shop.Item\n@enduml');
    expect('nodes' in ast && ast.nodes).toMatchObject([{ name: 'shop', children: [{ name: 'Cart' }, { name: 'Item' }] }]);
  });
});
