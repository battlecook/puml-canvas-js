import type { MapEntry } from '../../ast/container.js';

const isBranch = (v: unknown): v is object => v !== null && typeof v === 'object';

/** Key/value rows of a `json` element: nested keys are indented, plain lists take one row. */
export function jsonRows(data: unknown): MapEntry[] {
  const rows: MapEntry[] = [];
  const walk = (v: object, depth: number): void => {
    const pad = '\u00a0\u00a0'.repeat(depth);
    for (const [k, val] of Object.entries(v)) {
      const key = pad + (Array.isArray(v) ? '' : k);
      if (Array.isArray(val) && !val.some(isBranch)) rows.push({ key, value: val.map(String).join('\n') });
      else if (isBranch(val)) {
        rows.push({ key, value: '' });
        walk(val, depth + 1);
      } else rows.push({ key, value: String(val) });
    }
  };
  if (isBranch(data)) walk(data, 0);
  return rows;
}

/** Rows of a JSON body; falls back to its raw lines when it does not parse. */
export function jsonTextRows(source: string): MapEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch {
    return source.split('\n').slice(1, -1).map((l) => l.trim()).filter(Boolean).map((l) => ({ key: l, value: '' }));
  }
  return jsonRows(data);
}
