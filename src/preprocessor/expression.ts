/**
 * Expression language of the PlantUML preprocessor (`!$x = 1 + 2`,
 * `!if ($a == "b" && $n > 3)`), evaluated directly while parsing.
 */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type Value = Json;

export interface Env {
  variable(name: string): Value | undefined;
  isCallable(name: string): boolean;
  /** `args` are source texts; the callee decides how to evaluate them. */
  call(name: string, args: string[]): Value;
}

export class ExpressionError extends Error {}

export const NAME = /[$%]?[\p{L}_][\p{L}\p{N}_]*/uy;

export function toText(v: Value): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (v === null) return '';
  return typeof v === 'number' ? String(v) : JSON.stringify(v);
}

export function toBool(v: Value): boolean {
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v !== '';
  return Boolean(v);
}

export function toNumber(v: Value): number {
  const n = typeof v === 'number' ? v : parseInt(toText(v), 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Find the `)` matching the `(` at `open`, ignoring brackets in quotes.
 * Returns the comma-separated argument texts and the index after `)`.
 */
export function readArguments(s: string, open: number): { args: string[]; end: number } | null {
  const args: string[] = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < s.length; i++) {
    const c = s[i]!;
    if (c === '"' || c === "'") {
      const close = s.indexOf(c, i + 1);
      // An apostrophe inside plain words (`don't`) does not open a string.
      if (close === -1 || (c === "'" && /\w/.test(s[i - 1] ?? ''))) continue;
      i = close;
    } else if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) {
        const last = s.slice(start, i).trim();
        if (last || args.length > 0) args.push(last);
        return { args, end: i + 1 };
      }
    } else if (c === ',' && depth === 1) {
      args.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  return null;
}

const LEVELS: string[][] = [
  ['||'], ['&&'], ['==', '!='], ['<=', '>=', '<', '>'], ['+', '-'], ['*', '/'],
];

export function evaluate(source: string, env: Env): Value {
  let pos = 0;

  const skip = (): void => {
    while (/\s/.test(source[pos] ?? '')) pos++;
  };
  const eat = (token: string): boolean => {
    skip();
    if (!source.startsWith(token, pos)) return false;
    pos += token.length;
    return true;
  };
  const expect = (token: string): void => {
    if (!eat(token)) throw new ExpressionError(`expected ${token} in: ${source}`);
  };

  const binary = (level: number): Value => {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    for (;;) {
      const op = LEVELS[level]!.find((o) => eat(o));
      if (!op) return left;
      left = apply(op, left, binary(level + 1));
    }
  };

  const unary = (): Value => {
    if (eat('!')) return toBool(unary()) ? 0 : 1;
    if (eat('-')) return -toNumber(unary());
    return postfix(primary());
  };

  const postfix = (base: Value): Value => {
    let v = base;
    while (v !== null && typeof v === 'object') {
      if (source[pos] === '[') {
        pos++;
        const key = binary(0);
        expect(']');
        v = access(v, key);
      } else if (source[pos] === '.' && /[\p{L}_]/u.test(source[pos + 1] ?? '')) {
        const m = /^\.([\p{L}\p{N}_]+)/u.exec(source.slice(pos))!;
        pos += m[0].length;
        v = access(v, m[1]!);
      } else break;
    }
    return v;
  };

  const primary = (): Value => {
    skip();
    const c = source[pos];
    if (c === undefined) throw new ExpressionError(`unexpected end of: ${source}`);
    if (c === '(') {
      pos++;
      const v = binary(0);
      expect(')');
      return v;
    }
    if (c === '"' || c === "'") {
      const close = source.indexOf(c, pos + 1);
      if (close === -1) throw new ExpressionError(`unterminated string: ${source}`);
      const text = source.slice(pos + 1, close);
      pos = close + 1;
      return text;
    }
    const num = /^\d+(?:\.\d+)?/.exec(source.slice(pos));
    if (num) {
      pos += num[0].length;
      return Number(num[0]);
    }
    if (c === '[') {
      pos++;
      const list: Json[] = [];
      if (eat(']')) return list;
      do list.push(binary(0)); while (eat(','));
      expect(']');
      return list;
    }
    if (c === '{') {
      pos++;
      const obj: { [key: string]: Json } = {};
      if (eat('}')) return obj;
      do {
        const key = toText(primary());
        expect(':');
        setKey(obj, key, binary(0));
      } while (eat(','));
      expect('}');
      return obj;
    }
    NAME.lastIndex = pos;
    const m = NAME.exec(source);
    if (!m) throw new ExpressionError(`unexpected "${c}" in: ${source}`);
    const name = m[0];
    pos += name.length;
    if (env.isCallable(name)) {
      skip();
      const call = source[pos] === '(' ? readArguments(source, pos) : null;
      if (call) {
        pos = call.end;
        return env.call(name, call.args);
      }
    }
    const v = env.variable(name);
    if (v !== undefined) return v;
    if (name === 'true') return true;
    if (name === 'false') return false;
    if (name === 'null') return null;
    // A bare word stands for itself in a comparison: `!if (type != "")`.
    if (/^\s*[!=]=/.test(source.slice(pos)) || /[!=]=\s*$/.test(source.slice(0, pos - name.length))) return name;
    throw new ExpressionError(`unknown name ${name}`);
  };

  const result = binary(0);
  skip();
  if (pos < source.length) throw new ExpressionError(`unexpected "${source.slice(pos)}"`);
  return result;
}

/** Define an own property even for names such as `__proto__`. */
export function setKey(obj: { [key: string]: Json }, key: string, value: Json): void {
  Object.defineProperty(obj, key, { value, enumerable: true, configurable: true, writable: true });
}

export function access(v: Value, key: Value): Value {
  if (Array.isArray(v)) return v[toNumber(key)] ?? '';
  const k = toText(key);
  if (v !== null && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, k)) return v[k]!;
  return '';
}

function apply(op: string, a: Value, b: Value): Value {
  const numeric = typeof a === 'number' && typeof b === 'number';
  const bit = (x: boolean): number => (x ? 1 : 0);
  const order = numeric ? a - b : toText(a) < toText(b) ? -1 : toText(a) > toText(b) ? 1 : 0;
  switch (op) {
    case '||': return bit(toBool(a) || toBool(b));
    case '&&': return bit(toBool(a) && toBool(b));
    case '==': return bit(order === 0);
    case '!=': return bit(order !== 0);
    case '<': return bit(order < 0);
    case '>': return bit(order > 0);
    case '<=': return bit(order <= 0);
    case '>=': return bit(order >= 0);
    case '+':
      if (numeric) return a + b;
      if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
      return toText(a) + toText(b);
    case '-': return toNumber(a) - toNumber(b);
    case '*': return toNumber(a) * toNumber(b);
    default: return toNumber(b) === 0 ? 0 : Math.trunc(toNumber(a) / toNumber(b));
  }
}
