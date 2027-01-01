import { describe, expect, it } from 'vitest';
import { compile } from '../../src/index.js';
import { routeOrtho } from '../../src/layout/common/ortho.js';

type Box = { x: number; y: number; w: number; h: number };
const box = (x: number, y: number, w = 28, h = 36): Box => ({ x, y, w, h });
/** The fixed coordinate of each piece, `x` for upright ones. */
const pieces = (points: Array<{ x: number; y: number }>): string[] => points.slice(1).map((p, i) =>
  (Math.abs(p.x - points[i]!.x) < 0.01 ? `x${Math.round(p.x)}` : `y${Math.round(p.y)}`));

// Ways and tracks as in the pictures of plantuml.com.
describe('level and upright lines', () => {
  it('leave from the side when that saves a bend', () => {
    const ways = routeOrtho([box(38, 7), box(7, 103), box(70, 103)], [{ from: 0, to: 1 }, { from: 0, to: 2 }]);
    expect(ways.map(pieces)).toEqual([['y25', 'x21'], ['y25', 'x84']]);
  });

  it('share the width of a passage evenly', () => {
    const ways = routeOrtho([box(7, 7), box(71, 7), box(39, 103)], [{ from: 0, to: 2 }, { from: 1, to: 2 }]);
    expect(ways.map(pieces)).toEqual([['y31', 'x48'], ['y19', 'x58']]);
    const three = routeOrtho([box(10, 7), box(10, 103)], [{ from: 0, to: 1 }, { from: 0, to: 1 }, { from: 1, to: 0 }]);
    expect(three.map(pieces)).toEqual([['x17'], ['x24'], ['x31']]);
  });

  it('go round boxes, and round their own for a line to itself', () => {
    const boxes = [box(7, 7), box(7, 103), box(7, 199)];
    const [way] = routeOrtho(boxes, [{ from: 0, to: 2 }]);
    expect(pieces(way!)).toHaveLength(3);
    const [loop] = routeOrtho(boxes.slice(0, 1), [{ from: 0, to: 0 }]);
    expect(pieces(loop!)).toEqual(['x21', 'y-11', 'x53', 'y61', 'x21']);
  });
});

describe('ends and labels of lines', () => {
  const draw = (...lines: string[]): ReturnType<typeof compile>['children'] => compile(['@startuml', ...lines, '@enduml'].join('\n')).children;

  it('puts labels beside the middle without room of their own', () => {
    const height = (...lines: string[]): number => compile(['@startuml', 'skinparam linetype ortho', 'rectangle a', 'rectangle b', ...lines, '@enduml'].join('\n')).height;
    expect(height('a --> b : label')).toBe(height('a --> b'));
  });

  it('ends below the tab of a package', () => {
    const shapes = draw('package P {', 'rectangle a', '}', 'rectangle b', 'b --> P');
    const tab = shapes.find((s) => s.type === 'line' && Math.abs(s.y1 - s.y2) < 0.01);
    const head = shapes.find((s) => s.type === 'polygon');
    if (tab?.type !== 'line' || head?.type !== 'polygon') throw new Error('nothing drawn');
    expect(Math.max(...head.points.map(([, y]) => y))).toBeCloseTo(tab.y1, 0);
  });

  it('stands an association class beside a line downwards and below a level one', () => {
    const at = (name: string, ...lines: string[]): { x: number; y: number } => {
      const t = draw('class A', 'class B', 'class M', ...lines).find((s) => s.type === 'text' && s.text === name);
      if (t?.type !== 'text') throw new Error('no text');
      return t;
    };
    const down = ['A -- B', '(A, B) .. M'];
    expect(at('M', ...down).x).toBeGreaterThan(at('A', ...down).x + 30);
    expect(at('M', ...down).y).toBeLessThan(at('B', ...down).y - 30);
    const level = ['A - B', '(A, B) . M'];
    expect(at('M', ...level).y).toBeGreaterThan(at('A', ...level).y + 50);
  });
});
