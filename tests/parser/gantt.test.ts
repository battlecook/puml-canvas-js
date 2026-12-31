import { describe, it, expect } from 'vitest';
import { parseGantt } from '../../src/parser/gantt/index.js';

const gantt = (...lines: string[]) => parseGantt(['@startgantt', ...lines, '@endgantt'].join('\n'));

describe('gantt parser: tasks', () => {
  it('reads durations in days, weeks and months', () => {
    const d = (text: string) => gantt(`[A] requires ${text}`).tasks[0]!.duration;
    expect(d('1 day')).toEqual({ days: 1 });
    expect(d('2 weeks')).toEqual({ days: 0, weeks: 2 });
    expect(d('1 week and 4 days')).toEqual({ days: 4, weeks: 1 });
    expect(d('4 days and 1 week')).toEqual({ days: 4, weeks: 1 });
    expect(gantt('[A] lasts 1 month').tasks[0]!.duration).toEqual({ days: 30 });
  });

  it('reads statements joined with `and` in any order', () => {
    const [a] = gantt("[Test it] as [T] is colored in Coral/Green and starts 3 days after [D]'s end and requires 9 days and is 40% completed").tasks;
    expect(a).toEqual({
      id: 'T', name: 'Test it', isMilestone: false, duration: { days: 9 }, ends: [], completed: 40,
      starts: [{ task: 'D', edge: 'end', shift: { days: 3 } }], color: 'coral', lineColor: 'green',
    });
  });

  it('goes on after a statement it does not know', () => {
    expect(gantt('[A] smells funny and requires 3 days').tasks[0]).toMatchObject({ duration: { days: 3 } });
  });

  it('reads moments', () => {
    const at = (text: string) => gantt(`[A] starts ${text}`).tasks[0]!.starts[0];
    expect(at('2020-07-16')).toEqual({ date: '2020-07-16' });
    expect(at('at 2020/7/1')).toEqual({ date: '2020-07-01' });
    expect(at('the 6th of July 2020')).toEqual({ date: '2020-07-06' });
    expect(at('D+15')).toEqual({ day: 15 });
    expect(at("at [B]'s start")).toEqual({ task: 'B', edge: 'start' });
    expect(at("1 week and 2 days before [B]'s start")).toEqual({ task: 'B', edge: 'start', shift: { days: 2, weeks: 1, before: true } });
    expect(at("2 working days after [B]'s end")).toEqual({ task: 'B', edge: 'end', shift: { days: 2, working: true } });
    expect(at('10 days after start')).toEqual({ day: 0, shift: { days: 10 } });
  });

  it('refers to a task by alias or name', () => {
    const a = gantt('[Long name] as [L] lasts 2 days', '[Long name] is colored in pink', '[L] is deleted');
    expect(a.tasks).toHaveLength(1);
    expect(a.tasks[0]).toMatchObject({ id: 'L', name: 'Long name', color: 'pink', deleted: true });
  });

  it('keeps every moment of a milestone', () => {
    const [m] = gantt("[M] happens at [A]'s end", "[M] happens at [B]'s end").tasks;
    expect(m).toMatchObject({ isMilestone: true, starts: [{ task: 'A' }, { task: 'B' }] });
  });

  it('chains tasks with `then`, on one line or several', () => {
    const a = gantt('[A] requires 14 days then [B] requires 4 days then [C] requires 6 days', 'Then [D] lasts 1 day');
    expect(a.tasks.map((t) => t.starts[0]?.task)).toEqual([undefined, 'A', 'B', 'C']);
    expect(a.links.map((l) => `${l.from}-${l.to}`)).toEqual(['A-B', 'B-C', 'C-D']);
  });

  it('reads arrows with their style, creating tasks as needed', () => {
    const a = gantt('[A] requires 1 day', '[A] -> [B]', '[A] -[#FF00FF]-> [C]', '[A] -[dotted]-> [D]', "[E] starts at [A]'s end with green bold link");
    expect(a.tasks.map((t) => t.id)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(a.links.map((l) => [l.color, l.line])).toEqual([[undefined, undefined], ['#FF00FF', undefined], [undefined, 'dotted'], ['green', 'bold']]);
  });

  it('reads resources, people, pauses, rows and links', () => {
    const a = gantt(
      '[A] on {Alice} {Bob:50%} requires 2 weeks', '[A] requires 2 people', '[A] pauses on monday', '[A] pauses on 2020-07-30 to 2020-08-01',
      '[A] displays on same row as [B]', '[A] links to [[http://x.test/a]]', '{Alice} is off on 2020-06-24 to 2020-06-26',
    );
    expect(a.tasks[0]).toMatchObject({
      resources: [{ name: 'Alice' }, { name: 'Bob', percent: 50 }], people: 2, pauses: ['monday', '2020-07-30', '2020-07-31', '2020-08-01'],
      sameRowAs: 'B', url: 'http://x.test/a', duration: { weeks: 2 },
    });
    expect(a.resourcesOff).toEqual([{ name: 'Alice', from: '2020-06-24', to: '2020-06-26' }]);
  });

  it('gives notes to the task before', () => {
    const a = gantt('[A] lasts 1 day', '[A] -> [B]', 'note bottom', "'left out", 'one', 'two', 'end note', '[C] lasts 1 day');
    expect(a.tasks.map((t) => t.note)).toEqual([undefined, 'one\ntwo', undefined]);
  });

  it('starts and ends with other tasks', () => {
    const a = gantt('[P] occurs from [A] to [B]');
    expect(a.tasks[0]).toMatchObject({ starts: [{ task: 'A', edge: 'start' }], ends: [{ task: 'B', edge: 'end' }] });
  });
});

describe('gantt parser: project', () => {
  it('reads the calendar', () => {
    const a = gantt(
      'Project starts the 20th of september 2018', 'saturday are closed', 'sundays are close', 'saturday are open',
      '2018/05/01 is closed', '2018/04/17 to 2018/04/19 is closed', '2018-04-18 is opened',
      '2018/09/21 to 2018/09/23 are colored in salmon', '2018/09/21 to 2018/09/30 are named [Far away]',
      'today is 30 days after start and is colored in #AAF', 'Print between 2018-09-21 and 2018-10-01',
    );
    expect(a).toMatchObject({
      startDate: '2018-09-20', closedDays: ['sunday'],
      closedRanges: [{ from: '2018-05-01', to: '2018-05-01' }, { from: '2018-04-17', to: '2018-04-19' }],
      openRanges: [{ from: '2018-04-18', to: '2018-04-18' }],
      coloredRanges: [{ from: '2018-09-21', to: '2018-09-23', color: 'salmon' }],
      namedRanges: [{ from: '2018-09-21', to: '2018-09-30', label: 'Far away' }],
      today: { day: 30, color: '#AAF' }, print: { from: '2018-09-21', to: '2018-10-01' },
    });
    expect(gantt('project starts on 2020-07-01').startDate).toBe('2020-07-01');
    expect(gantt('Project starts the 1st of october 2020').startDate).toBe('2020-10-01');
  });

  it('reads scales', () => {
    expect(gantt('printscale weekly with week numbering from -3')).toMatchObject({ calendar: 'weekly', weeks: { from: -3 } });
    expect(gantt('printscale weekly zoom 4 with calendar date')).toMatchObject({ calendar: 'weekly', zoom: 4, weeks: { dates: true } });
    expect(gantt('projectscale quarterly zoom 7')).toMatchObject({ calendar: 'quarterly', zoom: 7 });
    expect(gantt('weeks starts on Sunday and must have at least 4 days').weekRule).toEqual({ first: 'sunday', minDays: 4 });
  });

  it('reads separators, markers and what to hide', () => {
    const a = gantt('[A] lasts 1 day', '-- Phase Two --', "Separator just 2 days before [A]'s start", 'hide footbox', 'hide ressources names', 'hide resources footbox', 'language de');
    expect(a.separators).toEqual([{ text: 'Phase Two', after: 1 }]);
    expect(a.markers).toEqual([{ task: 'A', edge: 'start', shift: { days: 2, before: true } }]);
    expect(a).toMatchObject({ hideFootbox: true, hideResourceNames: true, hideResourceFootbox: true, language: 'de' });
  });
});
