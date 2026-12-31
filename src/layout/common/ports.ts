import type { Rect } from './shapes.js';
import type { BoxSize, NodeCenter, Position } from './types.js';

/** Spread `ids` over the top or bottom border of `owner`, keeping their left-to-right order. */
export function snapToBorder(
  ids: string[], owner: Rect, edge: 'top' | 'bottom',
  at: { positions: Map<string, Position>; sizes: Map<string, BoxSize>; centers: Map<string, NodeCenter> },
): void {
  const { positions, sizes, centers } = at;
  const sorted = [...ids].sort((a, b) => positions.get(a)!.x - positions.get(b)!.x);
  let x = -Infinity;
  for (const id of sorted) {
    const { w, h } = sizes.get(id)!;
    // Where the lines led it, but not on top of another one.
    x = Math.max(x, positions.get(id)!.x);
    const cy = owner.y + (edge === 'bottom' ? owner.h : 0);
    positions.set(id, { x, y: cy - h / 2 });
    centers.set(id, { cx: x + w / 2, cy });
    x += w + 8;
  }
}
