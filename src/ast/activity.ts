import type { PageElements } from '../parser/common/page.js';

export interface ActionNode {
  /** Inside of the `[[url{tooltip}]]` behind it. */
  link?: string;
  type: 'action';
  text: string;
  /**
   * Nested child actions populated by the bullet-list shortcut (`* parent` /
   * `** child`). Only that shortcut produces nesting.
   */
  children?: ActionNode[];
  /** Fill colour from `#pink:text;` or `:text; <<#pink>>`. */
  color?: string;
  /**
   * Lower-cased shape stereotype (`input`, `output`, `procedure`, `load`,
   * `save`, `continuous`, `task`, `object`, …). Legacy terminators such as
   * `:text|` and `:text<` are mapped onto the same names.
   */
  shape?: string;
}

export interface StartNode {
  type: 'start';
}

export interface StopNode {
  type: 'stop';
}

export interface EndNode {
  type: 'end';
}

export interface IfBranch {
  label: string;
  body: ActivityNode[];
  /** Own condition for `elseif` branches. */
  condition?: string;
}

export interface IfNode {
  type: 'if';
  condition: string;
  branches: IfBranch[];
  elseBranch: IfBranch | null;
}

export interface SwitchNode {
  type: 'switch';
  condition: string;
  cases: IfBranch[];
}

export interface WhileNode {
  type: 'while';
  condition: string;
  yesLabel: string;
  noLabel: string;
  body: ActivityNode[];
  /** Nodes drawn on the loop-back path (`backward:text;` and its notes). */
  backward?: ActivityNode[];
}

export interface RepeatNode {
  type: 'repeat';
  body: ActivityNode[];
  condition: string;
  yesLabel: string;
  noLabel: string;
  backward?: ActivityNode[];
  /** Action given on the `repeat :text;` line; replaces the entry diamond. */
  entry?: ActionNode;
}

export interface ForkNode {
  type: 'fork';
  branches: ActivityNode[][];
  /** `true` for `end merge` (merge diamond), `false` for `end fork` (bar). */
  merge: boolean;
  /** Join annotation, e.g. `{or}`. */
  label?: string;
}

export interface SplitNode {
  type: 'split';
  branches: ActivityNode[][];
}

export interface DetachNode {
  type: 'detach';
}

export interface KillNode {
  type: 'kill';
}

export interface BreakNode {
  type: 'break';
}

export interface PartitionNode {
  type: 'partition';
  name: string;
  body: ActivityNode[];
  color?: string;
  /** Keyword used; absent for `partition`. */
  frame?: 'group' | 'package' | 'rectangle' | 'card';
}

/** Styles/labels the connector between the surrounding nodes. */
export interface ArrowNode {
  type: 'arrow';
  label: string;
  color?: string;
  style?: 'dashed' | 'dotted' | 'bold' | 'hidden';
}

export interface ActivityNoteNode {
  type: 'note';
  side: 'left' | 'right';
  floating: boolean;
  text: string;
  color?: string;
}

/** `(A)` */
export interface ConnectorNode {
  type: 'connector';
  name: string;
  color?: string;
}

/** `|Lane|` — following nodes belong to this lane. */
export interface SwimlaneNode {
  type: 'swimlane';
  id: string;
}

export interface LabelNode {
  type: 'label';
  name: string;
}

export interface GotoNode {
  type: 'goto';
  name: string;
}

export type ActivityNode =
  | ActionNode
  | StartNode
  | StopNode
  | EndNode
  | IfNode
  | SwitchNode
  | WhileNode
  | RepeatNode
  | ForkNode
  | SplitNode
  | DetachNode
  | KillNode
  | BreakNode
  | PartitionNode
  | ArrowNode
  | ActivityNoteNode
  | ConnectorNode
  | SwimlaneNode
  | LabelNode
  | GotoNode;

export interface Swimlane {
  id: string;
  name: string;
  color?: string;
}

export interface ActivityAst {
  kind: 'activity';
  title: string;
  /** Header, footer, caption and legend; the title is `title`. */
  page?: PageElements;
  body: ActivityNode[];
  /** Lanes in order of first appearance; absent when none are declared. */
  swimlanes?: Swimlane[];
  /**
   * Style map populated by `<style> selector { Property Value ... } </style>`
   * blocks (shared shape with the sequence diagram AST). Outer key is the
   * selector name lower-cased (`element`, `action`, ...). Inner key is the
   * property name lower-cased (`minimumwidth`, ...). Layout currently reads
   * `element.minimumwidth` only; other captured properties are no-ops.
   */
  styles?: Record<string, Record<string, string>>;
}
