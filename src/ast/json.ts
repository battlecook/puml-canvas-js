import type { DataAst } from './data.js';

export interface JsonAst extends DataAst {
  kind: 'json';
}
