import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import { parseGantt } from '../../src/parser/gantt/index.js';
import { schedule } from '../../src/layout/gantt/schedule.js';
import { weekNumber } from '../../src/layout/gantt/calendar.js';
import type { RectShape, Shape, TextShape } from '../../src/scene/types.js';

const source = (lines: string[]) => ['@startgantt', ...lines, '@endgantt'].join('\n');
const draw = (...lines: string[]) => compile(source(lines));
/** Days from the first to the last, counted from 1. */
const plan = (...lines: string[]) => Object.fromEntries(
  [...schedule(parseGantt(source(lines))).slots].map(([id, s]) => [id, [s.start + 1, Math.round(s.stop * 100) / 100]]));
const texts = (shapes: Shape[]) => shapes.flatMap((s) => (s.type === 'text' ? [s.text] : []));
const text = (shapes: Shape[], t: string) => shapes.find((s): s is TextShape => s.type === 'text' && s.text === t)!;
const boxes = (shapes: Shape[], fill = '#E2E2F0') => shapes.filter((s): s is RectShape => s.type === 'rect' && s.style?.fill === fill);

describe('gantt schedule', () => {
  it('starts and ends tasks at the edges of others', () => {
    expect(plan(
      '[A] requires 13 days', "[B] requires 9 days and starts 3 days after [A]'s end", "[C] requires 5 days and ends at [A]'s end",
      "[D] requires 6 days and ends at [C]'s start", "[E] starts 1 day before [B]'s start and ends at [B]'s end", "[F] starts at [B]'s start and lasts 2 days",
    )).toEqual({ A: [1, 13], B: [17, 25], C: [9, 13], D: [3, 8], E: [16, 25], F: [17, 18] });
  });

  it('puts milestones on the last day, or on the first', () => {
    expect(plan('[A] lasts 3 days', "[M] happens at [A]'s end", "[B] starts at [M]'s end and lasts 3 days", "[C] starts at [M]'s start", "[N] happens at [B]'s start", "[O] happens 1 day after [A]'s end"))
      .toEqual({ A: [1, 3], M: [3, 3], B: [4, 6], C: [3, 3], N: [4, 4], O: [4, 4] });
  });

  it('waits for the latest of several tasks', () => {
    expect(plan('[A] lasts 4 days', '[B] lasts 6 days', '[A] -> [C]', '[B] -> [C]', "[M] happens at [A]'s end", "[M] happens at [B]'s end")).toMatchObject({ C: [7, 7], M: [6, 6] });
  });

  it('skips closed days, in both directions', () => {
    // January 1st 2024 is a Monday.
    expect(plan(
      'Project starts 2024-01-01', 'saturday are closed', 'sunday are closed', '2024-01-10 is closed', '2024-01-13 is open',
      '[A] requires 1 week', "[B] starts at [A]'s end and requires 5 days", "[C] ends at [B]'s end and requires 6 days", '[D] starts 2024-01-06',
      "[E] starts 2 working days after [A]'s end",
    )).toEqual({ A: [1, 5], B: [6 + 2, 13], C: [5, 13], D: [8, 8], E: [9, 9] });
  });

  it('pauses and shares work between resources', () => {
    expect(plan('Project starts 2024-01-01', '[A] requires 3 days', '[A] pauses on tuesday')).toEqual({ A: [1, 4] });
    expect(plan('[A] on {Bob:50%} requires 2 days', '[B] on {Bob} {Eve} requires 20 days')).toEqual({ A: [1, 4], B: [1, 10] });
    expect(plan('Project starts 2024-01-01', '[B] on {Bob} {Eve:50%} requires 6 days', '{Eve} is off on 2024-01-02', '{Bob} is off on 2024-01-03 to 2024-01-04'))
      .toEqual({ B: [1, 5.67] });
  });

  it('survives circles, closed calendars and long tasks', () => {
    expect(() => draw("[A] starts at [B]'s end", "[B] starts at [A]'s end", '[A] displays on same row as [B]', '[B] displays on same row as [A]')).not.toThrow();
    const week = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d) => `${d} are closed`);
    expect(plan('Project starts 2024-01-01', ...week, '[A] lasts 3 days')).toEqual({ A: [1, 3] });
    expect(draw('[A] lasts 99999999 days').children.length).toBeLessThan(100000);
  });
});

describe('gantt layout', () => {
  it('draws a table, numbered days and bars', () => {
    const { children } = draw('[Design] requires 15 days', '[Test] requires 10 days', '-- Later --', '[X] requires 1 day');
    expect(texts(children)).toEqual(expect.arrayContaining(['Start', 'End', 'Duration', 'Day 15', '15 days', '1 day', 'Later']));
    expect(boxes(children).map((b) => Math.round(b.w))).toEqual([236, 156, 12]);
    expect(texts(children).filter((t) => t === '15')).toHaveLength(2);
    const [design, , x] = boxes(children);
    expect(text(children, 'Design').x).toBe(design!.x + 4);
    // A name that does not fit is next to its bar.
    expect(text(children, 'X').x).toBe(x!.x + 12 + 4);
  });

  it('hides the lower calendar', () => {
    expect(texts(draw('hide footbox', '[A] lasts 3 days').children).filter((t) => t === '3')).toHaveLength(1);
  });

  it('draws dates, with closed and coloured days behind', () => {
    const { children } = draw('Project starts 2024-01-01', 'saturday are closed', 'sunday are closed', '2024-01-02 to 2024-01-03 are colored in salmon',
      '2024-01-02 to 2024-01-03 are named [Off]', '[A] lasts 8 days');
    expect(texts(children)).toEqual(expect.arrayContaining(['January 2024', 'Mo', 'Jan 10', '10 days', 'Off']));
    expect(boxes(children, '#F1E5E5').map((b) => b.w)).toEqual([32]);
    expect(boxes(children, 'salmon').map((b) => b.w)).toEqual([32]);
    // The bar has a gap over the week end.
    expect(boxes(children).map((b) => Math.round(b.w))).toEqual([78, 46]);
  });

  it('draws weeks, months, quarters and years', () => {
    const at = (scale: string) => texts(draw(scale, 'Project starts 2020-07-06', '[A] lasts 200 days').children);
    expect(at('printscale weekly')).toEqual(expect.arrayContaining(['Jul 2020', '28', '53']));
    expect(at('printscale weekly with week numbering from -3')).toEqual(expect.arrayContaining(['-3', '-2', '0', '1']));
    expect(at('printscale weekly with calendar date')).toEqual(expect.arrayContaining(['6', '13', '20']));
    expect(at('projectscale monthly')).toEqual(expect.arrayContaining(['2020', 'July', 'Aug', 'Nov']));
    expect(at('projectscale quarterly')).toEqual(expect.arrayContaining(['Q3', 'Q4', 'Q1']));
    expect(at('projectscale yearly zoom 4')).toContain('2020');
  });

  it('numbers weeks', () => {
    expect(weekNumber(Date.UTC(2020, 11, 28), 4)).toBe(53);
    expect(weekNumber(Date.UTC(2021, 0, 4), 4)).toBe(1);
    expect(weekNumber(Date.UTC(2024, 11, 30), 4)).toBe(1);
    expect(weekNumber(Date.UTC(2020, 11, 28), 1)).toBe(1);
  });

  it('shows only a part of the calendar', () => {
    const { children } = draw('Print between 2024-01-05 and 2024-01-08', 'Project starts 2024-01-01', '[A] lasts 6 days', '[B] lasts 2 days');
    expect(texts(children)).not.toContain('4');
    expect(boxes(children)).toHaveLength(1);
    expect(text(children, 'B')).toBeUndefined();
  });

  it('shares rows', () => {
    const { children } = draw('[A] lasts 5 days', '[B] starts D+7', '[B] displays on same row as [A]', '[C] lasts 1 day');
    const [a, b, c] = boxes(children).map((r) => r.y);
    expect(a).toBe(b);
    expect(c!).toBeGreaterThan(a!);
  });

  it('keeps rows clear of notes', () => {
    const { children } = draw('[A] lasts 20 days', 'note bottom', 'some words', 'more', 'end note', '[B] starts D+15', '[C] lasts 2 days');
    const [a, b, c] = boxes(children).map((r) => r.y);
    expect(b! - a!).toBeLessThan(20);
    const note = children.find((s) => s.type === 'polygon' && s.style?.fill === '#FEFFDD') as { points: Array<[number, number]> };
    expect(c!).toBeGreaterThan(Math.max(...note.points.map((p) => p[1])));
  });

  it('draws one arrow for a link, none for a milestone at an edge', () => {
    const arrows = (shapes: Shape[]) => shapes.filter((s) => s.type === 'polygon' && s.style?.fill === '#181818').length;
    expect(arrows(draw('[A] lasts 5 days', "[M] happens at [A]'s end", "[B] starts at [A]'s end").children)).toBe(1);
    expect(arrows(draw('[A] lasts 5 days', "[B] lasts 2 days and ends at [A]'s end").children)).toBe(1);
  });

  it('shows how much is done', () => {
    const { children } = draw('[A] lasts 10 days', '[A] is 25% complete', '[B] lasts 10 days', '[B] is deleted');
    expect(boxes(children).map((b) => b.w)).toEqual([39]);
    expect(boxes(children, '#FFFFFF').map((b) => Math.round(b.w))).toEqual([117, 156]);
  });

  it('lists what resources do', () => {
    const lines = ['[A] on {Bob} lasts 2 days', '[B] on {Bob:50%} lasts 1 day'];
    expect(texts(draw(...lines).children)).toEqual(expect.arrayContaining(['A {Bob}', 'B {Bob:50%}', 'Bob', '150']));
    const hidden = texts(draw('hide resources names', 'hide resources footbox', ...lines).children);
    expect(hidden).toContain('A');
    expect(hidden).not.toContain('Bob');
  });

  it('follows <style>', () => {
    const { children } = draw(
      '<style>', 'ganttDiagram {', 'task { BackgroundColor yellow', 'FontSize 20 }', 'closed { BackgroundColor pink', 'FontColor transparent }', 'separator { BackgroundColor green }',
      'arrow { LineColor blue }', 'timeline { FontColor transparent', 'LineColor transparent }', '}', '</style>',
      'Project starts 2024-01-05', 'sunday are closed', '[A] lasts 1 day', 'then [B] lasts 3 days', '-- S --',
    );
    expect(boxes(children, 'yellow').length).toBeGreaterThan(1);
    expect(boxes(children, 'pink')).toHaveLength(1);
    expect(boxes(children, 'green')).toHaveLength(1);
    expect(children.some((s) => s.type === 'polygon' && s.style?.fill === 'blue')).toBe(true);
    expect(texts(children)).toEqual(['A', 'B', 'S']);
  });

  it('writes dates in other languages', () => {
    expect(texts(draw('language ko', 'Project starts 2024-01-01', '[A] lasts 3 days').children)).toEqual(expect.arrayContaining(['시작', '기간', '3일', '월']));
    expect(() => draw('language xx', 'Project starts 2024-01-01', '[A] lasts 3 days')).not.toThrow();
  });
});
