import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import { shapeBounds } from '../../src/layout/common/shapes.js';
import type { Shape } from '../../src/scene/types.js';

const src = (lines: string[]): string => lines.join('\n');

describe('timing layout', () => {
  it('renders a lane per track and tick labels for each @time', () => {
    const scene = compile(
      src([
        '@startuml',
        'robust "Web Browser" as WB',
        'concise "Web User" as WU',
        '@0',
        'WB is Idle',
        'WU is Idle',
        '@100',
        'WB is Processing',
        'WU is Waiting',
        '@200',
        'WB is Idle',
        'WU is Idle',
        '@enduml',
      ]),
    );
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('Web Browser');
    expect(texts).toContain('Web User');
    expect(texts).toContain('0');
    expect(texts).toContain('100');
    expect(texts).toContain('200');
    expect(texts).toContain('Idle');
    expect(texts).toContain('Processing');
    expect(texts).toContain('Waiting');
  });

  it('draws binary signal as line segments, not state boxes', () => {
    const scene = compile(
      src([
        '@startuml',
        'binary C',
        '@0',
        'C is low',
        '@100',
        'C is high',
        '@200',
        'C is low',
        '@enduml',
      ]),
    );
    const lines = scene.children.filter((s: Shape) => s.type === 'line');
    const binaryLines = lines.filter(
      (l) => (l as { style: { stroke?: string } }).style.stroke === '#006400',
    );
    expect(binaryLines.length).toBeGreaterThanOrEqual(3);
  });

  it('never shortens a state name', () => {
    const texts = compile('@startuml\nconcise "B" as B\n@0\nB is "VeryLongStateNameThatWillNotFit"\n@10\nB is Done\n@100\nB is End\n@enduml')
      .children.flatMap((s) => (s.type === 'text' ? [s.text] : []));
    expect(texts).toEqual(expect.arrayContaining(['VeryLongStateNameThatWillNotFit', 'Done', 'End']));
  });

  it('drops overlapping time tick labels while keeping their tick marks', () => {
    // Times very close together: 0, 5, 10, 1000. The middle two labels would
    // visually collide; we expect labels to be skipped but tick marks stay.
    const scene = compile(
      src([
        '@startuml',
        'robust A',
        '@0',
        'A is X',
        '@5',
        'A is Y',
        '@10',
        'A is Z',
        '@1000',
        'A is W',
        '@enduml',
      ]),
    );
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    // 0 and 1000 must always be visible (well-separated endpoints).
    expect(texts).toContain('0');
    expect(texts).toContain('1000');
    // Either 5 or 10 should have been pruned to avoid overlap.
    const hasFive = texts.includes('5');
    const hasTen = texts.includes('10');
    expect(hasFive && hasTen).toBe(false);
  });

  it('parses `clock ... with period N` and renders periodic ticks', () => {
    const scene = compile(
      src([
        '@startuml',
        'clock "R" as R with period 100',
        'robust A',
        '@0',
        'A is X',
        '@500',
        'A is Y',
        '@enduml',
      ]),
    );
    // Six rising edges from 0 to 500 (the axis ends one tick later).
    const wave = scene.children.find((s) => s.type === 'polyline' && s.style?.stroke === '#006400');
    if (wave?.type !== 'polyline') throw new Error('no clock wave');
    const rising = wave.points.filter((p, i) => i > 0 && p[0] === wave.points[i - 1]![0] && p[1] < wave.points[i - 1]![1]);
    expect(rising.length).toBeGreaterThanOrEqual(6);
  });

  it('renders the named-anchor timing diagram with 3 tracks and axis covering 0..11', () => {
    const scene = compile(
      src([
        '@startuml',
        'clock clk with period 1',
        'binary "enable" as EN',
        'concise "dataBus" as db',
        '@0 as :start',
        '@5 as :en_high',
        '@10 as :en_low',
        '@:en_high-2 as :en_highMinus2',
        '@:start',
        'EN is low',
        'db is "0x0000"',
        '@:en_high',
        'EN is high',
        '@:en_low',
        'EN is low',
        '@:en_highMinus2',
        'db is "0xf23a"',
        '@:en_high+6',
        'db is "0x0000"',
        '@enduml',
      ]),
    );
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    // Like PlantUML, a track declared without a quoted name has no name tag.
    expect(texts).not.toContain('clk');
    expect(texts).toContain('enable');
    expect(texts).toContain('dataBus');
    // Axis endpoints must be present: 0 (start) and 11 (en_high+6).
    expect(texts).toContain('0');
    expect(texts).toContain('11');
  });

  it('honors `scale N as M pixels` for the time axis width', () => {
    const scene = compile(
      src([
        '@startuml',
        'concise "Web User" as WU',
        'scale 100 as 50 pixels',
        '@WU',
        '0 is Waiting',
        '+500 is ok',
        '@enduml',
      ]),
    );
    // Find the horizontal axis line (the long horizontal stroke at the
    // bottom of the tracks: same y for both endpoints, distinguished from
    // the dashed per-track baselines by being solid).
    const axisLines = scene.children.filter(
      (s: Shape) =>
        s.type === 'line' &&
        (s as { y1: number; y2: number; style: { strokeDasharray?: string } }).y1 ===
          (s as { y1: number; y2: number }).y2 &&
        !(s as { style: { strokeDasharray?: string } }).style.strokeDasharray,
    ) as Array<{ x1: number; x2: number }>;
    expect(axisLines.length).toBeGreaterThan(0);
    const axis = axisLines[axisLines.length - 1]!;
    // 0..500 plus one closing tick of 100 units, at 50px per 100 units.
    expect(axis.x2 - axis.x1).toBeCloseTo(300, 5);
  });

  it('shows error scene when there are no @time events', () => {
    const scene = compile('@startuml\nrobust A\n@enduml');
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts.some((t) => t.includes('empty') || t.includes('(no'))).toBe(true);
  });

  it('renders date-domain tick labels using `use date format` template', () => {
    const scene = compile(
      src([
        '@startuml',
        'use date format "YY-MM-dd"',
        'concise "Season" as S',
        '@2000/11/01',
        'S is "Winter"',
        '@2001/02/01',
        'S is "Spring"',
        '@enduml',
      ]),
    );
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('00-11-01');
    expect(texts).toContain('01-02-01');
  });

  it('omits the time-axis when `hide time-axis` is set', () => {
    const scene = compile(
      src([
        '@startuml',
        'hide time-axis',
        'concise WU',
        '@0',
        'WU is Idle',
        '@100',
        'WU is Busy',
        '@enduml',
      ]),
    );
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    // Tick labels for 0 / 100 must not be rendered.
    expect(texts).not.toContain('0');
    expect(texts).not.toContain('100');
    // The state labels still render.
    expect(texts).toContain('Idle');
  });

  it('renders inline note text above the segment for `is state : note`', () => {
    const scene = compile(
      src([
        '@startuml',
        'concise WU',
        '@0',
        'WU is Waiting : some note',
        '@100',
        'WU is Idle',
        '@enduml',
      ]),
    );
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('some note');
  });

  it('renders no rect/text for a `{hidden}` state', () => {
    const scene = compile(
      src([
        '@startuml',
        'concise OD',
        '@0',
        'OD is {hidden}',
        '@10',
        'OD is Visible',
        '@20',
        'OD is Done',
        '@enduml',
      ]),
    );
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).not.toContain('{hidden}');
    expect(texts).toContain('Visible');
    const boxes = scene.children.filter((s) => (s.type === 'polygon' || s.type === 'polyline') && s.style?.fill === '#E2E2F0');
    expect(boxes).toHaveLength(2);
  });

  it('renders an inter-track measurement line with label between two times', () => {
    const scene = compile(
      src([
        '@startuml',
        'concise WB',
        '@0',
        'WB is Idle',
        '@50',
        'WB is Done',
        'WB@0 <-> @50 : {50 ms lag}',
        '@enduml',
      ]),
    );
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('{50 ms lag}');
  });

  it('renders an analog track as a polyline that holds its last value', () => {
    const scene = compile(
      src([
        '@startuml',
        'title Between 0-max (by default)',
        'analog "Analog" as A',
        '@0',
        'A is 350',
        '@100',
        'A is 450',
        '@300',
        'A is 350',
        '@enduml',
      ]),
    );
    const polylines = scene.children.filter(
      (s: Shape) => s.type === 'polyline',
    ) as Array<{ points: Array<[number, number]> }>;
    // One vertex per event plus the end of the axis.
    expect(polylines.length).toBeGreaterThanOrEqual(1);
    const analog = polylines.find((p) => p.points.length === 4);
    expect(analog).toBeDefined();
    // The middle vertex (value 450, the auto-max) should sit higher
    // (smaller y) than the endpoint vertices (value 350).
    const [p0, p1, p2] = analog!.points;
    expect(p1[1]).toBeLessThan(p0[1]);
    expect(p1[1]).toBeLessThan(p2[1]);
    // And the y-axis tick labels for 0 (min default) and 450 (auto max).
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('0.0');
    expect(texts).toContain('450.0');
  });

  it('renders an analog track with explicit `between MIN and MAX` y-range', () => {
    const scene = compile(
      src([
        '@startuml',
        'title Between min-max',
        'analog "Analog" between 350 and 450 as A',
        '@0',
        'A is 350',
        '@100',
        'A is 450',
        '@300',
        'A is 350',
        '@enduml',
      ]),
    );
    const polylines = scene.children.filter(
      (s: Shape) => s.type === 'polyline',
    ) as Array<{ points: Array<[number, number]> }>;
    expect(polylines.some((p) => p.points.length === 4)).toBe(true);
    const texts = scene.children
      .filter((s: Shape) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('350');
    expect(texts).toContain('450');
  });

  const draw = (body: string): ReturnType<typeof compile> => compile(`@startuml\n${body}\n@enduml`);
  const texts = (body: string): string[] => draw(body).children.flatMap((s) => (s.type === 'text' ? [s.text] : []));
  const at = (body: string, t: string): { x: number; y: number } => {
    const s = draw(body).children.find((c) => c.type === 'text' && c.text === t);
    if (s?.type !== 'text') throw new Error(t);
    return s;
  };

  it('orders robust states: declared top-down, otherwise first used lowest', () => {
    const events = '@0\nr is high\n@5\nr is none\n@6\nr is low';
    const free = `robust "F" as r\n${events}`;
    expect(at(free, 'high').y).toBeGreaterThan(at(free, 'none').y);
    const declared = `robust "F" as r\nr has high,low,none\n${events}`;
    expect(at(declared, 'high').y).toBeLessThan(at(declared, 'low').y);
    expect(at(declared, 'low').y).toBeLessThan(at(declared, 'none').y);
  });

  it('draws messages, highlights, notes, comments and initial states', () => {
    const all = texts([
      'robust "Web Browser" as WB', 'concise "Web User" as WU', 'WU is Absent', '@0', 'WU is Idle', 'WB is Idle', '@100',
      'WU -> WB@+50 : URL', 'WU is Waiting : why', 'note top of WU : first\\nnote', 'note bottom of WU', 'block note', 'end note',
      '@200 <-> @+150 : {150 ms}', 'highlight 200 to 450 #Gold : caption',
    ].join('\n'));
    for (const t of ['Absent', 'URL', 'why', 'first', 'note', 'block note', '{150 ms}', 'caption']) expect(all).toContain(t);
  });

  it('a constraint stays clear of the comments of its track', () => {
    const src = 'concise "C" as C\n@0\nC is a: remark\n@50\nC is b\n@0 <-> @50 : span';
    expect(at(src, 'span').y).toBeLessThan(at(src, 'remark').y - 10);
  });

  it('applies stereotype styles', () => {
    const scene = draw('<style>\ntimingDiagram {\n.red {\nLineColor red\n}\n}\n</style>\nbinary "A" as A <<red>>\nbinary "B" as B\n@0\nA is low\nB is low\n@5\nA is high');
    const strokes = scene.children.flatMap((s) => (s.type === 'line' && s.style?.stroke ? [s.style.stroke] : []));
    expect(strokes).toContain('red');
    expect(strokes).toContain('#006400');
  });

  it('stays bounded for extreme inputs', () => {
    for (const body of [
      'scale 1 as 50 pixels\nconcise A\n@2000/01/01\nA is x\n@2020/01/01\nA is y',
      'clock c with period 1\nconcise A\n@0\nA is x\n@100000000\nA is y',
      'analog A\n@0\nA is 5\n@1\nA is 5', 'concise A\n@5\nA is x', 'binary A\n@0.1\nA is high\n@0.3\nA is low',
    ]) {
      const scene = draw(body);
      expect(scene.children.length, body).toBeLessThan(30000);
      expect(JSON.stringify(scene)).not.toContain('null');
    }
  });
});

describe('timing layout — message labels', () => {
  it('keeps the labels of close messages apart', () => {
    const scene = compile([
      '@startuml', 'concise "Client" as C', 'concise "Server" as S', '@0', 'C is a', 'S is b',
      '@150', 'C is c', 'C -> S@+25 : GET\\nIf-Modified-Since: 150', '@+25', 'S is d',
      '@200', 'S is e', 'S -> C@+25 : 304 Not Modified', '@+25', 'C is f', '@enduml'].join('\n'));
    const labels = scene.children.filter((s) => s.type === 'text' && s.font?.color === '#00008B').map((s) => shapeBounds(s)!);
    expect(labels).toHaveLength(3);
    for (const [i, a] of labels.entries()) {
      for (const b of labels.slice(i + 1)) {
        const [w, h] = [Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)];
        // Leading may touch, letters may not.
        expect(w > 0 && h > a.h * 0.3).toBe(false);
      }
    }
  });
});
