import type { Shape } from '../scene/types.js';
import type { DiagramNote } from '../parser/common/source.js';
import type { PageElements } from '../parser/common/page.js';
import type { ContainerNode, MapEntry } from './container.js';

export type ClassKind =
  | 'class' | 'interface' | 'enum' | 'abstract' | 'annotation' | 'record'
  | 'entity' | 'exception' | 'metaclass' | 'protocol' | 'stereotype' | 'struct' | 'dataclass'
  | 'object' | 'json'
  /** Drawn as a bare symbol rather than a box. */
  | 'circle' | 'lollipop' | 'diamond' | 'point' | 'element';

export type Visibility = 'public' | 'private' | 'protected' | 'package' | 'none';

export interface ClassMember {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  memberKind: 'field' | 'method';
  visibility: Visibility;
  name: string;
  type: string;
  params: string;
  isStatic: boolean;
  isAbstract: boolean;
  /**
   * Verbatim display text for member declarations that don't fit the
   * UML-style `name : type` / `name(params) : type` shape — e.g. Java-style
   * `String data` or `void methods()`. When set, layout renders this text
   * (after visibility/modifier prefixes) instead of reconstructing the line
   * from `name`/`type`/`params`. Absent for normal UML-style members so
   * existing render paths are unchanged.
   */
  displayText?: string;
  /**
   * Set when this entry is a body separator (`--`, `..`, `==`, `__`) instead of
   * a member; `displayText` then holds the optional title. A body containing
   * separators renders in source order rather than fields-then-methods.
   */
  separator?: 'solid' | 'dotted' | 'double' | 'thick';
}

export interface EnumConstant {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  name: string;
}

export interface ClassDecl {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  id: string;
  name: string;
  classKind: ClassKind;
  stereotype: string;
  /** Custom badge from `<< (S,#FF7700) Name >>`. */
  spot?: { letter: string; color: string };
  /** Type parameters (`K, V` in `Map<K, V>`), drawn in a box on the corner. */
  generic?: string;
  /** Key/value rows of a `json` or `map` element. */
  entries?: MapEntry[];
  /** `$tags` used by `hide`, `remove` and `restore`. */
  tags?: string[];
  /** Keeps its place in the layout but is not drawn. */
  hidden?: boolean;
  /** Parts switched off by `hide members`, `hide circle`, … */
  hide?: { circle?: boolean; stereotype?: boolean; fields?: boolean; methods?: boolean };
  textColor?: string;
  members: ClassMember[];
  enumConstants: EnumConstant[];
  /**
   * Id of the {@link ClassPackage} that visually contains this class. Set when
   * the class was declared with a namespaced name (e.g. `class X1::X2::foo`
   * with `set separator ::`). Unset when the class lives at the diagram root.
   * Resolved against {@link ClassAst.packages} by the layout step which then
   * wraps the class in nested package frames.
   */
  packageId?: string;
  /** The `together` groups around it inside of its package, outermost first. */
  together?: string[];
  /**
   * Optional visibility marker that appeared BEFORE the `class` keyword in the
   * declaration, e.g. `-class "private Class"` (private), `#class ...`
   * (protected), `~class ...` (package), `+class ...` (public). PlantUML uses
   * this as a header-glyph hint; layout draws a small `+`/`-`/`#`/`~` in the
   * top-left corner of the class header when set.
   */
  visibility?: Visibility;
  /**
   * Inline class styling — set from a trailing `#<styleBlock>` on the class
   * declaration, e.g. `class Foo #back:red;line:00FFFF`. Tokens recognized:
   *   `back:<color>`     → fill
   *   `line:<color>`     → borderColor
   *   `line.bold`        → borderStyle = 'bold'
   *   `line.dashed[:c]`  → borderStyle = 'dashed' (+ optional borderColor)
   *   `line.dotted[:c]`  → borderStyle = 'dotted' (+ optional borderColor)
   *   `header:<color>`   → headerFill
   *   `text:<color>`     → textColor
   *   bare `#<color>`    → fill
   * Fills may be gradients (`red/white`), see `scene/paint.ts`.
   */
  fill?: string;
  borderColor?: string;
  borderStyle?: 'solid' | 'dashed' | 'dotted' | 'bold';
  headerFill?: string;
  round?: number;
  /** Actor, use case, component, … mixed into the diagram (`allowmixing`); kind `element`. */
  element?: ContainerNode;
}

export type RelationKind =
  | 'inheritance'
  | 'realization'
  | 'association'
  | 'dependency'
  | 'composition'
  | 'aggregation';

/** What a line has in its middle: `-(0)-`, `-0)-`, `-(0-`, `-0-`. */
export type MiddleMark = 'ring' | 'socket-start' | 'socket-end' | 'sockets';

export type EndMarker =
  | 'none'
  /** `--0`, `--(` and `--(0`. */
  | 'ring'
  /** `@--`: a filled ball. */
  | 'ball'
  /** `--\\`: one half of an open arrow head. */
  | 'half-left'
  | 'half-right'
  | 'socket'
  | 'ring-socket'
  | 'arrow'
  /** A plain triangle (`->>`). */
  | 'arrow-closed'
  /** An arrow head that ends on a small circle (`->o`). */
  | 'arrow-circle'
  /** A crossed circle, the start of a lost or found transition (`x->` between states). */
  | 'circle-cross'
  | 'triangle'
  | 'diamond-filled'
  | 'diamond-open'
  | 'square'
  | 'cross'
  | 'crow'
  | 'plus';

export type LabelDirection = 'forward' | 'backward' | 'none';

/**
 * Inline direction hint embedded in an arrow body, e.g. the `left` in
 * `-left->`. PlantUML uses this token as a layout suggestion: the target
 * should sit on the named side of the source. Style (solid/dashed) and
 * head/tail markers are classified from the dash/dot run alone, so the hint
 * is stripped before the rest of the arrow is parsed.
 */
export type RelationDirection = 'left' | 'right' | 'up' | 'down';

/** A note on a line; it stands next to the label. Added by the layout. */
export interface LineNote {
  w: number;
  h: number;
  side: 'left' | 'right' | 'top' | 'bottom';
  draw(x: number, y: number): Shape[];
}

export interface ClassRelationship {
  note?: LineNote;
  /** Written from the lower to the upper end: `A <-- B` in state diagrams. */
  inverted?: boolean;
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  source: string;
  target: string;
  sourceMult: string;
  targetMult: string;
  /** Qualifier box at an end: `Shop [customerId: long] --> Customer`. */
  sourceQualifier?: string;
  targetQualifier?: string;
  /** Member an end points at (`Foo::field1`). */
  sourceMember?: string;
  targetMember?: string;
  /** Visibility marker in front of the label (`: -entries`). */
  labelVisibility?: Visibility;
  arrowToken: string;
  kind: RelationKind;
  style: 'solid' | 'dashed';
  sourceMarker: EndMarker;
  targetMarker: EndMarker;
  label: string;
  labelDirection: LabelDirection;
  /**
   * Optional inline direction hint stripped from the arrow body (`-left->`,
   * `--up->`, `-r->`, …). Layout consults this when positioning the target
   * relative to the source. Absent when the arrow had no hint.
   */
  direction?: RelationDirection;
  /**
   * Per-edge stroke colour from an inline style bracket in the arrow body,
   * e.g. the `#red` in `-[#red]->` / `-up[#red,dashed]->`. Normalised to a
   * `#hex` or lowercased CSS colour name. Overrides the diagram-wide edge
   * colour for this relationship. Absent when the arrow had no colour bracket.
   */
  lineColor?: string;
  /** The other colours of `-[#blue;#green]->`, each of which has a line next to the first. */
  moreColors?: string[];
  /**
   * Per-edge line-style override from an inline style bracket
   * (`-[dashed]->`, `-[dotted]->`, `-[#blue,bold]->`). Mirrors the four
   * PlantUML inline-style tokens plus `'hidden'`. Overrides the structural
   * {@link style} for rendering only. Absent when the arrow had no style
   * keyword in its bracket.
   */
  lineStyle?: 'solid' | 'dashed' | 'dotted' | 'bold' | 'hidden';
  /** Stroke width from `-[thickness=N]->`. */
  lineWidth?: number;
  middle?: MiddleMark;
  /** Label colour from a trailing `#text:<color>`. */
  textColor?: string;
}

/**
 * A namespace package introduced by a namespaced class declaration (for example
 * `class X1::X2::foo` with `set separator ::` yields packages `X1` and `X1::X2`,
 * the latter parented by the former). Packages are emitted in declaration order
 * with deeper packages following their parent. Layout walks the tree to render
 * a nested rectangle frame around the contained classes.
 */
export interface ClassPackage {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  id: string;
  name: string;
  parentId?: string;
  /** The `together` groups around it inside of its parent, outermost first. */
  together?: string[];
  classIds: string[];
  color?: string;
  /** Frame shape from `<<Node>>`, `<<Cloud>>`, …; a folder when absent. */
  style?: 'node' | 'rectangle' | 'frame' | 'cloud' | 'database';
}

export interface ClassAst {
  kind: 'class';
  title: string;
  classes: ClassDecl[];
  relationships: ClassRelationship[];
  hideEmptyMembers: boolean;
  /** Header, footer, caption and legend; the title is `title`. */
  page?: PageElements;
  background?: string;
  arrowColor?: string;
  /** `skinparam classAttributeIconSize 0`: `+ - # ~` as text, not icons. */
  textVisibility?: boolean;
  /** Notes in source order; absent when the diagram has none. */
  notes?: DiagramNote[];
  /**
   * Namespace packages auto-created from namespaced class declarations. Empty
   * when no class name contained the configured separator (or `set separator
   * none` was active).
   */
  packages: ClassPackage[];
  /**
   * Active namespace separator token controlling how class names like
   * `pkg.sub.Foo` (default `.`) or `pkg::sub::Foo` (after `set separator ::`)
   * are split into a {package chain, class name} pair at parse time.
   * `null` means `set separator none` was used — auto-packaging is disabled
   * and namespaced names are kept verbatim.
   */
  separator?: string | null;
  /**
   * Diagram flow direction. `'TB'` (top-to-bottom, the default) stacks
   * sugiyama ranks vertically and orders nodes within a rank horizontally.
   * `'LR'` (left-to-right) swaps the two axes so ranks march across the page
   * and nodes within a rank stack vertically. Set by the `left to right
   * direction` / `top to bottom direction` source-level directives.
   */
  direction?: 'TB' | 'LR';
}
