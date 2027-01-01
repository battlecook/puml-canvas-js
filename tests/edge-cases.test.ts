import { describe, it, expect } from 'vitest';
import { compile, parse } from '../src/index.js';
import type { ClassAst } from '../src/ast/class.js';

const uml = (...lines: string[]): string => ['@startuml', ...lines, '@enduml'].join('\n');

describe('lines with rings and sockets', () => {
  it('join classes, or elements next to a label', () => {
    expect(parse(uml('a 0-- b', 'c -(0- d : x')).kind).toBe('class');
    expect(parse(uml('label " "', 'f1 0)--(0 b1 : ""0--0""'))).toMatchObject({ kind: 'deployment', relationships: [{ sourceMarker: 'ring-socket' }] });
  });
});

describe('!pragma useIntermediatePackages false', () => {
  const names = (...lines: string[]): string[] => (parse(uml('!pragma useIntermediatePackages false', ...lines)) as ClassAst).packages.map((p) => p.name);
  it('joins packages that only hold another one', () => {
    expect(names('class A.B.C.Z')).toEqual(['A.B.C']);
    expect(names('class A.B.C', 'class A.D.E')).toEqual(['A', 'B', 'D']);
    expect(names('class A.B.C', 'class A.X')).toEqual(['A', 'B']);
  });
  it('leaves them apart without it', () => {
    expect((parse(uml('class A.B.Z')) as ClassAst).packages.map((p) => p.name)).toEqual(['A', 'B']);
  });
});

describe('skinparam stateDiagramEdgeLabelStyle node', () => {
  it('breaks the line at its label', () => {
    const lines = (...more: string[]): number => compile(uml(...more, 'state A', 'state B', 'A --> B : go')).children
      .filter((s) => s.type === 'line' || s.type === 'path').length;
    expect(lines('skinparam stateDiagramEdgeLabelStyle node')).toBe(lines() + 1);
  });
});
