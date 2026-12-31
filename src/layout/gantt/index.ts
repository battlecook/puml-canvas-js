/** Gantt charts: a table of dates, a calendar, and a row for every task. */
import type { GanttAst, GanttLink, GanttTask } from '../../ast/gantt.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { linked } from '../common/links.js';
import { resolveStyle, type BlockStyle } from '../../parser/common/style-block.js';
import { creoleBlock, type BlockLook } from '../common/block.js';
import { decoratePage } from '../common/page.js';
import { translateShapes } from '../common/shapes.js';
import { emptyTree, pageColor } from '../tree/node.js';
import { namesFor, weekNumber } from './calendar.js';
import { schedule, weekdayOf } from './schedule.js';

const DAY = 86400000;
const GRID = '#C0C0C0';
const INK = '#181818';
/** Width of a day at each scale. */
const DAY_W = { daily: 16, weekly: 4, monthly: 16 / 15, quarterly: 0.4, yearly: 4 / 15 };
const MARGIN = 20;
/** Days a chart shows at most. */
const LONGEST = 15000;

const line = (x1: number, y1: number, x2: number, y2: number, stroke = GRID, more: Style = {}): Shape =>
  ({ type: 'line', x1, y1, x2, y2, style: { stroke, strokeWidth: 1, ...more } });
const box = (x: number, y: number, w: number, h: number, style: Style): Shape => ({ type: 'rect', x, y, w, h, style });
const drawn = (color: string | undefined): boolean => color !== 'none';

interface Bar {
  task: GanttTask;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Half of a milestone. */
  r?: number;
}

interface Row {
  tasks: GanttTask[];
  y: number;
  h: number;
}

export function layoutGantt(ast: GanttAst): Scene {
  if (ast.tasks.length === 0 && ast.separators.length === 0) return emptyTree('gantt');
  const rules = ast.styles ?? [];
  const styleOf = (...tags: string[]): BlockStyle => resolveStyle(rules, { tags: ['ganttdiagram', ...tags] });
  const [taskStyle, stoneStyle, noteStyle, arrowStyle, timeline, closedStyle, markerStyle] = [
    styleOf('task'), styleOf('milestone'), styleOf('note'), styleOf('arrow'), styleOf('timeline'), styleOf('closed'), styleOf('verticalseparator'),
  ];
  const [undone, unstarted] = [styleOf('undone'), styleOf('unstarted', 'task')];
  const look = (style: BlockStyle, size: number): BlockLook => ({
    size: style.fontSize ?? size, ...(style.text ? { color: style.text } : {}), ...(style.fontFamily ? { family: style.fontFamily } : {}),
    ...(style.bold ? { bold: true } : {}), ...(style.italic ? { italic: true } : {}),
  });
  const grid = timeline.stroke ?? GRID;
  const ink = timeline.text ?? '#000';

  const plan = schedule(ast);
  const names = namesFor(ast.language);
  const { epoch, dated } = plan;
  const at = (day: number): number => epoch + day * DAY;
  const slotOf = (t: GanttTask) => plan.slots.get(t.id)!;

  // The days to show.
  const print = ast.print && dated ? [plan.dayOf(ast.print.from), plan.dayOf(ast.print.to) + 1] : undefined;
  const ranges = dated ? [...ast.coloredRanges, ...ast.namedRanges] : [];
  let [first, end] = [0, 1];
  for (const t of ast.tasks) {
    first = Math.min(first, slotOf(t).start);
    end = Math.max(end, Math.ceil(slotOf(t).stop));
  }
  for (const r of ranges) end = Math.max(end, plan.dayOf(r.to) + 1);
  if (print) [first, end] = [print[0]!, Math.max(print[1]!, print[0]! + 1)];
  end = Math.min(end, first + LONGEST);
  const scale = dated ? ast.calendar : 'daily';
  const dayW = DAY_W[scale] * (ast.zoom ?? 1);

  // The table on the left. Shared rows show the first task.
  const row0 = new Map<string, Row>();
  const items: Array<Row | { separator: number }> = [];
  const byId = new Map(ast.tasks.map((t) => [t.id, t]));
  const ownerOf = (task: GanttTask): GanttTask => {
    const seen = new Set<GanttTask>();
    let t = task;
    while (t.sameRowAs && byId.has(t.sameRowAs) && !seen.has(t)) {
      seen.add(t);
      t = byId.get(t.sameRowAs)!;
    }
    return seen.has(t) ? task : t;
  };
  const owners = new Map(ast.tasks.map((t) => [t, ownerOf(t)]));
  const separate = (count: number): void => ast.separators.forEach((s, i) => { if (s.after === count) items.push({ separator: i }); });
  ast.tasks.forEach((t, i) => {
    separate(i);
    if (owners.get(t) !== t) return;
    const row: Row = { tasks: [t, ...ast.tasks.filter((o) => o !== t && owners.get(o) === t)], y: 0, h: 0 };
    for (const one of row.tasks) row0.set(one.id, row);
    items.push(row);
  });
  separate(ast.tasks.length);
  const rows = items.filter((i): i is Row => 'tasks' in i);

  const moment = (time: number, last: boolean): string => {
    const day = last ? Math.ceil(time) - 1 : time;
    const hours = last ? Math.round((time - day) * 24) % 24 : 0;
    const clock = hours ? ` ${String(hours).padStart(2, '0')}:00` : '';
    return (dated ? names.date(at(day)) : `Day ${day + 1}`) + clock;
  };
  const span = (days: number): string => {
    const hours = Math.round((days % 1) * 24);
    const whole = Math.floor(days) + (hours === 24 ? 1 : 0);
    return [...(whole || !hours ? [names.words.days(whole)] : []), ...(hours % 24 ? [`${hours} hour${hours === 1 ? '' : 's'}`] : [])].join(', ');
  };
  const small: BlockLook = { size: 10, color: ink };
  const cells = [
    [names.words.start, ...rows.map((r) => moment(slotOf(r.tasks[0]!).start, false))],
    [names.words.end, ...rows.map((r) => moment(slotOf(r.tasks[0]!).stop, true))],
    [names.words.duration, ...rows.map((r) => span(slotOf(r.tasks[0]!).stop - slotOf(r.tasks[0]!).start))],
  ].map((column) => column.map((text) => creoleBlock(text, small)));
  const edges = [0];
  for (const column of cells) edges.push(edges[edges.length - 1]! + Math.max(...column.map((c) => c.w)) + 10);

  const left = edges[3]!;
  const X = (day: number): number => left + (day - first) * dayW;
  const right = X(end);

  // Names of tasks, and how high the rows are.
  const textOf = (t: GanttTask): string => t.name + (ast.hideResourceNames ? '' : (t.resources ?? [])
    .map((r) => ` {${r.name}${r.percent === undefined ? '' : `:${r.percent}%`}}`).join(''));
  const labels = new Map(ast.tasks.map((t) => [t, creoleBlock(textOf(t), look(t.isMilestone ? stoneStyle : taskStyle, 11))]));
  const notes = new Map(ast.tasks.filter((t) => t.note !== undefined).map((t) => [t, creoleBlock(t.note!, look(noteStyle, 9))]));

  const named = dated && ast.namedRanges.length > 0 ? 16 : 0;
  const plainHead = !dated ? 16 : { daily: 39, weekly: 27, monthly: 30, quarterly: 30, yearly: 17 }[scale];
  const top = plainHead + named;

  // Rows from top to bottom. A row moves on when it would run into a note.
  const back: Shape[] = [];
  const front: Shape[] = [];
  const texts: Shape[] = [];
  const bars = new Map<string, Bar>();
  const taken: Array<{ x1: number; x2: number; y1: number; y2: number }> = [];
  let y = top;
  let bottom = top;
  let far = right;
  const free = (x1: number, x2: number, h: number): number => {
    let to = y;
    for (let moved = true; moved;) {
      moved = false;
      for (const n of taken) if (x1 < n.x2 && x2 > n.x1 && to < n.y2 && to + h > n.y1) [to, moved] = [n.y2, true];
    }
    return to;
  };

  for (const item of items) {
    if ('separator' in item) {
      const separator = ast.separators[item.separator]!;
      const style = separator.styles ? resolveStyle(separator.styles, { tags: ['ganttdiagram', 'separator'] }) : styleOf('separator');
      const [margin, padding] = [style.margin ?? 5, style.padding ?? 5];
      const label = creoleBlock(separator.text, look(style, 11));
      const h = label.h + padding * 2;
      y = free(left, right, h + margin * 2) + margin;
      if (style.fill) back.push(box(left, y, right - left, h, { fill: style.fill, stroke: 'none' }));
      const middle = y + h / 2;
      const gap = Math.min(5, padding);
      const stroke = style.stroke ?? INK;
      const width = { strokeWidth: style.strokeWidth ?? 1 };
      if (separator.text) {
        if (padding > 0) front.push(line(left, middle, left + padding, middle, stroke, width));
        texts.push(...label.draw(left + padding + gap, middle - label.h / 2));
        const after = left + padding + gap * 2 + label.w;
        if (after < right) front.push(line(after, middle, right, middle, stroke, width));
      } else front.push(line(left, middle, right, middle, stroke, width));
      y += h + margin;
      bottom = Math.max(bottom, y);
      continue;
    }
    item.h = Math.max(...item.tasks.map((t) => labels.get(t)!.h)) + 4;
    const placed = item.tasks.flatMap((task) => {
      const slot = slotOf(task);
      if (slot.stop <= first || slot.start >= end) return [];
      const label = labels.get(task)!;
      if (task.isMilestone) {
        const r = Math.max(4, Math.floor((stoneStyle.fontSize ?? 11) - 1) / 2);
        const x = (X(slot.start) + X(slot.start + 1)) / 2;
        return [{ bar: { task, x: x - r, y: 0, w: r * 2, h: r * 2, r }, label, tx: x + r + 3 }];
      }
      const x = X(Math.max(slot.start, first)) + (slot.start >= first ? 2 : 0);
      const x2 = X(Math.min(slot.stop, end)) - (slot.stop <= end ? 2 : 0);
      const w = Math.max(1, x2 - x);
      return [{ bar: { task, x, y: 0, w, h: label.h }, label, tx: label.w + 8 <= w ? x + 4 : x + w + 4 }];
    });
    const reach = (p: (typeof placed)[number]): number => Math.max(p.bar.x + p.bar.w, p.tx + p.label.w);
    item.y = placed.length > 0
      ? free(Math.min(...placed.map((p) => p.bar.x)), Math.max(...placed.map(reach)), item.h) : free(left, left, item.h);
    y = item.y + item.h;
    bottom = Math.max(bottom, y);
    for (const p of placed) {
      p.bar.y = item.y + 2;
      bars.set(p.bar.task.id, p.bar);
      texts.push(...p.label.draw(p.tx, p.bar.y));
      far = Math.max(far, reach(p));
      const note = notes.get(p.bar.task);
      if (!note) continue;
      const [nx, ny, nw, nh] = [X(Math.max(slotOf(p.bar.task).start, first)), item.y + item.h, note.w + 21, note.h + 10];
      const paper = { fill: noteStyle.fill ?? '#FEFFDD', stroke: noteStyle.stroke ?? INK, strokeWidth: noteStyle.strokeWidth ?? 0.5 };
      back.push(
        { type: 'polygon', points: [[nx, ny], [nx, ny + nh], [nx + nw, ny + nh], [nx + nw, ny + 10], [nx + nw - 10, ny]], style: paper },
        { type: 'polyline', points: [[nx + nw - 10, ny], [nx + nw - 10, ny + 10], [nx + nw, ny + 10]], style: { ...paper, fill: 'none' } },
        ...note.draw(nx + 6, ny + 5),
      );
      taken.push({ x1: nx, x2: nx + nw, y1: ny, y2: ny + nh });
      bottom = Math.max(bottom, ny + nh);
      far = Math.max(far, nx + nw);
    }
  }

  const steps = calendarSteps(scale, dated, first, end, at, ast.weekRule?.first ?? 'monday');
  if (!ast.hideResourceFootbox) {
    for (const name of new Set(ast.tasks.flatMap((t) => (t.resources ?? []).map((r) => r.name)))) {
      texts.push(...creoleBlock(name, { size: 13, family: 'serif' }).draw(left, bottom));
      front.push(line(left, bottom + 15.133, right, bottom + 15.133, '#000'));
      for (const [from, to] of steps) {
        let load = 0;
        for (let d = from; d < to; d++) load = Math.max(load, plan.load(name, d));
        if (load === 0) continue;
        const number = creoleBlock(String(load), { size: 9, family: 'serif', ...(load > 100 ? { color: '#FF0000' } : {}) });
        texts.push(...number.draw((X(from) + X(to) - number.w) / 2, bottom + 16));
      }
      bottom += 32;
    }
  }

  // Coloured days, one block for neighbours that look the same.
  const days: Shape[] = [];
  const paint = new Map<number, string>();
  const shade = closedStyle.fill ?? '#F1E5E5';
  if (dated) {
    for (let d = first; d < end; d++) if (!plan.isOpen(d)) paint.set(d, shade);
    for (const r of ast.coloredRanges) for (let d = Math.max(first, plan.dayOf(r.from)); d <= plan.dayOf(r.to) && d < end; d++) paint.set(d, r.color);
  }
  const now = ast.today && (ast.today.day ?? (dated ? plan.dayOf(ast.today.date!) : undefined));
  if (now !== undefined && now >= first && now < end && ast.today?.color) paint.set(now, ast.today.color);
  for (let d = first; d < end; d++) {
    const color = paint.get(d);
    if (!color || !drawn(color)) continue;
    const from = d;
    while (d + 1 < end && paint.get(d + 1) === color) d++;
    days.push(box(X(from), top, X(d + 1) - X(from), bottom - top, { fill: color, stroke: 'none' }));
  }

  // The calendar.
  const header: Shape[] = [];
  const text = (content: string, x: number, by: number, size: number, bold: boolean, color = ink): void => {
    if (drawn(color)) header.push(...creoleBlock(content, { size, bold, color }).draw(x, by));
  };
  const width = (content: string, size: number, bold: boolean): number => creoleBlock(content, { size, bold }).w;
  /** The longest of some texts that fits between two places, in the middle; the last one when none does. */
  const middle = (choices: string[], x1: number, x2: number, by: number, size: number, bold: boolean, strict = false): void => {
    const fit = choices.find((c) => width(c, size, bold) <= x2 - x1);
    if (!fit && strict) return;
    const content = fit ?? choices[choices.length - 1]!;
    text(content, fit ? (x1 + x2 - width(content, size, bold)) / 2 : x1, by, size, bold);
    far = Math.max(far, (fit ? 0 : x1 + width(content, size, bold)));
  };
  const rule = (x1: number, y1: number, x2: number, y2: number): void => { if (drawn(grid)) header.push(line(x1, y1, x2, y2, grid)); };
  const months = groups(first, end, (d) => new Date(at(d)).toISOString().slice(0, 7));
  const quarters = groups(first, end, (d) => `${new Date(at(d)).getUTCFullYear()} ${Math.floor(new Date(at(d)).getUTCMonth() / 3)}`);
  const years = groups(first, end, (d) => String(new Date(at(d)).getUTCFullYear()));
  const foot = !ast.hideFootbox;
  let height: number;

  const monthsAt = (by: number, form: 'long' | 'short'): void => {
    for (const [a, b] of months) {
      const month = names.month(at(a), form);
      middle([`${month} ${new Date(at(a)).getUTCFullYear()}`, month, names.month(at(a), 'short')], X(a), X(b), by, 12, true);
    }
  };
  const fences = (all: Array<[number, number]>, y1: number, y2: number): void => {
    for (const [a] of all) rule(X(a), y1, X(a), y2);
    rule(right, y1, right, y2);
  };
  if (timeline.fill && drawn(timeline.fill)) header.push(box(left, 0, right - left, top, { fill: timeline.fill, stroke: 'none' }));
  const footH = !dated ? 16 : { daily: 41.969, weekly: 17.969, monthly: 34.266, quarterly: 34.266, yearly: 17 }[scale];
  if (foot && timeline.fill && drawn(timeline.fill)) header.push(box(left, bottom, right - left, footH, { fill: timeline.fill, stroke: 'none' }));

  if (!dated || scale === 'daily') {
    const numbers = (by: number): void => {
      for (let d = first; d < end; d++) {
        const content = dated ? String(new Date(at(d)).getUTCDate()) : String(d + 1);
        text(content, X(d + 0.5) - width(content, 10, false) / 2, by, 10, false, plan.isOpen(d) ? ink : closedStyle.text ?? '#989898');
      }
    };
    if (dated) {
      const weekdays = (by: number): void => {
        for (let d = first; d < end; d++) {
          const content = names.weekday(at(d));
          text(content, X(d + 0.5) - width(content, 10, false) / 2, by, 10, false, plan.isOpen(d) ? ink : closedStyle.text ?? '#989898');
        }
      };
      monthsAt(0, 'long');
      weekdays(14);
      numbers(26);
      if (foot) {
        weekdays(bottom);
        numbers(bottom + 14);
        monthsAt(bottom + 27, 'long');
      }
      for (let d = first; d <= end; d++) rule(X(d), top, X(d), bottom);
      rule(left, top, right, top);
      rule(left, bottom, right, bottom);
    } else {
      for (let d = first; d <= end; d++) rule(X(d), 6, X(d), bottom + (foot ? 8 : 0));
      numbers(0);
      if (foot) numbers(bottom + 3);
    }
    height = bottom + (foot ? footH : 0) + 1;
  } else if (scale === 'weekly') {
    fences(months, 0, 16);
    monthsAt(0, 'short');
    let number = ast.weeks?.from;
    for (const [a, b] of steps) {
      const starts = weekdayOf(at(a)) === (ast.weekRule?.first ?? 'monday');
      if (a > first) rule(X(a), 16, X(a), bottom);
      if (!starts) continue;
      const content = ast.weeks?.dates ? String(new Date(at(a)).getUTCDate())
        : String(number !== undefined ? number++ : weekNumber(at(a), ast.weekRule?.minDays ?? 4));
      if (5 + width(content, 10, false) <= X(b) - X(a)) text(content, X(a) + 5, 16, 10, false);
    }
    rule(left, 16, left, bottom);
    rule(right, 16, right, bottom);
    for (const by of [0, 16, top, bottom]) rule(left, by, right, by);
    if (foot) {
      fences(months, bottom, bottom + 16);
      monthsAt(bottom, 'short');
      rule(left, bottom + footH, right, bottom + footH);
    }
    height = bottom + (foot ? footH : 0) + 1;
  } else if (scale === 'yearly') {
    const band = (by: number): void => {
      fences(years, by, by + 16);
      for (const [a, b] of years) middle([String(new Date(at(a)).getUTCFullYear())], X(a), X(b), by, 14, true, true);
    };
    band(0);
    for (const by of [0, plainHead, top, bottom]) rule(left, by, right, by);
    if (foot) {
      band(bottom);
      rule(left, bottom + 17, right, bottom + 17);
    }
    height = bottom + (foot ? 17 : 0) + 1;
  } else {
    const yearBand = (by: number): void => {
      fences(years, by, by + 16);
      for (const [a, b] of years) middle([String(new Date(at(a)).getUTCFullYear())], X(a), X(b), by, 12, true);
    };
    const partBand = (by: number): void => {
      const parts = scale === 'monthly' ? months : quarters;
      fences(parts, by, by + 14);
      for (const [a, b] of parts) {
        middle(scale === 'monthly' ? [names.month(at(a), 'long'), names.month(at(a), 'short')]
          : [`Q${Math.floor(new Date(at(a)).getUTCMonth() / 3) + 1}`], X(a), X(b), by, 10, false);
      }
    };
    yearBand(0);
    partBand(16);
    for (const by of [0, 16, plainHead, bottom]) rule(left, by, right, by);
    if (foot) {
      partBand(bottom);
      yearBand(bottom + 15.969);
      rule(left, bottom + 15.969, right, bottom + 15.969);
      rule(left, bottom + footH, right, bottom + footH);
    }
    height = bottom + (foot ? footH : 0) + 1;
  }
  if (named) {
    for (const r of ast.namedRanges) {
      const day = Math.max(first, plan.dayOf(r.from));
      if (day >= end || plan.dayOf(r.to) < first) continue;
      const label = creoleBlock(r.label, { size: 12, color: ink });
      if (drawn(ink)) header.push(...label.draw(X(day), plainHead));
      far = Math.max(far, X(day) + label.w - MARGIN + 1);
    }
  }

  const table: Shape[] = [];
  if (drawn(grid)) {
    for (const by of [0, top, bottom]) table.push(line(0, by, left, by, grid));
    for (const x of edges) table.push(line(x, 0, x, bottom, grid));
  }
  if (drawn(ink)) {
    cells.forEach((column, i) => column.forEach((cell, j) => {
      const row = rows[j - 1];
      table.push(...cell.draw(edges[i]! + 5, row ? row.y + (row.h - cell.h) / 2 : (top - cell.h) / 2));
    }));
  }

  // Bars, with gaps on days without work.
  const shapes: Shape[] = [];
  const starts: Array<{ at: number; url: string | undefined }> = [];
  for (const bar of bars.values()) {
    const { task } = bar;
    starts.push({ at: shapes.length, url: task.url });
    if (bar.r) {
      const [cx, cy, r] = [bar.x + bar.r, bar.y + bar.r, bar.r];
      const fill = task.deleted ? '#FFFFFF' : task.color ?? stoneStyle.fill ?? '#000';
      shapes.push({
        type: 'polygon', points: [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]],
        style: { fill, stroke: task.lineColor ?? stoneStyle.stroke ?? '#000', strokeWidth: 1 },
      });
      continue;
    }
    const slot = slotOf(task);
    const base = task.completed === 0 ? unstarted : taskStyle;
    const border = task.deleted ? '#000' : task.lineColor ?? task.color ?? base.stroke ?? INK;
    const fill = task.deleted ? '#FFFFFF' : task.color ?? base.fill ?? '#E2E2F0';
    const done = task.deleted ? 100 : task.completed ?? 100;
    const split = bar.x + (bar.w * done) / 100;
    const [y1, y2, x2] = [bar.y, bar.y + bar.h, bar.x + bar.w];
    const pen = { strokeWidth: taskStyle.strokeWidth ?? 1 };
    const pieces = groups(Math.max(first, slot.start), Math.min(end, Math.ceil(slot.stop)), (d) => String(plan.rests(task, d)))
      .map(([a, b]) => ({ x1: Math.max(bar.x, X(a)), x2: Math.min(x2, X(b)), rests: plan.rests(task, a) }));
    const whole = pieces.every((p) => !p.rests) || pieces.every((p) => p.rests);
    for (const p of whole ? [{ x1: bar.x, x2, rests: false }] : pieces) {
      if (p.rests) {
        if (p.x2 - p.x1 > 6) for (const by of [y1, y2]) shapes.push(line(p.x1 + 3, by, p.x2 - 3, by, border, { ...pen, strokeDasharray: '2,3' }));
        continue;
      }
      if (split > p.x1) shapes.push(box(p.x1, y1, Math.min(split, p.x2) - p.x1, bar.h, { fill, stroke: 'none' }));
      if (split < p.x2) shapes.push(box(Math.max(split, p.x1), y1, p.x2 - Math.max(split, p.x1), bar.h, { fill: undone.fill ?? '#FFFFFF', stroke: 'none' }));
      const [opens, closes] = [p.x1 <= bar.x && slot.start >= first, p.x2 >= x2 && slot.stop <= end];
      if (opens && closes) shapes.push(box(p.x1, y1, p.x2 - p.x1, bar.h, { fill: 'none', stroke: border, ...pen }));
      else if (opens || closes) {
        const [near, away] = opens ? [p.x1, p.x2] : [p.x2, p.x1];
        shapes.push({ type: 'polyline', points: [[away, y1], [near, y1], [near, y2], [away, y2]], style: { fill: 'none', stroke: border, ...pen } });
      } else for (const by of [y1, y2]) shapes.push(line(p.x1, by, p.x2, by, border, pen));
    }
  }

  starts.forEach(({ at, url }, i) => {
    const end = starts[i + 1]?.at ?? shapes.length;
    shapes.splice(at, end - at, ...linked(shapes.slice(at, end), url));
  });

  for (const at of ast.markers) {
    const day = plan.boundary(at);
    if (day >= first && day <= end) {
      front.push(line(X(day), plainHead, X(day), bottom, markerStyle.stroke ?? '#000', {
        strokeWidth: markerStyle.strokeWidth ?? 2, strokeDasharray: markerStyle.dash ?? '2,2',
      }));
    }
  }
  const arrows = ast.links.flatMap((link) => {
    const [a, b] = [bars.get(link.from), bars.get(link.to)];
    return a && b && a !== b ? arrow(link, a, b, arrowStyle) : [];
  });

  const page = ast.page ?? {};
  const [above, below] = [page.title || page.header ? 10 : 0, page.legend || page.caption || page.footer ? 8 : 0];
  const scene: Scene = {
    width: far + MARGIN, height: height + above + below, background: pageColor(rules, 'gantt', ast.background),
    children: [...table, ...days, ...header, ...arrows, ...back, ...shapes, ...front, ...texts],
  };
  if (above) translateShapes(scene.children, 0, above);
  return decoratePage(scene, ast.page);
}

/** Runs of days for which a key stays the same, as [from, to). */
function groups(from: number, to: number, key: (day: number) => string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let before: string | undefined;
  for (let d = from; d < to; d++) {
    const k = key(d);
    if (k === before) out[out.length - 1]![1] = d + 1;
    else out.push([d, d + 1]);
    before = k;
  }
  return out;
}

/** The columns loads are given for: days, weeks, months, quarters or years. */
function calendarSteps(scale: GanttAst['calendar'], dated: boolean, first: number, end: number, at: (d: number) => number, weekStart: string): Array<[number, number]> {
  if (!dated || scale === 'daily') return groups(first, end, String);
  const date = (d: number): Date => new Date(at(d));
  if (scale === 'weekly') {
    let week = 0;
    return groups(first, end, (d) => String(weekdayOf(at(d)) === weekStart ? ++week : week));
  }
  if (scale === 'monthly') return groups(first, end, (d) => date(d).toISOString().slice(0, 7));
  if (scale === 'quarterly') return groups(first, end, (d) => `${date(d).getUTCFullYear()} ${Math.floor(date(d).getUTCMonth() / 3)}`);
  return groups(first, end, (d) => String(date(d).getUTCFullYear()));
}

function arrow(link: GanttLink, a: Bar, b: Bar, style: BlockStyle): Shape[] {
  const stroke = link.color ?? style.stroke ?? INK;
  const dash = link.line === 'dashed' ? '7,7' : link.line === 'dotted' ? '1,3' : style.dash;
  const middle = (bar: Bar): number => bar.y + bar.h / 2;
  const [y1, y2] = [middle(a), middle(b)];
  /** Direction the arrow arrives in, and its tip. */
  const dir = link.toEdge === 'start' ? 1 : -1;
  const target = link.toEdge === 'start' ? b.x : b.x + b.w;
  const [tip, neck] = [target - dir * 2, target - dir * 5];
  let points: Array<[number, number]>;
  if (link.fromEdge === link.toEdge) {
    // Around the outside, from the same edge of both.
    const from = a.r ? a.x + a.r - dir * 3 : link.fromEdge === 'start' ? a.x : a.x + a.w;
    const edge = link.fromEdge === 'start' ? a.x : a.x + a.w;
    const x = dir > 0 ? Math.min(edge, target) - 10 : Math.max(edge, target) + 10;
    points = [[from, y1], [x, y1], [x, y2], [neck, y2]];
  } else {
    const edge = link.fromEdge === 'end' ? a.x + a.w : a.x;
    const from = a.r ? a.x + a.r : edge - dir * Math.min(6, a.w / 2);
    if (a.y === b.y) points = [[edge, y1], [neck, y2]];
    else if ((neck - from) * dir >= 0) points = [[from, a.r ? y1 : y2 > y1 ? a.y + a.h : a.y], [from, y2], [neck, y2]];
    else {
      // The target is behind: leave forwards and turn between the rows.
      const between = y2 > y1 ? a.y + a.h + 4.8 : a.y - 4.8;
      const out = (a.r ? from : edge) + dir * (a.r ? 3 : 6);
      points = [[a.r ? from : edge, y1], [out, y1], [out, between], [target - dir * 10, between], [target - dir * 10, y2], [neck, y2]];
    }
  }
  return [
    {
      type: 'polyline', points,
      style: { fill: 'none', stroke, strokeWidth: link.line === 'bold' ? 2 : style.strokeWidth ?? 1.5, ...(dash ? { strokeDasharray: dash } : {}) },
    },
    { type: 'polygon', points: [[tip - dir * 4, y2 - 4], [tip, y2], [tip - dir * 4, y2 + 4]], style: { fill: stroke, stroke, strokeWidth: 1 } },
  ];
}
