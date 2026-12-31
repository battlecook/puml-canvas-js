import { describe, it, expect } from 'vitest';
import { compile, parse } from '../../src/index.js';
import type { ChronologyAst } from '../../src/ast/chronology.js';
import type { Scene } from '../../src/scene/types.js';

const draw = (...lines: string[]): Scene => compile(['@startchronology', ...lines, '@endchronology'].join('\n'));
const stones = (scene: Scene): number[] => scene.children.flatMap((s) => (s.type === 'polygon' ? [s.points[0]![0]] : []));
const texts = (scene: Scene): string[] => scene.children.flatMap((s) => (s.type === 'text' ? [s.text] : []));

describe('chronology', () => {
  it('reads events, dates and colours', () => {
    const ast = parse('@startchronology\ntitle T\n[A b] happens on 2020-02-13 10:11:12.5\n[C] happens on 2020-02-14\n[C] is colored in red\n@endchronology') as ChronologyAst;
    expect(ast.title).toBe('T');
    expect(ast.events).toEqual([
      { name: 'A b', at: Date.UTC(2020, 1, 13, 10, 11, 12, 500) }, { name: 'C', at: Date.UTC(2020, 1, 14), color: 'red' },
    ]);
  });

  it('places events by their time', () => {
    const [a, b, c] = stones(draw('[A] happens on 2020-01-01 10:00:00', '[C] happens on 2020-01-01 10:00:40', '[B] happens on 2020-01-01 10:00:10'));
    expect((b! - a!) / (c! - a!)).toBeCloseTo(0.25);
  });

  it.each([
    ['2020-01-01 10:00:00', '2020-01-01 10:00:05', '10:00:03'],
    ['2020-01-01 22:00:00', '2020-01-02 04:00:00', '2020-01-02'],
    ['2020-01-01', '2020-01-06', '2020-01-04'],
    ['2010-01-01', '2020-01-01', '2016-01-01'],
  ])('has a scale that fits %s to %s', (from, to, tick) => {
    const scene = draw(`[A] happens on ${from}`, `[B] happens on ${to}`);
    expect(texts(scene)).toContain(tick);
    expect(texts(scene).length).toBeLessThan(26);
  });

  it('draws a single event and none', () => {
    expect(texts(draw('[A] happens on 2020-01-01'))).toContain('A');
    expect(texts(draw(''))).toEqual(['(empty chronology)']);
  });
});
