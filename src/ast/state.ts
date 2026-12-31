import type { PageElements } from '../parser/common/page.js';
import type { MapEntry } from './container.js';
import type { DiagramNote } from '../parser/common/source.js';
import type { EndMarker } from './class.js';

export type StateKind =
  | 'normal'
  | 'initial'
  | 'final'
  | 'choice'
  | 'fork'
  | 'join'
  | 'history'
  | 'entryPoint'
  | 'exitPoint'
  | 'inputPin'
  | 'outputPin'
  | 'expansionInput'
  | 'expansionOutput'
  /** Embedded JSON table, see {@link StateNode.mapEntries}. */
  | 'json'
  /** `frame name { … }` around states. */
  | 'frame';

export type StateLineStyle = 'solid' | 'dashed' | 'dotted' | 'bold';

export interface StateNode {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  id: string;
  name: string;
  stateKind: StateKind;
  children: StateNode[];
  /**
   * Back-compat: the first description attached via the inline `state X : text`
   * suffix. Newer description rows added via standalone `X : text` lines
   * accumulate in {@link descriptions}.
   */
  description?: string;
  /**
   * All description rows attached to the state. Each entry renders as a
   * separate row inside the state's box, below a horizontal divider that
   * separates the name section from the description section.
   */
  descriptions: string[];
  fill?: string;
  lineColor?: string;
  lineStyle?: StateLineStyle;
  textColor?: string;
  lineWidth?: number;
  fontFamily?: string;
  fontSize?: number;
  fontStyle?: string;
  mapEntries?: MapEntry[];
  /**
   * When {@link stateKind} is `'history'`, distinguishes deep history (`[H*]`)
   * from shallow history (`[H]`). `true` = deep, falsy = shallow. Unused for
   * other state kinds.
   */
  isDeep?: boolean;
  /**
   * Stereotype (lowercased) that does not name a {@link StateKind}. It selects
   * styles; `sdlreceive` also changes the shape.
   */
  stereotype?: string;
  /**
   * For composite states with concurrent (orthogonal) regions separated by
   * `--` or `||` inside the `{ ... }` block. Each entry is a list of child
   * node ids belonging to that region, in source order. When `regions` is
   * absent or has a single entry, the composite is treated as a single flat
   * region for back-compat (the implicit, default region).
   *
   * Every id in `regions` must also appear in {@link children}; `regions`
   * partitions the children into groups for layout. Transitions whose
   * endpoints both live inside the same region are laid out within that
   * region; cross-region transitions degrade to the composite-level layout
   * fallback.
   */
  regions?: string[][];
  /**
   * Direction in which {@link regions} should be stacked by the renderer.
   * Set by the parser based on which separator token introduced the
   * regions: `--` (horizontal rule) → `'vertical'` (regions above/below
   * with a horizontal dashed line between them); `||` (vertical rule) →
   * `'horizontal'` (regions side-by-side with a vertical dashed line
   * between them). If the source mixes both tokens (rare), the FIRST
   * separator encountered wins. Defaults to `'vertical'` for back-compat
   * if {@link regions} is set but this field is absent.
   */
  regionDirection?: 'vertical' | 'horizontal';
}

export interface StateTransition {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  source: string;
  target: string;
  arrowToken: string;
  style: 'solid' | 'dashed';
  sourceMarker: EndMarker;
  targetMarker: EndMarker;
  label: string;
  /**
   * Per-edge stroke colour from an inline style bracket in the arrow body,
   * e.g. the `#yellow` in `S1 -left[#yellow]-> S3`. Normalised to `#hex` or a
   * lowercased CSS colour name. Overrides the default transition colour.
   */
  lineColor?: string;
  /**
   * Per-edge line-style override from an inline style bracket
   * (`-[dashed]->`, `-[dotted]->`, `-[#blue,bold]->`). Overrides the
   * structural {@link style} for rendering. Absent when no style keyword was
   * present in the arrow bracket.
   */
  lineStyle?: 'solid' | 'dashed' | 'dotted' | 'bold' | 'hidden';
  /**
   * Inline layout-direction hint from a directional arrow (`-left->`,
   * `-up[...]->`). Captured so it never breaks parsing; layout may consult it
   * to bias target placement. Absent for plain arrows.
   */
  direction?: 'left' | 'right' | 'up' | 'down';
}

export interface StateAst {
  kind: 'state';
  title: string;
  /** Header, footer, caption, legend and mainframe; the title is `title`. */
  page?: PageElements;
  background?: string;
  arrowColor?: string;
  hideEmptyDescription?: boolean;
  states: StateNode[];
  transitions: StateTransition[];
  /** Notes in source order; absent when the diagram has none. */
  notes?: DiagramNote[];
  /**
   * Diagram flow direction. `'TB'` (top-to-bottom, the default) stacks
   * sibling top-level states vertically; `'LR'` (left-to-right) packs them
   * into horizontal rows. Children inside a composite always flow
   * horizontally regardless of this setting. Set by the `left to right
   * direction` / `top to bottom direction` source-level directives.
   */
  direction?: 'TB' | 'LR';
}
