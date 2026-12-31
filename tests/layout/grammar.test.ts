import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import type { Scene, Shape } from '../../src/scene/types.js';

type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
const all = <T extends Shape['type']>(scene: Scene, type: T): Array<Of<T>> => scene.children.filter((s): s is Of<T> => s.type === type);
const ebnf = (...lines: string[]): Scene => compile(['@startebnf', ...lines, '@endebnf'].join('\n'));
const regex = (...lines: string[]): Scene => compile(['@startregex', ...lines, '@endregex'].join('\n'));
const texts = (scene: Scene): string[] => all(scene, 'text').map((t) => t.text.trim()).filter(Boolean);
const text = (scene: Scene, value: string): Of<'text'> => all(scene, 'text').find((t) => t.text.trim() === value)!;
/** The box around a text. */
const box = (scene: Scene, value: string): Of<'rect'> => {
  const t = text(scene, value);
  return all(scene, 'rect').find((r) => r.x <= t.x && t.x <= r.x + r.w && r.y <= t.y && t.y <= r.y + r.h)!;
};

describe('EBNF diagrams', () => {
  it('tells terminals, rules and special sequences apart', () => {
    const scene = ebnf('a = "t", r, ? s ?;');
    expect(box(scene, 't')).toMatchObject({ style: { fill: 'none', strokeWidth: 0.5 } });
    expect(box(scene, 'r')).toMatchObject({ rx: 5, style: { fill: '#F1F1F1', strokeWidth: 1.5 } });
    expect(box(scene, 's').style?.strokeDasharray).toBe('5,5');
    expect(new Set(['t', 'r', 's'].map((v) => text(scene, v).y)).size).toBe(1);
  });

  it('leads past an optional element above it', () => {
    const scene = ebnf('a = b, [c];');
    expect(text(scene, 'c').y).toBeGreaterThan(text(scene, 'b').y);
  });

  it('stacks alternatives without overlaps', () => {
    const scene = ebnf('a = {b (* note *)} | 3 * (c | d) | [e, {f}-];');
    const boxes = ['b', 'c', 'd', 'e', 'f'].map((v) => box(scene, v));
    for (const p of boxes) {
      for (const q of boxes) {
        if (p !== q) expect(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y).toBe(true);
      }
    }
    expect(texts(scene)).toEqual(expect.arrayContaining(['3×', 'note']));
  });

  it('points a comment at the element before it', () => {
    const scene = ebnf('a = b (* one\\ntwo *), c;');
    const sheet = all(scene, 'polygon').find((p) => p.style?.fill === '#FEFFDD')!;
    const b = box(scene, 'b');
    expect(sheet.points).toContainEqual([b.x + b.w / 2, b.y + b.h]);
    expect(texts(scene)).toEqual(expect.arrayContaining(['one', 'two']));
  });

  it('draws comments between rules and marks unreadable rules', () => {
    expect(texts(ebnf('title T', '(* before *)', 'a = (b;', 'c = d;')))
      .toEqual(expect.arrayContaining(['T', 'before', 'a', 'Syntax error!', 'c', 'd']));
  });

  it('applies styles', () => {
    const scene = ebnf('<style>', 'element { ebnf {', 'LineColor blue', 'FontColor green', 'BackGroundColor pink', 'note { BackGroundColor yellow }',
      '} }', '</style>', 'a = b (* n *);');
    expect(box(scene, 'b').style).toMatchObject({ fill: 'pink', stroke: 'blue' });
    expect(text(scene, 'b').font?.color).toBe('green');
    expect(all(scene, 'polygon').some((p) => p.style?.fill === 'yellow')).toBe(true);
  });
});

describe('regex diagrams', () => {
  it('draws one box per entry of a character class', () => {
    const scene = regex('[^a-z_]');
    expect(texts(scene).sort()).toEqual(['^', '_', 'a-z']);
    expect(all(scene, 'rect')).toHaveLength(1);
  });

  it('shows counts, names and lookarounds', () => {
    expect(texts(regex(String.raw`a{1,2}(?<id>b)(?=c)\d`)))
      .toEqual(expect.arrayContaining(['a', '{1,2}', 'id', 'b', '?=', 'c', '\\d']));
  });

  it('shows descriptive names in the language given', () => {
    expect(texts(regex('!option useDescriptiveNames true', String.raw`\d.\n`)).sort()).toEqual(['AnyChar', 'Digit', '\\n']);
    expect(texts(regex('!option language ko', '!option useDescriptiveNames true', '\\d'))).toEqual(['숫자']);
  });

  it('says what is wrong with a pattern', () => {
    expect(texts(regex('a(b*'))).toEqual(['a(b*', 'Error parsing: Unbalanced parenthesis']);
  });

  it('keeps characters that are not allowed in SVG out', () => {
    expect(texts(regex('a\uffffb'))).toEqual(['a\ufffdb']);
  });
});
