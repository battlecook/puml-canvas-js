import { describe, it, expect } from 'vitest';
import { compile, parse, render } from '../src/index.js';
import type { Shape } from '../src/scene/types.js';

const uml = (...lines: string[]): string => ['@startuml', ...lines, '@enduml'].join('\n');
const flat = (shapes: Shape[]): Shape[] => shapes.flatMap((s) => (s.type === 'group' ? flat(s.children) : [s]));
/** Texts and where a click on them leads. */
const linksOf = (source: string): Record<string, string | undefined> =>
  Object.fromEntries(flat(compile(source).children).flatMap((s) => (s.type === 'text' ? [[s.text.trim(), s.link?.url]] : [])));
const svg = (source: string): SVGSVGElement => render(source);
const U = 'https://example.org/';

describe('links in texts', () => {
  it.each([
    ['message', uml(`A -> B : see [[${U}x here]] now`)],
    ['note', uml('A -> B', 'note over A', `see [[${U}x here]] now`, 'end note')],
    ['class member', uml('class A {', `see [[${U}x here]] now`, '}')],
    ['relation', uml(`[A] --> [B] : see [[${U}x here]] now`)],
    ['transition', uml('[*] --> A', `A --> B : see [[${U}x here]] now`)],
    ['action', uml('start', `:see [[${U}x here]] now;`, 'stop')],
    ['legend', uml('class A', 'legend', `see [[${U}x here]] now`, 'end legend')],
    ['mind map', `@startmindmap\n* see [[${U}x here]] now\n@endmindmap`],
    ['wireframe', `@startsalt\n{\nsee [[${U}x here]] now\n}\n@endsalt`],
    ['JSON', `@startjson\n{"a": "see [[${U}x here]] now"}\n@endjson`],
  ])('%s', (_, source) => {
    expect(linksOf(source)).toMatchObject({ see: undefined, here: `${U}x`, now: undefined });
  });

  it('shows the address when there is no label, slashes and all', () => {
    expect(linksOf(uml(`A -> B : [[${U}a//b__c]]`))).toHaveProperty([`${U}a//b__c`], `${U}a//b__c`);
  });

  it('is blue and underlined unless told otherwise', () => {
    const text = (...lines: string[]): Shape[] => flat(compile(uml(...lines, `A -> B : [[${U} x]]`)).children).filter((s) => s.link);
    expect(text()).toMatchObject([{ type: 'text', font: { color: '#0000FF' } }, { type: 'line' }]);
    expect(text('skinparam hyperlinkColor red', 'skinparam hyperlinkUnderline false')).toMatchObject([{ type: 'text', font: { color: 'red' } }]);
  });

  it('keeps the link over several lines', () => {
    expect(linksOf(uml(`A -> B : [[${U} one\\ntwo]]`))).toMatchObject({ one: U, two: U });
  });

  it('leaves lists in JSON alone', () => {
    const ast = parse(uml('json J {', '"a": [[1,2],[3,4]],', '"b": [["x","y"]]', '}'));
    expect(JSON.stringify(ast)).not.toMatch(/[\ue000-\uf8ff]/);
    expect(linksOf(uml('json J {', '"a": [[1,2],[3,4]]', '}', 'class A'))).toMatchObject({ 1: undefined, 4: undefined });
  });
});

describe('links of elements', () => {
  it.each([
    ['participant', uml(`participant "Long name" as X [[${U}x]]`, 'X -> Y'), 'Long name'],
    ['class', uml(`class X<T> [[${U}x]] #pink {`, 'a', '}'), 'X'],
    ['package', uml(`package "My X" as X [[${U}x]] {`, 'class A', '}'), 'My X'],
    ['component', uml(`[Some X] as X <<s>> [[${U}x]]`), 'Some X'],
    ['node', uml(`node X [[${U}x]] {`, '[A]', '}'), 'X'],
    ['use case', uml('actor U', `usecase (Do X) as X [[${U}x]]`, 'U --> X'), 'Do X'],
    ['state', uml(`state "Name of X" as X [[${U}x]] : text`, '[*] --> X'), 'Name of X'],
    ['composite state', uml(`state X [[${U}x]] {`, 'state In', '}'), 'X'],
    ['object', uml(`object X [[${U}x]]`), 'X'],
    ['action', uml('start', `:X; [[${U}x]]`, 'stop'), 'X'],
    ['url of', uml('class X', `url of X is [[${U}x]]`), 'X'],
    ['after an emoji', uml(`class "😀" as X [[${U}x]]`), '😀'],
  ])('%s', (_, source, name) => {
    expect(linksOf(source)).toHaveProperty([name], `${U}x`);
  });

  it('puts it into the tree, and the text back as it was', () => {
    const ast = parse(uml(`class A [[${U}a{Tip}]] {`, `x [[${U}b]]`, `+run() [[[${U}c]]]`, '}', `A --> B [[${U}d]] : lab`));
    expect(ast).toMatchObject({
      classes: [{ id: 'A', link: `${U}a{Tip}`, members: [{ displayText: `x [[${U}b]]` }, { displayText: 'run()', link: `${U}c` }] }, { id: 'B' }],
      relationships: [{ label: 'lab', link: `${U}d` }],
    });
  });

  it('covers relations, members and Gantt bars', () => {
    expect(linksOf(uml('class A {', `+run() [[[${U}r]]]`, '}', `A --> B [[${U}d]] : lab`))).toMatchObject({ 'run()': `${U}r`, lab: `${U}d` });
    const bars = flat(compile(`@startgantt\n[T] lasts 3 days\n[T] links to [[${U}t]]\n[V] lasts 2 days\n@endgantt`).children).filter((s) => s.link);
    expect(new Set(bars.map((b) => b.link!.url))).toEqual(new Set([`${U}t`]));
  });
});

describe('links in the SVG', () => {
  it('wraps an element once, with its tooltip', () => {
    const links = Array.from(svg(uml(`class A [[${U}a{Tip}]]`, 'class B')).querySelectorAll('a'));
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe(`${U}a`);
    expect(links[0]!.getAttribute('target')).toBe('_top');
    expect(links[0]!.querySelector('title')?.textContent).toBe('Tip');
    expect(links[0]!.querySelector('rect')).not.toBeNull();
  });

  it('follows topurl and svgLinkTarget', () => {
    const link = svg(uml(`skinparam topurl ${U}base/`, 'skinparam svgLinkTarget _blank', 'class A [[page.html]]')).querySelector('a')!;
    expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]).toEqual([`${U}base/page.html`, '_blank', 'noopener']);
  });

  it.each(['javascript:alert(1)', 'JaVaScript:alert(1)', 'java\u0001script:alert(1)', '\u0001javascript:x', 'data:text/html,x', 'vbscript:x'])(
    'never links to %j', (url) => {
      const root = svg(uml(`A -> B : [[${url} text]]`));
      expect(root.querySelector('a')).toBeNull();
      expect(root.textContent).toContain('text');
    });

  it.each(['mailto:a@example.org', '/page?a=b:c', '#part', 'page.html', 'http://example.org'])('links to %s', (url) => {
    expect(svg(uml(`A -> B : [[${url} text]]`)).querySelector('a')?.getAttribute('href')).toBe(url);
  });

  it('survives malformed links', () => {
    for (const s of ['[[ ]]', '[[]]', '[[a [[b]] c', '[[[d]]', '[[__proto__ x]]', '[[constructor]]']) {
      expect(() => svg(uml(`A -> B : ${s}`))).not.toThrow();
      expect(() => svg(uml(`class A ${s}`))).not.toThrow();
    }
  });
});
