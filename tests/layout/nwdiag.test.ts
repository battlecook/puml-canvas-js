import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import type { Shape } from '../../src/scene/types.js';

const FAILING_INPUT = [
  '@startnwdiag',
  'nwdiag {',
  'network dmz {',
  'address = "210.x.x.x/24"',
  '}',
  '}',
  '@endnwdiag',
].join('\n');

describe('nwdiag layout', () => {
  it('renders the failing demo input as a network bar with name + address labels', () => {
    const scene = compile(FAILING_INPUT);
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('dmz');
    expect(texts).toContain('210.x.x.x/24');
    // The placeholder label should NOT appear — we want the real layout.
    expect(texts.some((t) => t.includes('parser pending'))).toBe(false);
    expect(texts.some((t) => t.includes('layout pending'))).toBe(false);
    // The network bar is at least one rect shape.
    const rects = scene.children.filter((s: Shape) => s.type === 'rect');
    expect(rects.length).toBeGreaterThanOrEqual(1);
  });

  it('renders top-level cloud node, link line, network bar, and 3 member rects', () => {
    const src = [
      '@startnwdiag',
      'nwdiag {',
      'inet [shape = cloud];',
      'inet -- router;',
      'network {',
      'router;',
      'web01;',
      'web02;',
      '}',
      '}',
      '@endnwdiag',
    ].join('\n');
    const scene = compile(src);

    // One cloud outline for the top-level `inet` node.
    const clouds = scene.children.filter((s: Shape) => s.type === 'path');
    expect(clouds.length).toBe(1);

    // At least one rect for the network bar plus three for the members
    // (member nodes are small rects). 1 bar + 3 members = 4 minimum.
    const rects = scene.children.filter((s: Shape) => s.type === 'rect');
    expect(rects.length).toBeGreaterThanOrEqual(4);

    // Lines: at least one for the top-level link `inet -- router`. (Member
    // stub lines are also emitted, so we just check ">= 1".)
    const lines = scene.children.filter((s: Shape) => s.type === 'line');
    expect(lines.length).toBeGreaterThanOrEqual(1);

    // Member labels appear as text.
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('inet');
    expect(texts).toContain('router');
    expect(texts).toContain('web01');
    expect(texts).toContain('web02');
  });

  type Box = { x: number; y: number; w: number; h: number };
  const text = (scene: ReturnType<typeof compile>, t: string): { x: number; y: number } => {
    const s = scene.children.find((c) => c.type === 'text' && c.text === t);
    if (s?.type !== 'text') throw new Error(`missing ${t}`);
    return s;
  };
  const rects = (scene: ReturnType<typeof compile>, fill: string): Box[] =>
    scene.children.flatMap((s) => (s.type === 'rect' && s.style?.fill === fill ? [s] : []));
  const net = (body: string): ReturnType<typeof compile> => compile(`@startnwdiag\nnwdiag {\n${body}\n}\n@endnwdiag`);
  const inside = (b: Box, p: { x: number; y: number }): boolean =>
    p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h;

  it('draws a node on two networks once, between their bars', () => {
    const scene = net('network a {\nweb [address = "1.1"]\n}\nnetwork b {\nweb [address = "2.2"]\ndb\n}');
    expect(scene.children.filter((s) => s.type === 'text' && s.text === 'web')).toHaveLength(1);
    expect(text(scene, 'web').y).toBeGreaterThan(text(scene, 'a').y);
    expect(text(scene, 'web').y).toBeLessThan(text(scene, 'b').y);
    expect(text(scene, 'db').y).toBeGreaterThan(text(scene, 'b').y);
    text(scene, '1.1');
    text(scene, '2.2');
  });

  it('a group surrounds its members and nothing else', () => {
    const scene = net('group {\ncolor = "#FFAAAA"\nw1; w2; db1\n}\nnetwork a { w1; w2 }\nnetwork b {\nw1; w2; db1; db2\n}');
    const [group] = rects(scene, '#FFAAAA');
    for (const t of ['w1', 'w2', 'db1']) expect(inside(group!, text(scene, t)), t).toBe(true);
    expect(inside(group!, text(scene, 'db2'))).toBe(false);
  });

  it('a bar does not run over the wire of a node that is not on it', () => {
    const scene = net('network n1 { e1; e2; e3 }\nnetwork n2 { e3; e4; e5 }\nnetwork n3 { e2; e6 }');
    const n2 = rects(scene, '#E2E2F0').sort((a, b) => a.y - b.y)[1]!;
    const x = text(scene, 'e2').x;
    expect(x < n2.x || x > n2.x + n2.w).toBe(true);
  });

  it('`width = full` spans the diagram', () => {
    const bars = (extra: string): Box[] =>
      rects(net(`network a {\n${extra}\nx\n}\nnetwork b { x; y; z }`), '#E2E2F0').sort((p, q) => p.y - q.y);
    expect(bars('')[0]!.w).toBeLessThan(bars('')[1]!.w);
    expect(bars('width = full')[0]!.w).toBe(bars('width = full')[1]!.w);
  });

  it('chains of links hang below their network', () => {
    const scene = net('network lan { sw }\nsw -- equip;\nequip [address = "e3"];\nequip -- printer;');
    expect(text(scene, 'equip').y).toBeGreaterThan(text(scene, 'sw').y);
    expect(text(scene, 'printer').y).toBeGreaterThan(text(scene, 'equip').y);
    text(scene, 'e3');
  });

  it('page text, comments, descriptions and styles', () => {
    const scene = compile([
      '@startnwdiag', '<style>', 'nwdiagDiagram {', 'network {', 'BackGroundColor green', '}', '}', '</style>',
      'title My title', 'header some header', 'footer some footer', 'legend', 'The legend', 'end legend', 'caption Cap',
      'nwdiag {', '// not drawn', 'network inet {', 'web [shape = database, description = "Web\\nserver"]', '}', '}', '@endnwdiag',
    ].join('\n'));
    for (const t of ['My title', 'some header', 'some footer', 'The legend', 'Cap', 'Web', 'server']) text(scene, t);
    expect(scene.children.some((s) => s.type === 'text' && s.text.includes('not drawn'))).toBe(false);
    expect(rects(scene, 'green')).toHaveLength(1);
  });

  it('survives malformed input', () => {
    for (const src of ['network {', '}', 'network a { x [address = "1', 'a -- a', 'group { x }', 'x -- y -- z', '']) {
      expect(() => net(src), src).not.toThrow();
    }
  });
});
