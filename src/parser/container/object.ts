import type { ContainerAst } from '../../ast/container.js';
import { parseElement, parseEndpoint } from './element.js';
import { runContainerParser } from './shared.js';

export function parseObject(source: string, styling?: string): ContainerAst {
  return runContainerParser(source, {
    diagramKind: 'object',
    defaultNodeKind: 'object',
    tryDecl: parseElement,
    normalizeEndpoint: parseEndpoint,
  }, styling);
}
