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

describe('elements between those of one package', () => {
  const rel = (s: string): string[] => s.split(' ').map((p) => `${p[0]} --> ${p[1]}`);
  const pack = (name: string, names: string): string[] => [`package ${name} {`, ...boxes(names), '}'];
  it('stand above it only between two of the same rank', () => {
    const level = places(...pack('M', 'a b'), ...boxes('x'), ...rel('ax xb'));
    expect(level.x!.y).toBeLessThan(level.a!.y - 30);
    const chain = places(...pack('M', 'a b'), ...boxes('x y'), ...rel('ax xy yb'));
    expect(chain.x!.y).toBeGreaterThan(chain.a!.y + 30);
    const beside = places(...pack('M', 'a c'), ...boxes('x'), ...rel('ac ax xc'));
    expect(beside.x!.y).toBeCloseTo(beside.c!.y, 0);
  });

  it('packages with lines both ways stand in the order of the source', () => {
    for (const lines of ['ax yb', 'yb ax']) {
      const at = places(...pack('N', 'x y'), ...pack('M', 'a b'), ...rel(lines));
      expect(at.x!.y).toBeLessThan(at.a!.y - 30);
    }
  });

  it('avoids crossings between what two packages hold', () => {
    const at = places(...pack('P1', 'h i f e'), ...pack('P2', 'a b d'), ...rel('bh ah bi ad ab bf de'));
    expect(at.d!.x).toBeLessThan(at.b!.x);
    expect(at.e!.x).toBeLessThan(at.i!.x);
  });
});
