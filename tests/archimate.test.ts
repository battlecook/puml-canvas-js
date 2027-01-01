import { describe, it, expect } from 'vitest';
import { compile, parse, preprocess } from '../src/index.js';
import { ARCHIMATE_ICONS, archimateIcon } from '../src/icons/archimate.js';
import type { ContainerAst } from '../src/ast/container.js';
import type { Scene, Shape } from '../src/scene/types.js';

const uml = (...lines: string[]): string => ['@startuml', ...lines, '@enduml'].join('\n');
const lib = '!include <archimate/Archimate>';
const flat = (shapes: Shape[]): Shape[] => shapes.flatMap((s) => (s.type === 'group' ? flat(s.children) : [s]));
type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
const all = <T extends Shape['type']>(scene: Scene, type: T): Array<Of<T>> => flat(scene.children).filter((s): s is Of<T> => s.type === type);
const texts = (scene: Scene): string[] => all(scene, 'text').map((t) => t.text);

describe('ArchiMate', () => {
  it.each([
    '<archimate/Archimate>',
    'https://raw.githubusercontent.com/plantuml-stdlib/Archimate-PlantUML/master/Archimate.puml',
  ])('comes with %s', (path) => {
    const r = preprocess(uml(`!include ${path}`, 'Business_Actor(a, "Ann")', 'Rel_Serving(a, b, "helps")'));
    expect(r.warnings).toEqual([]);
    expect(r.source).toContain('archimate #BUSINESS "Ann" <<business-actor>> as a');
  });

  it('draws elements as the library styles them', () => {
    const scene = compile(uml(lib, 'Business_Actor(a, "Ann")', 'Application_Service(s, "Svc")', 'Motivation_Goal(g, "Aim")'));
    const boxes = all(scene, 'rect').filter((r) => r.style?.stroke);
    expect(boxes.map((b) => [Math.round(b.w), b.rx, b.style?.fill])).toEqual([[140, 0.5, '#FFFFCC'], [140, 12.5, '#C2F0FF']]);
    expect(texts(scene)).toEqual(['Ann', 'Svc', 'Aim']);
  });

  it('nests elements and boundaries', () => {
    const ast = parse(uml(lib, 'Boundary(b, "Bound") {', 'Business_Process(p, "P") {', 'Business_Event(e, "E")', '}', '}')) as ContainerAst;
    expect(ast.nodes).toMatchObject([{ id: 'b', children: [{ id: 'p', children: [{ id: 'e' }] }] }]);
    expect(texts(compile(uml(lib, 'Boundary(b, "Bound") {', 'Business_Event(e, "E")', '}')))).toContain('Bound');
  });

  it('draws its relations', () => {
    const ast = parse(uml(lib, 'Rel_Assignment(a, b, "x")', 'Rel_Association_dir(c, d)', 'Rel_Access_r(e, f)', 'Rel_Access_w_Down(g, h)')) as ContainerAst;
    expect(ast.relationships).toMatchObject([
      { sourceMarker: 'ball', targetMarker: 'arrow-closed', label: 'x' }, { targetMarker: 'half-left', label: '' },
      { sourceMarker: 'arrow', lineStyle: 'dotted' }, { targetMarker: 'arrow', lineStyle: 'dotted', direction: 'down' },
    ]);
  });

  it('takes the colours of its themes', () => {
    const r = preprocess(uml('!theme archimate-saturated from <archimate/themes>', lib, 'Business_Actor(a, "Ann")'));
    expect(r.warnings).toEqual([]);
    expect(r.source).not.toContain('#BUSINESS');
  });

  it('has a symbol for every element of the library', () => {
    const { source } = preprocess(uml(lib, 'Physical_Material(a, "x")', 'Technology_Path(b, "y")'));
    for (const [, name] of source.matchAll(/<<([\w-]+)>> as/g)) expect(archimateIcon(name!)).toBeDefined();
    for (const name of ['process', 'business-process', 'strategy-course-of-action', 'goal-filled', 'physical-facility']) expect(archimateIcon(name)).toBeDefined();
    for (const name of ARCHIMATE_ICONS) expect(archimateIcon(name)).toMatchObject({ w: 20, h: 20 });
    expect(archimateIcon('constructor')).toBeUndefined();
  });

  it('draws symbols by name in stereotypes and texts', () => {
    const scene = compile(uml('sprite $p jar:archimate/business-process', 'rectangle "A" <<$p>>', 'rectangle "B" <<$archimate/business-role>>', 'rectangle "C <$p>"'));
    expect(all(scene, 'path')).toHaveLength(3);
    expect(texts(scene).join()).not.toContain('«');
  });
});
