import type { ClassRelationship } from '../../ast/class.js';
import { measureText } from '../sequence/measure.js';
import type { DrawableEdge } from '../class/sugiyama.js';
import { straightEdge, type LevelLayout, type LevelResult } from './clusters.js';
import type { BoxSize, NodeCenter, Position } from './types.js';

/**
 * `A -> B` (one dash) and `A -left-> B` ask for neighbours on the same rank;
 * two dashes or `down`/`up` ask for separate ranks. With `left to right
 * direction` the two axes trade places, so the meaning of the dashes does too.
 */
export function isSameRank(rel: ClassRelationship): boolean {
  if (rel.direction) return rel.direction === 'left' || rel.direction === 'right';
  return (rel.arrowToken.match(/[-.=~]/g) ?? []).length === 1;
}

const GAP = 36;

/**
 * Wraps a ranked layout: boxes joined by same-rank relationships are fused
 * into one row (a column in LR mode) that the inner layout sees as one box.
 */
export function withRows(
  ids: string[], sizes: Map<string, BoxSize>, rels: ClassRelationship[],
  direction: 'TB' | 'LR', inner: LevelLayout,
): LevelResult {
  const known = new Set(ids);
  const row = new Map(ids.map((id) => [id, [id]]));
  const vertical = rels.filter((r) => !isSameRank(r));
  const inRow = new Set<ClassRelationship>();

  // Fusing must not swallow a ranked relationship or close a cycle through one.
  const reach = new Map<string, Set<string>>();
  for (const r of vertical) {
    const [from, to] = r.direction === 'up' ? [r.target, r.source] : [r.source, r.target];
    if (!reach.has(from)) reach.set(from, new Set());
    reach.get(from)!.add(to);
  }
  const leadsTo = (from: string[], to: Set<string>): boolean => {
    const seen = new Set<string>();
    const queue = [...from];
    while (queue.length > 0) {
      const id = queue.pop()!;
      for (const next of reach.get(id) ?? []) {
        if (to.has(next)) return true;
        for (const mate of row.get(next) ?? []) {
          if (to.has(mate)) return true;
          if (!seen.has(mate)) {
            seen.add(mate);
            queue.push(mate);
          }
        }
      }
    }
    return false;
  };

  for (const rel of rels) {
    if (!isSameRank(rel) || !known.has(rel.source) || !known.has(rel.target)) continue;
    const a = row.get(rel.source)!;
    const b = row.get(rel.target)!;
    if (a === b) {
      // Only neighbours can be joined by a straight line inside the row.
      if (Math.abs(a.indexOf(rel.source) - a.indexOf(rel.target)) === 1) inRow.add(rel);
      continue;
    }
    if (leadsTo(a, new Set(b)) || leadsTo(b, new Set(a))) continue;
    const [first, second, l, r] = rel.direction === 'left'
      ? [b, a, rel.target, rel.source] : [a, b, rel.source, rel.target];
    const at = first.indexOf(l);
    const joined = second[0] === r
      ? [...first.slice(0, at + 1), ...second, ...first.slice(at + 1)]
      : [...first, ...second];
    for (const id of joined) row.set(id, joined);
    inRow.add(rel);
  }
  const isUp = (r: ClassRelationship): boolean => r.direction === 'up';
  if (inRow.size === 0 && !rels.some(isUp)) return inner(ids, sizes, rels);

  const lr = direction === 'LR';
  const rows = [...new Set(row.values())];
  const keyOf = (id: string): string => {
    const r = row.get(id);
    return r && r.length > 1 ? `row:${r[0]}` : id;
  };
  const gapAfter = (members: string[], i: number): number => {
    let gap = GAP;
    for (const rel of inRow) {
      const p = members.indexOf(rel.source);
      const q = members.indexOf(rel.target);
      if (Math.min(p, q) !== i || Math.abs(p - q) !== 1) continue;
      const lines = rel.label.split(/\\n|\n/);
      const ends = [rel.sourceMult, rel.targetMult].reduce((w, t) => w + (t ? measureText(t, 11).width + 8 : 0), 0);
      gap = Math.max(gap, lr
        ? lines.length * 14 + 40
        : Math.max(...lines.map((t) => (t ? measureText(t.replace(/\*\*|\/\/|""|<[^>]+>/g, ''), 11).width + 34 : 0))) + ends);
    }
    return gap;
  };

  const innerSizes = new Map(sizes);
  const offsets = new Map<string, Position>();
  for (const members of rows) {
    if (members.length === 1) continue;
    const cross = Math.max(...members.map((id) => (lr ? sizes.get(id)!.w : sizes.get(id)!.h)));
    let along = 0;
    members.forEach((id, i) => {
      const s = sizes.get(id)!;
      offsets.set(id, lr ? { x: (cross - s.w) / 2, y: along } : { x: along, y: (cross - s.h) / 2 });
      along += (lr ? s.h : s.w) + (i < members.length - 1 ? gapAfter(members, i) : 0);
    });
    innerSizes.set(keyOf(members[0]!), lr ? { w: cross, h: along } : { w: along, h: cross });
  }

  const original = new Map<ClassRelationship, ClassRelationship>();
  const innerRels: ClassRelationship[] = [];
  const straight: ClassRelationship[] = [];
  for (const rel of rels) {
    const source = keyOf(rel.source);
    const target = keyOf(rel.target);
    if (inRow.has(rel) || source === target) {
      straight.push(rel);
      continue;
    }
    // `-up->` ranks its target above its source.
    const lifted = isUp(rel) ? { ...rel, source: target, target: source } : { ...rel, source, target };
    original.set(lifted, rel);
    innerRels.push(lifted);
  }

  const res = inner([...new Set(ids.map(keyOf))], innerSizes, innerRels);
  const positions = new Map<string, Position>();
  const centers = new Map<string, NodeCenter>(res.centers ?? []);
  for (const id of ids) {
    const base = res.positions.get(keyOf(id))!;
    const off = offsets.get(id) ?? { x: 0, y: 0 };
    const s = sizes.get(id)!;
    const pos = { x: base.x + off.x, y: base.y + off.y };
    positions.set(id, pos);
    centers.set(id, { cx: pos.x + s.w / 2, cy: pos.y + s.h / 2 });
  }
  const drawable: DrawableEdge[] = (res.drawable ?? []).map((e) => {
    const rel = original.get(e.rel)!;
    const forward = (e.fromId === e.rel.source) !== isUp(rel);
    return { ...e, rel, fromId: forward ? rel.source : rel.target, toId: forward ? rel.target : rel.source };
  });
  drawable.push(...straight.map(straightEdge));
  return { ...res, positions, centers, drawable };
}
