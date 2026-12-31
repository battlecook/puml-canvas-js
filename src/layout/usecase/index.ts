import type { ContainerAst, ContainerNode, ContainerNodeKind, ContainerRelationship } from '../../ast/container.js';
import type { UCNode, UCRelationship, UseCaseAst } from '../../ast/usecase.js';
import type { Scene } from '../../scene/types.js';
import { jsonRows } from '../../parser/common/json-rows.js';
import {
  buildHandwrittenNoticeShapes, handwrittenNoticeHeight, handwrittenNoticeWidth,
} from '../common/handwritten.js';
import { translateShapes } from '../common/shapes.js';
import { layoutContainer } from '../container/index.js';
import { buildUCSkin, lookupStereotypeColor } from './skin.js';

/** Use case diagrams share the element shapes and engine of deployment diagrams. */
export function layoutUseCase(ast: UseCaseAst): Scene {
  if (ast.nodes.length === 0 && ast.containers.length === 0 && !ast.jsonNodes?.length) return emptyScene();
  const scene = layoutContainer(toContainerAst(ast));
  if (ast.skin?.['handwritten']?.toLowerCase() !== 'true') return scene;
  const top = handwrittenNoticeHeight();
  translateShapes(scene.children, 0, top);
  return {
    ...scene,
    width: Math.max(scene.width, handwrittenNoticeWidth()),
    height: scene.height + top,
    children: [...buildHandwrittenNoticeShapes(0, 0), ...scene.children],
  };
}

function toContainerAst(ast: UseCaseAst): ContainerAst {
  const skin = buildUCSkin(ast);
  const actorStyle = (ast.skin?.['usecase.actorstyle'] ?? ast.skin?.['actorstyle'])?.toLowerCase();

  const convert = (n: UCNode): ContainerNode => {
    const isActor = n.kind === 'actor';
    const scoped = (property: string): string | undefined => lookupStereotypeColor(ast, property, n.stereotype);
    const fill = n.fill ?? (isActor
      ? scoped('actorbackgroundcolor') ?? skin.actorBackgroundColor
      : n.kind === 'usecase' ? scoped('backgroundcolor') ?? skin.usecaseBackgroundColor : undefined);
    const line = n.lineColor ?? (isActor
      ? scoped('actorbordercolor') ?? skin.actorBorderColor
      : n.kind === 'usecase' ? scoped('bordercolor') ?? skin.borderColor : undefined);
    return {
      ...n, name: n.name.replace(/\\n/g, '\n'), nodeKind: n.kind, attributes: [], children: [],
      ...(fill ? { fill } : {}),
      ...(line ? { lineColor: line } : {}),
      ...(isActor && (actorStyle === 'awesome' || actorStyle === 'hollow') ? { actorStyle } : {}),
      ...(isActor && skin.actorFontName ? { fontFamily: skin.actorFontName } : {}),
    };
  };

  // An endpoint named like a container means the container itself.
  const containerIds = new Set(ast.containers.map((c) => c.id));
  const nodes = new Map(ast.nodes.filter((n) => !containerIds.has(n.id)).map((n) => [n.id, convert(n)]));
  const boxes = new Map(ast.containers.map((c): [string, ContainerNode] => [c.id, {
    id: c.id, name: c.label, nodeKind: containerKind(c.shape, ast.skin?.['packagestyle']), attributes: [],
    children: c.childIds.flatMap((id) => nodes.get(id) ?? []),
    ...(c.link ? { link: c.link } : {}),
  }]));
  const inside = new Set(ast.containers.flatMap((c) => c.childIds));
  const roots = [...nodes.values()].filter((n) => !inside.has(n.id));
  for (const c of ast.containers) {
    (c.parentId !== undefined ? boxes.get(c.parentId)!.children : roots).push(boxes.get(c.id)!);
  }
  for (const j of ast.jsonNodes ?? []) {
    roots.push({
      id: j.id, name: j.id, nodeKind: 'json', attributes: [], children: [],
      mapEntries: j.root ? jsonRows(j.root) : [{ key: 'error', value: j.parseError ?? '' }],
    });
  }

  return {
    kind: 'deployment', title: ast.title, nodes: roots, relationships: ast.relationships.map(inWrittenOrder),
    ...(ast.page ? { page: ast.page } : {}),
    ...(ast.direction === 'LR' ? { direction: 'LR' as const } : {}),
    ...(skin.backgroundColor ? { background: skin.backgroundColor } : {}),
    ...(skin.arrowColor ? { arrowColor: skin.arrowColor } : {}),
  };
}

function containerKind(shape: string | undefined, packageStyle: string | undefined): ContainerNodeKind {
  const kind = shape === 'package' && packageStyle ? packageStyle.toLowerCase() : shape;
  return /^(?:rectangle|package|node|frame|cloud|folder|database)$/.test(kind ?? '') ? kind as ContainerNodeKind : 'rectangle';
}

/** `(B) <-- A` puts B above A, although the arrow runs from A to B. */
function inWrittenOrder(r: UCRelationship): ContainerRelationship {
  const { headFirst, ...rel } = r;
  return headFirst
    ? { ...rel, source: r.target, target: r.source, sourceMarker: r.targetMarker, targetMarker: r.sourceMarker }
    : rel;
}

function emptyScene(): Scene {
  return {
    width: 220, height: 60, background: '#fff',
    children: [{
      type: 'text', x: 110, y: 30, text: '(empty use case diagram)', anchor: 'middle', baseline: 'middle',
      font: { family: 'sans-serif', size: 12, color: '#999' },
    }],
  };
}
