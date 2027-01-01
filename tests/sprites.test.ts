import { deflateRawSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import { compile, parse } from '../src/index.js';
import { inflateRaw } from '../src/parser/common/inflate.js';
import { extractSprites } from '../src/parser/common/sprites.js';
import { transformPath } from '../src/scene/path.js';
import type { PathShape } from '../src/scene/types.js';

const paths = (source: string): PathShape[] => compile(`@startuml\n${source}\n@enduml`).children.filter((s) => s.type === 'path') as PathShape[];

describe('inflateRaw', () => {
  it('decodes stored, fixed and dynamic blocks', () => {
    for (const length of [0, 1, 50, 20000]) {
      const data = Buffer.from(Array.from({ length }, (_, i) => (i * i) % 97));
      for (const level of [0, 1, 9]) expect(Buffer.from(inflateRaw(deflateRawSync(data, { level }))).equals(data)).toBe(true);
    }
  });

  it('stops at the limit and on broken data', () => {
    expect(() => inflateRaw(deflateRawSync(Buffer.alloc(10000)), 100)).toThrow();
    expect(() => inflateRaw([0xff, 0xff])).toThrow();
  });
});

describe('transformPath', () => {
  it('makes every command absolute', () => {
    expect(transformPath('m1 1h2v2l-1-1z', [1, 0, 0, 1, 0, 0])).toBe('M1 1L3 1L3 3L2 2Z');
    expect(transformPath('M0 0 10 0', [2, 0, 0, 2, 5, 5])).toBe('M5 5L25 5');
    expect(transformPath('M0 0q3 3 6 0t6 0', [1, 0, 0, 1, 0, 0])).toBe('M0 0C2 2 4 2 6 0C8 -2 10 -2 12 0');
  });

  it('turns arcs with packed flags into curves that end where the arc does', () => {
    const d = transformPath('M0 0a5 5 0 0110 0', [1, 0, 0, 1, 0, 0]);
    expect(d).toMatch(/^M0 0C.*C.* 10 0$/);
    expect(d).toContain('5 -5');
  });
});

describe('sprites', () => {
  it('reads hexadecimal rows', () => {
    const { source, sprites } = extractSprites('@startuml\nsprite $a {\nF0\n0F\n}\nA -> B\n@enduml');
    expect(source).toBe('@startuml\nA -> B\n@enduml');
    expect(sprites['a']).toEqual({ w: 2, h: 2, pixels: [[1, 0], [0, 1]] });
  });

  it('reads compressed pixels', () => {
    const { sprites } = extractSprites(
      'sprite $printer [15x15/8z] NOtH3W0W208HxFz_kMAhj7lHWpa1XC716sz0Pq4MVPEWfBHIuxP3L6kbTcizR8tAhzaqFvXwvFfPEqm0');
    const rows = sprites['printer']!.pixels!;
    expect(rows).toHaveLength(15);
    expect(rows[11]!.slice(1, 14).every((v) => v === rows[11]![1] && v > 0)).toBe(true);
  });

  it('ignores broken or oversized data', () => {
    expect(extractSprites('sprite $x [9x9/16z] !!!!').sprites).toEqual({});
    expect(extractSprites('sprite $x [99999x99999/16z] 0000').sprites).toEqual({});
  });

  it('reads SVG with groups, transforms and basic shapes', () => {
    const { sprites } = extractSprites(
      'sprite s <svg viewBox="0 0 10 10" width="20">\n<g transform="translate(1,1)" fill="red"><rect width="2" height="2"/></g>\n<path d="M0 0h1"/></svg>');
    const s = sprites['s']!;
    expect([s.w, s.h]).toEqual([20, 10]);
    expect(s.shapes).toEqual([
      { type: 'path', d: 'M1 1L3 1L3 3L1 3Z', style: { fill: 'red', stroke: 'none' } },
      { type: 'path', d: 'M0 0L1 0', style: { fill: 'currentColor', stroke: 'none' } },
    ]);
  });

  it('draws a sprite in a label, scaled and coloured', () => {
    const def = 'sprite $a {\nFF\nFF\n}\n';
    const [plain] = paths(`${def}A -> B : <$a>`);
    const [big] = paths(`${def}A -> B : <$a{scale=3,color=red}>`);
    const width = (p: PathShape): number => { const n = p.d.match(/-?[\d.]+/g)!.map(Number); return n[2]! - n[0]!; };
    expect(width(plain!)).toBeCloseTo(2);
    expect(width(big!)).toBeCloseTo(6);
    expect(big!.style!.fill).toBe('red');
  });

  it('draws the sprite of a stereotype instead of its name', () => {
    const source = '@startuml\nsprite $a {\nFF\nFF\n}\nrectangle "Name" <<$a>> as r\nrectangle Other <<$none>>\n@enduml';
    const scene = compile(source);
    expect(scene.children.some((s) => s.type === 'text' && /\$?\ba\b/.test(s.text))).toBe(false);
    expect(scene.children.some((s) => s.type === 'path' && s.d.startsWith('M') && s.style?.fill === '#000')).toBe(true);
    expect(scene.children.some((s) => s.type === 'text' && s.text === '«none»')).toBe(true);
  });

  it('does not leak sprites into the next diagram', () => {
    expect(paths('sprite $a {\nFF\nFF\n}\nA -> B : <$a>')).toHaveLength(1);
    expect(paths('A -> B : <$a>')).toHaveLength(0);
  });
});

describe('icons', () => {
  it('draws the outline in the colour of the text', () => {
    expect(paths('A -> B : <color:green>x <&cog>')[0]!.style!.fill).toBe('green');
    expect(paths('A -> B : <&nosuchicon> x')).toHaveLength(0);
  });
});

describe('text that used to get lost', () => {
  it('keeps `;` inside EBNF terminals', () => {
    const ast = parse('@startebnf\na = "x", ";";\nb = \';\' | ? ; ?;\n@endebnf');
    expect(ast).toMatchObject({ rules: [{ name: 'a', body: '"x", ";"' }, { name: 'b', body: "';' | ? ; ?" }] });
  });

  it('detects a lone `json` element', () => {
    expect(parse('@startuml\njson "Data" as J {\n"null": null,\n"list": [-1, true]\n}\n@enduml').kind).toBe('class');
  });

  it('expands ArchiMate relations with a direction', () => {
    const ast = parse('@startuml\n!include <archimate/Archimate>\nBusiness_Actor(a, "A")\nBusiness_Role(b, "B")\nRel_Composition_Down(a, b, "has")\n@enduml');
    expect(ast).toMatchObject({ relationships: [{ source: 'a', target: 'b' }] });
  });

  it('reads participants that are named like a group keyword', () => {
    expect(parse('@startuml\nparticipant Par\nPar -> A : x\n@enduml')).toMatchObject({ statements: [{ type: 'message', from: 'Par' }] });
  });

  it('reads a stereotype attached to a class name', () => {
    expect(parse('@startuml\nclass Foo<<Bar>> {\n}\nclass List<T>\n@enduml')).toMatchObject({ classes: [{ name: 'Foo', stereotype: 'Bar' }, {}] });
  });

  it('accepts `nwdiag { … }` inside @startuml', () => {
    expect(parse('@startuml\nnwdiag {\nnetwork a {\nw;\n}\n}\n@enduml').kind).toBe('nwdiag');
  });
});
