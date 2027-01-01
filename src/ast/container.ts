import type { PageElements } from '../parser/common/page.js';
import type { EndMarker, RelationDirection, MiddleMark } from './class.js';
import type { LabelBlock, NoteSide } from './usecase.js';

export type ContainerNodeKind =
  | 'component'
  | 'interface'
  | 'node'
  | 'cloud'
  | 'database'
  | 'folder'
  | 'frame'
  | 'rectangle'
  | 'object'
  | 'map'
  | 'artifact'
  | 'file'
  | 'storage'
  | 'queue'
  | 'card'
  | 'usecase'
  | 'action'
  | 'agent'
  | 'hexagon'
  | 'process'
  | 'stack'
  | 'package'
  | 'note'
  | 'actor'
  | 'person'
  | 'label'
  | 'boundary'
  | 'control'
  | 'entity'
  | 'collections'
  | 'port'
  | 'portin'
  | 'portout'
  | 'json';

export type ContainerLineStyle = 'solid' | 'dashed' | 'dotted' | 'bold';

export interface MapEntry {
  key: string;
  value: string;
  /** The row only is where a line starts. */
  line?: boolean;
  /** The object or list a key of a `json` element has as its value. */
  nested?: import('./data.js').DataNode;
}

export interface ContainerNode {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  id: string;
  name: string;
  nodeKind: ContainerNodeKind;
  attributes: string[];
  children: ContainerNode[];
  /** The `together` groups around it inside of its container, outermost first. */
  together?: string[];
  /** Populated only when nodeKind === 'map'. Each entry is one `key => value`
   * row inside a `map Name { ... }` block. */
  mapEntries?: MapEntry[];
  /**
   * Optional explicit background color from a trailing `#Color` suffix on the
   * declaration line (e.g. `component [Web Server] #Yellow`). Layout reads
   * this and overrides the kind's default fill when set. Stored as the raw
   * source token (`'Yellow'`, `'#FF0000'`, …).
   */
  color?: string;
  /**
   * Pre-parsed multi-line bracket label content (`folder f [ line one --- line
   * two ]`). When present, layout renders the box's interior as stacked text
   * rows + horizontal separators in place of the centered single-line name.
   */
  labelBlocks?: LabelBlock[];
  /**
   * Inline-style fields parsed from a multi-property `#`-prefixed suffix on a
   * declaration line, e.g. `cloud c #pink;line:red;line.bold;text:red`. These
   * mirror the state-diagram inline-style format (`StateNode.fill` etc.) so
   * the layout can apply the same set of overrides:
   *   - `fill` overrides the kind's default body fill (also accepts `back:`).
   *   - `lineColor` overrides the body stroke.
   *   - `lineStyle` selects the stroke pattern (`bold` → strokeWidth 2,
   *     `dashed`/`dotted` → matching dasharray).
   *   - `textColor` overrides the rendered label color.
   */
  fill?: string;
  lineColor?: string;
  lineStyle?: ContainerLineStyle;
  textColor?: string;
  /**
   * Optional element stereotype label (e.g. `technology-device` from
   * `<<technology-device>>`). Currently populated by the Archimate node form
   * (`archimate #Layer "Display" as id <<stereotype>>`) so layout can render
   * the stereotype above the name in place of the kind-derived default.
   */
  stereotype?: string;
  /** Symbol shown instead of the stereotype, e.g. `archimate/business-process`. */
  icon?: string;
  /**
   * For note nodes (`nodeKind: 'note'`), the body text. Multi-line note bodies
   * are joined with real `\n` characters. Layout splits on `\n` and renders
   * one line per segment.
   */
  text?: string;
  /**
   * For attached notes (`note right of X`, etc.), the id of the anchor node
   * the note is pinned next to. Layout positions the note adjacent to the
   * anchor's bounding box and excludes it from the sugiyama flow.
   */
  anchorId?: string;
  /**
   * Which side of the anchor the note sits on. Defaults to `'right'` when
   * absent.
   */
  anchorSide?: NoteSide;
  /** For `note on link`, index of the relationship the note belongs to. */
  anchorLink?: number;
  /** `actor/` and `usecase/`: business variant with a slash through it. */
  business?: boolean;
  /** `skinparam actorStyle`; a stick figure when absent. */
  actorStyle?: 'awesome' | 'hollow';
  /** Font of the name, e.g. from `skinparam ActorFontName`. */
  fontFamily?: string;
  lineWidth?: number;
  /** `$tags` used by `remove` and `restore`. */
  tags?: string[];
  /** Written with braces, even if there is nothing between them. */
  group?: boolean;
  /** From `StereotypeFontColor` and `StereotypeFontSize`; `none` hides it. */
  stereoColor?: string;
  stereoSize?: number;
  /** `FontStyle`, e.g. `plain` for a name that is not bold. */
  fontStyle?: string;
  /** `DiagonalCorner`: how much is cut off the corners. */
  diagonal?: number;
  /** Corner radius from `skinparam roundCorner`. */
  round?: number;
}

export interface ContainerRelationship {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  source: string;
  target: string;
  arrowToken: string;
  style: 'solid' | 'dashed';
  sourceMarker: EndMarker;
  targetMarker: EndMarker;
  label: string;
  /** Direction in which the label is read, drawn as a small triangle. */
  labelDirection?: 'forward' | 'backward' | 'none';
  sourceMult?: string;
  targetMult?: string;
  /** Rows of maps the line starts and ends at. */
  sourceMember?: string;
  targetMember?: string;
  direction?: RelationDirection;
  lineColor?: string;
  /** Further colours, each of which has a line next to the first. */
  moreColors?: string[];
  lineStyle?: ContainerLineStyle | 'hidden';
  lineWidth?: number;
  middle?: MiddleMark;
  textColor?: string;
  stereotype?: string;
}

export interface ContainerAst {
  kind: 'component' | 'deployment' | 'object';
  title: string;
  /** Header, caption and legend around the diagram. */
  page?: PageElements;
  background?: string;
  arrowColor?: string;
  /** `skinparam arrow { FontColor … FontSize … }`. */
  arrowTextColor?: string;
  arrowFontSize?: number;
  /** `skinparam wrapWidth`: texts are broken into lines of this width. */
  wrapWidth?: number;
  /** `skinparam defaultTextAlignment center`. */
  centered?: boolean;
  nodes: ContainerNode[];
  relationships: ContainerRelationship[];
  /** Optional bottom footer text. Supports Creole markup (`//italic//`,
   * `**bold**`, `""mono""`, etc.) and `\n` for line breaks. */
  footer?: string;
  direction?: 'LR';
  hideStereotypes?: boolean;
  /** `skinparam componentStyle`: `uml1`, `uml2` (default) or `rectangle`. */
  componentStyle?: string;
}
