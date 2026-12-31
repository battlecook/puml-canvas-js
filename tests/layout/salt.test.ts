import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import type { RectShape, Shape, TextShape } from '../../src/scene/types.js';

const draw = (...lines: string[]) => compile(['@startsalt', ...lines, '@endsalt'].join('\n'));
const find = (shapes: Shape[], t: string): TextShape => shapes.find((s): s is TextShape => s.type === 'text' && s.text === t)!;
const lines = (shapes: Shape[]) => shapes.filter((s) => s.type === 'line').length;

describe('salt layout', () => {
  it('lines up columns and rows', () => {
    const { children } = draw('{+', 'Login | "Name "', 'Password | "**** "', '[Cancel] | [ OK ]', '}');
    expect(find(children, 'Login').x).toBe(find(children, 'Password').x);
    expect(find(children, 'Login').y).toBeLessThan(find(children, 'Password').y);
    expect(find(children, 'Name ').y).toBe(find(children, 'Login').y);
    expect(find(children, '**** ')).toBeTruthy();
    const buttons = children.filter((s): s is RectShape => s.type === 'rect' && s.rx === 5);
    // Eight units for a character, and four.
    expect(buttons.map((b) => b.w)).toEqual([52, 36]);
  });

  it('draws the lines a frame asks for', () => {
    const cells = ['A | B', 'C | D', '}'];
    expect(lines(draw('{', ...cells).children)).toBe(0);
    expect(lines(draw('{-', ...cells).children)).toBe(3);
    expect(lines(draw('{!', ...cells).children)).toBe(3);
    expect(lines(draw('{#', ...cells).children)).toBe(3 + 2 + 2);
    // `*` joins a cell with the one before.
    expect(lines(draw('{#', 'A | B', 'C | *', '}').children)).toBe(3 + 2 + 1);
  });

  it('unfolds menus and lists on top of what is below', () => {
    const { children } = draw('{+', '{* File | Edit', 'Edit | Cut | - | Paste }', '^a^^bbb^', 'under', '}');
    const at = (t: string) => children.indexOf(find(children, t));
    expect(at('under')).toBeLessThan(at('Cut'));
    expect(at('under')).toBeLessThan(at('bbb'));
    expect(find(children, 'Cut').x).toBe(find(children, 'Edit').x);
  });

  it('indents trees and joins children', () => {
    const { children } = draw('{T', '+ a', '++ b', '+++ c', '++ d', '}');
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((t) => find(children, t).x);
    expect([b! - a!, c! - b!, d! - b!]).toEqual([10, 10, 0]);
    expect(children.filter((s) => s.type === 'rect')).toHaveLength(2);
  });

  it('puts wireframes into the labels of other diagrams', () => {
    const { children } = compile('@startuml\nstart\n:ask\n{{salt\n{+\nName | "x"\n[OK]\n}\n}}\n;\nstop\n@enduml');
    expect(find(children, 'OK')).toBeTruthy();
    expect(children.some((s) => s.type === 'text' && /\{/.test(s.text))).toBe(false);
  });
});

describe('scale', () => {
  it('sizes the picture, not the drawing', () => {
    const plain = draw('{', 'A', '}');
    expect(draw('scale 2', '{', 'A', '}')).toEqual({ ...plain, scale: 2 });
    const seq = (s: string) => compile(`@startuml\n${s}\nA -> B\n@enduml`);
    expect(seq('scale 3/4').scale).toBe(0.75);
    expect(seq('skinparam dpi 192').scale).toBe(2);
    expect(seq('scale 200 width').scale).toBeCloseTo(200 / seq('').width);
    expect(seq('scale max 9000 width').scale).toBeUndefined();
    expect(seq('scale 0').scale).toBeUndefined();
  });
});
