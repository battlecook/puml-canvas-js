import { describe, expect, it } from 'vitest';
import { compile, parse } from '../src/index.js';
import type { Shape } from '../src/scene/types.js';

/** All drawn text, including text nested in groups. */
function drawn(src: string): string {
  const out: string[] = [];
  const walk = (shapes: Shape[]): void => {
    for (const s of shapes) {
      if (s.type === 'text') out.push(s.text);
      else if (s.type === 'group') walk(s.children);
    }
  };
  walk(compile(`@startuml\n${src}\n@enduml`).children);
  return out.join(' ');
}

function expectDrawn(src: string, ...texts: string[]): void {
  const all = drawn(src);
  for (const t of texts) expect(all).toContain(t);
}

const kind = (src: string): string => parse(`@startuml\n${src}\n@enduml`).kind;

describe('activity: everything in the source is drawn', () => {
  it('splits `is (...)` from the condition and applies its markup', () => {
    const all = drawn('if (color?) is (<color:red>red) then\n:a;\nelse (other)\n:b;\nendif');
    expect(all).toContain('color?');
    expect(all).not.toContain('is (');
    expect(all).not.toContain('<color');
    expect(all).toContain('other');
  });

  it('switch / case', () => {
    expectDrawn('start\nswitch (test?)\ncase (A)\n:one;\ncase (B)\n:two;\nendswitch\nstop',
      'test?', 'A', 'one', 'B', 'two');
  });

  it('split, notes, arrow labels, groups and connectors', () => {
    expectDrawn('start\nsplit\n:a1;\nsplit again\n:a2;\nend split', 'a1', 'a2');
    expectDrawn('start\n:x;\nnote right\nblock note\nend note\nfloating note left: inline note\nstop',
      'block note', 'inline note');
    expectDrawn(':x;\n-> on the arrow;\n:y;', 'on the arrow');
    expectDrawn('start\ngroup Init {\n:x;\n}\npackage Pkg {\n:y;\n}', 'Init', 'Pkg');
    expectDrawn('start\n:x;\n(Z)', 'Z');
  });

  it('multi-line actions, including lines that end in legacy shape characters', () => {
    expectDrawn('start\n:first line\n<b>second</b>\nthird; <<#pink>>\nstop', 'first line', 'second', 'third');
  });

  it('a skinparam block does not close the surrounding partition', () => {
    const ast = parse('@startuml\npartition P {\nskinparam x {\nA b\n}\n:in;\n}\n:out;\n@enduml');
    if (ast.kind !== 'activity') throw new Error(ast.kind);
    expect(ast.body.map((n) => n.type)).toEqual(['partition', 'action']);
  });

  it('keeps going after an unmatched terminator', () => {
    expectDrawn('start\n:a;\nendif\n:b;\nstop', 'a', 'b');
  });

  it('places nodes in the lane that was current', () => {
    const scene = compile('@startuml\n|One|\nstart\n:left;\n|Two|\n:right;\nstop\n@enduml');
    const x = (t: string): number => {
      const s = scene.children.find((c) => c.type === 'text' && c.text === t);
      if (s?.type !== 'text') throw new Error(t);
      return s.x;
    };
    expect(Math.abs(x('left') - x('One'))).toBeLessThan(5);
    expect(Math.abs(x('right') - x('Two'))).toBeLessThan(5);
  });
});

describe('state: everything in the source is drawn', () => {
  it('notes of every form', () => {
    expectDrawn(
      '[*] --> A\nA --> B\nnote on link\non the link\nend note\nnote left of A : short\\nnote\n' +
      'note right of B\nlong one\nend note\nnote "floating" as N1',
      'on the link', 'short', 'note', 'long one', 'floating');
  });

  it('self transitions inside and on composite states', () => {
    expectDrawn('state S {\nx --> x : inner\nx --> y : go\n}\nS --> S : outer', 'inner', 'go', 'outer');
  });

  it('uses the declared name for a state first seen in a transition', () => {
    expectDrawn('[*] --> NS\nstate "Not Shooting" as NS {\nstate Idle\n}', 'Not Shooting');
  });
});

describe('class: everything in the source is drawn', () => {
  it('all declaration keywords', () => {
    const kinds = ['entity', 'exception', 'metaclass', 'protocol', 'stereotype', 'struct', 'dataclass', 'circle'];
    expectDrawn(['class first', ...kinds.map((k) => `${k} my_${k}`)].join('\n'), ...kinds.map((k) => `my_${k}`));
  });

  it('notes, members outside a body and body separators', () => {
    expectDrawn('class A\nnote left: last\nnote top of A : above\nnote "free" as N\nA .. N\nA : size()',
      'last', 'above', 'free', 'size()');
    expectDrawn('class A {\nx\n-- section --\ny\n}', 'section');
  });

  it('keeps edges that carry a trailing style, qualifier or role', () => {
    const ast = parse('@startuml\nclass a\na --> b #line:red;line.bold : styled\na [key] --> "many" c\n@enduml');
    if (ast.kind !== 'class') throw new Error(ast.kind);
    expect(ast.relationships).toHaveLength(2);
    expect(ast.relationships[0]).toMatchObject({ label: 'styled', lineColor: 'red', lineStyle: 'bold' });
    expect(ast.relationships[1]).toMatchObject({ sourceQualifier: 'key', targetMult: 'many' });
  });

  it('draws one frame around all classes of a package', () => {
    const scene = compile('@startuml\npackage "My Pkg" {\nclass A\nclass B\nA --> B\n}\nclass C\nC --> A\n@enduml');
    const texts = scene.children.filter((s) => s.type === 'text').map((s) => (s.type === 'text' ? s.text : ''));
    expect(texts.filter((t) => t === 'My Pkg')).toHaveLength(1);
  });

  it('keeps same-named classes of different namespaces apart', () => {
    const ast = parse('@startuml\nclass X\nnamespace a {\nclass P\n}\nnamespace b {\nclass P\na.P <|-- P\n}\n@enduml');
    if (ast.kind !== 'class') throw new Error(ast.kind);
    expect(ast.classes.filter((c) => c.name === 'P')).toHaveLength(2);
    expect(ast.relationships[0]!.source).not.toBe(ast.relationships[0]!.target);
  });
});

describe('text measurement', () => {
  it('gives Korean text a box at least as wide as its glyphs', () => {
    const scene = compile('@startuml\nstart\n:한글로 작성한 아주 긴 액션 이름;\nstop\n@enduml');
    const box = scene.children.find((s) => s.type === 'rect');
    if (box?.type !== 'rect') throw new Error('no box');
    expect(box.w).toBeGreaterThan(14 * 12); // 14 full-width glyphs at 12px
  });
});

describe('diagram detection', () => {
  it('treats a keyword used as an element name as a name', () => {
    expect(kind('Object <|-- ArrayList')).toBe('class');
  });
  it('recognises activity statements without `start`', () => {
    expect(kind('split\n-[hidden]->\n:A;\nend split')).toBe('activity');
    expect(kind('|Lane|\n:A;')).toBe('activity');
  });
});

describe('component and deployment: everything in the source is drawn', () => {
  it('all element keywords', () => {
    const kinds = ['actor', 'agent', 'boundary', 'collections', 'control', 'entity', 'label', 'person', 'file', 'stack'];
    expectDrawn(['node first', ...kinds.map((k) => `${k} my_${k}`)].join('\n'), ...kinds.map((k) => `my_${k}`));
  });

  it('embedded json and maps', () => {
    expectDrawn('component C\njson J {\n"fruit": "Apple",\n"color": ["Red", "Green"]\n}', 'fruit', 'Apple', 'Red', 'Green');
    expectDrawn('object London\nmap M {\nUK *-> London\nUSA => Washington\n}', 'UK', 'USA', 'Washington');
    expectDrawn('object user {\nname = "Dummy"\n}', 'Dummy');
  });

  it('does not take `Map::row` for a label', () => {
    const ast = parse('@startuml\nobject F\nmap B {\nd =>\n}\nF --> B::d : two\n@enduml');
    if (ast.kind !== 'object') throw new Error(ast.kind);
    expect(ast.relationships[0]).toMatchObject({ source: 'F', target: 'B', label: 'two' });
  });

  it('unnamed containers, ports and notes inside containers', () => {
    expectDrawn('cloud {\n[Example 1]\n}', 'Example 1');
    expectDrawn('node N {\nportin p1\nfile f1\n}\n[c]\nc --> p1\np1 --> f1\nnote right of f1 : remark', 'p1', 'f1', 'remark');
  });

  it('a declaration after first use moves the element into its container', () => {
    const ast = parse('@startuml\n[x] --> db\ndatabase db\nnode n {\ncomponent x2\n}\n[x] --> late\nnode m {\nfile late\n}\n@enduml');
    if (ast.kind !== 'component') throw new Error(ast.kind);
    expect(ast.nodes.find((n) => n.id === 'db')!.nodeKind).toBe('database');
    expect(ast.nodes.find((n) => n.id === 'm')!.children.map((c) => c.id)).toEqual(['late']);
  });

  it('applies stereotype styling from skinparam and <style>', () => {
    const fills = (src: string): string[] => compile(`@startuml\n${src}\n@enduml`).children
      .flatMap((s) => ('style' in s && s.style?.fill ? [s.style.fill] : []));
    expect(fills('skinparam rectangle<<x>> {\nBackgroundColor #08427B\n}\nrectangle A <<x>>')).toContain('#08427B');
    expect(fills('skinparam component {\nBackgroundColor<<s>> Pink\n}\n[A] <<s>>')).toContain('pink');
    expect(fills('<style>\n.s {\nBackgroundColor palegreen\n}\n</style>\ncard A <<s>>')).toContain('palegreen');
  });
});

describe('same-rank arrows', () => {
  const at = (src: string, t: string): { x: number; y: number } => {
    const s = compile(`@startuml\n${src}\n@enduml`).children.find((c) => c.type === 'text' && c.text === t);
    if (s?.type !== 'text') throw new Error(t);
    return s;
  };
  it.each([['component', '[A] -> [B]'], ['class', 'class A\nclass B\nA -> B']])('%s: `->` is horizontal', (_, src) => {
    expect(Math.abs(at(src, 'A').y - at(src, 'B').y)).toBeLessThan(2);
    expect(at(src, 'A').x).toBeLessThan(at(src, 'B').x);
  });
  it('direction words', () => {
    const src = '[C] -left-> [L]\n[C] -right-> [R]\n[C] -up-> [U]\n[C] -down-> [D]';
    expect(at(src, 'L').x).toBeLessThan(at(src, 'C').x);
    expect(at(src, 'R').x).toBeGreaterThan(at(src, 'C').x);
    expect(at(src, 'U').y).toBeLessThan(at(src, 'C').y);
    expect(at(src, 'D').y).toBeGreaterThan(at(src, 'C').y);
  });
  it('keeps every element when same-rank and ranked arrows form a cycle', () => {
    expectDrawn('[A] -> [B]\n[B] --> [C1]\n[C1] -> [A]\n[A] --> [B]', 'A', 'B', 'C1');
  });
});
