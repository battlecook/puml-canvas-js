import { describe, it, expect } from 'vitest';
import { compile, parse } from '../../src/index.js';
import type { CircleShape, LineShape, PolygonShape, RectShape, Shape, TextShape } from '../../src/scene/types.js';

/** Compiled diagram with helpers to find things in it. */
function draw(...lines: string[]) {
  const scene = compile(['@startuml', ...lines, '@enduml'].join('\n'));
  const of = <T extends Shape['type']>(type: T) => scene.children.filter((s): s is Extract<Shape, { type: T }> => s.type === type);
  const texts = of('text');
  const text = (t: string, nth = 0): TextShape => {
    const found = texts.filter((x) => x.text.trim() === t)[nth];
    if (!found) throw new Error(`no text "${t}" among ${texts.map((x) => x.text).join(' | ')}`);
    return found;
  };
  /** Smallest rectangle around a text. */
  const boxOf = (t: string, nth = 0): RectShape => of('rect')
    .filter((r) => { const p = text(t, nth); return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; })
    .sort((a, b) => a.w * a.h - b.w * b.h)[0]!;
  /** Axis of a participant. */
  const axis = (name: string): number => { const b = boxOf(name); return b.x + b.w / 2; };
  /** Message lines, i.e. every line that is neither a lifeline nor a marker. */
  const arrows = of('line').filter((l) => l.x1 !== l.x2 && Math.abs(l.x2 - l.x1) > 12 && l.style?.strokeWidth !== 2);
  const lifelines = of('line').filter((l) => l.x1 === l.x2 && l.style?.strokeWidth === 0.5);
  const bars = of('rect').filter((r) => r.w === 10);
  return { scene, of, texts, text, boxOf, axis, arrows, lifelines, bars };
}
const FILL = '#E2E2F0';
const NOTE = '#FEFFDD';
const right = (r: RectShape): number => r.x + r.w;
const bottom = (r: RectShape): number => r.y + r.h;

describe('sequence layout — participants', () => {
  it('draws every head above and below its lifeline', () => {
    const d = draw('participant A', 'participant B');
    const heads = d.of('rect').filter((r) => r.style?.fill === FILL);
    expect(heads).toHaveLength(4);
    expect(d.lifelines).toHaveLength(2);
    expect(d.lifelines[0]!.style?.strokeDasharray).toBe('5,5');
    expect(d.axis('A')).toBeCloseTo(d.lifelines[0]!.x1);
  });

  it('keeps columns only as far apart as needed', () => {
    const d = draw('participant A', 'participant B', 'participant C', 'A -> C : a fairly long message text');
    expect(d.boxOf('B').x - right(d.boxOf('A'))).toBeCloseTo(10);
    expect(d.axis('C') - d.axis('A')).toBeGreaterThan(150);
  });

  it('lines the heads up at the bottom', () => {
    const d = draw('participant A', 'participant "two\\nlines" as B', 'A -> B');
    expect(bottom(d.boxOf('A'))).toBeCloseTo(bottom(d.boxOf('two')));
    expect(d.boxOf('A', 1).y).toBeCloseTo(d.boxOf('two', 1).y);
  });

  it('sorts by `order`, others follow in declaration order', () => {
    const d = draw('participant Late', 'participant Last order 30', 'participant First order 10');
    expect(d.axis('First')).toBeLessThan(d.axis('Last'));
    expect(d.axis('Last')).toBeLessThan(d.axis('Late'));
  });

  it('draws the figures of the other kinds', () => {
    const kinds = ['actor', 'boundary', 'control', 'entity', 'database', 'collections', 'queue'];
    const d = draw(...kinds.map((k) => `${k} ${k}1`));
    for (const k of kinds) expect(d.text(`${k}1`)).toBeDefined();
    // Head, circle with a wall, circle with an arrow, circle on a line; twice.
    expect(d.of('circle')).toHaveLength(8);
    expect(d.of('path')).toHaveLength(8);
  });

  it('puts the name of a figure next to the lifeline at both ends', () => {
    const d = draw('actor Bob #red');
    const heads = d.of('circle');
    expect(heads.map((h) => h.style?.fill)).toEqual(['red', 'red']);
    expect(d.text('Bob').y).toBeGreaterThan(heads[0]!.cy);
    expect(d.text('Bob', 1).y).toBeLessThan(heads[1]!.cy);
  });

  it('honours actorStyle', () => {
    const head = (style: string): CircleShape => draw(`skinparam actorStyle ${style}`, 'actor Bob', 'Bob -> Bob').of('circle')[0]!;
    expect(head('awesome').r).toBe(16);
    expect(head('Hollow').r).toBe(4.5);
    expect(head('stickman').r).toBe(8);
  });

  it('draws stereotypes, spots and the guillemet setting', () => {
    const src = ['participant "Famous Bob" as Bob << Generated >>', 'participant Alice << (C,#ADD1B2) Testable >>'];
    const d = draw(...src, 'Bob->Alice');
    expect(d.text('«Generated»').font?.style).toBe('italic');
    expect(d.text('«Generated»').y).toBeLessThan(d.text('Famous Bob').y);
    expect(d.of('circle')[0]!.style?.fill).toBe('#ADD1B2');
    expect(draw('skinparam guillemet false', ...src, 'Bob->Alice').text('<< Generated >>')).toBeDefined();
    const below = draw('skinparam stereotypePosition bottom', 'participant A<<st1>>', 'A -> A');
    expect(below.text('«st1»').y).toBeGreaterThan(below.text('A').y);
  });

  it('draws the sections of `participant X [ … ]`', () => {
    const d = draw('participant Participant [', '=Title', '----', '""SubTitle""', ']', 'participant Bob', 'Participant -> Bob');
    expect(d.text('Title').font).toMatchObject({ weight: 'bold', size: 18 });
    expect(d.text('SubTitle').font?.family).toBe('monospace');
    const box = d.boxOf('Title');
    expect(d.of('line').some((l) => l.x1 === box.x && l.x2 === right(box))).toBe(true);
    expect(box.style?.fill).toBe(FILL);
  });

  it('leaves a diagram of `:Actor:` lines alone to use case diagrams', () => {
    expect(parse('@startuml\n:Bob:\n:Main Admin: as Admin\n@enduml').kind).toBe('usecase');
  });

  it('handles an empty sequence', () => {
    const { scene } = draw();
    expect(scene.width).toBeGreaterThan(0);
    expect(Number.isFinite(scene.height)).toBe(true);
  });

  it('filters with `hide unlinked` and drops the lower heads with `hide footbox`', () => {
    const src = ['participant Alice', 'participant Bob', 'participant Carol', 'Alice -> Bob : hello'];
    expect(() => draw('hide unlinked', ...src).text('Carol')).toThrow();
    expect(draw('hide footbox', ...src).texts.filter((t) => t.text === 'Alice')).toHaveLength(1);
    expect(draw(...src).texts.filter((t) => t.text === 'Alice')).toHaveLength(2);
  });

  it('draws nested boxes around their participants', () => {
    const d = draw(
      'box "Internal Service" #LightBlue', 'participant Bob', 'box "Subteam"', 'participant Alice', 'participant John',
      'end box', 'end box', 'participant Other', 'Bob -> Alice', 'John -> Other');
    const [outer, inner] = [d.boxOf('Internal Service'), d.boxOf('Subteam')];
    expect(outer.style?.fill).toBe('lightblue');
    expect(outer.x).toBeLessThan(d.boxOf('Bob').x);
    expect(inner.x).toBeGreaterThan(right(d.boxOf('Bob')));
    expect(right(inner)).toBeGreaterThan(right(d.boxOf('John')));
    expect(inner.y).toBeGreaterThan(d.text('Internal Service').y);
    expect(right(outer)).toBeLessThan(d.boxOf('Other').x);
    expect(bottom(inner)).toBeGreaterThan(bottom(d.boxOf('Bob', 1)));
  });
});

describe('sequence layout — messages', () => {
  it('puts the text above the arrow, beginning at its tail', () => {
    const d = draw('A -> B : hello there');
    const [line] = d.arrows;
    expect(d.text('hello there')).toMatchObject({ anchor: 'start', x: d.axis('A') + 7 });
    expect(d.text('hello there').y).toBeLessThan(line!.y1);
    const head = d.of('polygon')[0]!;
    expect(head.points[0]![0]).toBeCloseTo(d.axis('B') - 1);
    expect(head.points).toHaveLength(4);
  });

  it('leaves room for the head of an arrow to the left', () => {
    const d = draw('A <-- B : hello');
    expect(d.arrows[0]!.style?.strokeDasharray).toBe('2,2');
    expect(d.text('hello').x).toBeCloseTo(d.axis('A') + 17);
  });

  it('follows sequenceMessageAlign and responseMessageBelowArrow', () => {
    const r = draw('skinparam sequenceMessageAlign right', 'participant B', 'participant A', 'B -> A : x', 'B -> A : much longer');
    expect(r.text('x').x).toBeCloseTo(r.axis('A') - 17);
    const b = draw('skinparam responseMessageBelowArrow true', 'B -> A : hello', 'B <- A : ok');
    expect(b.text('hello').y).toBeLessThan(b.arrows[0]!.y1);
    expect(b.text('ok').y).toBeGreaterThan(b.arrows[1]!.y1);
  });

  it('wraps at maxMessageSize and stacks written line breaks', () => {
    const d = draw('skinparam maxMessageSize 50', 'a -> b :this\\nis\\ndone', 'a -> b :a very long message');
    expect(d.text('is').y).toBeGreaterThan(d.text('this').y);
    expect(d.text('message').y).toBeGreaterThan(d.text('long').y);
    expect(d.text('message').y).toBeLessThan(d.arrows[1]!.y1);
  });

  it('draws the end markers', () => {
    const count = (arrow: string) => {
      const d = draw('participant A', 'participant B', `A ${arrow} B`);
      return { heads: d.of('polygon').length, circles: d.of('circle').length, strokes: d.of('line').length - 3 };
    };
    expect(count('->')).toEqual({ heads: 1, circles: 0, strokes: 0 });
    expect(count('->>')).toEqual({ heads: 0, circles: 0, strokes: 2 });
    expect(count('-\\')).toEqual({ heads: 1, circles: 0, strokes: 0 });
    expect(count('-\\\\')).toEqual({ heads: 0, circles: 0, strokes: 1 });
    expect(count('->x')).toEqual({ heads: 0, circles: 0, strokes: 2 });
    expect(count('->o')).toEqual({ heads: 1, circles: 1, strokes: 0 });
    expect(count('o<->o')).toEqual({ heads: 2, circles: 2, strokes: 0 });
  });

  it('keeps the barb on the side the slash is written', () => {
    const barb = (arrow: string): number => {
      const d = draw('participant A', 'participant B', `A ${arrow} B`);
      const ys = d.of('polygon')[0]!.points.map((p) => p[1]);
      return Math.min(...ys) < d.arrows[0]!.y1 ? -1 : 1;
    };
    expect([barb('-\\'), barb('-/'), barb('/-'), barb('\\-')]).toEqual([-1, 1, -1, 1]);
  });

  it('colours a single arrow', () => {
    const d = draw('Bob -[#red]> Alice : hello');
    expect(d.arrows[0]!.style?.stroke).toBe('red');
    expect(d.of('polygon')[0]!.style?.fill).toBe('red');
  });

  it('loops back for a message to self, to the left when reversed', () => {
    const loop = (src: string) => {
      const d = draw(src);
      return { line: d.of('polyline')[0]!.points, axis: d.lifelines[0]!.x1, d };
    };
    const plain = loop('Alice -> Alice : one\\ntwo');
    expect(plain.line.map((p) => p[0]).every((x) => x >= plain.axis)).toBe(true);
    expect(plain.d.text('two').y).toBeLessThan(plain.line[0]![1]);
    const mirrored = loop('Alice <- Alice : one\\ntwo');
    expect(mirrored.line.map((p) => p[0]).every((x) => x <= mirrored.axis)).toBe(true);
    expect(mirrored.d.text('one').x).toBeLessThan(mirrored.axis);
  });

  it('slants arrows with a duration, also next to `++` and `--`', () => {
    const d = draw('A ->(10) B: text', 'B ->(20) A++: text', 'A (10)<- B');
    expect(d.arrows.map((l) => Math.sign(l.y2 - l.y1))).toEqual([1, 1, 1]);
    const plain = draw('A -> B: hi').arrows[0]!;
    expect(plain.y1).toBe(plain.y2);
  });

  it('draws parallel messages at one height', () => {
    const d = draw('Alice -> Bob : hello', '& Bob -> Charlie : hi');
    expect(d.arrows[0]!.y1).toBeCloseTo(d.arrows[1]!.y1);
  });

  it('draws the time between two anchors', () => {
    const d = draw('{start} Alice -> Bob : start', 'Bob -> Max : something', '{end} Bob -> Alice : finish', '{start} <-> {end} : some time');
    const dimension = d.of('line').find((l) => l.x1 === l.x2 && l.style?.strokeWidth === 1)!;
    expect(dimension.y1).toBeGreaterThan(d.arrows[0]!.y1);
    expect(dimension.y2).toBeLessThan(d.arrows[2]!.y1);
    expect(d.text('some time').x).toBeGreaterThan(dimension.x1);
  });

  it('lets messages without a sender come from the border', () => {
    const d = draw('Alice -> Bob', '[-> Bob : in', 'Bob ->] : out', '?-> Bob : near', 'Alice ->? : off');
    expect(d.texts.some((t) => t.text === '[' || t.text === ']' || t.text === '?')).toBe(false);
    const [, inn, out, near] = d.arrows;
    expect(inn!.x1).toBeCloseTo(d.boxOf('Alice').x);
    expect(out!.x2).toBeGreaterThan(d.axis('Bob'));
    expect(near!.x1).toBeGreaterThan(d.axis('Alice'));
    for (const l of d.arrows) expect(Math.max(l.x1, l.x2)).toBeLessThanOrEqual(d.scene.width);
  });

  it('lets texts cross lifelines with sequenceMessageSpan', () => {
    const src = ['A -> B : this is a very long message that is very long', 'B -> C : foo'];
    const width = (...head: string[]): number => { const d = draw(...head, ...src); return d.axis('B') - d.axis('A'); };
    expect(width('!pragma sequenceMessageSpan true')).toBeLessThan(width() / 2);
  });

  it('renders inline markup and guillemets', () => {
    const d = draw('A -> B : hello --there-- **you**', 'B -> A : << createRequest >>', 'A -> B : ""mono"" <color purple>violet</color> <U+221E>');
    expect(d.text('you').font?.weight).toBe('bold');
    expect(d.text('«createRequest»')).toBeDefined();
    expect(d.text('mono').font?.family).toBe('monospace');
    expect(d.text('violet').font?.color).toBe('purple');
    expect(d.text('∞')).toBeDefined();
  });

  it('keeps the space after a styled word', () => {
    const d = draw('A -> B : **bold** word');
    expect(d.text('word').x).toBeGreaterThan(d.text('bold').x + 28);
  });
});

describe('sequence layout — autonumber', () => {
  const numbers = (...src: string[]): string[] => draw(...src).texts.filter((t) => t.font?.weight === 'bold').map((t) => t.text);

  it('numbers messages in bold', () => {
    expect(numbers('autonumber', 'A -> B : x', 'B -> A : y')).toEqual(['1', '2']);
    expect(numbers('autonumber 40 10', 'A -> B : x', 'B -> A : y')).toEqual(['40', '50']);
  });

  it('increments levels', () => {
    expect(numbers('autonumber 1.1.1', 'A -> B : x', 'A -> B : x', 'autonumber inc A', 'A -> B : x', 'autonumber inc B', 'A -> B : x'))
      .toEqual(['1.1.1', '1.1.2', '2.1.1', '2.2.1']);
  });

  it('stops and resumes', () => {
    expect(numbers('autonumber 10 10', 'A -> B : x', 'autonumber stop', 'A -> B : x', 'autonumber resume', 'A -> B : x')).toEqual(['10', '20']);
  });

  it('applies a format without leaking it into the text', () => {
    const d = draw('autonumber "<font color=red><b>[000]"', 'A -> B : hi');
    expect(d.text('[001]').font).toMatchObject({ weight: 'bold', color: 'red' });
    expect(d.text('hi').font?.weight).not.toBe('bold');
  });

  it('replaces %autonumber%', () => {
    const d = draw('autonumber 10', 'A -> B : no. %autonumber%', 'note right : see %autonumber%');
    expect(d.text('no. 10')).toBeDefined();
    expect(d.text('see 10')).toBeDefined();
  });
});

describe('sequence layout — life of a participant', () => {
  it('draws a bar from activate to deactivate and ends arrows at it', () => {
    const d = draw('User -> A: DoWork', 'activate A #FFBBBB', 'A -> A: call', 'activate A #DarkSalmon', 'A -> B', 'deactivate A', 'A -> User: Done', 'deactivate A');
    const [outer, inner] = d.bars;
    expect(outer!.style?.fill).toBe('#FFBBBB');
    expect(inner!.style?.fill).toBe('darksalmon');
    expect(inner!.x).toBeCloseTo(outer!.x + 5);
    expect(outer!.y).toBeCloseTo(d.arrows[0]!.y1);
    expect(bottom(outer!)).toBeCloseTo(d.arrows[2]!.y1);
    expect(d.of('polygon')[0]!.points[0]![0]).toBeCloseTo(outer!.x - 1);
    expect(d.arrows[1]!.x1).toBeCloseTo(right(inner!));
  });

  it('understands `++`, `--` and their colour', () => {
    const d = draw('alice -> bob --++ #gold: hello', 'bob -> alice --++ #gold: you too', 'alice -> bob --: step');
    expect(d.bars.map((b) => b.style?.fill)).toEqual(['gold', 'gold']);
    // The colour is for the bar, not for the arrow.
    expect(d.arrows[0]!.style?.stroke).toBe('#181818');
  });

  it('returns to whoever called', () => {
    const d = draw('autoactivate on', 'alice -> bob : hello', 'bob -> bob : self', 'bill -> bob #005500 : again', 'bob -> george ** : create', 'return done', 'return rc', 'return ok');
    const line = (t: string): LineShape => d.arrows.filter((l) => l.y1 > d.text(t).y).sort((a, b) => a.y1 - b.y1)[0]!;
    expect(line('done').x2).toBeCloseTo(d.axis('bill') - 5);
    expect(line('ok').x2).toBeCloseTo(d.axis('alice') + 5);
    expect(d.of('polyline')).toHaveLength(2);
    expect(d.bars).toHaveLength(3);
  });

  it('returns after a separate activate', () => {
    const d = draw('Bob -> Alice : hello', 'activate Alice', 'Alice -> Alice : some action', 'return bye');
    expect(d.arrows[1]!.x2).toBeLessThan(d.arrows[1]!.x1);
    expect(d.of('polyline')).toHaveLength(1);
  });

  it('puts the head of a created participant at the message', () => {
    const d = draw('Bob -> Alice : hello', 'create Other', 'Alice -> Other : new');
    // The lower heads are drawn first.
    const head = d.boxOf('Other', 1);
    expect(head.y).toBeGreaterThan(d.arrows[0]!.y1);
    expect(d.of('polygon')[1]!.points[0]![0]).toBeCloseTo(head.x - 1);
    expect(d.lifelines[2]!.y1).toBeCloseTo(bottom(head));
  });

  it('ends a destroyed lifeline at a cross but keeps the lower head', () => {
    for (const src of [['A -> C', 'activate C', 'C --> A : bye', 'destroy C', 'A -> A'], ['A -> C', 'A -> C !! : bye', 'A -> A']]) {
      const d = draw(...src);
      const cross = d.of('line').filter((l) => l.style?.stroke === '#A80036');
      expect(cross).toHaveLength(2);
      const y = (cross[0]!.y1 + cross[0]!.y2) / 2;
      expect(d.lifelines.find((l) => l.x1 === (cross[0]!.x1 + cross[0]!.x2) / 2)!.y2).toBeCloseTo(y);
      expect(d.boxOf('C', 1).y).toBeGreaterThan(y);
    }
  });
});

describe('sequence layout — notes and references', () => {
  const notes = (d: ReturnType<typeof draw>) => d.of('polygon').filter((p) => p.style?.fill === NOTE);
  const xs = (p: PolygonShape): number[] => p.points.map((q) => q[0]);
  const ys = (p: PolygonShape): number[] => p.points.map((q) => q[1]);

  it('places notes beside a message without moving it', () => {
    const d = draw('Alice -> Bob : hello', 'note left : first', 'note right : second');
    const [a, b] = notes(d);
    expect(Math.max(...xs(a!))).toBeCloseTo(d.axis('Alice') - 5);
    expect(Math.min(...xs(b!))).toBeCloseTo(d.axis('Bob') + 5);
    expect(Math.min(...ys(a!))).toBeCloseTo(Math.min(...ys(b!)));
    expect(Math.min(...ys(a!))).toBeLessThan(d.arrows[0]!.y1);
    expect(Math.min(...xs(a!))).toBeGreaterThanOrEqual(0);
  });

  it('attaches the note through an activate in between', () => {
    const d = draw('Alice -> Bob', 'activate Bob', 'note right', 'the note', 'end note', 'Bob --> Alice');
    expect(Math.min(...ys(notes(d)[0]!))).toBeLessThan(d.arrows[0]!.y1);
  });

  it('writes `note left X` like `note left of X`', () => {
    expect(notes(draw('S1 -> S2', 'note left S1: msg'))).toHaveLength(1);
  });

  it('centres notes over one, two and all participants', () => {
    const d = draw('participant Alice', 'participant Bob', 'participant Carol', 'note over Alice : one', 'note over Bob, Alice #FFAAAA : two', 'note across : all of them');
    const mid = (p: PolygonShape): number => (Math.min(...xs(p)) + Math.max(...xs(p))) / 2;
    const two = d.of('polygon').find((p) => p.style?.fill === '#FFAAAA')!;
    const [one, all] = notes(d);
    expect(mid(one!)).toBeCloseTo(d.axis('Alice'));
    expect(mid(two)).toBeCloseTo((d.axis('Alice') + d.axis('Bob')) / 2);
    expect(mid(all!)).toBeCloseTo((d.axis('Alice') + d.axis('Carol')) / 2);
    expect(Math.min(...xs(all!))).toBeLessThan(d.axis('Alice'));
  });

  it('draws hexagons and plain rectangles', () => {
    const d = draw('a -> b', 'hnote over a : idle', 'rnote over b', 'first', 'second', 'endrnote');
    expect(notes(d)[0]!.points).toHaveLength(6);
    expect(d.boxOf('first').style?.fill).toBe(NOTE);
  });

  it('puts notes marked with `/` side by side without overlap', () => {
    for (const src of [['/', 'note over Bob : initial state of Bob'], ['/ note over Bob : initial state of Bob']]) {
      const [a, b] = notes(draw('note over Alice : initial state of Alice', ...src, 'Bob -> Alice : hello'));
      expect(Math.min(...ys(a!))).toBeCloseTo(Math.min(...ys(b!)));
      expect(Math.max(...xs(a!))).toBeLessThan(Math.min(...xs(b!)));
    }
  });

  it('keeps long note lines in one piece', () => {
    const long = 'a note that goes on and on and on without ever being broken by the layout itself';
    expect(draw('A -> B', `note right : ${long}`).text(long)).toBeDefined();
  });

  it('draws a reference over its participants', () => {
    const d = draw('participant Alice', 'actor Bob', 'ref over Alice, Bob : init', 'Alice -> Bob : hello', 'ref over Bob', 'This can be on', 'several lines', 'end ref');
    const box = d.boxOf('init');
    expect(box.x).toBeLessThan(d.axis('Alice'));
    expect(d.text('ref').font?.weight).toBe('bold');
    expect(d.text('several lines').y).toBeGreaterThan(d.text('This can be on').y);
    expect(d.boxOf('several lines').x).toBeGreaterThan(d.axis('Alice'));
  });
});

describe('sequence layout — groups and separators', () => {
  const frames = (d: ReturnType<typeof draw>) => d.of('rect').filter((r) => r.style?.strokeWidth === 1.5);

  it('frames only the participants involved', () => {
    const d = draw('participant A', 'participant B', 'participant C', 'alt ok', 'A -> B : a longer text', 'else', 'B -> A : y', 'end');
    const [frame] = frames(d);
    expect(frame!.x).toBeLessThan(d.axis('A'));
    expect(right(frame!)).toBeGreaterThan(d.axis('B'));
    expect(right(frame!)).toBeLessThan(d.axis('C'));
    expect(d.text('alt').font?.weight).toBe('bold');
    expect(d.text('[ok]')).toBeDefined();
  });

  it('nests frames inside each other', () => {
    const d = draw('alt a', 'A -> B', 'loop 1000 times', 'A -> B', 'end', 'end');
    const [inner, outer] = frames(d).sort((a, b) => a.w - b.w);
    expect(outer!.x).toBeLessThan(inner!.x);
    expect(right(outer!)).toBeGreaterThan(right(inner!));
    expect(bottom(outer!)).toBeGreaterThan(bottom(inner!));
    expect(d.text('[1000 times]')).toBeDefined();
  });

  it('uses the label of `group` as its title', () => {
    const d = draw('group My own label [My own label 2]', 'A -> B', 'end');
    expect(d.text('My own label').x).toBeLessThan(d.text('[My own label 2]').x);
  });

  it('colours the tab and the branches', () => {
    const d = draw('alt#Gold #LightBlue Successful case', 'A -> B', 'else #Pink Failure', 'B -> A', 'end');
    const fills = d.of('rect').map((r) => r.style?.fill);
    expect(fills).toContain('lightblue');
    expect(fills).toContain('pink');
    expect(d.of('polygon').some((p) => p.style?.fill === 'gold')).toBe(true);
  });

  it('spans a partition over the whole diagram, notes included', () => {
    const d = draw('participant a', 'partition p1', 'b -> c: msg', 'note right: Some right note', 'end', 'partition p2', 'a -> b', 'end');
    const [p1, p2] = frames(d);
    expect([p1!.x, p1!.w]).toEqual([p2!.x, p2!.w]);
    const note = d.of('polygon').find((p) => p.style?.fill === NOTE)!;
    expect(right(p1!)).toBeGreaterThan(Math.max(...note.points.map((p) => p[0])));
    expect(d.text('p1').x).toBeGreaterThan(p1!.x + p1!.w / 3);
  });

  it('draws a divider as a double line with a boxed title', () => {
    const d = draw('== Initialization ==', 'Alice -> Bob');
    const rules = d.of('line').filter((l) => l.y1 === l.y2 && l.style?.stroke === '#000');
    expect(rules).toHaveLength(2);
    expect(d.boxOf('Initialization').style?.fill).toBe('#EEEEEE');
  });

  it('dots the lifelines during a delay', () => {
    const d = draw('Alice -> Bob', '...', 'Bob -> Alice', '...5 minutes later...', 'Bob -> Alice');
    expect(d.lifelines.filter((l) => l.style?.strokeDasharray === '1,4')).toHaveLength(4);
    expect(d.text('5 minutes later').font?.size).toBe(11);
  });

  it('adds the room asked for with `||45||`', () => {
    const gap = (...between: string[]): number => {
      const [a, b] = draw('A -> B', ...between, 'A -> B').arrows;
      return b!.y1 - a!.y1;
    };
    expect(gap('||45||') - gap()).toBeCloseTo(45);
    expect(gap('|||') - gap()).toBeCloseTo(25);
  });

  it('shows the first page unless `ignore newpage` is set', () => {
    const src = ['Alice -> Bob : one', 'newpage A title', 'Alice -> Bob : two'];
    expect(draw(...src).texts.some((t) => t.text === 'two')).toBe(false);
    expect(draw('ignore newpage', ...src).text('two')).toBeDefined();
  });
});

describe('sequence layout — page and styling', () => {
  it('draws title, header, footer and mainframe', () => {
    const d = draw('header Page Header', 'footer Page 1', 'title Example **Title**', 'mainframe This is a **mainframe**', 'Alice -> Bob : x');
    expect(d.text('Page Header').font).toMatchObject({ color: '#888888', size: 10 });
    expect(d.text('Page 1').y).toBeGreaterThan(d.boxOf('Alice', 1).y);
    expect(d.text('Example').font?.weight).toBe('bold');
    expect(d.text('mainframe').font?.weight).toBe('bold');
    expect(d.of('rect').some((r) => r.style?.fill === 'none' && r.w > d.scene.width - 20)).toBe(true);
  });

  it('applies skinparam to every part', () => {
    const d = draw(
      'skinparam backgroundColor #EEEBDC', 'skinparam handwritten true', 'skinparam roundcorner 20', 'skinparam sequenceArrowThickness 2',
      'skinparam sequence {', 'ArrowColor DeepSkyBlue', 'LifeLineBorderColor blue', 'LifeLineBackgroundColor #A9DCDF',
      'ParticipantBackgroundColor DodgerBlue', 'ParticipantFontName Impact', 'ParticipantFontSize 17', 'ParticipantFontColor #A9DCDF',
      'ActorBackgroundColor aqua', '}', 'actor User', 'participant A', 'User -> A : go', 'activate A', 'A --> User : done');
    expect(d.scene.background).toBe('#EEEBDC');
    expect(d.boxOf('A')).toMatchObject({ rx: 10, style: { fill: 'dodgerblue' } });
    expect(d.text('A').font).toMatchObject({ size: 17, color: '#A9DCDF', family: 'Impact, sans-serif' });
    expect(d.of('circle')[0]!.style?.fill).toBe('aqua');
    expect(d.bars[0]!.style?.fill).toBe('#A9DCDF');
    expect(d.lifelines[0]!.style?.stroke).toBe('blue');
    const arrow = d.of('line').find((l) => l.style?.stroke === 'deepskyblue')!;
    expect(arrow.style?.strokeWidth).toBe(2);
    expect(d.texts.some((t) => t.text.includes('!option handwritten true'))).toBe(true);
  });

  it('underlines participants with `sequenceParticipant underline`', () => {
    const d = draw('skinparam sequenceParticipant underline', 'participant "First Class" as A', 'A -> A');
    const box = d.boxOf('First Class');
    expect(d.of('line').some((l) => l.y1 === l.y2 && l.y1 > d.text('First Class').y && l.y1 < bottom(box))).toBe(true);
  });

  it('draws UML triangles and no lower heads with `style strictuml`', () => {
    const d = draw('skinparam style strictuml', 'Bob -> Alice : hello');
    expect(d.of('polygon')[0]!.points).toHaveLength(3);
    expect(d.texts.filter((t) => t.text === 'Bob')).toHaveLength(1);
  });

  it('reads `<style>` blocks, on one line as well', () => {
    const body = ['Alice -> Bob', '...', 'Alice <- Bob'];
    for (const style of [['lifeLine { LineStyle 0 }', 'delay { LineStyle 2-6 }'], ['lifeLine {', 'LineStyle 0', '}', 'delay {', 'LineStyle 2-6', '}']]) {
      const d = draw('<style>', ...style, '</style>', ...body);
      expect(new Set(d.lifelines.map((l) => l.style?.strokeDasharray))).toEqual(new Set([undefined, '2,6']));
    }
  });
});

