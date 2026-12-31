import type { JsonAst } from '../../ast/json.js';
import { parseData, readJson } from '../common/data.js';

/** `styling` is where styles are read from, when `source` had them removed. */
export function parseJson(source: string, styling = source): JsonAst {
  return { kind: 'json', ...parseData(source, styling, readJson) };
}
