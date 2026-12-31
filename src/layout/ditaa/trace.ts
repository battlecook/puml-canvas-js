/** Finds the closed shapes and the open lines of a grid. */
import { back, STEP, type Dir, type Grid } from './grid.js';

export interface Corner { x: number; y: number; char: string }

export interface Outline {
  /** In the direction of the clock. */
  corners: Corner[];
  /** For the side after each corner: does another shape begin behind it? */
  shared: boolean[];
  dashed: boolean;
  area: number;
}

export interface Open { points: Corner[]; dashed: boolean }

const DASH = /[=:]/;

export function trace(grid: Grid): { outlines: Outline[]; lines: Open[] } {
  const { w, h } = grid;
  /** Bits of the directions that are still open. */
  const exits = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const d of grid.exits(x, y)) exits[y * w + x]! |= 1 << d;
  const move = (i: number, d: Dir): number => i + STEP[d]![0] + STEP[d]![1] * w;
  const has = (i: number, d: number): boolean => (exits[i]! & (1 << d)) !== 0;

  /** Walks round all faces, always turning right; `face` is by half of an edge. */
  const faces = (): { face: Int32Array; walks: Array<Array<{ i: number; d: Dir }>> } => {
    const face = new Int32Array(w * h * 4).fill(-1);
    const walks: Array<Array<{ i: number; d: Dir }>> = [];
    for (let start = 0; start < face.length; start++) {
      if (face[start] !== -1 || !has(start >> 2, start & 3)) continue;
      const walk: Array<{ i: number; d: Dir }> = [];
      let [i, d] = [start >> 2, (start & 3) as Dir];
      while (face[i * 4 + d] === -1) {
        face[i * 4 + d] = walks.length;
        walk.push({ i, d });
        i = move(i, d);
        d = [1, 0, 3, 2].map((turn) => ((d + turn) % 4) as Dir).find((t) => has(i, t))!;
      }
      walks.push(walk);
    }
    return { face, walks };
  };

  // An edge with the same face on both sides is no border of anything.
  const open = new Uint8Array(w * h);
  const first = faces().face;
  for (let i = 0; i < w * h; i++) {
    for (const d of [1, 2] as const) {
      if (!has(i, d) || first[i * 4 + d] !== first[move(i, d) * 4 + back(d)]) continue;
      const j = move(i, d);
      open[i]! |= 1 << d;
      open[j]! |= 1 << back(d);
    }
  }
  for (let i = 0; i < w * h; i++) exits[i]! &= ~open[i]!;

  const cell = (i: number): Corner => {
    const [x, y] = [i % w, Math.floor(i / w)];
    return { x, y, char: grid.line(x, y) };
  };
  const { face, walks } = faces();
  const areaOf = (walk: Array<{ i: number; d: Dir }>): number => walk.reduce((sum, { i, d }) => sum - Math.floor(i / w) * STEP[d]![0], 0);
  const areas = walks.map(areaOf);
  const outlines = walks.flatMap((walk, f): Outline[] => {
    // Walks round the outside run the other way.
    if (areas[f]! <= 0) return [];
    const from = walk.findIndex(({ d }, k) => walk[(k + walk.length - 1) % walk.length]!.d !== d);
    const corners: Corner[] = [];
    const shared: boolean[] = [];
    for (let k = 0; k < walk.length; k++) {
      const { i, d } = walk[(from + k) % walk.length]!;
      const before = walk[(from + k + walk.length - 1) % walk.length]!.d;
      if (d !== before) {
        corners.push(cell(i));
        shared.push(false);
      }
      if (areas[face[move(i, d) * 4 + back(d)]!]! > 0) shared[shared.length - 1] = true;
    }
    return [{ corners, shared, area: areas[f]!, dashed: walk.some(({ i }) => DASH.test(cell(i).char)) }];
  });

  // Open lines run from one end or crossing to the next.
  const lines: Open[] = [];
  const done = new Uint8Array(w * h);
  const count = (i: number): number => [0, 1, 2, 3].filter((d) => (open[i]! & (1 << d)) !== 0).length;
  const group = new Map<number, number>();
  const dashedGroups = new Set<number>();
  for (let i = 0; i < w * h; i++) {
    if (!open[i] || group.has(i)) continue;
    const queue = [i];
    group.set(i, i);
    while (queue.length > 0) {
      const at = queue.pop()!;
      if (DASH.test(cell(at).char)) dashedGroups.add(i);
      // A dashed line does not make the shape it starts from dashed, nor another line there.
      if (exits[at] && at !== i) continue;
      for (const d of [0, 1, 2, 3] as const) {
        const next = move(at, d);
        if (open[at]! & (1 << d) && !group.has(next)) {
          group.set(next, i);
          queue.push(next);
        }
      }
    }
  }
  const walkFrom = (i: number, d: Dir): void => {
    if (done[i]! & (1 << d)) return;
    const points = [cell(i)];
    let [at, dir] = [i, d];
    let dashed = false;
    for (;;) {
      done[at]! |= 1 << dir;
      dashed ||= dashedGroups.has(group.get(at)!) && !exits[at];
      at = move(at, dir);
      done[at]! |= 1 << back(dir);
      const next = count(at) === 2 && !exits[at] ? ([0, 1, 2, 3] as const).find((t) => t !== back(dir) && open[at]! & (1 << t)) : undefined;
      if (next !== dir) points.push(cell(at));
      if (next === undefined || done[at]! & (1 << next)) break;
      dir = next;
    }
    dashed ||= dashedGroups.has(group.get(at)!) && !exits[at];
    lines.push({ points, dashed });
  };
  for (const ends of [true, false]) {
    for (let i = 0; i < w * h; i++) {
      if (!open[i] || (ends && count(i) === 2 && !exits[i])) continue;
      for (const d of [0, 1, 2, 3] as const) if (open[i]! & (1 << d)) walkFrom(i, d);
    }
  }
  return { outlines, lines };
}
