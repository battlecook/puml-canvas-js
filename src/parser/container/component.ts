import type { ContainerAst } from '../../ast/container.js';
import { parseElement, parseEndpoint } from './element.js';
import { runContainerParser } from './shared.js';

export function parseComponent(source: string, styling?: string): ContainerAst {
  return runContainerParser(source, {
    diagramKind: 'component',
    defaultNodeKind: 'component',
    autoInterfaceFromBare: true,
    tryDecl: parseElement,
    normalizeEndpoint: parseEndpoint,
  }, styling);
}
