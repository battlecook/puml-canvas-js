import { isOrtho } from './routes.js';
import type { ClassRelationship } from '../../ast/class.js';
import { labelBlock } from './labels.js';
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

/** Room between two neighbours of a rank for the line between them and its texts; `gap` is that without a line. */
export function flatGap(rel: ClassRelationship, lr: boolean, gap: number): number {
  // Labels of level and upright lines stand where there is room.
  const block = isOrtho() ? undefined : labelBlock(rel);
  if (lr) return block ? Math.max(gap + 1, block.h + gap + 3) : gap;
  const ends = [rel.sourceMult, rel.targetMult, rel.sourceQualifier, rel.targetQualifier]
    .reduce((w, t) => w + (t ? measureText(t, 13).width + 12 : 0), 0);
  const line = rel.targetMarker === 'none' && rel.sourceMarker === 'none' && !block ? gap : gap + 1;
  return Math.max(line, block ? block.w + gap + 1 + ends : ends);
}
