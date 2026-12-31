import { describe, it, expect } from 'vitest';
import { compile, parse } from '../src/index.js';
import type { Shape, TextShape } from '../src/scene/types.js';
import { THEMES } from '../src/theme/index.js';

const draw = (...lines: string[]) => compile(['@startuml', ...lines, '@enduml'].join('\n'));
const text = (shapes: Shape[], t: string): TextShape => shapes.find((s): s is TextShape => s.type === 'text' && s.text === t)!;
const fills = (shapes: Shape[]) => shapes.map((s) => ('style' in s ? s.style?.fill : undefined));

const DIAGRAMS: Record<string, string> = {
  sequence: 'participant A\nA -> B : x\nalt c\nB --> A\nend\nnote right : n',
  class: 'class A {\n+f\n}\nA --> B : x',
  component: 'component A\ndatabase D\nA --> D',
  usecase: 'actor A\nA --> (U)',
  state: '[*] --> A\nA --> B : x',
  activity: 'start\n:A;\nif (x) then (y)\n:B;\nendif\nstop',
  timing: 'robust "R" as R\n@0\nR is A\n@10\nR is B',
};

describe('!theme', () => {
  it('knows the themes of PlantUML and reports others', () => {
    expect(THEMES).toHaveLength(44);
    const notice = (name: string) => draw(`!theme ${name}`, 'A -> B').children.some((s) => s.type === 'text' && /not supported/.test(s.text));
    expect(notice('cerulean')).toBe(false);
    expect(notice('no-such-theme')).toBe(true);
  });

  it('draws every kind of diagram in every theme with valid colours', () => {
    for (const theme of THEMES) {
      for (const body of Object.values(DIAGRAMS)) {
        const json = JSON.stringify(draw(`!theme ${theme}`, body));
        expect(json).not.toMatch(/undefined|NaN|"gradient\([^)]*gradient|"fill":""/);
      }
    }
  });

  it('paints elements, arrows, notes and the page', () => {
    const { background, children } = draw('!theme amiga', DIAGRAMS['sequence']!);
    expect(background).toBe('#0B58A8');
    expect(text(children, 'x').font).toMatchObject({ color: '#FFF', family: 'Verdana, sans-serif' });
    expect(text(children, 'alt').font!.color).toBe('#0B58A8');
    expect(fills(children)).not.toContain('#FEFFDD');
    expect(fills(children)).not.toContain('#E2E2F0');
  });

  it('uses the colour of an element for the text on it', () => {
    const { children } = draw('!theme cerulean', 'class A', 'A --> B : rel');
    expect(text(children, 'A').font!.color).not.toBe(text(children, 'rel').font!.color);
  });

  it('gives way to settings and colours of the source', () => {
    const { background, children } = draw(
      '!theme amiga', 'skinparam backgroundColor white', 'skinparam participantBackgroundColor yellow', 'participant A', 'participant B #red', 'A -> B');
    expect(background).toBe('white');
    expect(fills(children)).toEqual(expect.arrayContaining(['yellow', 'red']));
  });

  it('keeps text legible where a theme writes white on white', () => {
    const { children } = draw('!theme cyborg-outline', 'A -> B : x');
    expect(text(children, 'x').font!.color).toBe('black');
  });

  it('works in the other languages, whose text it must not disturb', () => {
    expect(parse('@startjson\n!theme amiga\n{"a": 1}\n@endjson')).toMatchObject({ kind: 'json', theme: 'amiga', data: { a: 1 } });
    expect(compile('@startmindmap\n!theme amiga\n* Root\n@endmindmap').background).toBe('#0B58A8');
  });

  it('leaves diagrams without a theme alone', () => {
    expect(draw('!theme _none_', 'A -> B')).toEqual(draw('A -> B'));
  });
});
