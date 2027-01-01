import { describe, expect, it } from 'vitest';
import { compile, parse } from '../../src/index.js';
import { orderRanks, type Vertex } from '../../src/layout/common/ranked/order.js';
import { breakCycles, rankNodes, type Link } from '../../src/layout/common/ranked/ranks.js';
import { shortestWay } from '../../src/layout/common/ranked/route.js';
import type { RectShape, Shape, TextShape } from '../../src/scene/types.js';

const link = (from: number, to: number, length = 1, weight = 1): Link => ({ from, to, length, weight });
const on = (rank: number, turn: number, home = -1): Vertex => ({ rank, home, turn });

describe('ranks', () => {
  it('puts every line downwards and keeps lines short', () => {
    // 0 → 1 → 2 → 3 and 0 → 4 → 3: node 4 may stand on rank 1 or 2.
    const ranks = rankNodes(5, [link(0, 1), link(1, 2), link(2, 3), link(0, 4), link(4, 3)]);
    expect(ranks.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect([1, 2]).toContain(ranks[4]);
  });
  it('pulls a source down to where it is used', () => {
    expect(rankNodes(4, [link(0, 1), link(1, 2), link(3, 2)])[3]).toBe(1);
  });
  it('keeps the least length of a line', () => {
    expect(rankNodes(2, [link(0, 1, 3)])).toEqual([0, 3]);
  });
  it('turns one line of a circle round', () => {
    const links = [link(0, 1), link(1, 2), link(2, 0)];
    breakCycles(3, links);
    expect(links.map((l) => [l.from, l.to])).toEqual([[0, 1], [1, 2], [0, 2]]);
  });
});

describe('order within the ranks', () => {
  const graph = { flats: [], parents: [], flip: false, leading: 0 };
  const segment = (from: number, to: number) => ({ from, to, weight: 1 });
  it('removes crossings', () => {
    const rows = orderRanks({
      ...graph, vertices: [on(0, 0), on(0, 1), on(1, 2), on(1, 3)], segments: [segment(0, 3), segment(1, 2)],
    });
    const place = (v: number): number => rows[v < 2 ? 0 : 1]!.indexOf(v);
    expect(Math.sign(place(0) - place(1))).toBe(Math.sign(place(3) - place(2)));
  });
  it('keeps the elements of a cluster together', () => {
    const rows = orderRanks({
      ...graph, parents: [-1], vertices: [on(0, 0), on(1, 1, 0), on(1, 2), on(1, 3, 0)],
      segments: [segment(0, 1), segment(0, 2), segment(0, 3)],
    });
    expect(Math.abs(rows[1]!.indexOf(1) - rows[1]!.indexOf(3))).toBe(1);
  });
  it('puts the start of a line within a rank on the left', () => {
    const rows = orderRanks({ ...graph, vertices: [on(0, 0), on(0, 1)], segments: [], flats: [{ from: 1, to: 0 }] });
    expect(rows[0]).toEqual([1, 0]);
  });
});

describe('way of a line', () => {
  it('is straight when nothing is in the way', () => {
    expect(shortestWay({ n: 0, m: 0 }, { n: 10, m: 100 }, [{ lo: -50, hi: 50, top: 40, bottom: 60 }])).toEqual([]);
  });
  it('bends at the corner of a gate', () => {
    const bends = shortestWay({ n: 0, m: 0 }, { n: 0, m: 100 }, [{ lo: 30, hi: 50, top: 40, bottom: 60 }]);
    expect(bends.length).toBeGreaterThan(0);
    expect(bends.every((b) => b.n === 30)).toBe(true);
  });
});

describe('placement as in PlantUML output', () => {
  const all = (shapes: Shape[]): Shape[] => shapes.flatMap((s) => (s.type === 'group' ? all(s.children) : [s]));
  const boxes = (...lines: string[]): ((name: string) => RectShape) => {
    const shapes = all(compile(['@startuml', ...lines, '@enduml'].join('\n')).children);
    return (name) => {
      const t = shapes.find((s): s is TextShape => s.type === 'text' && s.text === name)!;
      return shapes.filter((s): s is RectShape => s.type === 'rect' && t.x >= s.x && t.x <= s.x + s.w && t.y >= s.y && t.y <= s.y + s.h)
        .sort((a, b) => a.w * a.h - b.w * b.h)[0]!;
    };
  };
  it('leaves 60 between ranks and 35 between neighbours', () => {
    const box = boxes('class One', 'class Two', 'class Six', 'One --> Two', 'One --> Six');
    const [a, b, c] = [box('One'), box('Two'), box('Six')];
    expect(b.y - (a.y + a.h)).toBeCloseTo(60, 0);
    expect(c.x - (b.x + b.w)).toBeCloseTo(35, 0);
    expect(a.x + a.w / 2).toBeCloseTo((b.x + b.w / 2 + c.x + c.w / 2) / 2, 0);
  });
  it('puts an element next to a cluster when nothing else stands between them', () => {
    const box = boxes('rectangle R {', '[A]', '[B]', '}', '[C]', 'A --> B', 'A --> C');
    expect(box('C').y).toBeCloseTo(box('B').y, 0);
    expect(box('C').x).toBeGreaterThan(box('B').x + box('B').w);
  });
  it('treats notes like elements', () => {
    const at = boxes('class Foo', 'class Bar', 'Foo --> Bar', 'note top of Bar : over', 'note right of Foo : beside');
    const text = (name: string): TextShape => all(compile(['@startuml', 'class Foo', 'class Bar', 'Foo --> Bar', 'note top of Bar : over',
      'note right of Foo : beside', '@enduml'].join('\n')).children).find((s): s is TextShape => s.type === 'text' && s.text === name)!;
    const middle = at('Foo').y + at('Foo').h / 2;
    expect(text('over').y).toBeCloseTo(middle, 0);
    expect(text('beside').y).toBeCloseTo(middle, 0);
  });
  it('makes room for a note on a line', () => {
    const gap = (...more: string[]): number => {
      const at = boxes('class Foo', 'class Bar', 'Foo --> Bar', ...more);
      return at('Bar').y - at('Foo').y - at('Foo').h;
    };
    expect(gap()).toBeCloseTo(60, 0);
    expect(gap('note on link : here')).toBeCloseTo(95, 0);
  });
  it('draws an arrow with sockets upwards', () => {
    const box = boxes('[A]', '[B]', 'A .up(0).> B');
    expect(box('B').y).toBeLessThan(box('A').y);
  });
});

it('takes `Object` for the name of a class', () => {
  expect(parse('@startuml\nObject <|-- List\nObject : equals()\n@enduml')).toMatchObject({ kind: 'class' });
  expect(parse('@startuml\nobject Foo\nFoo --> Bar\n@enduml')).toMatchObject({ kind: 'object' });
});
