import { describe, it, expect } from 'vitest';
import { buildLayoutEdges } from '../../src/layout/class/sugiyama.js';
import { parseClass } from '../../src/parser/class/index.js';

describe('buildLayoutEdges', () => {
  it('orients inheritance with parent on the "above" side', () => {
    const ast = parseClass('@startuml\nParent <|-- Child\n@enduml');
    const edges = buildLayoutEdges(ast.relationships);
    expect(edges[0]).toMatchObject({ from: 'Parent', to: 'Child', reversed: false });
  });

  it('keeps the first written class above, also for --|>', () => {
    const ast = parseClass('@startuml\nChild --|> Parent\n@enduml');
    const edges = buildLayoutEdges(ast.relationships);
    expect(edges[0]).toMatchObject({ from: 'Child', to: 'Parent' });
  });

  it('puts source above for `A --> B`', () => {
    const ast = parseClass('@startuml\nA --> B\n@enduml');
    const edges = buildLayoutEdges(ast.relationships);
    expect(edges[0]).toMatchObject({ from: 'A', to: 'B' });
  });

  it('puts composer/aggregator above', () => {
    const c = parseClass('@startuml\nWhole *-- Part\n@enduml');
    const a = parseClass('@startuml\nGroup o-- Member\n@enduml');
    expect(buildLayoutEdges(c.relationships)[0]).toMatchObject({ from: 'Whole', to: 'Part' });
    expect(buildLayoutEdges(a.relationships)[0]).toMatchObject({ from: 'Group', to: 'Member' });
  });
});
