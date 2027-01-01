import { describe, expect, it } from 'vitest';
import { render } from '../../src/index.js';

/** Names by rank from the top, each rank from left to right; elements are named by one small letter. */
const ranks = (...lines: string[]): string[] => {
  const svg = render(['@startuml', ...lines, '@enduml'].join('\n')).outerHTML;
  const rows = new Map<number, Array<{ x: number; name: string }>>();
  for (const m of svg.matchAll(/<text([^>]*)>(?:<tspan[^>]*>)?([a-z])</g)) {
    const at = (key: string): number => Number(new RegExp(`\\s${key}="([\\d.-]+)"`).exec(m[1]!)![1]);
    const y = Math.round(at('y'));
    rows.set(y, [...(rows.get(y) ?? []), { x: at('x'), name: m[2]! }]);
  }
  return [...rows].sort(([a], [b]) => a - b).map(([, row]) => row.sort((a, b) => a.x - b.x).map((e) => e.name).join(' '));
};
const boxes = (names: string): string[] => names.split(' ').map((n) => `rectangle ${n}`);
const classes = (names: string): string[] => names.split(' ').map((n) => `class ${n}`);

// The expected orders are those plantuml.com draws.
describe('together', () => {
  it('keeps unlinked elements of a group on one rank', () => {
    expect(ranks('together {', ...boxes('a b'), '}', ...boxes('c d'), 'a --> c', 'b --> d', 'c --> d')).toEqual(['a b', 'c', 'd']);
  });

  it('works in class diagrams and in packages', () => {
    expect(ranks('together {', ...classes('a b c'), '}', ...classes('d e'), 'a --> d', 'd --> e', 'b --> e', 'c --> e')).toEqual(['a b c', 'd', 'e']);
    expect(ranks('package P {', 'together {', ...classes('a b'), '}', ...classes('c d'), '}', 'a --> c', 'c --> d', 'b --> d')).toEqual(['a b', 'c', 'd']);
  });

  it('holds packages and other groups', () => {
    expect(ranks('together {', 'package P {', ...classes('a b'), '}', 'class c', '}', ...classes('d e'), 'a --> d', 'd --> e', 'b --> e', 'c --> e'))
      .toEqual(['c a b', 'd', 'e']);
    expect(ranks(...classes('x y'), 'together {', ...classes('a b'), 'together {', ...classes('c d'), '}', '}',
      'x --> a', 'x --> y', 'y --> b', 'a --> c', 'y --> d')).toEqual(['x', 'y', 'a b', 'c d']);
  });
});

describe('order within the ranks', () => {
  it('follows PlantUML with upward lines', () => {
    expect(ranks(...boxes('g a e f c d'), 'f --> g', 'c --> f', 'd --> e', 'f -up-> d', 'c --> e', 'a --> d', 'd -up-> c'))
      .toEqual(['a c', 'd', 'e f', 'g']);
  });

  it('orders parts that are not joined one by one', () => {
    expect(ranks(...boxes('e b d a c h g f i j'), 'i -up-> a', 'h -up-> c', 'g -up-> a', 'a --> j', 'b --> d', 'e --> j', 'a --> f',
      'i -up-> g', 'b --> e', 'f -up-> c')).toEqual(['b', 'c a e d', 'h f g j', 'i']);
  });
});
