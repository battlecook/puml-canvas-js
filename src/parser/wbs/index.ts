import type { WbsAst } from '../../ast/tree.js';
import { parseTree } from '../tree/index.js';

export function parseWbs(source: string): WbsAst {
  const { roots: _, vertical: __, ...tree } = parseTree(source);
  return { kind: 'wbs', ...tree };
}
