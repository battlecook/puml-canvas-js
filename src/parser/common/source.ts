/**
 * Source-level helpers shared by the diagram parsers.
 */
import { formatGradient, type Gradient } from '../../scene/paint.js';

/**
 * Blank out constructs that carry no diagram content but whose inner lines
 * would confuse a line-oriented parser: block comments, `<style>` blocks (unless
 * `keepStyle`) and `skinparam foo { ... }` blocks. In particular the closing
 * `}` of a skinparam block must not be mistaken for the end of a package,
 * partition or composite state. Line count is preserved.
 */
export function stripNonContent(source: string, opts: { keepStyle?: boolean } = {}): string {
  const blank = (s: string): string => s.replace(/[^\n]/g, '');
  let out = source.replace(/\/'[\s\S]*?'\//g, blank);
  if (!opts.keepStyle) out = out.replace(/<style>[\s\S]*?<\/style>/gi, blank);
  const lines = out.split(/\r\n|\r|\n/);
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!.trim();
    if (depth > 0) {
      if (/\{\s*$/.test(text)) depth++;
      else if (/^\}/.test(text)) depth--;
      lines[i] = '';
    } else if (/^skinparam\b[^{]*\{\s*$/i.test(text)) {
      depth = 1;
      lines[i] = '';
    }
  }
  return lines.join('\n');
}

/** Expand PlantUML's literal `\n` escape into a real newline. */
export function expandNewlines(s: string): string {
  return s.replace(/\\n/g, '\n');
}

/** Colours PlantUML names after the layers of ArchiMate; they work in every diagram. */
export const LAYER_COLORS: Readonly<Record<string, string>> = {
  business:       '#FFFFCC',
  application:    '#C2F0FF',
  technology:     '#C9FFC9',
  motivation:     '#CCCCFF',
  strategy:       '#F8E7C0',
  implementation: '#FFE0E0',
  physical:       '#97FF97',
};

/**
 * Convert a PlantUML colour token to a paint value: `#pink` → `pink`,
 * `#FFF` / `FFF` → `#FFF`, `#red/white` → a gradient (see `scene/paint.ts`).
 */
export function cssColor(raw: string): string {
  if (raw.startsWith('gradient(')) return raw;
  const one = (token: string): string => {
    const body = token.trim().replace(/^#/, '');
    return /^(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(body) ? `#${body}` : LAYER_COLORS[body.toLowerCase()] ?? body.toLowerCase();
  };
  const stops = /^#?(\w+)([\\/|-])#?(\w+)$/.exec(raw.trim());
  if (!stops) return one(raw.split(/[\\/|-]/)[0]!);
  return formatGradient({ dir: stops[2] as Gradient['dir'], from: one(stops[1]!), to: one(stops[3]!) });
}

export type NoteSide = 'left' | 'right' | 'top' | 'bottom';

/** A note parsed from a class or state diagram. */
export interface DiagramNote {
  /** Name it has in the layout. */
  id?: string;
  text: string;
  side: NoteSide;
  /** Set for `note "..." as N1` / `note as N1`. */
  alias?: string;
  /** Element the note is attached to (`note left of X`). */
  target?: string;
  /** Row of the target the note points at (`note right of A::counter`). */
  member?: string;
  /** Index of the relationship/transition for `note on link`. */
  link?: number;
  /** Elements joined to an aliased note with an explicit line. */
  connections: string[];
  /** The `connections` written after the note (`N1 .. Foo`), which go below it. */
  below?: string[];
  /** The arrows to the `connections`, in the same order. */
  arrows?: string[];
  /** Package or state it is written in. */
  scope?: string;
  color?: string;
}

const COLOR_SUFFIX = String.raw`(?:\s+(#[^\s:]+))?`;
const NOTE_AS_INLINE = new RegExp(
  String.raw`^note\s+"([^"]*)"\s+as\s+([^\s#]+)` + COLOR_SUFFIX + String.raw`\s*$`, 'i');
const NOTE_AS = new RegExp(String.raw`^note\s+as\s+([^\s#]+)` + COLOR_SUFFIX + String.raw`\s*$`, 'i');
const NOTE_LINK = new RegExp(
  String.raw`^note\s+(?:(left|right|top|bottom)\s+)?on\s+link` + COLOR_SUFFIX +
    String.raw`\s*(?::\s*(.*))?$`, 'i');
const NOTE_SIDE = new RegExp(
  String.raw`^note\s+(left|right|top|bottom)(?:\s+of\s+("[^"]+"|[^\s:#]+(?:::(?:"[^"]+"|[^\s:#]+))*))?` +
    COLOR_SUFFIX + String.raw`\s*(?::\s*(.*))?$`, 'i');
const NOTE_END = /^end\s*note\s*$/i;

/**
 * Try to parse a note starting at `lines[start]`. Returns the note plus the
 * index of its last line, or `null` when the line does not open a note.
 */
export function parseNoteAt(
  lines: string[],
  start: number,
): { note: DiagramNote; end: number; onLink: boolean } | null {
  const text = lines[start]!.trim();
  if (!/^note\b/i.test(text)) return null;

  const make = (body: string, color?: string): DiagramNote => ({
    text: expandNewlines(body),
    side: 'right',
    connections: [],
    ...(color ? { color: cssColor(color) } : {}),
  });
  const readBlock = (): { body: string; end: number } => {
    const body: string[] = [];
    let i = start + 1;
    while (i < lines.length && !NOTE_END.test(lines[i]!.trim())) {
      body.push(lines[i]!.trim());
      i++;
    }
    return { body: body.join('\n'), end: Math.min(i, lines.length - 1) };
  };
  const finish = (
    inline: string | undefined,
    color: string | undefined,
    extra: Partial<DiagramNote>,
    onLink = false,
  ): { note: DiagramNote; end: number; onLink: boolean } => {
    const block = inline ? { body: inline, end: start } : readBlock();
    return { note: { ...make(block.body, color), ...extra }, end: block.end, onLink };
  };

  let m: RegExpExecArray | null;
  if ((m = NOTE_AS_INLINE.exec(text))) return finish(m[1] || ' ', m[3], { alias: m[2]! });
  if ((m = NOTE_AS.exec(text))) return finish(undefined, m[2], { alias: m[1]! });
  if ((m = NOTE_LINK.exec(text))) {
    return finish(m[3], m[2], { side: (m[1]?.toLowerCase() as NoteSide) ?? 'bottom' }, true);
  }
  if ((m = NOTE_SIDE.exec(text))) {
    const extra: Partial<DiagramNote> = { side: m[1]!.toLowerCase() as NoteSide };
    if (m[2]) extra.target = m[2].replace(/^"([^"]+)"$/, '$1');
    return finish(m[4], m[3], extra);
  }
  return null;
}
