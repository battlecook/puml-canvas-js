import { describe, expect, it } from 'vitest';
import { compile } from '../../src/index.js';

/** Middles of the boxes named in the source, by name, along `axis`. */
const middles = (axis: 'x' | 'y', ...lines: string[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const s of compile(['@startuml', ...lines, '@enduml'].join('\n')).children) if (s.type === 'text') out[s.text] = s[axis];
  return out;
};
const fork = ['r --> x', 'r --> y', 'x --> p', 'y --> q'];

// Coordinates measured in the pictures of plantuml.com.
describe('elements that are as good anywhere between two others', () => {
  it('go halfway one after the other', () => {
    const wide = 'n'.repeat(16);
    const at = middles('x', 'rectangle r', 'rectangle x', 'rectangle y', `rectangle "${wide}" as p`, `rectangle "${wide}" as q`, ...fork);
    expect(at.x! - at.r!).toBeGreaterThan(-33);
    expect(at.x! - at.r!).toBeLessThan(-29);
    expect(at.y! - at.r!).toBeGreaterThan(62);
    expect(at.y! - at.r!).toBeLessThan(68);
  });

  it('are not held back by the width of the page', () => {
    const at = middles('x', ...['e', 'b', 'a', 'c'].map((n) => `rectangle ${n}`), 'b --> c', 'e -up-> c', 'a --> e', 'b --> e', 'b -up-> a');
    expect(at.e! - at.a!).toBeGreaterThan(31);
    expect(at.e! - at.a!).toBeLessThan(36);
    expect(Math.abs(at.b! - at.e!)).toBeLessThan(1.5);
  });

  it('are worked out from the bottom in LR mode', () => {
    const tall = (name: string): string => `rectangle "line\\nline\\nline\\nline" as ${name}`;
    const lines = ['left to right direction', 'rectangle r', 'rectangle x', 'rectangle y', tall('p'), tall('q'), ...fork];
    const at = middles('y', ...lines);
    // x is nearer to its neighbour than y.
    expect(at.r! - at.x!).toBeGreaterThan(at.y! - at.r! + 8);
  });
});
