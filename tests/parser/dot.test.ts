import { describe, it, expect } from 'vitest';
import { parse } from '../../src/index.js';
import type { DotAst } from '../../src/ast/dot.js';

const dot = (source: string): DotAst => parse(`@startdot\n${source}\n@enddot`) as DotAst;
const pairs = (ast: DotAst): string[] => ast.edges.map((e) => `${e.source}>${e.target}`);

describe('DOT parser', () => {
  it('reads chains and groups', () => {
    expect(pairs(dot('digraph { a -> b -> {c d}; {e f} -> g }'))).toEqual(['a>b', 'b>c', 'b>d', 'e>g', 'f>g']);
  });

  it('applies defaults to what follows, inside of its braces', () => {
    const ast = dot('digraph { a; node [shape=box]; b; { node [color=red]; c } d; a [label=A] }');
    expect(Object.fromEntries(ast.nodes.map((n) => [n.id, n.attrs]))).toEqual({
      a: { label: 'A' }, b: { shape: 'box' }, c: { shape: 'box', color: 'red' }, d: { shape: 'box' },
    });
  });

  it('reads quoted, joined, numeric and HTML ids, and comments', () => {
    const ast = dot('graph "my graph" { // one\n # not at the start\n/* two\n */ "a \\"b\\"" -- -1.5; x [label="a" + "b", tooltip=<<b>c</b>>] }'.replace(' # not at the start\n', ''));
    expect(ast.name).toBe('my graph');
    expect(ast.nodes.map((n) => n.id)).toEqual(['a "b"', '-1.5', 'x']);
    expect(ast.nodes[2]!.attrs).toEqual({ label: 'ab', tooltip: { html: '<b>c</b>' } });
  });

  it('nests clusters and drops empty ones', () => {
    const ast = dot('digraph { subgraph cluster_a { a; subgraph cluster_b { b } } subgraph cluster_c { } subgraph other { c } }');
    expect(ast.clusters.map((c) => [c.id, c.parent])).toEqual([['cluster_a', undefined], ['cluster_b', 'cluster_a']]);
    expect(ast.nodes.map((n) => n.cluster)).toEqual(['cluster_a', 'cluster_b', undefined]);
  });

  it('reads ports, ranks and strict graphs', () => {
    expect(dot('digraph { a:f0:n -> b:s }').edges[0]).toMatchObject({ sourcePort: 'f0:n', targetPort: 's' });
    expect(dot('digraph { {rank=same; a; b} }').ranks).toEqual([['a', 'b']]);
    expect(pairs(dot('strict graph { a -- b; b -- a; a -- c }'))).toEqual(['a>b', 'a>c']);
  });

  it.each(['digraph { a -> ', 'a -> b', 'digraph { "a }', 'digraph { a [b }'])('reports %s', (source) => {
    expect(dot(source).parseError).toMatch(/^Line \d+: /);
  });

  it('is found inside @startuml', () => {
    expect(parse('@startuml\ndigraph G {\n a -> b\n}\n@enduml').kind).toBe('dot');
    expect(parse('@startuml\ngraph -> b : {x}\n@enduml').kind).not.toBe('dot');
  });
});
