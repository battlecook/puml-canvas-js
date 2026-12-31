/** Tells the lines of a character drawing from its text. */

export type Dir = 0 | 1 | 2 | 3;
/** Up, right, down, left. */
export const STEP: ReadonlyArray<readonly [number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const back = (d: Dir): Dir => ((d + 2) % 4) as Dir;
const [UP, RIGHT, DOWN, LEFT] = [0, 1, 2, 3] as const;

export interface Mark { x: number; y: number; value: string }

export interface Grid {
  w: number;
  h: number;
  /** Character of a line at a place, or a blank. */
  line(x: number, y: number): string;
  /** Text at a place, or a blank; the second cell of a wide character is empty. */
  text(x: number, y: number): string;
  /** Directions in which the line at a place goes on. */
  exits(x: number, y: number): Dir[];
  /** `{d}`, `{s}` … */
  tags: Mark[];
  /** `cRED`, `c0F8` … as CSS colours. */
  colors: Mark[];
}

const NAMES: Record<string, string> = { RED: '#EE3322', BLU: '#5555BB', GRE: '#99DD99', PNK: '#FFAAAA', BLK: '#000000', YEL: '#FFFF33' };
/** Where a character may lead to. */
const LEADS: Record<string, Dir[]> = {
  '-': [LEFT, RIGHT], '=': [LEFT, RIGHT], '|': [UP, DOWN], ':': [UP, DOWN], '+': [UP, RIGHT, DOWN, LEFT], '*': [UP, RIGHT, DOWN, LEFT],
  '/': [UP, RIGHT, DOWN, LEFT], '\\': [UP, RIGHT, DOWN, LEFT], '>': [LEFT], '<': [RIGHT], '^': [DOWN], v: [UP], V: [UP],
};
/** A corner joins one of two pairs of sides, or both. */
const CORNERS: Record<string, Array<[Dir, Dir]>> = { '/': [[RIGHT, DOWN], [LEFT, UP]], '\\': [[LEFT, DOWN], [RIGHT, UP]] };
const WIDE = /[\u1100-\u115F\u2E80-\u303E\u3041-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|\p{Extended_Pictographic}/u;
const LETTER = /[\p{L}\p{N}]/u;

/** One cell for every character, or two for the wide ones as in an editor. */
const cellsOf = (line: string, wide: boolean): string[] =>
  [...line.normalize('NFC')].flatMap((c) => (wide && WIDE.test(c) ? [c, ''] : [c]));

/** How many upright lines go on in the next row. */
function matches(rows: string[][]): number {
  let n = 0;
  rows.forEach((row, y) => row.forEach((c, x) => {
    if (/[|:+/\\]/.test(c) && /[|:+/\\]/.test(rows[y + 1]?.[x] ?? ' ')) n++;
  }));
  return n;
}

export function readGrid(lines: string[]): Grid {
  const tags: Mark[] = [];
  const colors: Mark[] = [];
  let rows = lines.map((l) => cellsOf(l, false));
  if (lines.some((l) => WIDE.test(l))) {
    const spread = lines.map((l) => cellsOf(l, true));
    if (matches(spread) > matches(rows)) rows = spread;
  }
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const rest = row.slice(x, x + 4).join('');
      const tag = /^\{(c|d|io|mo|o|s|tr)\}/.exec(rest);
      const color = LETTER.test(row[x - 1] ?? ' ') ? null : /^c([\dA-F]{3}|RED|BLU|GRE|PNK|BLK|YEL)/.exec(rest);
      if (tag) tags.push({ x, y, value: tag[1]! });
      else if (color) colors.push({ x, y, value: NAMES[color[1]!] ?? `#${color[1]}` });
      if (tag || color) row.fill(' ', x, x + (tag ? tag[0].length : 4));
    }
  });
  const w = Math.max(0, ...rows.map((r) => r.length));
  const at = (x: number, y: number): string => rows[y]?.[x] ?? ' ';

  const lined = rows.map((row) => row.map((c) => LEADS[c] !== undefined));
  const leads = (x: number, y: number): Dir[] => (lined[y]?.[x] ? LEADS[at(x, y)]! : []);
  const joined = (x: number, y: number, d: Dir): boolean => {
    const [dx, dy] = STEP[d]!;
    return leads(x, y).includes(d) && leads(x + dx, y + dy).includes(back(d));
  };
  const joints = (x: number, y: number): Dir[] => {
    const all = LEADS[at(x, y)]!.filter((d) => joined(x, y, d));
    const pairs = CORNERS[at(x, y)];
    return pairs ? pairs.filter((p) => p.every((d) => all.includes(d))).flat() : all;
  };
  /** Dashes belong to a line if it is long enough or ends on something. */
  const isRun = (x: number, y: number): boolean => {
    let [a, b] = [x, x];
    while (/[-=]/.test(at(a - 1, y))) a--;
    while (/[-=]/.test(at(b + 1, y))) b++;
    const [before, after] = [at(a - 1, y), at(b + 1, y)];
    if (joined(a, y, LEFT) || joined(b, y, RIGHT)) return true;
    const run = rows[y]!.slice(a, b + 1).join('');
    if (LETTER.test(before) || LETTER.test(after)) return run.length > 2;
    return run.length > (run.includes('-') ? 1 : 2);
  };
  const isLine = (x: number, y: number): boolean => {
    const c = at(x, y);
    const [before, after] = [at(x - 1, y), at(x + 1, y)];
    if (c === '-' || c === '=') return isRun(x, y);
    const d = joints(x, y);
    if (d.length === 0) return false;
    if (c === ':') return !LETTER.test(before) || d.length === 2;
    if (c === 'v' || c === 'V') return !LETTER.test(before) && !LETTER.test(after);
    // `C++` and `1 + +1` are no crossings.
    if (c === '+') return d.some((s) => at(x + STEP[s]![0], y + STEP[s]![1]) !== '+');
    return true;
  };
  // What turns out to be text may leave its neighbours without a line.
  for (let changed = true; changed;) {
    const drop: Array<[number, number]> = [];
    rows.forEach((row, y) => row.forEach((_, x) => { if (lined[y]![x] && !isLine(x, y)) drop.push([x, y]); }));
    for (const [x, y] of drop) lined[y]![x] = false;
    changed = drop.length > 0;
  }
  return {
    w, h: rows.length, tags, colors,
    line: (x, y) => (lined[y]?.[x] ? at(x, y) : ' '),
    text: (x, y) => (lined[y]?.[x] ? ' ' : at(x, y)),
    exits: (x, y) => (lined[y]?.[x] ? joints(x, y).filter((d) => {
      const [dx, dy] = STEP[d]!;
      return lined[y + dy]?.[x + dx] && joints(x + dx, y + dy).includes(back(d));
    }) : []),
  };
}
