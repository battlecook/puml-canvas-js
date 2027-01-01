import type { ClassRelationship } from '../../ast/class.js';
import { withoutLinks } from './links.js';
import { measureText } from '../sequence/measure.js';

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

/** Room between two neighbours of a rank for the line between them and its texts. */
export function flatGap(rel: ClassRelationship, lr: boolean): number {
  const lines = withoutLinks(rel.label).split(/\\n|\n/);
  if (lr) return Math.max(GAP, lines.length * 14 + 40);
  const ends = [rel.sourceMult, rel.targetMult, rel.sourceQualifier, rel.targetQualifier]
    .reduce((w, t) => w + (t ? measureText(t, 13).width + 12 : 0), 0);
  const label = Math.max(...lines.map((t) => (t ? measureText(t.replace(/\*\*|\/\/|""|<[^>]+>/g, ''), 13).width + 36 : 0)));
  return Math.max(GAP, label + ends);
}
