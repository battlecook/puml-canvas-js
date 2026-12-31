import type { Shape } from './types.js';

/** A picture defined with `sprite`, usable in every label as `<$name>`. */
export interface Sprite {
  w: number;
  h: number;
  /** Rows of grey levels, 0 (background) to 1. */
  pixels?: number[][];
  /** Drawing of an SVG sprite. Shapes without a colour of their own use `currentColor`. */
  shapes?: Shape[];
  /** Formula written inside the label. */
  math?: import('../ast/math.js').MathNode;
  /** Diagram written inside the label. Its size is known once it is laid out. */
  diagram?: import('../ast/index.js').DiagramAst;
}

export type Sprites = Readonly<Record<string, Sprite>>;
