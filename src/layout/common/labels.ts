import type { LineNote } from '../../ast/class.js';
import { LINE_HEIGHT_RATIO, measureText } from '../sequence/measure.js';
import { withoutLinks } from './links.js';
import type { Position } from './types.js';

const MARKUP = /\*\*|\/\/|""|__|<[^<>]+>/g;
/** Around a note on a line. */
const NOTE_ROOM = 5;

export interface LabelBlock {
  w: number;
  h: number;
  /** Middle of the text, from the corner of the block. */
  text: Position;
  /** Corner of the note. */
  note: Position;
}

/** Room for the triangle in front of a label that says how to read it. */
export const leadOf = (rel: { label: string; labelDirection?: string }, size: number): number => (
  rel.label && rel.labelDirection && rel.labelDirection !== 'none' ? size : 0);

/** What stands next to a line: its label and its note; nothing without either. */
export function labelBlock(rel: { label: string; note?: LineNote; labelDirection?: string }, size = 13, room = 0): LabelBlock | undefined {
  const lead = leadOf(rel, size);
  const lines = rel.label ? withoutLinks(rel.label).split(/\\n|\n/) : [];
  const text = {
    w: lines.length > 0 ? Math.max(...lines.map((t) => measureText(t.replace(MARKUP, ''), size).width)) + room + lead : 0,
    h: lines.length > 0 ? lines.length * size * LINE_HEIGHT_RATIO + 2 : 0,
  };
  const { note } = rel;
  if (!note) return lines.length > 0 ? { ...text, text: { x: (text.w + lead) / 2, y: text.h / 2 }, note: { x: 0, y: 0 } } : undefined;
  const sheet = { w: note.w + NOTE_ROOM * 2, h: note.h + NOTE_ROOM * 2 };
  const beside = note.side === 'left' || note.side === 'right';
  const [w, h] = beside ? [text.w + sheet.w, Math.max(text.h, sheet.h)] : [Math.max(text.w, sheet.w), text.h + sheet.h];
  const first = note.side === 'left' || note.side === 'top';
  const at = (own: { w: number; h: number }, other: { w: number; h: number }, before: boolean): Position => (beside
    ? { x: before ? 0 : other.w, y: (h - own.h) / 2 } : { x: (w - own.w) / 2, y: before ? 0 : other.h });
  const [t, n] = [at(text, sheet, !first), at(sheet, text, first)];
  return { w, h, text: { x: t.x + (text.w + lead) / 2, y: t.y + text.h / 2 }, note: { x: n.x + NOTE_ROOM, y: n.y + NOTE_ROOM } };
}
