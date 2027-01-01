import { describe, it, expect, vi } from 'vitest';
import { compile, loadIncludes, parse, preprocess } from '../src/index.js';
import type { Shape } from '../src/scene/types.js';

const uml = (...lines: string[]): string => ['@startuml', ...lines, '@enduml'].join('\n');
const body = (...lines: string[]): string => preprocess(uml(...lines)).source.split('\n').filter((l) => l.trim() && !l.startsWith('@')).join('\n');
const flat = (shapes: Shape[]): Shape[] => shapes.flatMap((s) => (s.type === 'group' ? flat(s.children) : [s]));
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAC0lEQVR4nGNgoBMAAABEAAHX';

describe('!define', () => {
  it('drops the quotes of arguments', () => {
    expect(body('!define BOX(a,b) rectangle "b" as a', 'BOX(x, "Hello you")')).toBe('rectangle "Hello you" as x');
  });
  it('picks the macro with as many parameters', () => {
    const macros = ['!define E(t,a) t "one a"', '!define E(t,a,l) t "two l"', '!define F(a) E(card,a)', '!define F(a,l) E(card,a,l)'];
    expect(body(...macros, 'F(x)', 'F(y,Lab)')).toBe('card "one x"\ncard "two Lab"');
  });
  it('finds parameters behind a dollar sign', () => {
    expect(body('!define PIC(s) "<$s>" s_c', 'PIC(server)')).toBe('"<$server>" s_c');
  });
  it('keeps commas of an argument through further macros', () => {
    expect(body('!define IN(a,b) a "b"', '!define BOX(a,b) IN(a,b)', 'BOX(card, "Hello, you (too)")')).toBe('card "Hello, you (too)"');
  });
});

describe('loadIncludes', () => {
  const files: Record<string, string> = {
    'https://lib/awslib14/Common.puml': '!include <awslib14/Base>\n!define ICON(a) rectangle a',
    'https://lib/awslib14/Base.puml': '!$x = 1',
  };
  const get = vi.fn(async (url: string) => ({ ok: url in files, text: async () => files[url]! }));
  const options = { base: 'https://lib/', fetch: get };

  it('fetches files and what these include', async () => {
    const source = uml('!include <awslib/Common>', 'ICON(x)');
    const includes = await loadIncludes(source, options);
    expect(Object.keys(includes)).toEqual(['<awslib/Common>', '<awslib14/Base>']);
    expect(preprocess(source, { includes })).toMatchObject({ warnings: [], source: expect.stringContaining('rectangle x') });
  });
  it('asks once for what is missing, and never for bundled or other files', async () => {
    get.mockClear();
    const source = uml('!include <nothing/here>', '!include <nothing/here>', '!include <C4/C4_Context>', '!include my.puml', '!include <../../secret>', '!include https://example.org/x.puml');
    expect(await loadIncludes(source, options)).toEqual({});
    expect(get.mock.calls.map(([url]) => url)).toEqual(['https://lib/nothing/here.puml']);
  });
  it('survives a broken connection and obeys the limit', async () => {
    expect(await loadIncludes(uml('!include <a/b>'), { ...options, fetch: () => Promise.reject(new Error('offline')) })).toEqual({});
    get.mockClear();
    await loadIncludes(uml('!include <a/b>', '!include <a/c>', '!include <a/d>'), { ...options, maxFiles: 2 });
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe('what the libraries draw with', () => {
  it('puts pictures into labels in their own size', () => {
    const picture = flat(compile(uml(`rectangle "<img ${PIXEL}>\\nName" as x`)).children).find((s) => s.type === 'image');
    expect(picture).toMatchObject({ w: 8, h: 4, href: PIXEL });
  });
  it('draws no picture from elsewhere or of another type', () => {
    for (const href of ['data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'data:text/html;base64,PGI+']) {
      expect(flat(compile(uml(`rectangle "<img ${href}> x" as x`)).children).some((s) => s.type === 'image')).toBe(false);
    }
  });
  it('scales sprites with the size of the text', () => {
    const width = (label: string): number => compile(uml('sprite $a [4x2/16] {', 'FFFF', 'FFFF', '}', 'skinparam padding 0', `rectangle "${label}" as x`)).width;
    expect(width('<size:130><$a></size>') - width('<size:65><$a></size>')).toBeCloseTo(20);
  });
  it('breaks the nodes of mind maps at wrapWidth', () => {
    const width = (...lines: string[]): number => compile(['@startmindmap', ...lines, '* many words in one node', '@endmindmap'].join('\n')).width;
    expect(width('skinparam wrapWidth 60')).toBeLessThan(width() - 40);
  });
  it('knows the colours of the layers', () => {
    expect(flat(compile('@startmindmap\n*[#Business] a\n@endmindmap').children).some((s) => 'style' in s && s.style?.fill === '#FFFFCC')).toBe(true);
  });
  it('lets a later skinparam win over a style', () => {
    const style = '<style>\narrow {\nLineColor #111111\n}\n</style>';
    const param = 'skinparam ArrowColor #222222';
    const drawn = (...lines: string[]): string => JSON.stringify(compile(uml(...lines, 'rectangle a', 'rectangle b', 'a --> b')));
    expect(drawn(style, param)).toContain('#222222');
    expect(drawn(param, style)).toContain('#111111');
  });
});

describe('the direction to read a label in', () => {
  const triangles = (...lines: string[]): number => flat(compile(uml(...lines)).children)
    .filter((s) => s.type === 'polygon' && s.points.length === 3).length;
  it('is a triangle in every diagram with elements', () => {
    for (const kind of ['component', 'class', 'object']) {
      for (const label of ['goes >', '< goes', '> goes', 'goes <']) {
        expect(triangles(`${kind} a`, `${kind} b`, `a --> b : ${label}`)).toBe(1);
      }
    }
  });
  it('stays text between states', () => {
    expect(triangles('state a', 'state b', 'a --> b : goes >')).toBe(0);
  });
  it('mixes classes with other elements', () => {
    expect(parse(uml('allow_mixing', 'actor U', 'agent S', 'class M', 'U --> M')).kind).toBe('class');
  });
});
