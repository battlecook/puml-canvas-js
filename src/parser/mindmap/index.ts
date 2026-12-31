import type { MindmapAst } from '../../ast/tree.js';
import { parseTree } from '../tree/index.js';

export function parseMindmap(source: string): MindmapAst {
  const { links: _, vertical, ...tree } = parseTree(source, true);
  return { kind: 'mindmap', ...tree, ...(vertical ? { vertical } : {}) };
}
