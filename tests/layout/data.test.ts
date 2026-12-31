import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import { straighten } from '../../src/layout/common/straighten.js';
import { matchesPath } from '../../src/layout/data/table.js';
import type { Scene, Shape } from '../../src/scene/types.js';

type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
const all = <T extends Shape['type']>(scene: Scene, type: T): Array<Of<T>> => scene.children.filter((s): s is Of<T> => s.type === type);
const json = (...lines: string[]): Scene => compile(['@startjson', ...lines, '@endjson'].join('\n'));
const yaml = (...lines: string[]): Scene => compile(['@startyaml', ...lines, '@endyaml'].join('\n'));
const texts = (scene: Scene): string[] => all(scene, 'text').map((t) => t.text.trim()).filter(Boolean);
/** The frames of the tables, from left to right. */
const tables = (scene: Scene): Array<Of<'rect'>> => all(scene, 'rect').filter((r) => r.style?.fill === 'none');
const text = (scene: Scene, value: string): Of<'text'> => all(scene, 'text').find((t) => t.text === value)!;

describe('JSON and YAML diagrams', () => {
  it('draws a table per object and list, lists without indices', () => {
    const scene = json('{"fruit": "Apple", "color": ["Red", "Green"]}');
    expect(texts(scene)).toEqual(['fruit', 'Apple', 'color', 'Red', 'Green']);
    expect(tables(scene)).toHaveLength(2);
    expect(text(scene, 'fruit').font?.weight).toBe('bold');
    expect(text(scene, 'Apple').font?.weight).not.toBe('bold');
    expect(all(scene, 'circle')).toHaveLength(1);
  });

  it('marks booleans and null in JSON and leaves them in YAML', () => {
    expect(texts(json('[true, false, null]'))).toEqual(['☑ true', '☐ false', '␀']);
    expect(texts(yaml('- true', '- null', '- ~'))).toEqual(['true', 'null', '~']);
  });

  it('draws empty objects, lists and plain values', () => {
    expect(all(json('{"a": [], "b": {}}'), 'rect').filter((r) => r.h === 15).map((r) => r.w)).toEqual([30, 30]);
    expect(all(json('{}'), 'rect')).toHaveLength(1);
    expect(texts(json('42'))).toEqual(['42']);
  });

  it('reads inline markup, breaks lines at \\n and drops control characters', () => {
    const scene = json(String.raw`{"a": "**bold**", "b": "x\\ny", "c": "p\bq", "d": "* no list"}`);
    expect(text(scene, 'bold').font?.weight).toBe('bold');
    expect(texts(scene)).toEqual(['a', 'bold', 'b', 'x', 'y', 'c', 'pq', 'd', '* no list']);
  });

  it('highlights rows, with the style of a class', () => {
    const scene = json('<style>', '.h1 { BackGroundColor green FontColor white FontStyle italic }', '</style>',
      '#highlight "a"', '#highlight "b" / "1" <<h1>>', '{"a": 1, "b": [2, 3]}');
    expect(all(scene, 'rect').filter((r) => r.rx === 2).map((r) => r.style?.fill)).toEqual(['#CCFF02', 'green']);
    expect(text(scene, '3').font).toMatchObject({ color: 'white', style: 'italic' });
    expect(text(scene, '2').font?.color).toBe('#000');
  });

  it('matches * with one level and ** with several, but not at the end', () => {
    expect(matchesPath(['a', '*', 'x'], ['a', '0', 'x'])).toBe(true);
    expect(matchesPath(['a', '*', 'x'], ['a', '0', '1', 'x'])).toBe(false);
    expect(matchesPath(['**', 'x'], ['a', '0', '1', 'x'])).toBe(true);
    expect(matchesPath(['a', '*'], ['a', '0'])).toBe(false);
    expect(matchesPath(['a'], ['a', 'b'])).toBe(false);
  });

  it('applies the styles of nodes, separators and arrows', () => {
    const scene = yaml('<style>', 'yamlDiagram {', 'BackGroundColor #eee', 'node {', 'BackGroundColor Khaki', 'FontColor red',
      'LineColor blue', 'RoundCorner 0', 'separator { LineColor black }', '}', 'arrow { LineColor green }', '}', '</style>',
      'a:', '  - 1', '  - 2');
    expect(scene.background).toBe('#eee');
    expect(tables(scene)[0]!.style?.stroke).toBe('blue');
    expect(tables(scene)[0]!.rx).toBeUndefined();
    expect(all(scene, 'line').every((l) => l.style?.stroke === 'black')).toBe(true);
    expect(all(scene, 'path')[0]!.style?.stroke).toBe('green');
    expect(text(scene, '1').font?.color).toBe('red');
  });

  it('keeps tables of a column apart', () => {
    const scene = json('{"a": [[1, 2, 3], [4]], "b": [5, [6, 7]], "c": {"d": {"e": 1}, "f": [8]}}');
    const boxes = tables(scene);
    for (const a of boxes) {
      for (const b of boxes) {
        if (a === b) continue;
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
    }
  });

  it('ends an arrow at the border of its table', () => {
    const scene = json('{"a": [1, 2, 3, 4], "b": [1, 2, 3, 4], "c": {"d": 1}, "e": [1]}');
    const boxes = tables(scene).slice(1);
    const tips = all(scene, 'polygon').map((p) => p.points[3]!);
    expect(tips).toHaveLength(4);
    tips.forEach(([x, y], i) => {
      const b = boxes[i]!;
      const out = Math.max(b.x - x, x - b.x - b.w, b.y - y, y - b.y - b.h);
      expect(Math.abs(out)).toBeLessThan(1);
    });
  });

  it('says what is wrong with unreadable data', () => {
    expect(texts(json('title T', '{"a": 1,, }'))).toEqual(expect.arrayContaining(['T', 'Your data does not sound like JSON data']));
    expect(texts(yaml('a: 1', ' b'))[0]).toBe('Your data does not sound like YAML data');
  });

  it('nests tables in the `json` element of other diagrams', () => {
    const scene = compile('@startuml\nallow_mixing\nclass A\njson J {\n"a": [1, 2],\n"b": {"c": "d"},\n"e": []\n}\n@enduml');
    expect(texts(scene)).toEqual(expect.arrayContaining(['J', 'a', '1', '2', 'b', 'c', 'd', 'e']));
    expect(text(scene, '1').y).toBeCloseTo(text(scene, 'a').y);
    expect(text(scene, '2').x).toBeCloseTo(text(scene, '1').x);
  });

  it('draws large data in reasonable time', () => {
    const big = Array.from({ length: 400 }, (_, i) => ({ id: i, tags: ['a', 'b'], more: { x: { y: i } } }));
    const from = performance.now();
    json(JSON.stringify(big));
    expect(performance.now() - from).toBeLessThan(5000);
  });
});

describe('straighten', () => {
  it('makes as many links straight as possible', () => {
    // Three children of one parent, attached 10 apart but 30 apart themselves.
    const x = straighten([0, -30, 0, 30], [-10, 0, 10].map((shift, i) => ({ from: 0, to: i + 1, shift })),
      [{ a: 1, b: 2, apart: 30 }, { a: 2, b: 3, apart: 30 }]);
    expect(x[2]! - x[0]!).toBeCloseTo(0);
    expect(x[3]! - x[2]!).toBeCloseTo(30);
  });

  it('puts what can move freely in the middle', () => {
    const x = straighten([0, -5, 45], [{ from: 0, to: 1, shift: 0 }, { from: 0, to: 2, shift: 0 }], [{ a: 1, b: 2, apart: 40 }]);
    expect(x[2]! - x[1]!).toBeCloseTo(40);
    expect((x[1]! + x[2]!) / 2).toBeCloseTo(x[0]!);
  });
});
