import { describe, it, expect } from 'vitest';
import { compile, render } from '../src/index.js';
import type { Scene, Shape } from '../src/scene/types.js';

const uml = (...lines: string[]): string => ['@startuml', ...lines, '@enduml'].join('\n');
const flat = (shapes: Shape[]): Shape[] => shapes.flatMap((s) => (s.type === 'group' ? flat(s.children) : [s]));
const scene = (...lines: string[]): Scene => compile(uml(...lines));
const shapes = (s: Scene): Shape[] => flat(s.children);
const fontOf = (s: Scene, text: string): { color?: string; size?: number; family?: string; weight?: string } => {
  const t = shapes(s).find((x) => x.type === 'text' && x.text.trim() === text);
  if (t?.type !== 'text') throw new Error(`no text ${text}`);
  return t.font ?? {};
};
const styles = (s: Scene): Array<NonNullable<Extract<Shape, { type: 'rect' }>['style']>> =>
  shapes(s).flatMap((x) => (x.type !== 'text' && x.type !== 'image' && x.type !== 'group' && x.style ? [x.style] : []));

const BODIES: Record<string, string[]> = {
  sequence: ['A -> B : lab', 'note left : nnn'],
  class: ['class A', 'A --> B : lab', 'note right of A : nnn'],
  component: ['[A] --> [B] : lab', 'note right of A : nnn'],
  'use case': ['(A) --> (B) : lab', 'note right of (A) : nnn'],
  state: ['[*] --> A', 'A --> B : lab', 'note right of A : nnn'],
  activity: ['start', ':A;', 'note right : nnn', '-> lab;', ':B;', 'stop'],
};

describe.each(Object.entries(BODIES))('settings of every kind: %s', (_, body) => {
  it('arrows and notes', () => {
    const s = scene('skinparam ArrowFontColor #112233', 'skinparam ArrowFontSize 21', 'skinparam ArrowThickness 3.3',
      'skinparam NoteBackgroundColor #445566', 'skinparam NoteFontColor #778899', 'skinparam NoteBorderThickness 2.2', ...body);
    expect(fontOf(s, 'lab')).toMatchObject({ color: '#112233', size: 21 });
    expect(fontOf(s, 'nnn')).toMatchObject({ color: '#778899' });
    expect(styles(s).some((x) => x.strokeWidth === 3.3)).toBe(true);
    expect(styles(s).some((x) => x.fill === '#445566' && x.strokeWidth === 2.2)).toBe(true);
  });

  it('texts around the diagram', () => {
    const s = scene('skinparam TitleFontColor #112233', 'skinparam TitleBorderColor #445566', 'skinparam FooterFontSize 22',
      'skinparam LegendFontName Courier', 'title Ttt', 'footer Fff', 'legend', 'Lll', 'end legend', ...body);
    expect(fontOf(s, 'Ttt')).toMatchObject({ color: '#112233', size: 14 });
    expect(fontOf(s, 'Fff').size).toBe(22);
    expect(fontOf(s, 'Lll').family).toBe('Courier, monospace');
    expect(styles(s).some((x) => x.stroke === '#445566')).toBe(true);
  });

  it('default font', () => {
    const s = scene('skinparam defaultFontColor #112233', 'skinparam defaultFontSize 20', 'skinparam defaultFontName Impact', 'title Ttt', ...body);
    for (const t of ['A', 'lab', 'nnn']) expect(fontOf(s, t), t).toMatchObject({ color: '#112233', size: 20, family: 'Impact, sans-serif' });
    expect(fontOf(s, 'Ttt')).toMatchObject({ color: '#112233', size: 14 });
  });

  it('monochrome', () => {
    const grey = /^(?:none|#(..)\1\1)$/i;
    for (const mode of ['true', 'reverse']) {
      const s = scene(`skinparam monochrome ${mode}`, 'skinparam ArrowColor red', ...body);
      for (const x of styles(s)) for (const c of [x.fill, x.stroke]) if (c) expect(c).toMatch(grey);
      expect(s.background).toBe(mode === 'true' ? '#FFFFFF' : '#000000');
    }
  });

  it('handwritten', () => {
    const source = uml('!option handwritten true', ...body);
    const s = compile(source);
    expect(shapes(s).every((x) => x.type === 'text' || x.type === 'path' || x.type === 'image'
      || (x.type !== 'group' && x.style?.stroke === 'none'))).toBe(true);
    const straight = compile(uml(...body));
    expect([s.width, s.height]).toEqual([straight.width, straight.height]);
    expect(compile(source)).toEqual(s);
    expect(JSON.stringify(s)).not.toMatch(/NaN|null/);
  });

  it('padding', () => {
    const [a, b] = [scene(...body), scene('skinparam padding 8', ...body)];
    expect(b.width * b.height).toBeGreaterThan(a.width * a.height);
  });
});

describe('shadows', () => {
  it('fall from boxes, not from the letter in a class', () => {
    const el = render(uml('skinparam shadowing true', 'class A', 'note right of A : n'));
    expect(el.querySelectorAll('filter')).toHaveLength(1);
    expect(el.querySelectorAll('rect[filter]')).toHaveLength(1);
    expect(el.querySelectorAll('circle[filter]')).toHaveLength(0);
    expect(render(uml('class A')).querySelector('filter')).toBeNull();
  });
});

describe('class diagrams', () => {
  const widths = (...lines: string[]): number[] =>
    shapes(scene(...lines)).flatMap((s) => (s.type === 'rect' && s.style?.fill === '#F1F1F1' ? [Math.round(s.w)] : []));
  it('width', () => {
    expect(Math.min(...widths('skinparam minClassWidth 200', 'class A', 'class Longer'))).toBe(200);
    expect(new Set(widths('skinparam sameClassWidth true', 'class A', 'class MuchLonger')).size).toBe(1);
  });
  it('font of the rows, the last setting for name and rows', () => {
    const s = scene('skinparam classFontColor red', 'skinparam classFontStyle bold', 'skinparam classAttributeFontColor blue', 'class A {', 'x', '}');
    expect([fontOf(s, 'A').color, fontOf(s, 'A').weight]).toEqual(['blue', 'bold']);
    expect([fontOf(s, 'x').color, fontOf(s, 'x').weight === 'bold']).toEqual(['blue', false]);
  });
  it('a colour at the class wins', () => {
    expect(fontOf(scene('skinparam classFontColor red', 'class A #text:green'), 'A').color).toBe('green');
  });
  it('strictuml has no letters', () => {
    expect(shapes(scene('skinparam style strictuml', 'class A')).some((s) => s.type === 'circle')).toBe(false);
  });
});

describe('lines', () => {
  const body = ['class A', 'A --> B', 'A --> C', 'A --> D', 'B --> E', 'A --> E'];
  it('ortho: only level and upright', () => {
    for (const s of shapes(scene('skinparam linetype ortho', ...body))) {
      if (s.type === 'path') expect(s.d).not.toContain('C');
      if (s.type === 'line' && s.style?.strokeWidth === 1) expect(s.x1 === s.x2 || s.y1 === s.y2).toBe(true);
      if (s.type === 'polyline' && s.points.length > 3) {
        s.points.slice(1).forEach(([x, y], i) => expect(x === s.points[i]![0] || y === s.points[i]![1]).toBe(true));
      }
    }
  });
  it('nodesep and ranksep', () => {
    const usual = scene(...body);
    expect(scene('skinparam nodesep 100', ...body).width).toBeGreaterThan(usual.width);
    expect(scene('skinparam ranksep 150', ...body).height).toBeGreaterThan(usual.height);
  });
});

describe('activity diagrams', () => {
  it('colours', () => {
    const s = scene('skinparam ActivityBackgroundColor #112233', 'skinparam ActivityDiamondBackgroundColor #445566',
      'skinparam ActivityBarColor #778899', 'skinparam ActivityStartColor #AABBCC', 'start', ':A;', 'if (c) then (y)', ':B;', 'else (n)', ':C;', 'endif',
      'fork', ':D;', 'fork again', ':E;', 'end fork');
    for (const c of ['#112233', '#445566', '#778899', '#AABBCC']) expect(styles(s).some((x) => x.fill === c), c).toBe(true);
  });
  it('conditionEndStyle hline leaves the diamond out', () => {
    const body = ['if (c) then (y)', ':B;', 'else (n)', ':C;', 'endif', ':D;'];
    const diamonds = (s: Scene): number => shapes(s).filter((x) => x.type === 'polygon' && x.style?.fill === '#F1F1F1').length;
    expect(diamonds(scene(...body))).toBe(2);
    expect(diamonds(scene('skinparam conditionEndStyle hline', ...body))).toBe(1);
  });
});

describe('fonts', () => {
  const font = (s: Scene, text: string): { color?: string; size?: number; weight?: unknown; style?: unknown } => {
    const hit = shapes(s).find((x) => x.type === 'text' && x.text === text);
    return (hit?.type === 'text' && hit.font) || {};
  };
  const cls = ['class Kls <<st>> {', 'attr', '}'];
  it('of a class is that of its name, of its attributes that of everything', () => {
    const name = scene('skinparam classFontColor red', 'skinparam classFontSize 20', ...cls);
    expect(font(name, 'Kls')).toMatchObject({ color: 'red', size: 20 });
    expect(font(name, 'attr').color).not.toBe('red');
    expect(font(name, 'attr').size).toBe(14);
    const all = scene('skinparam classAttributeFontColor red', ...cls);
    expect([font(all, 'Kls').color, font(all, 'attr').color]).toEqual(['red', 'red']);
  });
  it('default counts for what is set before it', () => {
    expect(font(scene('skinparam rectangleFontColor blue', 'skinparam defaultFontColor red', 'rectangle R'), 'R').color).toBe('red');
    expect(font(scene('skinparam defaultFontColor red', 'skinparam rectangleFontColor blue', 'rectangle R'), 'R').color).toBe('blue');
  });
  it('of a partition is that of every title, unless a later one says otherwise', () => {
    const body = ['node T {', 'rectangle r', '}', 'node L'];
    const s = scene('skinparam nodeFontColor blue', 'skinparam partitionFontColor red', ...body);
    expect([font(s, 'T').color, font(s, 'L').color]).toEqual(['red', 'blue']);
    expect(font(scene('skinparam partitionFontColor red', 'skinparam nodeFontColor blue', ...body), 'T').color).toBe('blue');
  });
  it('style replaces the usual one', () => {
    const s = scene('skinparam nodeFontStyle italic', 'node T {', 'rectangle r', '}');
    expect(font(s, 'T').style).toBe('italic');
    expect(font(s, 'T').weight).not.toBe('bold');
  });
  it('automatic shows on the fill', () => {
    expect(font(scene('skinparam classFontColor automatic', 'skinparam classBackgroundColor black', 'class Kls'), 'Kls').color).toBe('#FFF');
  });
  it('element { } leaves the texts around the diagram alone', () => {
    const s = scene('<style>', 'element {', 'FontSize 20', '}', '</style>', 'title ttl', 'rectangle R');
    expect([font(s, 'ttl').size, font(s, 'R').size]).toEqual([14, 20]);
  });
});

describe('themes', () => {
  it('have sizes of their own, which settings in the source override', () => {
    const s = scene('!theme cerulean', 'title Ttt', 'class Kls {', 'attr', '}');
    expect(s.scale).toBeCloseTo(100 / 96);
    expect([fontOf(s, 'Ttt').size, fontOf(s, 'Kls').size, fontOf(s, 'attr').size]).toEqual([20, 11, 11]);
    expect(fontOf(s, 'attr').color).toBe(fontOf(s, 'Kls').color);
    expect(scene('!theme cerulean', 'skinparam dpi 96', 'class Kls').scale ?? 1).toBe(1);
  });
  it('box the title and colour the bars of a fork', () => {
    expect(styles(scene('!theme cerulean', 'title Ttt', 'class Kls')).some((x) => x.stroke === '#BABDBF')).toBe(true);
    expect(styles(scene('!theme cerulean', 'start', 'fork', ':a;', 'fork again', ':b;', 'end fork')).some((x) => x.fill === '#73A839')).toBe(true);
  });
  it('leave no text unreadable', () => {
    expect(fontOf(scene('!theme cerulean', 'caption Ccc', 'rectangle R'), 'Ccc').color).not.toMatch(/^#FFF/i);
  });
});

it('a note after a partition belongs to the last action in it', () => {
  const s = scene('start', 'partition P {', ':a;', '}', 'note right : nnn', 'stop');
  const note = shapes(s).find((x) => x.type === 'text' && x.text === 'nnn');
  const frame = shapes(s).find((x) => x.type === 'rect' && x.style?.strokeWidth === 1.5);
  if (note?.type !== 'text' || frame?.type !== 'rect') throw new Error('missing');
  expect(note.x).toBeLessThan(frame.x + frame.w);
});
