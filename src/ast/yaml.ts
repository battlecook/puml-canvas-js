import type { DataAst } from './data.js';

export interface YamlAst extends DataAst {
  kind: 'yaml';
}
