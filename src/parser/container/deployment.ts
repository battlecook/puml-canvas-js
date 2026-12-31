import type { ContainerAst } from '../../ast/container.js';
import { parseElement, parseEndpoint } from './element.js';
import { runContainerParser } from './shared.js';

export function parseDeployment(source: string, styling?: string): ContainerAst {
  return runContainerParser(source, {
    diagramKind: 'deployment',
    defaultNodeKind: 'node',
    autoInterfaceFromBare: true,
    tryDecl: parseElement,
    normalizeEndpoint: parseEndpoint,
  }, styling);
}
