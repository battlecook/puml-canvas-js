import type { TimingAst, TimingEvent, TimingInitialState, TimingTrack } from '../../ast/timing.js';
import type { BlockStyle } from '../../parser/common/style-block.js';
import type { Shape, Style } from '../../scene/types.js';
import { richText, type RichText } from '../common/text.js';

export const INK = '#333333';
const GREEN = '#006400';
const FILL = '#E2E2F0';
const RECT_FILL = '#F1F1F1';
const FONT = 12;
const VALUE_FONT = 14;
const BOX_H = 24;
const POINT = 12;
const WAVE_H = 14;
const STATE_H = 20;
const HATCH = 5;

export interface Range {
  start: number;
  end: number;
  /** Left edge of the period before `start`, where initial states are drawn. */
  xBefore: number;
  xEnd: number;
  x(time: number): number;
}

/** The plot of one track; `y` in the methods is the top of its body. */
export interface TrackBody {
  height: number;
  labelWidth: number;
  /** Room needed left of the first time point. */
  before: number;
  /** Extra space wanted above the signal, e.g. by comments. */
  above: number;
  draw(y: number, range: Range): Shape[];
  /** Y positions a message can attach to at `time`. */
  anchors(y: number, time: number): number[];
  /** Y of a constraint arrow starting at `time`. */
  constraintY(y: number, time: number): number;
}

interface Segment {
  from: number | null;
  to: number | null;
  item: TimingEvent | TimingInitialState;
}

const isHidden = (s: string | number): boolean => s === '{hidden}';
const isFlat = (s: string | number): boolean => s === '{-}';
const alternatives = (s: string | number): string[] | null => {
  const m = typeof s === 'string' ? /^\{(.+)\}$/.exec(s) : null;
  return m && !isHidden(s) && !isFlat(s) ? m[1]!.split(',').map((t) => t.trim()) : null;
};
const ink = (shapes: Shape[], color: string): Shape[] => shapes.map((s) =>
  (s.type === 'text' && (!s.font?.color || /^#0{3,6}$/.test(s.font.color)) ? { ...s, font: { ...s.font, color } } : s));

function segmentsOf(ast: TimingAst, track: TimingTrack): Segment[] {
  const items = ast.events.filter((e) => e.trackId === track.id);
  const before = (ast.initialStates ?? []).filter((s) => s.trackId === track.id).pop();
  const segments: Segment[] = items.map((item, i) => ({ from: item.time, to: items[i + 1]?.time ?? null, item }));
  if (before) segments.unshift({ from: null, to: items[0]?.time ?? null, item: before });
  // Two states at one time: the last one wins.
  return segments.filter((s) => s.from === null || s.from !== s.to);
}

export function trackStyle(ast: TimingAst, track: TimingTrack): BlockStyle {
  const styles = ast.styles ?? {};
  const { fill: _page, ...base } = styles[''] ?? {};
  return { ...base, ...styles[track.kind], ...(track.stereotype ? styles[`.${track.stereotype.toLowerCase()}`] : {}) };
}

export function buildTrack(ast: TimingAst, track: TimingTrack): TrackBody {
  const style = trackStyle(ast, track);
  const line: Style = { stroke: style.stroke ?? GREEN, strokeWidth: style.strokeWidth ?? 1.5, fill: 'none' };
  if (style.dash) line.strokeDasharray = style.dash;
  const text = style.text ?? INK;
  const segments = segmentsOf(ast, track);
  switch (track.kind) {
    case 'clock': return clockTrack(track, line);
    case 'binary': return binaryTrack(segments, line, text);
    case 'robust': return robustTrack(track, segments, line, style.fill ?? FILL, text);
    case 'analog': return analogTrack(track, segments, { ...line, stroke: style.stroke ?? INK }, text);
    default: return boxTrack(track.kind === 'rectangle', segments, line, style, text);
  }
}

const seg = (x1: number, y1: number, x2: number, y2: number, style: Style): Shape => ({ type: 'line', x1, y1, x2, y2, style });
const xOf = (r: Range, t: number | null, open: number): number => (t === null ? open : r.x(t));

function clockTrack(track: TimingTrack, line: Style): TrackBody {
  const period = track.period ?? 1;
  const pulse = Math.min(track.pulse ?? period / 2, period);
  const offset = track.offset ?? 0;
  return {
    height: WAVE_H, labelWidth: 0, before: 0, above: 0,
    draw(y, r) {
      const [hi, lo] = [y, y + WAVE_H];
      const points: Array<[number, number]> = [];
      // Below two pixels per edge the wave is a solid band anyway.
      const every = Math.max(1, Math.ceil(4 / ((r.x(period) - r.x(0)) || 1)));
      const first = Math.floor((r.start - offset) / period);
      points.push([r.x(r.start), lo]);
      for (let k = Math.max(0, first); offset + k * period <= r.end + 1e-9; k += every) {
        const up = offset + k * period;
        const down = up + pulse * every;
        if (down <= r.start) continue;
        const x1 = r.x(Math.max(up, r.start));
        points.push([x1, lo], [x1, hi]);
        if (up >= r.end - 1e-9) break;
        const x2 = r.x(Math.min(down, r.end));
        points.push([x2, hi]);
        if (down < r.end) points.push([x2, lo]);
      }
      const end = points[points.length - 1]!;
      if (end[0] < r.xEnd) points.push([r.xEnd, end[1]]);
      return [{ type: 'polyline', points, style: line }];
    },
    anchors: (y) => [y, y + WAVE_H],
    constraintY: (y) => y - 5,
  };
}

const LOW = /^(?:low|0|down|false|off|l)$/i;

function binaryTrack(segments: Segment[], line: Style, text: string): TrackBody {
  const level = (s: string | number): number => (LOW.test(String(s)) ? WAVE_H : 0);
  const unknown = (s: string | number): boolean => alternatives(s) !== null;
  const at = (y: number, time: number): number[] => {
    const levels = segments.filter((s) => (s.from ?? -Infinity) <= time && time <= (s.to ?? Infinity))
      .map((s) => y + level(s.item.state));
    return levels.length > 0 ? levels : [y + WAVE_H];
  };
  return {
    height: WAVE_H, labelWidth: 0, above: 0,
    before: segments[0]?.from === null ? 40 : 0,
    draw(y, r) {
      const shapes: Shape[] = [];
      const lead = segments[0];
      if (lead?.from != null && lead.from > r.start) shapes.push(seg(r.x(r.start), y + WAVE_H, r.x(lead.from), y + WAVE_H, line));
      segments.forEach((s, i) => {
        const [x1, x2] = [xOf(r, s.from, r.xBefore), xOf(r, s.to, r.xEnd)];
        const previous = segments[i - 1];
        const cy = y + level(s.item.state);
        if (isHidden(s.item.state)) return;
        if (unknown(s.item.state)) {
          for (let x = x1; x <= x2; x += HATCH) shapes.push(seg(x, y, x, y + WAVE_H, line));
        } else {
          const own = s.item.lineColor ? { ...line, stroke: s.item.lineColor } : line;
          const before = previous ? y + level(previous.item.state) : s.from !== null ? y + WAVE_H : cy;
          const joined = !previous || (!unknown(previous.item.state) && !isHidden(previous.item.state));
          if (joined && before !== cy) shapes.push(seg(x1, y, x1, y + WAVE_H, own));
          shapes.push(seg(x1, cy, x2, cy, own));
        }
        if (s.item.note) {
          const t = richText(s.item.note, FONT);
          shapes.push(...ink(t.draw(x1 + 2, y + WAVE_H / 2, 'start'), text));
        }
      });
      if (segments.length === 0) shapes.push(seg(r.x(r.start), y + WAVE_H, r.xEnd, y + WAVE_H, line));
      return shapes;
    },
    anchors: at,
    constraintY: (y) => y - 5,
  };
}

function robustTrack(track: TimingTrack, segments: Segment[], line: Style, fill: string, text: string): TrackBody {
  // Declared states run top to bottom; otherwise the first one used is lowest.
  const declared = track.states ?? [];
  const used = [...new Set(segments.flatMap((s) => {
    const { state } = s.item;
    return isHidden(state) || isFlat(state) ? [] : alternatives(state) ?? [String(state)];
  }))];
  const extra = used.filter((id) => !declared.some((d) => d.id === id)).reverse().map((id) => ({ id, label: id }));
  const rows = declared.length > 0 ? [...declared, ...extra] : extra;
  const labels = rows.map((r) => richText(r.label, FONT));
  const heights = labels.map((l) => Math.max(STATE_H, l.h + 4));
  const offsets: number[] = [];
  let h = 0;
  for (const rh of heights) {
    offsets.push(h + rh / 2);
    h += rh;
  }
  const level = (id: string): number => offsets[rows.findIndex((r) => r.id === id)] ?? 0;
  const levels = (s: string | number): number[] => {
    if (isHidden(s) || isFlat(s)) return [];
    const ys = (alternatives(s) ?? [String(s)]).map(level);
    return [Math.min(...ys), Math.max(...ys)];
  };
  const at = (y: number, time: number): number[] => {
    const ys = segments.filter((s) => (s.from ?? -Infinity) <= time && time <= (s.to ?? Infinity))
      .flatMap((s) => levels(s.item.state)).map((l) => y + l);
    return ys.length > 0 ? ys : [y + h / 2];
  };
  return {
    height: Math.max(h, STATE_H), above: 0,
    labelWidth: Math.max(0, ...labels.map((l) => l.w)),
    before: segments[0]?.from === null ? 40 : 0,
    draw(y, r) {
      const shapes: Shape[] = labels.flatMap((l, i) => ink(l.draw(r.xBefore - 4, y + offsets[i]!, 'end'), text));
      let previous: number[] = [];
      for (const s of segments) {
        const ys = levels(s.item.state);
        const [x1, x2] = [xOf(r, s.from, r.xBefore), xOf(r, s.to, r.xEnd)];
        const own = s.item.lineColor ? { ...line, stroke: s.item.lineColor } : line;
        if (ys.length > 0) {
          const [a, b] = [y + ys[0]!, y + ys[1]!];
          if (previous.length > 0) {
            const top = Math.min(a, y + previous[0]!);
            const bottom = Math.max(b, y + previous[1]!);
            if (top !== bottom) shapes.push(seg(x1, top, x1, bottom, own));
          }
          if (a !== b) {
            shapes.push({ type: 'rect', x: x1, y: a, w: x2 - x1, h: b - a, style: { ...own, fill: s.item.color ?? fill } });
            for (let x = x1 + HATCH; x < x2; x += HATCH) shapes.push(seg(x, a, x, b, own));
          } else shapes.push(seg(x1, a, x2, a, own));
          if (s.item.note) {
            const t = richText(s.item.note, FONT);
            shapes.push(...ink(t.draw(x1 + 2, a - 2 - t.h / 2, 'start'), text));
          }
        }
        previous = ys;
      }
      return shapes;
    },
    anchors: at,
    constraintY: (y, time) => Math.min(...at(y, time + 1e-6)) - 5,
  };
}

/** Concise tracks (pointed boxes) and rectangle tracks (plain boxes). */
function boxTrack(square: boolean, segments: Segment[], line: Style, style: BlockStyle, text: string): TrackBody {
  const point = square ? 0 : POINT;
  const stroke: Style = square ? { ...line, stroke: style.stroke ?? INK } : line;
  const base = style.fill ?? (square ? RECT_FILL : FILL);
  const labels = new Map<Segment, RichText>();
  for (const s of segments) if (!isHidden(s.item.state) && !isFlat(s.item.state)) labels.set(s, richText(String(s.item.state), FONT, true));
  const notes = new Map<Segment, RichText>();
  for (const s of segments) if (s.item.note) notes.set(s, richText(s.item.note, FONT, true));
  const height = Math.max(BOX_H, ...[...labels.values()].map((l) => l.h + 8));
  const lead = segments[0];
  const above = Math.max(0, ...[...notes.values()].map((n) => n.h + 2));
  return {
    height, labelWidth: 0, above,
    before: lead?.from === null ? Math.max(40, (labels.get(lead)?.w ?? 0) + POINT * 2) : 0,
    draw(y, r) {
      const shapes: Shape[] = [];
      const mid = y + height / 2;
      const b = y + height;
      for (const s of segments) {
        const [x1, x2] = [xOf(r, s.from, r.xBefore), xOf(r, s.to, r.xEnd)];
        const own: Style = { ...stroke, fill: s.item.color ?? base, ...(s.item.lineColor ? { stroke: s.item.lineColor } : {}) };
        const label = labels.get(s);
        if (isFlat(s.item.state)) shapes.push(seg(x1, mid, x2, mid, own));
        if (!label) continue;
        const p = Math.min(point, (x2 - x1) / 2);
        const [openL, openR] = [s.from === null, s.to === null];
        // An open side has no outline: the state goes on past the diagram.
        const right: Array<[number, number]> = openR ? [[x2, b]] : [[x2 - p, y], [x2, mid], [x2 - p, b]];
        const left: Array<[number, number]> = openL ? [[x1, b]] : [[x1 + p, b], [x1, mid], [x1 + p, y]];
        const outline: Array<[number, number]> = openR && !openL
          ? [[x2, y], [x1 + p, y], [x1, mid], [x1 + p, b], [x2, b]]
          : [[openL ? x1 : x1 + p, y], ...right, ...left];
        if (openL && openR) shapes.push({ type: 'rect', x: x1, y, w: x2 - x1, h: height, style: { fill: own.fill! } },
          seg(x1, y, x2, y, own), seg(x1, b, x2, b, own));
        else if (openL || openR) shapes.push({ type: 'polyline', points: outline, style: own });
        else shapes.push({ type: 'polygon', points: outline, style: own });
        // The last state has no end to centre against.
        const tx = openR ? x1 + POINT : openL ? x1 + POINT : (x1 + x2 - label.w) / 2;
        shapes.push(...ink(label.draw(tx, mid, 'start'), text));
      }
      for (const [s, n] of notes) {
        shapes.push(...ink(n.draw(xOf(r, s.from, r.xBefore) + POINT, y - 2 - n.h / 2, 'start'), text));
      }
      return shapes;
    },
    anchors: (y) => [y + height / 2],
    constraintY: (y) => y - 9.5 - above,
  };
}

function analogTrack(track: TimingTrack, segments: Segment[], line: Style, text: string): TrackBody {
  const points = segments.filter((s): s is Segment & { item: { state: number } } => typeof s.item.state === 'number');
  const values = points.map((p) => p.item.state);
  const min = track.min ?? Math.min(0, ...values);
  let max = track.max ?? Math.max(0, ...values);
  if (max <= min) max = min + 1;
  // Half a line above and below stays free.
  const height = (track.height ?? 100) - 16;
  const level = (v: number): number => height * (1 - (v - min) / (max - min));
  const decimal = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(Number(v.toFixed(4))));
  const ticks: Array<[number, RichText]> = [];
  if (track.ticks && (max - min) / track.ticks <= 200) {
    for (let k = Math.ceil(min / track.ticks); k * track.ticks <= max; k++) {
      ticks.push([k * track.ticks, richText(decimal(k * track.ticks), VALUE_FONT)]);
    }
  } else {
    ticks.push([max, richText(track.max === undefined ? decimal(max) : String(max), VALUE_FONT)]);
    ticks.push([min, richText(track.min === undefined ? decimal(min) : String(min), VALUE_FONT)]);
  }
  const valueAt = (time: number): number => {
    let value = values[0] ?? min;
    points.forEach((p, i) => {
      const from = p.from ?? -Infinity;
      const next = points[i + 1];
      if (time < from) return;
      value = p.item.state;
      if (next?.from != null && Number.isFinite(from) && time < next.from) {
        value += ((next.item.state - value) * (time - from)) / (next.from - from);
      }
    });
    return value;
  };
  return {
    height, above: 1,
    labelWidth: Math.max(...ticks.map(([, t]) => t.w)) + 3.5,
    before: segments[0]?.from === null ? 40 : 0,
    draw(y, r) {
      const shapes: Shape[] = [];
      for (const [v, label] of ticks) {
        const ty = y + level(v);
        if (track.ticks) shapes.push(seg(r.xBefore, ty, r.xEnd, ty, { stroke: INK, strokeWidth: 0.5, strokeDasharray: '3,5' }));
        shapes.push(...ink(label.draw(r.xBefore - 4.5, ty, 'end'), text));
      }
      const path = points.map((p): [number, number] => [xOf(r, p.from, r.xBefore), y + level(p.item.state)]);
      if (path.length > 0) path.push([r.xEnd, path[path.length - 1]![1]]);
      if (path.length > 0) shapes.push({ type: 'polyline', points: path, style: line });
      for (const p of points) {
        if (!p.item.note) continue;
        const t = richText(p.item.note, FONT);
        shapes.push(...ink(t.draw(xOf(r, p.from, r.xBefore) + 2, y + level(p.item.state) - 2 - t.h / 2, 'start'), text));
      }
      return shapes;
    },
    anchors: (y, time) => [y + level(valueAt(time))],
    constraintY: (y, time) => y + level(valueAt(time)) - 5,
  };
}
