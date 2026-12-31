import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import type { Scene, Shape } from '../../src/scene/types.js';
import { colorOf } from '../../src/layout/dot/look.js';
import { around } from '../../src/layout/common/route.js';

type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
const all = <T extends Shape['type']>(scene: Scene, type: T): Array<Of<T>> => scene.children.filter((s): s is Of<T> => s.type === type);
const dot = (source: string): Scene => compile(`@startdot\n${source}\n@enddot`);
const at = (scene: Scene, value: string): Of<'text'> => all(scene, 'text').find((t) => t.text === value)!;

describe('DOT layout', () => {
  it.each([
    ['TB', 0, 1], ['BT', 0, -1], ['LR', 1, 0], ['RL', -1, 0],
  ])('puts the target in the direction of rankdir=%s', (dir, x, y) => {
    const scene = dot(`digraph { rankdir=${dir}; a -> b }`);
    const [a, b] = [at(scene, 'a'), at(scene, 'b')];
    expect([Math.sign(Math.round(b.x - a.x)), Math.sign(Math.round(b.y - a.y))]).toEqual([x, y]);
    // The head is at the target in every direction.
    const tip = all(scene, 'polygon')[0]!.points[0]!;
    expect(Math.hypot(tip[0] - b.x, tip[1] - b.y)).toBeLessThan(Math.hypot(tip[0] - a.x, tip[1] - a.y));
  });

  it('keeps rank=same on one line', () => {
    const scene = dot('digraph { a -> b; a -> c -> d; {rank=same; b; d} }');
    expect(at(scene, 'b').y).toBeCloseTo(at(scene, 'd').y);
  });

  it('draws shapes and styles', () => {
    const scene = dot('digraph { a [shape=box, style="filled,rounded", fillcolor="#ff0000", penwidth=2]; b [style=invis]; c [shape=doublecircle] }');
    expect(all(scene, 'rect')[0]!.style).toMatchObject({ fill: '#ff0000', stroke: 'black', strokeWidth: 2 });
    expect(all(scene, 'rect')[0]!.rx).toBeGreaterThan(0);
    expect(at(scene, 'b')).toBeUndefined();
    expect(all(scene, 'ellipse')).toHaveLength(2);
  });

  it('draws the fields of records and the cells of tables', () => {
    const record = dot('digraph { r [shape=record, label="<p> a|{b|c \\| d}"]; x -> r:p }');
    expect(all(record, 'text').map((t) => t.text)).toEqual(expect.arrayContaining(['a', 'b', 'c | d', 'x']));
    const table = dot('digraph { t [shape=none, label=<<TABLE><TR><TD BGCOLOR="pink">one &amp; <B>two</B></TD></TR><TR><TD PORT="q">three</TD></TR></TABLE>>]; x -> t:q }');
    expect(all(table, 'rect').some((r) => r.style?.fill === 'pink')).toBe(true);
    expect(all(table, 'text').map((t) => t.text.trim())).toEqual(expect.arrayContaining(['one &', 'two', 'three']));
  });

  it('keeps everything inside of the picture', () => {
    const scene = dot('digraph { label="A rather long title below"; a -> a [label="round and round"]; a -> b [dir=both, label="x\\ny"] }');
    for (const t of all(scene, 'text')) {
      expect(t.x).toBeGreaterThan(0);
      expect(t.x).toBeLessThan(scene.width);
      expect(t.y).toBeLessThan(scene.height);
    }
    expect(at(scene, 'A rather long title below').y).toBeGreaterThan(at(scene, 'b').y);
  });

  it('leads lines round other nodes', () => {
    const box = { x: 40, y: 40, w: 40, h: 20 };
    expect(around([{ x: 50, y: 0 }, { x: 50, y: 100 }], [box], false)).toEqual([{ x: 50, y: 0 }, { x: 32, y: 50 }, { x: 50, y: 100 }]);
    expect(around([{ x: 10, y: 0 }, { x: 10, y: 100 }], [box], false)).toHaveLength(2);
  });

  it('knows the colours of X11', () => {
    expect(['red', 'red4', 'grey50', 'transparent', '0.0 1.0 1.0', '#abc', 'purple'].map(colorOf))
      .toEqual(['red', '#8b0000', '#7f7f7f', 'none', '#ff0000', '#abc', '#a020f0']);
  });

  it('says what is wrong', () => {
    expect(all(dot('digraph { a -> '), 'text')[0]!.text).toContain('Syntax error in DOT');
  });
});
