import type {
  GroupStartStmt, MessageStmt, NoteStmt, Participant, ParticipantBox, SequenceAst, SequenceStatement,
} from '../../ast/sequence.js';
import { resolveSkin, type Skin, type SkinProps } from '../../parser/common/skin.js';
import { cssColor } from '../../parser/common/source.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { buildHandwrittenNoticeShapes, handwrittenNoticeHeight, handwrittenNoticeWidth } from '../common/handwritten.js';
import { buildNote, type NoteBox } from '../common/notes.js';
import { amount, isHeavy, radiusOf, sizeOf } from '../common/looks.js';
import { decoratePage } from '../common/page.js';
import { roundedPolygon, translateShapes } from '../common/shapes.js';
import { recolorText, richText, type RichText } from '../common/text.js';
import { drawArrow, hasHead } from './arrows.js';
import { numberedTexts } from './autonumber.js';
import { buildHead, STROKE, type Head } from './heads.js';

const MARGIN = 10;
const HEAD_GAP = 10;
const TEXT = 13;
/** Room a message needs next to its text: 7 px at the tail, 17 at the head. */
const TAIL_GAP = 7;
const HEAD_ROOM = 17;
const ARROW_H = 14;
const LOOP_W = 42;
const LOOP_H = 13;
const BAR = 5;
const DELAY_H = 28;
const NOTE_H = 10;
const NOTE_TOP = 13;
const BOX_PAD = 4;
const BOX_FILL = '#DDDDDD';
const TAB_FILL = '#EEEEEE';
const DESTROY = '#A80036';
const FRAME: Style = { fill: 'none', stroke: '#000', strokeWidth: 1.5 };

type Span = [number, number];

interface Column {
  p: Participant;
  head: Head;
  x: number;
  /** Room to the left and right of the axis. */
  half: number;
  /** Open activations, innermost last. */
  active: Array<{ y: number; color?: string | undefined; caller?: number }>;
  bars: Array<{ level: number; y0: number; y1: number; color?: string | undefined }>;
  /** Top of the head of a participant created on the way. */
  created?: number;
  destroyed?: number;
}

interface Group {
  stmt: GroupStartStmt;
  y: number;
  h: number;
  label: RichText;
  second: RichText;
  branches: Array<{ y: number; color?: string | undefined; label?: RichText }>;
  spans: Array<() => Span>;
}

export function layoutSequence(ast: SequenceAst): Scene {
  const skin: Skin = ast.skin ?? { rules: [], globals: new Map() };
  const setting = (name: string): string | undefined => skin.globals.get(name)?.toLowerCase();
  const strict = setting('style') === 'strictuml';
  const guillemets = setting('guillemet') !== 'false';
  const label = (text: string, size = TEXT, bold = false): RichText =>
    richText(guillemets ? text.replace(/<<\s*([^<>\n]+?)\s*>>/g, '«$1»') : text.replace(/<</g, '~<~<'), size, bold);

  /** Text in the font set for its kind. */
  const styled = (text: string, kind: string, usual = TEXT, bold = false): RichText =>
  {
    const look = resolveSkin(skin, kind, []);
    return label(text, sizeOf(look, usual), isHeavy(look.fontStyle, bold));
  };

  const used = ast.hideUnlinked ? referenced(ast.statements) : null;
  const columns: Column[] = ast.participants
    .filter((p) => !used || used.has(p.id))
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (a.p.order ?? Infinity) - (b.p.order ?? Infinity) || a.i - b.i)
    .map(({ p }) => {
      const head = buildHead(p, skin, {
        actorStyle: resolveSkin(skin, 'actor', []).figure, guillemets,
        stereotypeBelow: setting('stereotypeposition') === 'bottom',
        underline: setting('participant') === 'underline',
      });
      return { p, head, x: 0, half: head.w / 2, active: [], bars: [] };
    });
  const index = new Map(columns.map((c, i) => [c.p.id, i]));

  // --- what has to be known about x before it can be computed ---------------
  const constraints: Array<{ a: number; b: number; d: number }> = [];
  /** Extents of whatever may reach beyond the participants. */
  const extents: Array<() => Span> = [];
  /** How far messages from and to the borders of the diagram reach out. */
  const reach: { left: Array<() => number>; right: Array<() => number> } = { left: [], right: [] };
  const border = { left: 0, right: 0 };
  let content: Span = [0, 0];
  const behind: Array<() => Shape[]> = [];
  const items: Array<() => Shape[]> = [];

  const boxes = boxRuns(columns.map((c) => c.p));
  const boxTitles = new Map(boxes.map((b) => [b, b.box.title ? styled(b.box.title, 'box', TEXT, true) : undefined]));
  const boxRow = Math.max(0, ...[...boxTitles.values()].map((t) => (t ? t.h + 5 : 0)));
  const depth = Math.max(0, ...boxes.map((b) => b.level + 1));
  for (const b of boxes) {
    const want = (boxTitles.get(b)?.w ?? 0) + 10;
    const [first, last] = [columns[b.from]!, columns[b.to]!];
    if (b.from === b.to) first.half = Math.max(first.half, want / 2 - BOX_PAD);
    else constraints.push({ a: b.from, b: b.to, d: want - BOX_PAD * 2 - first.half - last.half });
  }

  // --- walk through time ----------------------------------------------------
  const firstCreated = new Set(ast.statements.flatMap((s) => (s.type === 'message' && s.create ? [s.to] : [])));
  const headTop = MARGIN + depth * boxRow;
  const headH = Math.max(0, ...columns.filter((c) => !firstCreated.has(c.p.id)).map((c) => c.head.h));
  const top = headTop + headH + 1;
  let y = top;
  /** Where an `activate` on its own line starts: at the arrow before it. */
  let eventY = y;
  let previous: { y0: number; arrowY: number; note?: { col: number; box: NoteBox } } | null = null;
  let autoActivate = false;
  let pageBreak: number | null = null;
  const delays: Span[] = [];
  const anchors = new Map<string, { y: number; x: () => number }>();
  const groups: Group[] = [];
  const consumed = new Set<number>();
  const activations: number[] = [];
  /** Who last sent a message to a participant; `return` goes back there. */
  const callers = new Map<number, number>();
  const texts = numberedTexts(ast.statements);

  const addSpan = (span: () => Span, outer = true): void => {
    groups[groups.length - 1]?.spans.push(span);
    if (outer) extents.push(span);
  };
  const left = (c: Column, level: number): number => c.x - (level > 0 ? BAR : 0);
  const right = (c: Column, level: number): number => c.x + BAR * level;

  const activate = (i: number, at: number, color?: string, caller?: number): void => {
    columns[i]!.active.push({ y: at, color, ...(caller !== undefined ? { caller } : {}) });
    activations.push(i);
  };
  const deactivate = (i: number, at: number): number | undefined => {
    const c = columns[i]!;
    const bar = c.active.pop();
    if (!bar) return undefined;
    activations.splice(activations.lastIndexOf(i), 1);
    c.bars.push({ level: c.active.length, y0: bar.y, y1: at, color: bar.color });
    return bar.caller;
  };
  const destroy = (i: number, at: number): void => {
    const c = columns[i]!;
    while (c.active.length > 0) deactivate(i, at);
    c.destroyed = at;
    const color = resolveSkin(skin, 'lifeline', []).stroke ?? DESTROY;
    const style = { stroke: color, strokeWidth: 2 };
    items.push(() => [
      { type: 'line', x1: c.x - 9, y1: at - 9, x2: c.x + 9, y2: at + 9, style },
      { type: 'line', x1: c.x - 9, y1: at + 9, x2: c.x + 9, y2: at - 9, style },
    ]);
  };

  const arrowSkin = resolveSkin(skin, 'arrow', []);
  const arrowDash = arrowSkin.dash ?? '2,2';
  const centered = setting('defaulttextalignment') === 'center';
  const maxText = Number(setting('maxmessagesize') ?? setting('wrapwidth')) || 0;

  const message = (m: MessageStmt, i: number): void => {
    const [from, to] = [index.get(m.from), index.get(m.to)];
    const text = label(wrap(texts[i]!, maxText), sizeOf(arrowSkin, TEXT));
    const y0 = m.parallel && previous ? previous.y0 : y;
    const self = from !== undefined && from === to;

    // Activations written on the next lines belong to this message: they
    // decide where the arrow ends.
    let started = m.activateTarget || (autoActivate && !m.create && !m.destroy && to !== undefined) ? 1 : 0;
    const notes: Array<{ stmt: NoteStmt; box: NoteBox }> = [];
    for (let k = i + 1; k < ast.statements.length; k++) {
      const s = ast.statements[k]!;
      if (s.type === 'activate') started += index.get(s.target) === to ? 1 : 0;
      else if (s.type === 'note' && s.shorthand && !s.alignToPrev && !notes.some((n) => n.stmt.position === s.position)) {
        notes.push({ stmt: s, box: noteBox(s, texts[k]!) });
        consumed.add(k);
      } else if (s.type !== 'deactivate') break;
    }

    const below = setting('responsemessagebelowarrow') === 'true' && !self && from !== undefined && to !== undefined && from > to;
    let y1 = y0 + ARROW_H - (below ? 2 : 0) + (below ? 0 : text.h);
    if (m.parallel && previous && !self) y1 = Math.max(y1, previous.arrowY);
    let bottom = y1 + (below ? text.h + 2 : 0);
    const color = m.color ?? arrowSkin.stroke ?? STROKE;
    const look = {
      color, width: m.bold ? 2 : arrowSkin.lineWidth ?? 1, triangle: strict,
      dash: m.style === 'dashed' ? arrowDash : arrowSkin.lineStyle === 'dashed' ? arrowSkin.dash ?? '7,7' : undefined,
    };
    const ends = { start: m.startMarker, startHead: m.startHead, end: m.endMarker ?? 'arrow', endHead: m.endHead };
    const paint = (shapes: Shape[]): Shape[] => (m.hidden ? [] : recolorText(shapes, arrowSkin));

    if (self) {
      const c = columns[from]!;
      const before = c.active.length;
      const after = Math.max(0, before + started - (m.deactivateSource ? 1 : 0));
      const y2 = y1 + LOOP_H;
      const mirrored = m.reverse;
      const width = Math.max(LOOP_W, text.w + TAIL_GAP);
      const room = ast.messageSpan ? LOOP_W : width;
      if (mirrored) {
        if (from > 0) constraints.push({ a: from - 1, b: from, d: room + 12 });
      } else if (from + 1 < columns.length) {
        constraints.push({ a: from, b: from + 1, d: room + BAR * Math.max(before, after) + 12 });
      }
      const edge = (level: number): number => (mirrored ? left(c, level) : right(c, level));
      addSpan(() => (mirrored
        ? [edge(after) - width - 5, c.x] : [c.x, edge(after) + width + 5]));
      addSpan(() => [c.x - 16, c.x + 16], false);
      items.push(() => {
        const s = mirrored ? -1 : 1;
        const out = Math.max(...[before, after].map((l) => edge(l) * s)) * s + LOOP_W * s;
        const at = edge(Math.max(before, after)) + s * TAIL_GAP;
        return paint([
          ...drawArrow([[edge(before), y1], [out, y1], [out, y2], [edge(after), y2]], ends, look),
          ...text.draw(at, y0 + NOTE_H + text.h / 2 - 1, mirrored ? 'end' : 'start'),
        ]);
      });
      sideNotes(notes, y0, () => [
        Math.min(left(c, before), mirrored ? edge(after) - width : Infinity),
        Math.max(right(c, before), mirrored ? -Infinity : edge(after) + width + 3),
      ]);
      previous = { y0, arrowY: y1 };
      if (m.deactivateSource) deactivate(from, y1);
      if (started > 0 && (m.activateTarget || autoActivate)) activate(from, y2, m.activationColor, from);
      if (m.anchor) anchors.set(m.anchor, { y: y2, x: () => c.x });
      if (m.destroy) destroy(from, y2);
      finish(y0, y2, y2);
      return;
    }

    const source = from === undefined ? undefined : columns[from]!;
    const target = to === undefined ? undefined : columns[to]!;
    if (!source && !target) return;
    if (from !== undefined && to !== undefined) callers.set(to, from);
    const sourceLevel = source?.active.length ?? 0;
    const targetLevel = (target?.active.length ?? 0) + started;

    /** Head of a participant that comes into being with this message. */
    let headAt: number | undefined;
    if (m.create && target) {
      headAt = Math.max(y0 + 5, y1 - target.head.h / 2);
      y1 = Math.max(y1, headAt + Math.min(target.head.h / 2, 20));
      target.created = headAt;
      bottom = Math.max(bottom, y1, headAt + target.head.h - NOTE_TOP);
    }
    const y2 = y1 + (m.duration ?? 0);
    bottom = Math.max(bottom, y2);

    // Which way the arrow runs, and how much room its text needs.
    const toRight = source && target ? from! < to!
      : /right/.test(m.toBoundary ?? '') || /left/.test(m.fromBoundary ?? '');
    const room = text.w + TAIL_GAP + HEAD_ROOM;
    const [xl, xr] = [(c: Column, l: number) => right(c, l), (c: Column, l: number) => left(c, l)];
    let start: () => number;
    let end: () => number;
    if (source && target) {
      const lo = Math.min(from!, to!);
      const hi = Math.max(from!, to!);
      const [lowLevel, highLevel] = from === lo ? [sourceLevel, targetLevel] : [targetLevel, sourceLevel];
      if (!ast.messageSpan) {
        constraints.push({
          a: lo, b: hi,
          d: room + BAR * lowLevel + (headAt !== undefined ? target.half : highLevel > 0 ? BAR : 0),
        });
      }
      const targetEdge = (): number => (headAt !== undefined
        ? target.x - Math.sign(target.x - source.x) * target.half
        : toRight ? xr(target, targetLevel) : xl(target, targetLevel));
      start = () => (toRight ? xl(source, sourceLevel) : xr(source, sourceLevel));
      end = targetEdge;
      addSpan(() => [columns[lo]!.x - 16, columns[hi]!.x + 16], false);
    } else {
      const c = (source ?? target)!;
      const level = source ? sourceLevel : targetLevel;
      const where = (m.fromBoundary ?? m.toBoundary)!;
      const outward = /right/.test(where) ? 1 : -1;
      const near = (): number => (outward > 0 ? right(c, level) : left(c, level));
      const far = (): number => (where.startsWith('short') ? near() + outward * room
        : outward > 0 ? border.right : border.left);
      if (where.startsWith('short')) {
        const next = (source ? from! : to!) + outward;
        if (columns[next]) {
          constraints.push({ a: Math.min(next, next - outward), b: Math.max(next, next - outward), d: room + BAR * level + 12 });
        }
        addSpan(() => [Math.min(near(), far()), Math.max(near(), far())]);
      } else {
        (outward > 0 ? reach.right : reach.left).push(() => near() + outward * room);
        addSpan(() => [Math.min(near(), far()), Math.max(near(), far())], false);
      }
      addSpan(() => [c.x - 16, c.x + 16], false);
      [start, end] = source ? [near, far] : [far, near];
    }

    const align = setting('messagealign') ?? (centered ? 'center' : undefined);
    items.push(() => {
      const [xs, xe] = [start(), end()];
      const heads = [hasHead(ends.start, ends.startHead), hasHead(ends.end, ends.endHead)] as const;
      const [headLeft, headRight] = toRight ? heads : [heads[1], heads[0]];
      const lo = Math.min(xs, xe) + (headLeft ? HEAD_ROOM : TAIL_GAP);
      const hi = Math.max(xs, xe) - (headRight ? HEAD_ROOM : TAIL_GAP);
      const side = align === 'center' ? 'middle'
        : align === 'right' || (align === 'direction' && toRight) || (align === 'reversedirection' && !toRight)
          || /^left/.test(m.fromBoundary ?? m.toBoundary ?? '') ? 'end' : 'start';
      const at = side === 'middle' ? (lo + hi) / 2 : side === 'end' ? hi : lo;
      return paint([
        ...drawArrow([[xs, y1], [xe, y2]], ends, look),
        ...(side === 'middle' && centered ? text.drawCentered(at, below ? y1 + 2 + text.h / 2 : y1 - 4 - text.h / 2)
          : text.draw(at, below ? y1 + 2 + text.h / 2 : y1 - 4 - text.h / 2, side)),
      ]);
    });
    if (headAt !== undefined) {
      const head = headAt;
      items.push(() => target!.head.draw(target!.x, head));
    }
    sideNotes(notes, headAt !== undefined ? Math.max(y0, y1 - NOTE_TOP - 6) : y0, () => {
      const [a, b] = [start(), end()];
      const size = headAt !== undefined ? target!.half * 2 : 0;
      return [Math.min(a, b) - (toRight ? 0 : size), Math.max(a, b) + (toRight ? size : 0)];
    });
    if (m.anchor) anchors.set(m.anchor, { y: y1, x: () => (start() + end()) / 2 });
    previous = { y0, arrowY: y1 };
    if (m.deactivateSource && from !== undefined) deactivate(from, y2);
    if (to !== undefined && (m.activateTarget || (autoActivate && !m.create && !m.destroy))) {
      activate(to, y2, m.activationColor, from);
    }
    if (m.destroy && to !== undefined) destroy(to, y2);
    finish(y0, bottom, y2);
  };

  /** Move on below a message and the notes beside it. */
  let noteBottom = 0;
  const finish = (y0: number, bottom: number, arrowY: number): void => {
    y = Math.max(bottom, noteBottom, previous && y0 < y ? y : 0);
    noteBottom = 0;
    eventY = arrowY;
  };

  const noteBox = (s: NoteStmt, text: string): NoteBox => buildNote(text, s.color, { shape: s.shape });
  const placeNote = (box: NoteBox, x: () => number, at: number, width?: () => number): void => {
    addSpan(() => [x() - 5, x() + Math.max(box.w, width?.() ?? 0) + 5]);
    items.push(() => box.draw(x(), at, undefined, width?.()));
  };
  const sideNotes = (notes: Array<{ stmt: NoteStmt; box: NoteBox }>, y0: number, sides: () => Span): void => {
    for (const { stmt, box } of notes) {
      placeNote(box, stmt.position === 'left' ? () => sides()[0] - 5 - box.w : () => sides()[1] + 5, y0 + NOTE_TOP);
      noteBottom = Math.max(noteBottom, y0 + box.h + NOTE_H);
    }
  };

  const note = (s: NoteStmt, i: number): void => {
    const box = noteBox(s, texts[i]!);
    const beside = (s.alignToPrev && previous) || null;
    const y0 = beside ? beside.y0 : y;
    const cols = s.position === 'across' ? [0, columns.length - 1]
      : s.targets.map((t) => index.get(t)!).sort((a, b) => a - b);
    const [a, b] = [columns[cols[0]!], columns[cols[cols.length - 1]!]];
    if (!a || !b) return;
    if (s.position === 'left' || s.position === 'right') {
      const level = a.active.length;
      placeNote(box, s.position === 'left'
        ? () => left(a, level) - 5 - box.w : () => right(a, level) + 5, y0 + NOTE_TOP);
    } else {
      const width = a === b && s.position === 'over' ? undefined
        : (): number => b.x - a.x + a.half + b.half - 10;
      const w = (): number => Math.max(box.w, width?.() ?? 0);
      placeNote(box, () => (a.x + b.x) / 2 - w() / 2, y0 + NOTE_TOP, width);
      if (a === b) {
        const other = beside?.note;
        if (other && other.col !== cols[0]) {
          constraints.push({
            a: Math.min(other.col, cols[0]!), b: Math.max(other.col, cols[0]!), d: (other.box.w + box.w) / 2 + 10,
          });
        }
      }
    }
    y = Math.max(beside ? y : 0, y0 + box.h + NOTE_H);
    eventY = y;
    previous = { y0, arrowY: y0 + ARROW_H, ...(a === b && s.position === 'over' ? { note: { col: cols[0]!, box } } : {}) };
  };

  const openGroup = (stmt: GroupStartStmt): void => {
    const partition = stmt.kind === 'partition';
    const named = stmt.kind === 'group' || partition;
    const look = resolveSkin(skin, 'group', []);
    const text = label(named ? stmt.label || stmt.kind : stmt.kind, look.headerSize ?? sizeOf(look, TEXT), true);
    const second = named ? stmt.label2 : stmt.label;
    const group: Group = {
      stmt, y: y + 12, h: text.h + (partition ? 10 : 2), label: text,
      second: styled(second ? `[${second}]` : '', 'group', 11, true),
      branches: [], spans: [],
    };
    group.branches.push({ y: group.y, color: stmt.branchColor });
    groups.push(group);
    y = group.y + group.h + (partition ? 0 : 2);
    eventY = y;
  };
  const closeGroup = (): void => {
    const group = groups.pop();
    if (!group) return;
    const bottom = y + 8;
    y = bottom + 6;
    eventY = y;
    const partition = group.stmt.kind === 'partition';
    const tabW = Math.max(group.label.w + 45, 60);
    const look = resolveSkin(skin, 'group', []);
    const line = { ...FRAME, ...(look.stroke ? { stroke: look.stroke } : {}), ...(look.lineWidth !== undefined ? { strokeWidth: look.lineWidth } : {}) };
    const round = radiusOf(look, 0);
    const span = (): Span => {
      if (partition) return content;
      const own = group.spans.map((s) => s());
      const lo = own.length > 0 ? Math.min(...own.map((s) => s[0])) : content[0];
      const hi = own.length > 0 ? Math.max(...own.map((s) => s[1])) : content[1];
      return [lo, Math.max(hi, lo + tabW + (group.second.w ? group.second.w + 31 : 15),
        ...group.branches.map((b) => lo + (b.label?.w ?? 0) + 15))];
    };
    if (!partition) addSpan(() => [span()[0] - 19, span()[1] + 19], false);
    if (!partition) extents.push(() => [span()[0] - 3, span()[1] + 9]);
    behind.push(() => {
      const [x0, x1] = span();
      return group.branches.flatMap((b, k): Shape[] => {
        const fill = b.color ?? (partition ? group.stmt.tabColor : undefined) ?? look.body ?? look.fill;
        const end = group.branches[k + 1]?.y ?? bottom;
        if (!fill) return [];
        const style = { fill, stroke: 'none' };
        if (round <= 0) return [{ type: 'rect', x: x0, y: b.y, w: x1 - x0, h: end - b.y, style }];
        const [upper, lower]: Array<Array<[number, number]>> = [[[x0, b.y], [x1, b.y]], [[x1, end], [x0, end]]];
        return [roundedPolygon([...upper!, ...lower!], [
          ...(k === 0 ? upper! : []), ...(k === group.branches.length - 1 ? lower! : [])], round, style)];
      });
    });
    // The font style of a group is not that of its tab.
    const plain = ({ fontStyle: _, ...rest }: SkinProps): SkinProps => rest;
    const inStyle = (shapes: Shape[]): Shape[] => recolorText(shapes, look.fontStyle ? { fontStyle: look.fontStyle } : {});
    items.push(() => {
      const [x0, x1] = span();
      const shapes: Shape[] = [];
      if (partition) shapes.push(...group.label.drawCentered((x0 + x1) / 2, group.y + 5 + group.label.h / 2));
      else {
        shapes.push(
          tab(x0, group.y, tabW, group.h, round, { ...line, fill: group.stmt.tabColor ?? look.header ?? TAB_FILL }),
          ...recolorText(group.label.draw(x0 + 15, group.y + group.h / 2, 'start'), plain(headerOf(look))),
          ...inStyle(group.second.draw(x0 + tabW + 15, group.y + group.h / 2, 'start')),
        );
      }
      shapes.push({ type: 'rect', x: x0, y: group.y, w: x1 - x0, h: bottom - group.y, ...(round ? { rx: round, ry: round } : {}), style: line });
      for (const b of group.branches.slice(1)) {
        shapes.push(
          { type: 'line', x1: x0, y1: b.y, x2: x1, y2: b.y, style: { ...line, strokeWidth: 1, strokeDasharray: '2,2' } },
          ...inStyle(b.label?.draw(x0 + 5, b.y + 2 + b.label.h / 2, 'start') ?? []),
        );
      }
      return recolorText(shapes, plain(look));
    });
  };

  const step = (stmt: SequenceStatement, i: number): void => {
    const past = previous;
    if (!/^(?:message|note|activate|deactivate|destroy|autonumber)$/.test(stmt.type)) previous = null;
    switch (stmt.type) {
      case 'message': message(stmt, i); return;
      case 'note': note(stmt, i); return;
      case 'autoactivate': autoActivate = stmt.enabled; previous = past; return;
      case 'activate': {
        const i = index.get(stmt.target)!;
        activate(i, eventY, stmt.color, callers.get(i));
        return;
      }
      case 'deactivate': deactivate(index.get(stmt.target)!, eventY); return;
      case 'destroy': destroy(index.get(stmt.target)!, eventY); return;
      case 'return': reply(stmt.text, i); return;
      case 'groupStart': openGroup(stmt); return;
      case 'groupElse': {
        const group = groups[groups.length - 1];
        if (!group) return;
        const text = styled(stmt.label ? `[${stmt.label}]` : '', 'group', 11, true);
        group.branches.push({ y: y + 9, color: stmt.branchColor, label: text });
        y += 9 + Math.max(9.8, text.h - 4);
        break;
      }
      case 'groupEnd': closeGroup(); return;
      case 'space': y += stmt.size; break;
      case 'divider': {
        if (stmt.kind === 'delay') {
          const text = styled(stmt.label, 'delay', 11);
          const at = y;
          y += DELAY_H + text.h;
          delays.push([at + 8, y + 8]);
          items.push(() => recolorText(text.drawCentered(middle(), at + 8 + (DELAY_H + text.h) / 2), resolveSkin(skin, 'delay', [])));
        } else divider(stmt.label);
        break;
      }
      case 'ref': reference(stmt.targets, texts[i]!); break;
      case 'duration': duration(stmt.from, stmt.to, stmt.text); return;
      default: return;
    }
    eventY = y;
  };

  const middle = (): number => (columns.length > 0 ? (columns[0]!.x + columns[columns.length - 1]!.x) / 2 : 0);

  const reply = (text: string, i: number): void => {
    const responder = activations[activations.length - 1];
    const last = ast.statements.slice(0, i).reverse().find((s): s is MessageStmt => s.type === 'message');
    const caller = responder !== undefined ? columns[responder]!.active.at(-1)!.caller : undefined;
    const from = responder !== undefined ? columns[responder]!.p.id : last?.to;
    const to = caller !== undefined ? columns[caller]!.p.id : last?.from;
    if (!from || !to) return;
    texts[i] = text;
    const auto = autoActivate;
    autoActivate = false;
    message({
      type: 'message', from, to, text, style: 'dashed', reverse: false, endMarker: 'arrow',
      ...(responder !== undefined ? { deactivateSource: true } : {}),
    }, i);
    autoActivate = auto;
  };

  const divider = (text: string): void => {
    const title = styled(text, 'divider', TEXT, true);
    const look = resolveSkin(skin, 'divider', []);
    const round = radiusOf(look, 0);
    const fill = look.fill ?? TAB_FILL;
    const stroke = look.stroke ?? '#000';
    const [boxY, h] = [y + 18, text ? title.h + 8 : 6];
    y = boxY + h + 2;
    // The title stands left in its box.
    const wide = title.w + 18.5;
    extents.push(() => [middle() - wide / 2 - 12, middle() + wide / 2 + 12]);
    items.push(() => {
      const [x0, x1] = content;
      const [cx, cy, w] = [(x0 + x1) / 2, boxY + h / 2, wide];
      const rule = (dy: number): Shape =>
        ({ type: 'line', x1: x0, y1: cy + dy, x2: x1, y2: cy + dy, style: { stroke, strokeWidth: 1 } });
      return recolorText([
        { type: 'rect', x: x0, y: cy - 1.5, w: x1 - x0, h: 3, style: { fill, stroke: 'none' } },
        rule(-1.5), rule(1.5),
        ...(text ? [{ type: 'rect', x: cx - w / 2, y: boxY, w, h, ...(round ? { rx: round, ry: round } : {}), style: { fill, stroke, strokeWidth: look.lineWidth ?? 2 } } satisfies Shape] : []),
        ...title.drawCentered(cx - 3.25, cy),
      ], look);
    });
  };

  const reference = (targets: string[], text: string): void => {
    const cols = targets.map((t) => columns[index.get(t)!]).filter((c): c is Column => !!c);
    if (cols.length === 0) return;
    const body = styled(text, 'reference', 12);
    const mark = styled('ref', 'reference', TEXT, true);
    const look = resolveSkin(skin, 'reference', []);
    const round = radiusOf(look, 0);
    const [at, tabH, tabW] = [y + 8, Math.max(17, mark.h + 1), Math.max(65, mark.w + 45)];
    const h = tabH + body.h + 8;
    y = at + h - 3;
    const span = (): Span => {
      const lo = Math.min(...cols.map((c) => c.x - c.half)) + 2;
      const hi = Math.max(...cols.map((c) => c.x + c.half)) - 2;
      return [lo, Math.max(hi, lo + body.w + 8, lo + tabW + 1)];
    };
    addSpan(span);
    const stroke = look.stroke ?? '#000';
    items.push(() => {
      const [x0, x1] = span();
      return recolorText([
        { type: 'rect', x: x0, y: at, w: x1 - x0, h, ...(round ? { rx: round, ry: round } : {}), style: { ...FRAME, stroke, strokeWidth: look.lineWidth ?? 1.5, fill: look.fill ?? 'none' } },
        tab(x0, at, tabW, tabH, round, { stroke, strokeWidth: 2, fill: look.header ?? TAB_FILL }),
        ...recolorText(mark.draw(x0 + 13, at + tabH / 2, 'start'), headerOf(look)),
        ...body.drawCentered((x0 + x1) / 2, at + tabH + 4 + body.h / 2),
      ], look);
    });
  };

  const durations: Array<() => void> = [];
  const duration = (from: string, to: string, text: string): void => {
    durations.push(() => {
      const [a, b] = [anchors.get(from), anchors.get(to)];
      if (!a || !b) return;
      const [y1, y2] = [Math.min(a.y, b.y) + 1, Math.max(a.y, b.y) - 1];
      const title = label(text, TEXT, true);
      const x = a.y <= b.y ? a.x : b.x;
      extents.push(() => [x() - 5, x() + title.w + 9]);
      items.push(() => [
        ...drawArrow([[x(), y1], [x(), y2]], { start: 'arrow', end: 'arrow' }, { color: STROKE, width: 1 }),
        ...title.draw(x() + 4, (y1 + y2) / 2, 'start'),
      ]);
    });
  };

  for (const [i, stmt] of ast.statements.entries()) {
    if (consumed.has(i)) continue;
    if (stmt.type === 'newpage') {
      if (ast.ignoreNewpage) continue;
      // An SVG shows the first page only.
      pageBreak = y + 18;
      break;
    }
    step(stmt, i);
  }
  while (groups.length > 0) closeGroup();
  for (const d of durations) d();
  const end = pageBreak !== null ? pageBreak + 12 : y + 18;
  columns.forEach((c, i) => {
    while (c.active.length > 0) deactivate(i, end);
  });

  // --- columns --------------------------------------------------------------
  const chain = (p: Participant): ParticipantBox[] => {
    const out: ParticipantBox[] = [];
    for (let b = p.box; b; b = b.parent) out.push(b);
    return out;
  };
  const boxGap = amount('BoxPadding') ?? 0;
  for (let i = 1; i < columns.length; i++) {
    const [a, b] = [columns[i - 1]!, columns[i]!];
    const [ca, cb] = [chain(a.p), chain(b.p)];
    const crossed = ca.filter((x) => !cb.includes(x)).length + cb.filter((x) => !ca.includes(x)).length;
    constraints.push({ a: i - 1, b: i, d: a.half + b.half + HEAD_GAP + crossed * (BOX_PAD + 2 + boxGap) });
  }
  columns.forEach((c, i) => {
    c.x = i === 0 ? 0 : -Infinity;
    for (const k of constraints) if (k.b === i && k.a !== i) c.x = Math.max(c.x, columns[k.a]!.x + k.d);
  });

  const boxSpan = (b: BoxRun): Span => [
    columns[b.from]!.x - columns[b.from]!.half - BOX_PAD, columns[b.to]!.x + columns[b.to]!.half + BOX_PAD,
  ];
  extents.push(...columns.map((c) => (): Span => [c.x - c.half, c.x + c.half]), ...boxes.map((b) => () => boxSpan(b)));
  border.left = Math.min(...columns.map((c) => c.x - c.half), ...reach.left.map((f) => f()));
  border.right = Math.max(...columns.map((c) => c.x + c.half), ...reach.right.map((f) => f()));
  const spans = columns.length > 0 ? [[border.left, border.right] as Span, ...extents.map((f) => f())] : [[0, 0] as Span];
  content = [Math.min(...spans.map((s) => s[0])), Math.max(...spans.map((s) => s[1]))];
  // Partitions span the diagram and need room around what is in them.
  if (ast.statements.some((s) => s.type === 'groupStart' && s.kind === 'partition')) content = [content[0] - 10, content[1] + 10];

  // --- drawing --------------------------------------------------------------
  const footbox = !ast.hideFootbox && !strict;
  const footH = footbox ? Math.max(0, ...columns.map((c) => c.head.h)) : 0;
  const boxEnd = end + footH + 7;
  const shapes: Shape[] = [];
  for (const b of boxes) {
    const [x0, x1] = boxSpan(b);
    const boxY = headTop - (depth - b.level) * boxRow + 1;
    const names = b.box.stereotypes ?? [];
    const look = { ...resolveSkin(skin, 'box', names), ...resolveSkin(skin, 'sequencebox', names) };
    const title = boxTitles.get(b);
    shapes.push(
      {
        type: 'rect', x: x0, y: boxY, w: x1 - x0, h: boxEnd - boxY, ...(look.round ? { rx: look.round / 2, ry: look.round / 2 } : {}),
        style: { fill: b.box.color ?? look.fill ?? BOX_FILL, stroke: look.stroke ?? STROKE, strokeWidth: 0.5, shadow: false },
      },
      ...recolorText(title?.drawCentered((x0 + x1) / 2, boxY + 2 + title.h / 2) ?? [], look),
    );
  }
  for (const f of behind) shapes.push(...f());

  const lifeline = resolveSkin(skin, 'lifeline', []);
  const delay = resolveSkin(skin, 'delay', []);
  const lineStyle = (dash: string | undefined): Style => ({
    stroke: lifeline.stroke ?? STROKE, strokeWidth: lifeline.lineWidth ?? 0.5, ...(dash ? { strokeDasharray: dash } : {}),
  });
  const solid = lifeline.lineStyle === 'solid';
  for (const c of columns) {
    const from = c.created !== undefined ? c.created + c.head.h : top;
    const to = c.destroyed ?? end;
    let at = from;
    const segment = (until: number, style: Style): void => {
      const stop = Math.min(until, to);
      if (stop > at) shapes.push({ type: 'line', x1: c.x, y1: at, x2: c.x, y2: stop, style });
      at = Math.max(at, stop);
    };
    for (const [d0, d1] of delays) {
      segment(d0, lineStyle(solid ? undefined : lifeline.dash ?? '5,5'));
      segment(d1, { ...lineStyle(delay.dash ?? '1,4'), ...(delay.stroke ? { stroke: delay.stroke } : {}) });
    }
    segment(Infinity, lineStyle(solid ? undefined : lifeline.dash ?? '5,5'));
  }
  for (const c of columns) {
    for (const bar of [...c.bars].sort((a, b) => a.level - b.level)) {
      shapes.push({
        type: 'rect', x: c.x - BAR + bar.level * BAR, y: bar.y0, w: BAR * 2, h: Math.max(bar.y1 - bar.y0, 0),
        style: { fill: bar.color ?? lifeline.fill ?? '#FFFFFF', stroke: STROKE, strokeWidth: 1 },
      });
    }
  }
  for (const c of columns) {
    if (c.created === undefined) shapes.push(...c.head.draw(c.x, headTop + headH - c.head.h));
  }
  if (footbox) for (const c of columns) shapes.push(...c.head.draw(c.x, end, true));
  for (const f of items) shapes.push(...f());
  if (pageBreak !== null) {
    shapes.push({
      type: 'line', x1: content[0], y1: pageBreak, x2: content[1], y2: pageBreak,
      style: { stroke: STROKE, strokeWidth: 0.5, strokeDasharray: '2,2' },
    });
  }

  translateShapes(shapes, MARGIN - content[0], 0);
  const background = skin.globals.get('backgroundcolor');
  let scene: Scene = {
    width: Math.max(content[1] - content[0], 1) + MARGIN * 2,
    height: (boxes.length > 0 ? boxEnd : end + footH) + MARGIN,
    children: shapes,
  };
  if (setting('handwritten') === 'true') {
    const h = handwrittenNoticeHeight();
    translateShapes(scene.children, 0, h);
    scene = {
      width: Math.max(scene.width, handwrittenNoticeWidth()), height: scene.height + h,
      children: [...buildHandwrittenNoticeShapes(0, 0), ...scene.children],
    };
  }
  scene = decoratePage(scene, ast.page);
  return background ? { ...scene, background: cssColor(background) } : scene;
}

/** Header of a frame: a tab with its lower right corner cut off. */
/** The look of the word in the tab of a frame. */
const headerOf = (look: SkinProps): SkinProps => ({
  ...look, ...(look.headerText ? { text: look.headerText } : {}), ...(look.headerFamily ? { fontFamily: look.headerFamily } : {}),
});

function tab(x: number, y: number, w: number, h: number, round: number, style: Style): Shape {
  return roundedPolygon([[x, y], [x + w, y], [x + w, y + h - 10], [x + w - 10, y + h], [x, y + h]], [[x, y]], round, { ...style, shadow: false });
}

interface BoxRun {
  box: ParticipantBox;
  /** Nesting depth, 0 for the outermost. */
  level: number;
  from: number;
  to: number;
}

/** Runs of neighbouring participants that share a box, outermost first. */
function boxRuns(participants: Participant[]): BoxRun[] {
  const runs: BoxRun[] = [];
  participants.forEach((p, i) => {
    const chain: ParticipantBox[] = [];
    for (let b = p.box; b; b = b.parent) chain.unshift(b);
    chain.forEach((box, level) => {
      const open = runs.find((r) => r.box.id === box.id && r.to === i - 1);
      if (open) open.to = i;
      else runs.push({ box, level, from: i, to: i });
    });
  });
  return runs.sort((a, b) => a.level - b.level);
}

/** Break lines at spaces so that none is wider than `max`. */
function wrap(text: string, max: number): string {
  if (!max) return text;
  return text.split('\n').map((line) => {
    const out: string[] = [];
    for (const word of line.split(' ')) {
      const joined = out.length > 0 ? `${out[out.length - 1]} ${word}` : word;
      if (out.length > 0 && richText(joined, TEXT).w <= max) out[out.length - 1] = joined;
      else out.push(word);
    }
    return out.join('\n');
  }).join('\n');
}

function referenced(statements: SequenceStatement[]): Set<string> {
  const ids = new Set<string>();
  for (const s of statements) {
    if (s.type === 'message') [s.from, s.to].forEach((id) => ids.add(id));
    else if (s.type === 'note' || s.type === 'ref') s.targets.forEach((id) => ids.add(id));
    else if (s.type === 'activate' || s.type === 'deactivate' || s.type === 'destroy') ids.add(s.target);
  }
  return ids;
}
