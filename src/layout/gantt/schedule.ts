/** When the tasks of a project take place, counted in days from its start. */
import type { GanttAst, GanttDuration, GanttMoment, GanttRange, GanttTask, WeekdayName } from '../../ast/gantt.js';

const DAY = 86400000;
/** Days a search for working time goes on; past this the calendar is taken as open. */
const LIMIT = 40000;
const WEEKDAYS: WeekdayName[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export interface Slot {
  /** First day. */
  start: number;
  /** Where the work stops: the day after the last, or a time within the last. */
  stop: number;
}

export interface Schedule {
  /** Whether days have dates. */
  dated: boolean;
  /** Milliseconds of day 0. */
  epoch: number;
  slots: Map<string, Slot>;
  dayOf(iso: string): number;
  isOpen(day: number): boolean;
  /** Whether work on a task rests on a day. */
  rests(task: GanttTask, day: number): boolean;
  /** Share of a resource used on a day, in percent. */
  load(name: string, day: number): number;
  /** The day a line at this moment is in front of. */
  boundary(at: GanttMoment): number;
}

export const weekdayOf = (ms: number): WeekdayName => WEEKDAYS[new Date(ms).getUTCDay()]!;

export function schedule(ast: GanttAst): Schedule {
  const dates = [
    ...ast.tasks.flatMap((t) => [...t.starts, ...t.ends].map((m) => m.date)),
    ...[...ast.coloredRanges, ...ast.namedRanges].map((r) => r.from),
  ].filter((d): d is string => d !== undefined).sort();
  const first = ast.startDate || dates[0];
  const dated = first !== undefined;
  const epoch = first ? Date.parse(first) : 0;
  const dayOf = (iso: string): number => Math.round((Date.parse(iso) - epoch) / DAY);

  const within = (ranges: GanttRange[]): ((day: number) => boolean) => {
    const spans = ranges.map((r) => [dayOf(r.from), dayOf(r.to)] as const);
    return (day) => spans.some(([a, b]) => day >= a && day <= b);
  };
  const closed = within(ast.closedRanges);
  const opened = within(ast.openRanges);
  const isOpen = (day: number): boolean => !dated || opened(day)
    || !(closed(day) || ast.closedDays.includes(weekdayOf(epoch + day * DAY)));
  const week = Math.max(1, dated ? 7 - ast.closedDays.length : 7);
  const length = (d: GanttDuration): number => d.days + (d.weeks ?? 0) * week;

  const pauses = new Map(ast.tasks.map((t) => [t, new Set(t.pauses ?? [])]));
  const rests = (task: GanttTask, day: number): boolean => {
    if (!isOpen(day)) return true;
    const own = pauses.get(task)!;
    const ms = epoch + day * DAY;
    return dated && own.size > 0 && (own.has(weekdayOf(ms)) || own.has(new Date(ms).toISOString().slice(0, 10)));
  };
  const away = new Map<string, (day: number) => boolean>();
  for (const name of new Set(ast.resourcesOff.map((r) => r.name))) away.set(name, within(ast.resourcesOff.filter((r) => r.name === name)));
  /** Days of work that get done in one day. */
  const pace = (task: GanttTask, day: number): number => {
    if (rests(task, day)) return 0;
    if (!task.resources?.length) return 1;
    return task.resources.reduce((sum, r) => sum + (away.get(r.name)?.(day) ? 0 : (r.percent ?? 100) / 100), 0);
  };
  /** Go on from a day until the work is done. */
  const run = (task: GanttTask, from: number, step: 1 | -1, work: number): { near: number; far: number; part: number } => {
    let day = from;
    for (let n = 0; n < LIMIT && pace(task, day) === 0; n++) day += step;
    if (pace(task, day) === 0) return { near: from, far: from + step * (Math.ceil(work) - 1), part: 1 };
    const near = day;
    for (let left = work, n = 0; ; day += step, n++) {
      const done = pace(task, day);
      if (left <= done + 1e-9 || n > LIMIT) return { near, far: day, part: done > 0 ? Math.min(1, left / done) : 1 };
      left -= done;
    }
  };

  const slots = new Map<string, Slot>();
  const byId = new Map(ast.tasks.map((t) => [t.id, t]));
  const busy = new Set<string>();

  /** Move a day by the time a moment is away from its edge. */
  const shifted = (day: number, at: GanttMoment): number => {
    if (!at.shift) return day;
    const step = at.shift.before ? -1 : 1;
    if (!at.shift.working) return day + step * length(at.shift);
    let on = day;
    for (let left = length(at.shift), n = 0; left > 0 && n < LIMIT; n++) {
      on += step;
      if (isOpen(on)) left--;
    }
    return on;
  };
  /** A moment as the first or the last day of a task that starts, ends or happens then. */
  const resolve = (at: GanttMoment, as: 'start' | 'end' | 'happens'): number | undefined => {
    if (at.date) return shifted(dayOf(at.date), at);
    if (at.day !== undefined) return shifted(at.day, at);
    const other = byId.get(at.task ?? '');
    if (!other) return undefined;
    const slot = place(other);
    if (!slot) return undefined;
    if (at.edge === 'start') return shifted(as === 'end' ? slot.start - 1 : slot.start, at);
    const lastDay = Math.ceil(slot.stop) - 1;
    // Working days are counted from the last day itself.
    return shifted(as === 'start' && !at.shift?.working ? lastDay + 1 : lastDay, at);
  };
  const latest = (all: GanttMoment[], as: 'start' | 'end' | 'happens'): number | undefined => {
    const days = all.map((m) => resolve(m, as)).filter((d): d is number => d !== undefined);
    return days.length > 0 ? Math.max(...days) : undefined;
  };

  function place(task: GanttTask): Slot | undefined {
    const known = slots.get(task.id);
    if (known) return known;
    // A task that waits for itself does not wait.
    if (busy.has(task.id)) return undefined;
    busy.add(task.id);
    const slot = compute(task);
    busy.delete(task.id);
    slots.set(task.id, slot);
    return slot;
  }
  function compute(task: GanttTask): Slot {
    if (task.isMilestone) {
      const day = latest([...task.starts, ...task.ends], 'happens') ?? 0;
      return { start: day, stop: day + 1 };
    }
    const start = latest(task.starts, 'start');
    const end = latest(task.ends, 'end');
    if (start !== undefined && end !== undefined) return { start, stop: Math.max(start, end) + 1 };
    const work = Math.max(task.duration ? length(task.duration) : 1, 0.01);
    if (end !== undefined) return { start: run(task, end, -1, work).far, stop: end + 1 };
    const { near, far, part } = run(task, start ?? 0, 1, work);
    return { start: near, stop: far + part };
  }
  for (const t of ast.tasks) place(t);

  return {
    dated, epoch, slots, dayOf, isOpen, rests,
    load: (name, day) => (away.get(name)?.(day) ? 0 : ast.tasks.reduce((sum, t) => {
      const slot = slots.get(t.id)!;
      if (day < slot.start || day >= slot.stop || rests(t, day)) return sum;
      return sum + (t.resources ?? []).reduce((n, r) => n + (r.name === name ? r.percent ?? 100 : 0), 0);
    }, 0)),
    boundary: (at) => resolve(at, 'start') ?? 0,
  };
}
