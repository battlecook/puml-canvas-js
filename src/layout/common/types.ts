import type { EndMarker, LabelDirection, LineNote, MiddleMark } from '../../ast/class.js';

export interface Position {
  x: number;
  y: number;
}

export interface NodeCenter {
  cx: number;
  cy: number;
}

export interface BoxSize {
  w: number;
  h: number;
  /** Width that is drawn, if less. */
  ink?: number;
  /** Width that the cluster around it goes by, if less. */
  framed?: number;
  /** Where edges aim, from the left; the middle when absent. */
  anchorX?: number;
  /** Of a cluster: how far inside its border the elements are that edges lead to. */
  inset?: Insets;
  /** Size without the name around it, which is all that counts between neighbours in a row. */
  tight?: { w: number; h: number };
}

export interface Insets {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room kept free around a box, e.g. for its notes. */
export interface Margin {
  left: number;
  right: number;
  /** Height the box and its surroundings need at least. */
  height: number;
}

/** Offset of the aiming point of a box from its middle. */
export const anchorOffset = (s: BoxSize): number => (s.anchorX === undefined ? 0 : s.anchorX - s.w / 2);

export interface EdgeAttrs {
  note?: LineNote;
  source: string;
  target: string;
  style: 'solid' | 'dashed';
  sourceMarker: EndMarker;
  targetMarker: EndMarker;
  label: string;
  sourceMult?: string;
  targetMult?: string;
  /** Qualifier box at an end: `Shop [customerId: long] --> Customer`. */
  sourceQualifier?: string;
  targetQualifier?: string;
  labelDirection?: LabelDirection;
  /**
   * Per-edge stroke colour override. When set, takes precedence over the
   * diagram-wide `EdgeStyle.color` for the line, arrow head, and any
   * multiplicity glyphs of this edge. Use case diagrams populate this from an
   * inline `#<styleBlock>` between the target and the `:` label.
   */
  lineColor?: string;
  moreColors?: string[];
  /**
   * Per-edge line-style override mirroring the four PlantUML inline-style
   * tokens. Overrides the structural `style` for rendering only — the
   * underlying `style` still classifies the arrow's semantic kind (e.g.
   * dependency vs. association).
   *
   * - `'solid'` / `'dashed'` — render normal-weight stroke, dasharray follows
   *   the name.
   * - `'dotted'` — short-dash dasharray (`2,2`).
   * - `'bold'` — thicker stroke with no dasharray.
   * - `'hidden'` — PlantUML's invisible connector; influences layout only.
   */
  lineStyle?: 'solid' | 'dashed' | 'dotted' | 'bold' | 'hidden';
  /** Stroke width from `-[thickness=N]->`. */
  lineWidth?: number;
  middle?: MiddleMark;
  /**
   * Per-edge text colour override for the label, mapped from the
   * `text:<colorName>` token of an inline `#<styleBlock>`.
   */
  textColor?: string;
}

export interface EdgeStyle {
  color: string;
  fontFamily: string;
  labelFontSize: number;
  /** `ArrowFontStyle`. */
  labelStyle?: string;
  /**
   * Optional color override for the arrow-head / triangle / diamond glyph.
   * When omitted, the marker module's default is used. Use case
   * diagrams set this from `skinparam ArrowColor` so the arrowhead matches
   * the (recolored) line stroke.
   */
  markerColor?: string;
  labelColor?: string;
  /** Width of lines that have none of their own. */
  lineWidth?: number;
  /** Put labels next to the line instead of on top of it. */
  labelBeside?: boolean;
}
