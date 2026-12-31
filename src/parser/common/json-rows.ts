import type { MapEntry } from '../../ast/container.js';
import type { DataNode } from '../../ast/data.js';
import { readJson } from './data.js';

/** Key/value rows of a `json` element; what is nested goes with its row. */
export function jsonRows(root: DataNode): MapEntry[] {
  if (root.kind === 'scalar') return [{ key: root.text, value: '' }];
  const rows = root.kind === 'object' ? root.entries : root.items.map((value) => ({ key: '', value }));
  return rows.map(({ key, value }) =>
    (value.kind === 'scalar' ? { key, value: value.text } : { key, value: '', nested: value }));
}

/** Rows of a JSON body; falls back to its raw lines when it does not parse. */
export function jsonTextRows(source: string): MapEntry[] {
  try {
    return jsonRows(readJson(source));
  } catch {
    return source.split('\n').slice(1, -1).map((l) => l.trim()).filter(Boolean).map((l) => ({ key: l, value: '' }));
  }
}
