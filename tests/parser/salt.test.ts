import { describe, it, expect } from 'vitest';
import { parseSalt } from '../../src/parser/salt/index.js';
import type { SaltGrid } from '../../src/ast/salt.js';

const grid = (...lines: string[]): SaltGrid => parseSalt(['@startsalt', ...lines, '@endsalt'].join('\n')).grid;

describe('salt parser', () => {
  it('reads every widget', () => {
    expect(grid('{', 'Text', '[Button]', '[ OK ]', '() no', '(X) yes', '[] off', '[x]on', '"field "', '^list^', '^open^^a^^b^', '.', '..', '====', '<<pic>>', '}').rows.flat()).toEqual([
      { kind: 'text', text: 'Text' },
      { kind: 'button', label: 'Button' },
      { kind: 'button', label: ' OK ' },
      { kind: 'radio', checked: false, label: 'no' },
      { kind: 'radio', checked: true, label: 'yes' },
      { kind: 'checkbox', checked: false, label: 'off' },
      { kind: 'checkbox', checked: true, label: 'on' },
      { kind: 'textfield', text: 'field ' },
      { kind: 'droplist', label: 'list', items: [] },
      { kind: 'droplist', label: 'open', items: ['a', 'b'] },
      { kind: 'empty' },
      { kind: 'rule', style: 'dotted' },
      { kind: 'rule', style: 'double' },
      { kind: 'picture', name: 'pic' },
    ]);
  });

  it('separates cells with `|` and nests grids', () => {
    const g = grid('{+', 'A | {', 'x', 'y', '}', 'B | "a|b"', '}');
    expect(g.frame).toBe('box');
    expect(g.rows).toHaveLength(2);
    expect(g.rows[0]![1]).toMatchObject({ kind: 'grid', rows: [[{ text: 'x' }], [{ text: 'y' }]] });
    expect(g.rows[1]).toEqual([{ kind: 'text', text: 'B' }, { kind: 'textfield', text: 'a|b' }]);
  });

  it('goes on with a row after a trailing `|`', () => {
    expect(grid('{', '{', 'a', '} |', '{', 'b', '}', '}').rows.map((r) => r.length)).toEqual([2]);
    expect(grid('{', '{', 'a', '}', '|', '{', 'b', '}', '}').rows.map((r) => r.length)).toEqual([1, 1]);
  });

  it('knows the frames, also on one line', () => {
    const g = grid('{', '{* File | Edit }', '{/ One | Two }', '{/', 'One', 'Two', '}', '{T!', '+ a', '}', '{SI', 'a', '}', '{^"My box"', 'a', '}', '}');
    expect(g.rows.flat().map((w) => (w as SaltGrid).frame)).toEqual(['menu', 'tabs', 'tabs-vertical', 'tree-columns', 'scroll-vertical', 'group']);
    expect((g.rows[5]![0] as SaltGrid).title).toBe('My box');
  });

  it('closes several grids at once and survives missing braces', () => {
    expect(grid('{+', 'A | {', '[OK]}}', 'ignored').rows).toHaveLength(1);
    expect(grid('{+', 'A', '{', 'B').rows).toHaveLength(2);
    expect(grid('}', '').rows).toEqual([]);
    expect(grid('{', '}').rows).toEqual([]);
  });

  it('takes the title from outside the braces only', () => {
    const ast = parseSalt('@startsalt\ntitle Page\n{\ntitle inside\n}\n@endsalt');
    expect(ast.page.title?.text).toBe('Page');
    expect(ast.grid.rows).toEqual([[{ kind: 'text', text: 'title inside' }]]);
  });

  it('reads pictures and goes on behind them', () => {
    const ast = parseSalt('@startsalt\n{\n<<f\n.X\nX.\n>>|other|<<f>>\n}\n@endsalt');
    expect(ast.pictures).toEqual({ f: ['.X', 'X.'] });
    expect(ast.grid.rows[0]!.map((w) => w.kind)).toEqual(['picture', 'text', 'picture']);
  });
});
