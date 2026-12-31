import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import type { RectShape, Shape, TextShape } from '../../src/scene/types.js';

describe('wbs layout — arithmetic notation', () => {
  it('places `-_` nodes to the LEFT of their parent and `+_` to the RIGHT', () => {
    const scene = compile([
      '@startwbs',
      '+_ Root',
      '++_ R1',
      '++_ R2',
      '--_ L1',
      '@endwbs',
    ].join('\n'));
    const texts = scene.children.filter((s: Shape): s is TextShape => s.type === 'text');
    const find = (t: string) => texts.find((s) => s.text === t);
    const root = find('Root')!;
    const r1 = find('R1')!;
    const r2 = find('R2')!;
    const l1 = find('L1')!;
    expect(root).toBeTruthy();
    expect(r1).toBeTruthy();
    expect(r2).toBeTruthy();
    expect(l1).toBeTruthy();
    // L1 must sit to the LEFT of both right-side siblings; R2 must sit to the
    // right of L1 (the right group as a whole is offset rightward).
    expect(l1.x).toBeLessThan(r1.x);
    expect(l1.x).toBeLessThan(r2.x);
    expect(r2.x).toBeGreaterThan(r1.x);
    // L1 sits below-left of root; R2 sits below-right of root.
    expect(l1.x).toBeLessThan(root.x);
    expect(r2.x).toBeGreaterThan(root.x);
  });

  it('boxless nodes emit only a text shape (no rect for the node)', () => {
    const scene = compile([
      '@startwbs',
      '+_ Boxless root',
      '+_ Boxless child',
      '@endwbs',
    ].join('\n'));
    const rects = scene.children.filter((s: Shape): s is RectShape => s.type === 'rect');
    // None of the rects should be positioned around either boxless node.
    // (We accept the page background rect at x=0,y=0 — there isn't one in
    // the current renderer, but if added we filter it.)
    for (const r of rects) {
      expect(r.x).not.toBe(0);
    }
    // No rects should be emitted because every node is boxless.
    expect(rects.length).toBe(0);
    // Both text labels must still be present.
    const texts = scene.children
      .filter((s: Shape): s is TextShape => s.type === 'text')
      .map((s) => s.text);
    expect(texts).toContain('Boxless root');
    expect(texts).toContain('Boxless child');
  });

  it('regular `*` notation still draws node rectangles', () => {
    const scene = compile([
      '@startwbs',
      '* Project',
      '** Phase 1',
      '** Phase 2',
      '@endwbs',
    ].join('\n'));
    const rects = scene.children.filter((s: Shape): s is RectShape => s.type === 'rect');
    // 3 nodes → 3 rects (no page background rect in WBS layout).
    expect(rects.length).toBe(3);
  });
});

describe('mindmap layout — inline color', () => {
  it('paints each `*[#Color]` node with its declared fill', () => {
    const scene = compile([
      '@startmindmap',
      '*[#Orange] Colors',
      '**[#lightgreen] Green',
      '**[#FFBBCC] Rose',
      '**[#lightblue] Blue',
      '@endmindmap',
    ].join('\n'));
    const rects = scene.children.filter((s: Shape): s is RectShape => s.type === 'rect');
    const fills = new Set<string>();
    for (const r of rects) {
      const f = r.style?.fill;
      if (f) fills.add(f.toLowerCase());
    }
    // Expect all four inline colors to appear among the rect fills.
    expect(fills.has('orange')).toBe(true);
    expect(fills.has('lightgreen')).toBe(true);
    expect(fills.has('#ffbbcc')).toBe(true);
    expect(fills.has('lightblue')).toBe(true);
    // 4 nodes → 4 distinct fill colors.
    expect(fills.size).toBeGreaterThanOrEqual(4);
  });
});

const text = (shapes: Shape[], t: string): TextShape => shapes.find((s): s is TextShape => s.type === 'text' && s.text === t)!;
const boxes = (shapes: Shape[]) => shapes.filter((s): s is RectShape => s.type === 'rect');

describe('tree layout', () => {
  const map = (...lines: string[]) => compile(['@startmindmap', ...lines, '@endmindmap'].join('\n'));
  const wbs = (...lines: string[]) => compile(['@startwbs', ...lines, '@endwbs'].join('\n'));
  const overlaps = (shapes: Shape[]): boolean => boxes(shapes).some((a, i, all) => all.slice(i + 1).some((b) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));

  it('puts the halves of a mind map on both sides of the root', () => {
    const { children } = map('+ root', '++ r', '-- l', '--- ll');
    const [root, r, l, ll] = ['root', 'r', 'l', 'll'].map((t) => text(children, t).x);
    expect(ll!).toBeLessThan(l!);
    expect(l!).toBeLessThan(root!);
    expect(r!).toBeGreaterThan(root!);
    expect(boxes(children)).toHaveLength(4);
  });

  it('lets a short branch slip under a deep one, without overlaps', () => {
    const deep = ['* r', '** a', '*** a1', '*** a2', '*** a3', '*** a4', '** b'];
    const { children } = map(...deep);
    expect(text(children, 'b').y).toBeLessThan(text(children, 'a4').y);
    expect(overlaps(children)).toBe(false);
    expect(overlaps(map(...deep, '** a very long text that reaches below the others', '*** x', '*** y').children)).toBe(false);
  });

  it('grows downwards on request', () => {
    const { children } = map('top to bottom direction', '* r', '** a', '** b');
    expect(text(children, 'a').y).toBe(text(children, 'b').y);
    expect(text(children, 'a').y).toBeGreaterThan(text(children, 'r').y);
  });

  it('hangs WBS children under their parent on either side', () => {
    const { children } = wbs('* r', '** p', '***< l', '****< ll', '***> k', '** q', '*** a wide child of q');
    expect(text(children, 'l').x).toBeLessThan(text(children, 'p').x);
    expect(text(children, 'k').x).toBeGreaterThan(text(children, 'p').x);
    expect(text(children, 'l').y).toBe(text(children, 'k').y);
    expect(overlaps(children)).toBe(false);
  });

  it('draws links between nodes of a WBS', () => {
    const { children } = wbs('* r', '**(a) A', '**(b) B', 'a -> b #blue', 'a -> nowhere');
    expect(children.filter((s) => s.type === 'polygon')).toHaveLength(1);
  });

  it('follows <style> by name, depth and class', () => {
    const { children } = map(
      '<style>', 'mindmapDiagram {', 'node { BackgroundColor green }', ':depth(1) { BackgroundColor white }', '.red * { BackgroundColor red }',
      'boxless { FontColor blue }', 'arrow { LineColor orange }', '}', 'wbsDiagram { node { BackgroundColor black } }', '</style>',
      '* r', '** a', '** b <<red>>', '*** c', '***_ d');
    const fill = (t: string) => {
      const { x } = text(children, t);
      return boxes(children).filter((b) => b.x < x && b.x + b.w > x && Math.abs(b.y + b.h / 2 - text(children, t).y) < 2)[0]?.style?.fill;
    };
    expect(['r', 'a', 'b', 'c', 'd'].map(fill)).toEqual(['green', 'white', 'red', 'red', undefined]);
    expect(text(children, 'd').font?.color).toBe('blue');
    expect(children.filter((s) => s.type === 'path').every((s) => s.style?.stroke === 'orange')).toBe(true);
  });

  it('draws rules over the whole width of a box', () => {
    const { children } = map('*:one', '----', 'two;');
    const [box] = boxes(children);
    expect(children.find((s) => s.type === 'line')).toMatchObject({ x1: box!.x, x2: box!.x + box!.w });
  });
});
