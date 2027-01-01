import type { ClassRelationship } from '../../ast/class.js';

export interface LayoutEdge {
  from: string;
  to: string;
  rel: ClassRelationship;
  reversed: boolean;
}

export interface DrawableEdge {
  rel: ClassRelationship;
  fromId: string;
  toId: string;
  reversed: boolean;
  waypoints: string[];
  /** Waypoint the label belongs to; it has room on its right. */
  labelPoint?: string;
  /** Which of several lines between neighbours within a rank it is. */
  lane?: { index: number; count: number };
  /** Where an end aims if not at the middle of its box. */
  aims?: { from?: { cx: number; cy: number }; to?: { cx: number; cy: number } };
}

/** Ranks follow the source text: in `A --|> B` as in `A <|-- B`, A is above B. */
export function buildLayoutEdges(rels: ClassRelationship[]): LayoutEdge[] {
  return rels
    .filter((rel) => rel.source !== rel.target)
    .map((rel) => ({ from: rel.source, to: rel.target, rel, reversed: false }));
}
