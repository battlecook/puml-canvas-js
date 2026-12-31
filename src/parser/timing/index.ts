import type {
  TimingAst, TimingDomain, TimingEvent, TimingHighlight, TimingInitialState, TimingMeasurement, TimingMessage,
  TimingNote, TimingTrack, TimingTrackKind,
} from '../../ast/timing.js';
import { extractPage } from '../common/page.js';
import { cssColor, expandNewlines, parseNoteAt, stripNonContent } from '../common/source.js';
import { readStyleBlocks } from '../common/style-block.js';

const NUM = String.raw`\d+(?:\.\d+)?`;
/** Any way to write a point in time, without the leading `@`. */
const TIME = String.raw`(?:\d{4}[/-]\d{1,2}[/-]\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?|\d{1,2}:\d{2}(?::\d{2})?` +
  String.raw`|:[^\s+\-:]+(?:[+-]${NUM})?|[+-]?${NUM}|[A-Za-z_]\w*\*${NUM})`;
const COLOR = String.raw`#[\w|\\/-]+(?:;[\w.]+(?::#?\w+)?)*`;

const DECL = new RegExp(
  String.raw`^(compact\s+)?(robust|concise|binary|clock|rectangle|analog)\s+(?:"([^"]*)"|([^\s"]+))` +
  String.raw`((?:\s+between\s+-?${NUM}\s+and\s+-?${NUM})?)(?:\s+as\s+([^\s<]+))?\s*(.*)$`, 'i');
const TIME_LINE = new RegExp(String.raw`^@(${TIME})(?:\s+as\s+:(\S+))?$`);
const SCOPE_LINE = /^@(\S+)$/;
const EVENT = new RegExp(
  String.raw`^(?:(\S+)\s+)?is\s+(?:"([^"]*)"|(\{[^}]*\})|(.+?))(?:\s+(${COLOR}))?(?:\s*:(?=\s|$)\s*(.*))?$`, 'i');
const CONSTRAINT = new RegExp(
  String.raw`^([^\s@]+)?@(${TIME})\s*<-+>\s*([^\s@]+)?@(${TIME})(?:\s*:\s*(.*))?$`);
const MESSAGE = new RegExp(
  String.raw`^([^\s@]+)(?:@(${TIME}))?\s*-+>+\s*([^\s@:]+)(?:@(${TIME}))?(?:\s*:\s*(.*))?$`);
const HIGHLIGHT = new RegExp(
  String.raw`^highlight\s+@?(${TIME})\s+to\s+@?(${TIME})(?:\s+(${COLOR}))?(?:\s*:\s*(.*))?$`, 'i');
const HAS = /^(\S+)\s+has\s+(?:"([^"]*)"\s+as\s+(\S+)|(.+))$/i;
const TICKS = new RegExp(String.raw`^(\S+)\s+ticks\s+num\s+on\s+multiple\s+(${NUM})$`, 'i');
const HEIGHT = new RegExp(String.raw`^(\S+)\s+is\s+(${NUM})\s+pixels?\s+height$`, 'i');
const SCALE = new RegExp(String.raw`^scale\s+(${NUM})\s+as\s+(${NUM})\s+pixels?$`, 'i');

const unquote = (s: string): string => s.trim().replace(/^"([^"]*)"$/, '$1');

/** Drop binary noise such as 5.5 - 2.3 = 3.2000000000000002. */
const tidy = (n: number): number => Number(n.toFixed(6));

export function parseTiming(source: string): TimingAst {
  const { page, source: bare } = extractPage(source);
  const title = page.title?.text ?? '';
  delete page.title;
  const lines = stripNonContent(bare).split(/\r\n|\r|\n/);

  const tracks: TimingTrack[] = [];
  const byId = new Map<string, TimingTrack>();
  const events: TimingEvent[] = [];
  const initial: TimingInitialState[] = [];
  const measurements: TimingMeasurement[] = [];
  const messages: TimingMessage[] = [];
  const highlights: TimingHighlight[] = [];
  const notes: TimingNote[] = [];
  const anchors = new Map<string, number>();
  const lastOnTrack = new Map<string, number>();
  const ast: TimingAst = { kind: 'timing', title, tracks, events, parseError: '' };
  let now: number | null = null;
  let scope: string | null = null;
  let compact = false;

  const domain = (d: TimingDomain): void => {
    ast.domain ??= d;
  };
  const timeOf = (text: string, base: number): number => {
    let m: RegExpExecArray | null;
    if ((m = /^(\d{4})[/-](\d+)[/-](\d+)(?:\s+(\d+):(\d+)(?::(\d+))?)?$/.exec(text))) {
      domain('date');
      return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) / 1000;
    }
    if ((m = /^(\d+):(\d+)(?::(\d+))?$/.exec(text))) {
      domain('clock');
      return +m[1]! * 3600 + +m[2]! * 60 + +(m[3] ?? 0);
    }
    if ((m = /^:([^+-]+)([+-].+)?$/.exec(text))) return tidy((anchors.get(m[1]!) ?? 0) + Number(m[2] ?? 0));
    if ((m = /^(\w+)\*(.+)$/.exec(text))) {
      const clock = byId.get(m[1]!);
      return tidy((clock?.offset ?? 0) + (clock?.period ?? 1) * Number(m[2]));
    }
    return text.startsWith('+') ? tidy(base + Number(text)) : Number(text);
  };
  const track = (id: string): TimingTrack => {
    let t = byId.get(id);
    if (!t) {
      // Referenced without a declaration.
      t = { id, name: id, kind: 'concise' };
      tracks.push(t);
      byId.set(id, t);
    }
    return t;
  };
  const colors = (text: string | undefined): { color?: string; lineColor?: string } => {
    if (!text) return {};
    const [fill, ...rest] = text.split(';');
    const line = rest.map((r) => /^line:(.+)$/i.exec(r)?.[1]).find(Boolean);
    return { color: cssColor(fill!), ...(line ? { lineColor: cssColor(line) } : {}) };
  };

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!.trim();
    if (!text || text.startsWith("'") || /^@(?:start|end)\w+/i.test(text)) continue;
    let m: RegExpExecArray | null;

    if (/^note\b/i.test(text)) {
      const parsed = parseNoteAt(lines, i);
      if (parsed) {
        i = parsed.end;
        const { note } = parsed;
        const target = note.target ?? scope ?? tracks[tracks.length - 1]?.id;
        if (target) {
          notes.push({
            trackId: track(target).id, side: note.side === 'bottom' ? 'bottom' : 'top', time: now ?? 0, text: note.text,
            ...(note.color ? { color: note.color } : {}),
          });
        }
        continue;
      }
    }
    if ((m = SCALE.exec(text))) {
      const [units, pixels] = [Number(m[1]), Number(m[2])];
      if (units > 0 && pixels > 0) ast.scale = { units, pixels };
      continue;
    }
    if ((m = /^use\s+date\s+format\s+"([^"]+)"$/i.exec(text))) {
      ast.dateFormat = m[1]!;
      domain('date');
      continue;
    }
    if (/^hide\s+time[-_ ]?axis$/i.test(text)) {
      ast.hideTimeAxis = true;
      continue;
    }
    if (/^manual\s+time[-_ ]?axis$/i.test(text)) {
      ast.manualTimeAxis = true;
      continue;
    }
    if ((m = /^mode\s+(compact|normal)$/i.exec(text))) {
      compact = m[1]!.toLowerCase() === 'compact';
      continue;
    }

    if ((m = DECL.exec(text))) {
      const name = m[3] ?? m[4]!;
      const id = m[6] ?? name;
      if (byId.has(id)) continue;
      const t: TimingTrack = { id, name: expandNewlines(name), kind: m[2]!.toLowerCase() as TimingTrackKind };
      if (m[3] === undefined) t.unnamed = true;
      if (m[1] || compact) t.compact = true;
      const range = m[5]!.match(new RegExp(`-?${NUM}`, 'g'));
      if (range) [t.min, t.max] = [Number(range[0]), Number(range[1])];
      for (const [, key, value] of m[7]!.matchAll(new RegExp(String.raw`\b(period|pulse|offset)\s+(${NUM})`, 'gi'))) {
        t[key!.toLowerCase() as 'period' | 'pulse' | 'offset'] = Number(value);
      }
      if (t.period === 0) delete t.period;
      const stereotype = /<<\s*([^>]+?)\s*>>/.exec(m[7]!);
      if (stereotype) t.stereotype = stereotype[1]!;
      tracks.push(t);
      byId.set(id, t);
      continue;
    }
    if ((m = HIGHLIGHT.exec(text))) {
      const time1 = timeOf(m[1]!, now ?? 0);
      highlights.push({
        time1, time2: timeOf(m[2]!, time1), ...colors(m[3]), ...(m[4] ? { caption: expandNewlines(m[4]) } : {}),
      });
      continue;
    }
    if ((m = CONSTRAINT.exec(text))) {
      const time1 = timeOf(m[2]!, now ?? 0);
      const c: TimingMeasurement = { time1, time2: timeOf(m[4]!, time1) };
      const from = m[1] ?? scope;
      if (from) c.track1 = from;
      if (m[3]) c.track2 = m[3];
      if (m[5]) c.label = expandNewlines(m[5]);
      measurements.push(c);
      continue;
    }
    if ((m = MESSAGE.exec(text))) {
      const time1 = m[2] ? timeOf(m[2], now ?? 0) : now ?? 0;
      messages.push({
        from: track(unquote(m[1]!)).id, time1, to: track(unquote(m[3]!)).id,
        time2: m[4] ? timeOf(m[4], time1) : time1, label: expandNewlines(m[5] ?? ''),
      });
      continue;
    }
    // A clock named like a time never exists, so times win over track ids.
    if ((m = TIME_LINE.exec(text)) && !byId.has(text.slice(1))) {
      now = timeOf(m[1]!, now ?? 0);
      if (m[2]) anchors.set(m[2], now);
      scope = null;
      continue;
    }
    if ((m = SCOPE_LINE.exec(text))) {
      if (byId.has(m[1]!)) {
        scope = m[1]!;
        now = lastOnTrack.get(scope) ?? null;
      }
      continue;
    }

    if ((m = TICKS.exec(text)) && byId.has(m[1]!)) {
      const n = Number(m[2]);
      if (n > 0) track(m[1]!).ticks = n;
      continue;
    }
    if ((m = HEIGHT.exec(text)) && byId.has(m[1]!)) {
      track(m[1]!).height = Number(m[2]);
      continue;
    }
    if ((m = HAS.exec(text)) && byId.has(m[1]!)) {
      const states = (track(m[1]!).states ??= []);
      if (m[3]) states.push({ id: m[3], label: expandNewlines(m[2]!) });
      else for (const s of m[4]!.split(',')) states.push({ id: unquote(s), label: unquote(s) });
      continue;
    }

    if (!(m = EVENT.exec(text))) continue;
    const subject = m[1];
    let id = subject ?? scope;
    let time: number | null = now;
    // Inside `@Track`, the subject of `is` is a time: `+25 is idle`.
    if (scope && subject && new RegExp(`^@?${TIME}$`).test(subject) && !byId.has(subject)) {
      id = scope;
      time = timeOf(subject.replace(/^@/, ''), now ?? 0);
      now = time;
    }
    if (!id) continue;
    const t = track(id);
    const raw = m[2] ?? m[3]?.replace(/\s+/g, '') ?? m[4]!.trim();
    const n = Number(raw);
    const state: TimingInitialState = {
      trackId: id, state: t.kind === 'analog' && raw !== '' && Number.isFinite(n) ? n : expandNewlines(raw), ...colors(m[5]),
    };
    if (m[6]?.trim()) state.note = expandNewlines(m[6].trim());
    if (time === null) initial.push(state);
    else {
      events.push({ time, ...state });
      lastOnTrack.set(id, time);
    }
  }

  events.sort((a, b) => a.time - b.time);
  if (anchors.size > 0) ast.anchors = Object.fromEntries(anchors);
  if (initial.length > 0) ast.initialStates = initial;
  if (measurements.length > 0) ast.measurements = measurements;
  if (messages.length > 0) ast.messages = messages;
  if (highlights.length > 0) ast.highlights = highlights;
  if (notes.length > 0) ast.notes = notes;
  const styles = readStyleBlocks(source);
  if (styles.size > 0) ast.styles = Object.fromEntries(styles);
  if (Object.keys(page).length > 0) ast.page = page;
  return ast;
}
