import type { Rect } from './shapes.js';
import type { BoxSize, NodeCenter, Position } from './types.js';

/** Spread `ids` over the top or bottom border of `owner`, keeping their left-to-right order. */
export function snapToBorder(
  ids: string[], owner: Rect, edge: 'top' | 'bottom',
  at: { positions: Map<string, Position>; sizes: Map<string, BoxSize>; centers: Map<string, NodeCenter> },
): void {
  const { positions, sizes, centers } = at;
  const sorted = [...ids].sort((a, b) => positions.get(a)!.x - positions.get(b)!.x);
  const total = sorted.reduce((s, id) => s + sizes.get(id)!.w, 0);
  const gap = Math.max(8, (owner.w - total) / (sorted.length + 1));
  let x = owner.x + gap;
  for (const id of sorted) {
    const { w, h } = sizes.get(id)!;
    const cy = owner.y + (edge === 'bottom' ? owner.h : 0);
    positions.set(id, { x, y: cy - h / 2 });
    centers.set(id, { cx: x + w / 2, cy });
    x += w + gap;
  }
}
