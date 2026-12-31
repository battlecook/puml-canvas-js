export type DiagramKind =
  | 'sequence'
  | 'class'
  | 'activity'
  | 'usecase'
  | 'state'
  | 'component'
  | 'object'
  | 'deployment'
  | 'mindmap'
  | 'gantt'
  | 'salt'
  | 'json'
  | 'yaml'
  | 'wbs'
  | 'ebnf'
  | 'regex'
  | 'timing'
  | 'nwdiag'
  | 'dot'
  | 'chronology'
  | 'ditaa'
  | 'math';

export interface UnknownAst {
  kind: 'unknown';
  reason: string;
}

export interface PlaceholderAst {
  kind: 'placeholder';
  detected: DiagramKind;
  label: string;
}

/** What every kind of diagram may carry. */
export interface DiagramExtras {
  /** Pictures defined with `sprite`, by lower-cased name. */
  sprites?: Readonly<Record<string, import('../scene/sprite.js').Sprite>>;
  /** What `skinparam` and `<style>` say, with the settings of a theme in front. */
  look?: import('../parser/common/skin.js').Skin;
  /** `!option handwritten true`. */
  sketched?: boolean;
  /** Name given to `!theme`. */
  theme?: string;
  /** From `skinparam hyperlinkColor`, `hyperlinkUnderline`, `svgLinkTarget` and `topurl`. */
  linkStyle?: { color?: string; underline?: boolean; target?: string; base?: string };
  /** `scale 2`, `scale 200 width`, `scale max 300*200`, `skinparam dpi 192`. */
  scale?: { factor?: number; width?: number; height?: number; max?: boolean };
}

export type DiagramAst = DiagramExtras & (
  | UnknownAst
  | PlaceholderAst
  | import('./sequence.js').SequenceAst
  | import('./class.js').ClassAst
  | import('./usecase.js').UseCaseAst
  | import('./state.js').StateAst
  | import('./container.js').ContainerAst
  | import('./activity.js').ActivityAst
  | import('./tree.js').MindmapAst
  | import('./tree.js').WbsAst
  | import('./gantt.js').GanttAst
  | import('./json.js').JsonAst
  | import('./yaml.js').YamlAst
  | import('./grammar.js').EbnfAst
  | import('./grammar.js').RegexAst
  | import('./timing.js').TimingAst
  | import('./nwdiag.js').NwdiagAst
  | import('./salt.js').SaltAst
  | import('./dot.js').DotAst
  | import('./chronology.js').ChronologyAst
  | import('./ditaa.js').DitaaAst
  | import('./math.js').MathAst
);

export type {
  ParticipantShape,
  ParticipantLineStyle,
  ParticipantLine,
  ParticipantSection,
  ParticipantBox,
  Participant,
  ArrowMarker,
  ArrowStyle,
  MessageStmt,
  NotePosition,
  NoteShape,
  NoteStmt,
  ActivateStmt,
  DeactivateStmt,
  GroupKind,
  GroupStartStmt,
  GroupElseStmt,
  GroupEndStmt,
  AutoNumberStmt,
  AutoActivateStmt,
  ReturnStmt,
  DividerStmt,
  SequenceStatement,
  SequenceAst,
} from './sequence.js';

export type {
  ClassKind,
  Visibility,
  ClassMember,
  EnumConstant,
  ClassDecl,
  ClassAst,
  RelationKind,
  EndMarker,
  ClassRelationship,
} from './class.js';

export type {
  UCNodeKind,
  UCNode,
  UCRelationship,
  UCContainer,
  UseCaseAst,
  LabelBlock,
} from './usecase.js';

export type {
  StateKind,
  StateNode,
  StateTransition,
  StateAst,
} from './state.js';

export type {
  ContainerNodeKind,
  ContainerNode,
  ContainerRelationship,
  ContainerAst,
} from './container.js';

export type {
  ActionNode,
  StartNode,
  StopNode,
  EndNode,
  IfBranch,
  IfNode,
  WhileNode,
  RepeatNode,
  ForkNode,
  DetachNode,
  KillNode,
  BreakNode,
  PartitionNode,
  ActivityNode,
  ActivityAst,
} from './activity.js';

export type {
  TreeNode,
  MindmapAst,
  WbsAst,
} from './tree.js';

export type {
  WeekdayName,
  GanttTask,
  GanttAst,
  GanttLink,
  GanttMoment,
  GanttResourceAssignment,
} from './gantt.js';

export type { DataNode } from './data.js';
export type { JsonAst } from './json.js';

export type { YamlAst } from './yaml.js';

export type {
  TimingTrackKind,
  TimingTrack,
  TimingEvent,
  TimingAst,
} from './timing.js';

export type { EbnfRule, EbnfNote, EbnfAst, GrammarExpr, RegexAst } from './grammar.js';

export type {
  NwdiagNode,
  NwdiagNetwork,
  NwdiagAst,
} from './nwdiag.js';

export type { SaltWidget, SaltAst } from './salt.js';
export type { DotAst, DotAttrs, DotCluster, DotEdge, DotHtml, DotNode } from './dot.js';
export type { ChronologyAst, ChronologyEvent } from './chronology.js';
export type { DitaaAst } from './ditaa.js';
export type { MathAst, MathClass, MathFont, MathNode } from './math.js';
