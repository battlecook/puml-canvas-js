import { describe, expect, it } from 'vitest';
import { compile } from '../../src/index.js';

/** Where the titles stand. */
const places = (...lines: string[]): Record<string, { x: number; y: number }> => {
  const out: Record<string, { x: number; y: number }> = {};
  for (const s of compile(['@startuml', ...lines, '@enduml'].join('\n')).children) {
    if (s.type === 'text') out[s.text] = { x: s.x, y: s.y };
  }
  return out;
};
const boxes = (names: string): string[] => names.split(' ').map((n) => `rectangle ${n}`);

// Orders as in the pictures of plantuml.com.
describe('order with packages', () => {
  it('keeps packages in the order of the source for upward lines', () => {
    const at = places('package P {', ...boxes('a b'), '}', 'package Q {', ...boxes('c d'), '}', 'b -up-> a', 'd -up-> c');
    expect(at.P!.x).toBeLessThan(at.Q!.x);
    const bare = places('package O {', ...boxes('a b c d'), '}', 'b -up-> a', 'd -up-> c');
    expect(bare.c!.x).toBeLessThan(bare.a!.x);
  });

  it('turns a package round for lines from outside', () => {
    const at = places('package O {', ...boxes('u k'), '}', 'package M {', 'together {', ...boxes('a b c'), '}', 'rectangle e', '}',
      'a -[hidden]d-> b', 'b -[hidden]d-> c', 'a -> e', 'b -> e', 'k -r-> a', 'k -r-> b', 'u -r-> c');
    expect(at.e!.x).toBeLessThan(at.b!.x);
    expect(at.b!.x).toBeLessThan(at.k!.x);
  });
});

describe('level lines that others contradict', () => {
  it('stand below the first end, whatever the order of the lines', () => {
    for (const lines of [['a --> b', 'a -> e', 'b -> e'], ['a -> e', 'b -> e', 'a --> b']]) {
      const at = places(...boxes('a b e'), ...lines);
      expect(at.e!.y).toBeCloseTo(at.b!.y, 0);
      expect(at.a!.y).toBeLessThan(at.b!.y - 30);
    }
  });
});
