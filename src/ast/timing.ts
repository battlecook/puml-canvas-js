import type { PageElements } from '../parser/common/page.js';
import type { BlockStyle } from '../parser/common/style-block.js';

export type TimingTrackKind =
  | 'robust'
  | 'concise'
  | 'binary'
  | 'clock'
  | 'rectangle'
  | 'analog';

export interface TimingTrack {
  id: string;
  name: string;
  kind: TimingTrackKind;
  /** Declared without a quoted name: PlantUML draws no name tag. */
  unnamed?: boolean;
  period?: number;
  /** `pulse N` / `offset N` of a clock. */
  pulse?: number;
  offset?: number;
  /** Explicit y-axis range for `analog` tracks (`between N and M`). */
  min?: number;
  max?: number;
  /** `ticks num on multiple N`. */
  ticks?: number;
  /** `is N pixels height`. */
  height?: number;
  /** States declared with `has`, top to bottom. */
  states?: Array<{ id: string; label: string }>;
  compact?: boolean;
  stereotype?: string;
}

export interface TimingEvent {
  time: number;
  trackId: string;
  /**
   * State name, or a number for `analog` tracks. `{hidden}` draws nothing,
   * `{-}` a flat line and `{a,b}` an undetermined state.
   */
  state: string | number;
  /** Optional inline annotation: `is state : note`. */
  note?: string;
  color?: string;
  lineColor?: string;
}

/** State before the first time point. */
export type TimingInitialState = Omit<TimingEvent, 'time'>;

export interface TimingScale {
  units: number;
  pixels: number;
}

export interface TimingMeasurement {
  track1?: string;
  time1: number;
  track2?: string;
  time2: number;
  label?: string;
}

export interface TimingMessage {
  from: string;
  time1: number;
  to: string;
  time2: number;
  label: string;
}

export interface TimingHighlight {
  time1: number;
  time2: number;
  caption?: string;
  color?: string;
  lineColor?: string;
}

export interface TimingNote {
  trackId: string;
  side: 'top' | 'bottom';
  time: number;
  text: string;
  color?: string;
}

/** Domain of the time axis. 'number' (default) or a date/clock domain. */
export type TimingDomain = 'number' | 'date' | 'clock';

export interface TimingAst {
  kind: 'timing';
  title: string;
  tracks: TimingTrack[];
  events: TimingEvent[];
  initialStates?: TimingInitialState[];
  /** Named time anchors resolved to numeric times. */
  anchors?: Record<string, number>;
  /** Optional scale directive: N time units = M pixels. */
  scale?: TimingScale;
  /** Domain hint for the axis ("date" → render via dateFormat). */
  domain?: TimingDomain;
  /** Format string for axis labels when domain is 'date'. */
  dateFormat?: string;
  /** Hide the time-axis row entirely. */
  hideTimeAxis?: boolean;
  /** Only label times that occur in the source. */
  manualTimeAxis?: boolean;
  /** Constraints: `WB@0 <-> @50 : {50 ms lag}`. */
  measurements?: TimingMeasurement[];
  messages?: TimingMessage[];
  highlights?: TimingHighlight[];
  notes?: TimingNote[];
  styles?: Record<string, BlockStyle>;
  /** Header, footer, caption and legend; the title is `title`. */
  page?: PageElements;
  parseError: string;
}
