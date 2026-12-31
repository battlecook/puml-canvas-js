import type { PageElements } from '../parser/common/page.js';
import type { StyleRule } from '../parser/common/style-block.js';

export type WeekdayName =
  | 'monday' | 'tuesday' | 'wednesday' | 'thursday'
  | 'friday' | 'saturday' | 'sunday';

/** An amount of time as written; a week has as many days as are open in one. */
export interface GanttDuration {
  days: number;
  weeks?: number;
}

/** A point in time: a date, a day of the project, or an edge of another task. */
export interface GanttMoment {
  /** ISO date. */
  date?: string;
  /** Days after the start of the project, from zero. */
  day?: number;
  /** Id of another task. */
  task?: string;
  edge?: 'start' | 'end';
  /** Time between the edge and this moment. */
  shift?: GanttDuration & { before?: boolean; working?: boolean };
}

export interface GanttResourceAssignment {
  name: string;
  /** Share of the resource, 100 when not given. */
  percent?: number;
}

export interface GanttTask {
  /** Alias of the task, or its name. */
  id: string;
  name: string;
  isMilestone: boolean;
  duration?: GanttDuration;
  /** The latest of these counts. */
  starts: GanttMoment[];
  ends: GanttMoment[];
  color?: string;
  lineColor?: string;
  /** Percentage that is done. */
  completed?: number;
  deleted?: boolean;
  resources?: GanttResourceAssignment[];
  /** Number of people, from `requires 2 people`. */
  people?: number;
  /** Dates and weekdays without work on this task. */
  pauses?: string[];
  /** Id of the task whose row is shared. */
  sameRowAs?: string;
  /** Text of a `note bottom`. */
  note?: string;
  url?: string;
}

/** An arrow between two tasks. */
export interface GanttLink {
  from: string;
  fromEdge: 'start' | 'end';
  to: string;
  toEdge: 'start' | 'end';
  color?: string;
  line?: 'dashed' | 'dotted' | 'bold';
}

export interface GanttRange {
  from: string;
  to: string;
}

export interface GanttSeparator {
  text: string;
  /** Number of tasks above it. */
  after: number;
  /** Style rules known at this line, when more follow later. */
  styles?: StyleRule[];
}

export interface GanttAst {
  kind: 'gantt';
  title: string;
  page?: PageElements;
  background?: string;
  styles?: StyleRule[];
  /** ISO date, empty for a project of numbered days. */
  startDate: string;
  calendar: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
  zoom?: number;
  /** Text above the weeks: numbers counted from here, or dates. */
  weeks?: { from?: number; dates?: boolean };
  /** First day of the week and days the first week of a year needs. */
  weekRule?: { first: WeekdayName; minDays: number };
  /** Part of the calendar to show. */
  print?: GanttRange;
  language?: string;
  closedDays: WeekdayName[];
  closedRanges: GanttRange[];
  openRanges: GanttRange[];
  coloredRanges: Array<GanttRange & { color: string }>;
  namedRanges: Array<GanttRange & { label: string }>;
  /** Days on which a resource is away, by its name. */
  resourcesOff: Array<GanttRange & { name: string }>;
  today?: { date?: string; day?: number; color?: string };
  tasks: GanttTask[];
  links: GanttLink[];
  separators: GanttSeparator[];
  /** Dotted vertical lines. */
  markers: GanttMoment[];
  hideFootbox?: boolean;
  hideResourceNames?: boolean;
  hideResourceFootbox?: boolean;
}
