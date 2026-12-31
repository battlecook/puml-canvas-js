import { describe, it, expect } from 'vitest';
import { creoleBlock } from '../../src/layout/common/block.js';

const block = (text: string, more = {}) => creoleBlock(text, { size: 12, ...more });
const texts = (text: string, more = {}) => block(text, more).draw(0, 0).flatMap((s) => (s.type === 'text' ? [s.text] : []));

describe('creole block', () => {
  it('numbers and indents lists', () => {
    expect(texts('# a\n# b\n## c\n## d\n# e\ntext\n# f').filter((t) => /\d/.test(t))).toEqual(['1.', '2.', '1.', '2.', '3.', '1.']);
    expect(block('* a\n** b').draw(0, 0).filter((s) => s.type === 'circle')).toHaveLength(2);
    expect(texts('**bold** x')).toEqual(['bold', 'x']);
    expect(texts('****')).toEqual(['****']);
  });

  it('draws rules over the given width, with a title in between', () => {
    expect(block('----').draw(10, 0, 0, 100)).toMatchObject([{ type: 'line', x1: 0, x2: 100 }]);
    const [left, title, right] = block('--Title--').draw(10, 0, 0, 100);
    expect(left).toMatchObject({ x1: 0 });
    expect(title).toMatchObject({ text: 'Title' });
    expect(right).toMatchObject({ x2: 100 });
  });

  it('keeps code as it is', () => {
    const [code, after] = block('<code>\n  **a** <b>\n</code>\nx').draw(0, 0);
    expect(code).toMatchObject({ text: '**a**\u00a0<b>', font: { family: 'monospace' } });
    expect((code as { x: number }).x).toBeGreaterThan((after as { x: number }).x);
  });

  it('draws tables', () => {
    const t = block('|= a | b |\n| 1 | 2 |');
    expect(t.draw(0, 0).filter((s) => s.type === 'rect')).toHaveLength(4);
    expect(texts('|= a | b |\n| 1 | 2 |')).toEqual(['a', 'b', '1', '2']);
  });

  it('breaks lines at words', () => {
    const b = block('some <b>words that</b> are long', { maxWidth: 60 });
    expect(b.w).toBeLessThanOrEqual(60);
    expect(texts('some <b>words that</b> are long', { maxWidth: 60 }).join(' ').replace(/\s+/g, ' ')).toBe('some words that are long');
    expect(texts('unbreakable', { maxWidth: 5 })).toEqual(['unbreakable']);
  });
});
