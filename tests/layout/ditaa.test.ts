import { describe, it, expect } from 'vitest';
import { compile, parse } from '../../src/index.js';
import { readGrid } from '../../src/layout/ditaa/grid.js';
import { trace } from '../../src/layout/ditaa/trace.js';
import type { DitaaAst } from '../../src/ast/ditaa.js';
import type { Scene, Shape } from '../../src/scene/types.js';

type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
const all = <T extends Shape['type']>(scene: Scene, type: T): Array<Of<T>> => scene.children.filter((s): s is Of<T> => s.type === type);
const draw = (lines: string[], options = ' -S'): Scene => compile([`@startditaa${options}`, ...lines, '@endditaa'].join('\n'));
const texts = (scene: Scene): string[] => all(scene, 'text').map((t) => t.text);
const found = (...lines: string[]): ReturnType<typeof trace> => trace(readGrid(lines));
const size = (r: ReturnType<typeof trace>): [number, number] => [r.outlines.length, r.lines.length];

describe('ditaa parser', () => {
  it('keeps every character and drops the shared indentation', () => {
    const ast = parse("@startditaa\n  /--\\\n  !x '\n    y /' z '/\n\n@endditaa") as DitaaAst;
    expect(ast.lines).toEqual(['/--\\', "!x '", "  y /' z '/"]);
  });

  it.each([
    ['', true, true, undefined], [' < -E', false, true, undefined], [' < --no-shadows, scale=0.7', true, false, 0.7],
    ['(-E, -S, scale=2)', false, false, 2],
  ])('reads the options %j', (options, separation, shadows, factor) => {
    const ast = parse(`@startditaa${options}\n+-+\n@endditaa`) as DitaaAst;
    expect([ast.separation, ast.shadows, ast.scale?.factor]).toEqual([separation, shadows, factor]);
  });

  it('also starts inside @startuml', () => {
    expect(parse('@startuml\nditaa(--no-shadows)\n+--+\n|ab|\n+--+\n@enduml')).toMatchObject({ kind: 'ditaa', shadows: false, lines: ['+--+', '|ab|', '+--+'] });
    expect(parse('@startuml\nditaa -> b\n@enduml').kind).toBe('sequence');
  });
});

describe('ditaa shapes', () => {
  it('finds boxes and lines', () => {
    expect(size(found('+--+  +--+', '|  |--|  |', '+--+  +--+'))).toEqual([2, 1]);
    expect(size(found('+--+--+', '|  |  |', '+--+--+'))).toEqual([2, 0]);
    expect(size(found('+--+   +--+', '|  +---+  |', '+--+   +--+'))).toEqual([2, 1]);
    expect(size(found('+------+', '| +--+ |', '| |  | |', '| +--+ |', '+------+'))).toEqual([2, 0]);
    expect(size(found('  |', '--+--', '  |'))).toEqual([0, 4]);
  });

  it('knows which sides are shared', () => {
    const [left] = found('+--+--+', '|  |  |', '+--+--+').outlines.sort((a, b) => a.corners[0]!.x - b.corners[0]!.x);
    expect(left!.corners.filter((_, i) => left!.shared[i])).toEqual([expect.objectContaining({ x: 3 })]);
  });

  it('takes dashes from any part of a shape or line', () => {
    expect(found('+-=+', '|  |', '+--+').outlines[0]!.dashed).toBe(true);
    expect(found('--=--+', '     |').lines[0]!.dashed).toBe(true);
    // Not from a line that ends there.
    const r = found('+--+', '|  +-=-', '+--+');
    expect([r.outlines[0]!.dashed, r.lines[0]!.dashed]).toEqual([false, true]);
  });

  it('leaves text alone', () => {
    const lines = ['a-b x/y 1+1 A|B C++', 'http://x.y/z --opt <tag>', 'a=b c == d v V'];
    expect(size(found(...lines))).toEqual([0, 0]);
    expect(texts(draw(lines))).toEqual(lines);
  });

  it('gives wide characters two cells where the lines ask for it', () => {
    const scene = draw(['+------+', '| 한글 |', '+------+']);
    expect(texts(scene)).toEqual(['한글']);
    expect(all(scene, 'path')).toHaveLength(1);
  });
});

describe('ditaa layout', () => {
  it('has cells of 10 by 14 and two of them as a margin', () => {
    const scene = draw(['+--+', '|  |', '+--+']);
    expect([scene.width, scene.height]).toEqual([80, 98]);
    expect(all(scene, 'path')[0]!.d).toBe('M25,35 L55,35 L55,63 L25,63 Z');
  });

  it('colours a box and its text', () => {
    const scene = draw(['+-----+----+', '|cBLU |cF80|', '| one |two |', '+-----+----+']);
    expect(all(scene, 'path').map((p) => p.style?.fill).sort()).toEqual(['#5555BB', '#F80']);
    expect(all(scene, 'text').map((t) => [t.text, t.font?.color])).toEqual([['one', '#fff'], ['two', '#000']]);
  });

  it.each(['c', 'd', 'io', 'mo', 'o', 's', 'tr'])('knows the tag {%s}', (tag) => {
    const scene = draw(['+-------+', `| a {${tag}}`.padEnd(8) + '|', '+-------+']);
    expect(texts(scene)).toEqual(['a']);
    expect(all(scene, 'path')[0]!.d).not.toBe(all(draw(['+-------+', '| a     |', '+-------+']), 'path')[0]!.d);
  });

  it('keeps neighbours apart unless told otherwise', () => {
    const lines = ['+--+--+', '|  |  |', '+--+--+'];
    const d = (options: string): string[] => all(draw(lines, options), 'path').map((p) => p.d);
    expect(d(' -S')[0]).toContain('L53,35');
    expect(d(' -S -E')[0]).toContain('L55,35');
  });

  it('draws shadows, heads, points and bullets', () => {
    expect(all(draw(['+--+', '|  |', '+--+'], ''), 'path')).toHaveLength(6);
    const scene = draw(['*-->', '', '* item']);
    expect([all(scene, 'circle').length, all(scene, 'polygon').length]).toEqual([1, 1]);
    expect(texts(scene)).toEqual(['•', 'item']);
  });

  it('survives an empty drawing', () => {
    expect(draw([]).children).toEqual([]);
    expect(Number.isFinite(draw([]).width)).toBe(true);
  });
});
