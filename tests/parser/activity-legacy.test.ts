import { describe, it, expect } from 'vitest';
import { compile, parse } from '../../src/index.js';

const uml = (...lines: string[]) => ['@startuml', ...lines, '@enduml'].join('\n');
const texts = (source: string) => compile(source).children.flatMap((s) => (s.type === 'text' ? [s.text] : []));

describe('first activity syntax', () => {
  it('draws start, end, activities and labels', () => {
    const source = uml('(*) --> "First step" as a', 'a -->[go] "Second"', '--> (*)');
    expect(parse(source).kind).toBe('state');
    expect(texts(source)).toEqual(expect.arrayContaining(['First step', 'go', 'Second']));
  });

  it('branches with if, else and endif', () => {
    const ast = parse(uml('(*) --> A', 'if "Test" then', '-->[yes] B', 'else', '-->[no] C', 'endif', 'C --> (*)'));
    expect(ast).toMatchObject({ kind: 'state' });
    expect((ast as { transitions: Array<{ label?: string }> }).transitions.map((t) => t.label ?? '')).toEqual(['', 'Test', 'yes', 'no', '']);
  });

  it('refers to bars by name', () => {
    expect(texts(uml('(*) --> ===B1===', '--> X', '===B1=== --> Y')).sort()).toEqual(['X', 'Y']);
  });

  it('leaves use cases alone', () => {
    expect(parse(uml(':User: --> (Use)', '(Use) --> (Other)')).kind).toBe('usecase');
  });
});
