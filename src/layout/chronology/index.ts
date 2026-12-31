/**
 * Events on a scale of time. PlantUML no longer documents or draws these, so
 * the look follows its Gantt charts: a scale above and below, and a diamond
 * with its name in a row for every event.
 */
import type { ChronologyAst } from '../../ast/chronology.js';
import type { Scene, Shape } from '../../scene/types.js';
import { resolveStyle } from '../../parser/common/style-block.js';
import { creoleBlock, type CreoleBlock } from '../common/block.js';
import { decoratePage } from '../common/page.js';
import { emptyTree, pageColor } from '../tree/node.js';

const [SECOND, MINUTE, HOUR, DAY] = [1000, 60000, 3600000, 86400000];
const STEPS = [
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500],
  ...[1, 2, 5, 10, 15, 30].map((n) => n * SECOND), ...[1, 2, 5, 10, 15, 30].map((n) => n * MINUTE),
  ...[1, 2, 3, 6, 12].map((n) => n * HOUR), ...[1, 2, 7, 14].map((n) => n * DAY),
];
const MONTHS = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600, 1200, 6000, 12000];
const WIDTH = 500;
const MOST_TICKS = 8;
const GRID = '#C0C0C0';
const ROW = 24;
const MARGIN = 10;

const two = (n: number, digits = 2): string => String(n).padStart(digits, '0');
const dateOf = (at: number): string => {
  const d = new Date(at);
  return `${two(d.getUTCFullYear(), 4)}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
};
const timeOf = (at: number, step: number): string => {
  const d = new Date(at);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}${step < MINUTE ? `:${two(d.getUTCSeconds())}` : ''}${step < SECOND ? `.${two(d.getUTCMilliseconds(), 3)}` : ''}`;
};

/** Round points in time from before `from` to after `to`. */
function ticksFor(from: number, to: number): { ticks: number[]; step: number } {
  // A single event gets a scale as fine as its own time.
  const span = to - from || (from % DAY === 0 ? DAY * 7 : MINUTE);
  const step = STEPS.find((s) => span / s <= MOST_TICKS);
  if (step) {
    const first = Math.floor(from / step);
    const last = Math.max(Math.ceil(to / step), first + 1);
    return { ticks: Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step), step };
  }
  const months = MONTHS.find((m) => span / (m * 30 * DAY) <= MOST_TICKS) ?? MONTHS[MONTHS.length - 1]!;
  const start = new Date(from);
  const at = Math.floor((start.getUTCFullYear() * 12 + start.getUTCMonth()) / months) * months;
  const ticks: number[] = [];
  for (let i = 0; i < 100 && (ticks.length < 2 || ticks[ticks.length - 1]! < to); i++) {
    const day = new Date(0);
    // Not `Date.UTC`, which takes the years up to 99 for 1900 to 1999.
    day.setUTCFullYear(Math.floor((at + i * months) / 12), (at + i * months) % 12, 1);
    ticks.push(day.getTime());
  }
  return { ticks, step: months * 30 * DAY };
}

export function layoutChronology(ast: ChronologyAst): Scene {
  if (ast.events.length === 0) return emptyTree('chronology');
  const rules = ast.styles ?? [];
  const styleOf = (tag: string): ReturnType<typeof resolveStyle> => resolveStyle(rules, { tags: ['chronologydiagram', tag] });
  const [stone, timeline] = [styleOf('milestone'), styleOf('timeline')];
  const text = (s: string, style: typeof stone, size: number, bold = false): CreoleBlock => creoleBlock(s, {
    size: style.fontSize ?? size, linesOnly: true, ...(style.text ? { color: style.text } : {}),
    ...(style.fontFamily ? { family: style.fontFamily } : {}), ...(bold || style.bold ? { bold: true } : {}), ...(style.italic ? { italic: true } : {}),
  });
  const events = [...ast.events].sort((a, b) => a.at - b.at);
  const { ticks, step } = ticksFor(events[0]!.at, events[events.length - 1]!.at);
  const [from, to] = [ticks[0]!, ticks[ticks.length - 1]!];
  const marks = ticks.map((t) => text(step < DAY ? timeOf(t, step) : dateOf(t), timeline, 11));
  const wide = Math.max(WIDTH, ...marks.map((m) => (m.w + 12) * (ticks.length - 1)));
  const left = MARGIN + marks[0]!.w / 2;
  const at = (t: number): number => left + ((t - from) / (to - from)) * wide;

  // The date stands once over the scale, and again where a new day begins.
  const days = step < DAY ? ticks.flatMap((t, i) =>
    (i === 0 || dateOf(t) !== dateOf(ticks[i - 1]!) ? [{ x: at(t), block: text(dateOf(t), timeline, 12, true) }] : [])) : [];
  const dayH = days.length > 0 ? days[0]!.block.h + 2 : 0;
  const markH = marks[0]!.h;
  const names = events.map((e) => text(e.name, stone, 11));
  const heights = names.map((n) => Math.max(ROW, n.h + 6));
  const top = MARGIN + dayH + markH + 4;
  const bottom = top + heights.reduce((s, h) => s + h, 0) + 4;

  const shapes: Shape[] = [];
  const stroke = timeline.stroke ?? GRID;
  let free = -Infinity;
  for (const { x, block } of days) {
    const start = Math.max(MARGIN, x - block.w / 2);
    if (start < free) continue;
    shapes.push(...block.draw(start, MARGIN));
    free = start + block.w + 8;
  }
  ticks.forEach((t, i) => {
    const [x, m] = [at(t), marks[i]!];
    shapes.push(...m.draw(x - m.w / 2, MARGIN + dayH), ...m.draw(x - m.w / 2, bottom + 4), {
      type: 'line', x1: x, y1: top, x2: x, y2: bottom, style: { stroke, strokeWidth: 1 },
    });
  });
  for (const y of [top, bottom]) shapes.push({ type: 'line', x1: at(from), y1: y, x2: at(to), y2: y, style: { stroke, strokeWidth: 1 } });
  let y = top + 2;
  let right = left + wide + marks[marks.length - 1]!.w / 2;
  events.forEach((e, i) => {
    const [x, middle, name] = [at(e.at), y + heights[i]! / 2, names[i]!];
    shapes.push({
      type: 'polygon', points: [[x, middle - 7], [x + 7, middle], [x, middle + 7], [x - 7, middle]],
      style: { fill: e.color ?? stone.fill ?? '#000', stroke: stone.stroke ?? '#181818', strokeWidth: stone.strokeWidth ?? 1 },
    }, ...name.draw(x + 11, middle - name.h / 2));
    right = Math.max(right, x + 11 + name.w);
    y += heights[i]!;
  });
  return decoratePage({
    width: right + MARGIN, height: bottom + 4 + markH + MARGIN, background: pageColor(rules, 'chronology', ast.background), children: shapes,
  }, ast.page);
}
