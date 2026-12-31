/** Affine transform `[a b c d e f]`, as in SVG's `matrix()`. */
export type Matrix = readonly [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m` applied after `n`. */
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

export const apply = (m: Matrix, x: number, y: number): [number, number] =>
  [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Commands with their numbers. Arc flags may be written without separators. */
function* commands(d: string): Generator<[string, number[]]> {
  const number = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/iy;
  const flag = /[\s,]*([01])/y;
  const letter = /[\s,]*([a-z])/iy;
  let pos = 0;
  const next = (re: RegExp): string | undefined => {
    re.lastIndex = pos;
    const m = re.exec(d);
    if (m) pos = re.lastIndex;
    return m?.[1];
  };
  for (let cmd = next(letter); cmd; cmd = next(letter)) {
    const count = ARGS[cmd.toUpperCase()];
    if (count === undefined) return;
    if (count === 0) yield [cmd, []];
    for (let first = true; count > 0; first = false) {
      const args: number[] = [];
      while (args.length < count) {
        const isFlag = count === 7 && (args.length === 3 || args.length === 4);
        const token = next(isFlag ? flag : number);
        if (token === undefined) break;
        args.push(Number(token));
      }
      if (args.length < count) break;
      // Further pairs after a move are lines.
      yield [first || !/m/i.test(cmd) ? cmd : cmd === 'm' ? 'l' : 'L', args];
    }
  }
}

/** An elliptical arc as cubic curves (SVG 1.1, appendix F.6). */
function arc(x1: number, y1: number, [rx0, ry0, turn, large, sweep, x2, y2]: number[]): number[][] {
  let rx = Math.abs(rx0!);
  let ry = Math.abs(ry0!);
  if (!rx || !ry) return [[x1, y1, x2!, y2!, x2!, y2!]];
  const phi = (turn! * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [hx, hy] = [(x1 - x2!) / 2, (y1 - y2!) / 2];
  const [px, py] = [cos * hx + sin * hy, cos * hy - sin * hx];
  const over = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2);
  if (over > 1) { rx *= over; ry *= over; }
  const den = (rx * py) ** 2 + (ry * px) ** 2;
  const k = den === 0 ? 0 : Math.sqrt(Math.max(0, ((rx * ry) ** 2 - den) / den)) * (large === sweep ? -1 : 1);
  const [qx, qy] = [(k * rx * py) / ry, (-k * ry * px) / rx];
  const from = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let by = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const center = multiply([cos, sin, -sin, cos, (x1 + x2!) / 2, (y1 + y2!) / 2], [rx, 0, 0, ry, qx, qy]);
  const n = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6));
  const step = by / n;
  const h = (4 / 3) * Math.tan(step / 4);
  return Array.from({ length: n }, (_, i) => {
    const [a, b] = [from + i * step, from + (i + 1) * step];
    return [
      ...apply(center, Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a)),
      ...apply(center, Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b)),
      ...apply(center, Math.cos(b), Math.sin(b)),
    ];
  });
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

/** Rewrite path data with absolute `M`, `L`, `C` and `Z` only, transformed by `m`. */
export function transformPath(d: string, m: Matrix): string {
  const out: string[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  /** Control point a following `S` or `T` mirrors. */
  let mirror: [number, number] | null = null;
  let previous = '';
  const put = (op: string, ...pts: number[]): void => {
    const coords: number[] = [];
    for (let i = 0; i < pts.length; i += 2) coords.push(...apply(m, pts[i]!, pts[i + 1]!).map(round));
    out.push(`${op}${coords.join(' ')}`);
  };
  const cubic = (c: number[]): void => { put('C', ...c); mirror = [c[2]!, c[3]!]; [x, y] = [c[4]!, c[5]!]; };
  const quadratic = (cx: number, cy: number, ex: number, ey: number): void => {
    cubic([x + (cx - x) * 2 / 3, y + (cy - y) * 2 / 3, ex + (cx - ex) * 2 / 3, ey + (cy - ey) * 2 / 3, ex, ey]);
    mirror = [cx, cy];
  };
  for (const [cmd, raw] of commands(d)) {
    const op = cmd.toUpperCase();
    let a = raw;
    if (cmd !== op) {
      if (op === 'H') a = [raw[0]! + x];
      else if (op === 'V') a = [raw[0]! + y];
      else if (op === 'A') a = [...raw.slice(0, 5), raw[5]! + x, raw[6]! + y];
      else a = raw.map((v, i) => v + (i % 2 ? y : x));
    }
    const reflected = (after: string): [number, number] =>
      (mirror && after.includes(previous) ? [2 * x - mirror[0], 2 * y - mirror[1]] : [x, y]);
    switch (op) {
      case 'M': [x, y] = [startX, startY] = [a[0]!, a[1]!]; put('M', x, y); break;
      case 'L': [x, y] = [a[0]!, a[1]!]; put('L', x, y); break;
      case 'H': x = a[0]!; put('L', x, y); break;
      case 'V': y = a[0]!; put('L', x, y); break;
      case 'C': cubic(a); break;
      case 'S': cubic([...reflected('CS'), ...a]); break;
      case 'Q': quadratic(a[0]!, a[1]!, a[2]!, a[3]!); break;
      case 'T': quadratic(...reflected('QT'), a[0]!, a[1]!); break;
      case 'A': for (const c of arc(x, y, a)) cubic(c); break;
      case 'Z': [x, y] = [startX, startY]; out.push('Z'); break;
    }
    previous = op;
  }
  return out.join('');
}
