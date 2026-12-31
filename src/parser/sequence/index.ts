import type {
  ActivateStmt,
  ArrowMarker,
  AutoActivateStmt,
  AutoNumberStmt,
  DeactivateStmt,
  DestroyStmt,
  DividerStmt,
  GroupElseStmt,
  GroupEndStmt,
  GroupKind,
  GroupStartStmt,
  MessageStmt,
  NewPageStmt,
  NotePosition,
  NoteShape,
  NoteStmt,
  Participant,
  ParticipantBox,
  ParticipantStereotype,
  RefStmt,
  ReturnStmt,
  ParticipantLine,
  ParticipantSection,
  ParticipantShape,
  SequenceAst,
  SequenceStatement,
} from '../../ast/sequence.js';
import {
  ACTIVATE, ACTOR_COLON, AUTOACTIVATE, AUTONUMBER, BOX_END, BOX_START, CREATE, DEACTIVATE, DELAY, DESTROY, DIVIDER,
  DURATION, GROUP_ELSE, GROUP_END, GROUP_START, HIDE, IGNORE_NEWPAGE, LINE_COMMENT, MESSAGE, NEWPAGE,
  NOTE_ACROSS_BLOCK, NOTE_ACROSS_INLINE, NOTE_END, NOTE_OVER_BLOCK, NOTE_OVER_BLOCK_FIRST_LINE, NOTE_OVER_INLINE,
  NOTE_SIDE_BLOCK, NOTE_SIDE_INLINE, PARTICIPANT, REF_END, REF_OVER_BLOCK, REF_OVER_INLINE, RETURN, SPACE, WRAPPER,
  extractName,
} from './patterns.js';
import { cssColor, stripNonContent } from '../common/source.js';
import { extractPage } from '../common/page.js';
import { readSkin } from '../common/skin.js';

interface PendingNote {
  position: NotePosition;
  shape: NoteShape;
  targets: string[];
  buffer: string[];
  color?: string;
  shorthand?: boolean;
  alignToPrev?: boolean;
}

interface PendingPartBlock {
  participant: Participant;
  buffer: string[];
}

interface PendingRef {
  targets: string[];
  buffer: string[];
}

/**
 * Splits a comma-separated participant target list, honouring `"..."` quoted
 * names. Used by `ref over A, "Bob the Great", C` and similar directives.
 */
function parseTargetList(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i]!)) i++;
    if (i >= s.length) break;
    let token: string;
    if (s[i] === '"') {
      const end = s.indexOf('"', i + 1);
      if (end < 0) { token = s.slice(i + 1).trim(); i = s.length; }
      else { token = s.slice(i + 1, end); i = end + 1; }
    } else {
      let j = i;
      while (j < s.length && s[j] !== ',') j++;
      token = s.slice(i, j).trim();
      i = j;
    }
    while (i < s.length && /\s/.test(s[i]!)) i++;
    if (i < s.length && s[i] === ',') i++;
    if (token) out.push(token);
  }
  return out;
}

/** `styling` is the source with pragmas and styles still in it. */
export function parseSequence(source: string, styling = source): SequenceAst {
  const ast: SequenceAst = {
    kind: 'sequence',
    title: '',
    header: '',
    footer: '',
    participants: [],
    statements: [],
  };
  const declared = new Map<string, Participant>();
  const extracted = extractPage(stripNonContent(source));
  const { page } = extracted;
  ast.title = page.title?.text ?? '';
  ast.header = page.header?.text ?? '';
  ast.footer = page.footer?.text ?? '';
  if (page.mainframe) ast.mainframe = page.mainframe.text;
  if (Object.keys(page).length > 0) ast.page = page;
  const skin = readSkin(styling);
  if (skin.rules.length > 0 || skin.globals.size > 0) ast.skin = skin;
  if (/^\s*!pragma\s+sequenceMessageSpan\s+true\b/im.test(styling)) ast.messageSpan = true;
  let pendingNote: PendingNote | null = null;
  let pendingPartBlock: PendingPartBlock | null = null;
  let pendingRef: PendingRef | null = null;
  let lastMessage: MessageStmt | null = null;
  // `/` directive — a bare `/` line preceding a note marks the next note for
  // y-alignment with the previously drawn note (side-by-side layout). The flag
  // is consumed by the next NoteStmt produced.
  let nextNoteAlignsToPrev = false;
  // Innermost open `box ... end box`; boxes nest through `parent`.
  let currentBox: ParticipantBox | null = null;
  let boxCounter = 0;
  const toCreate = new Set<string>();

  const addParticipant = (p: Participant): void => {
    if (declared.has(p.id)) return;
    if (currentBox && p.box === undefined) p.box = currentBox;
    declared.set(p.id, p);
    ast.participants.push(p);
  };

  for (const raw of extracted.source.split('\n')) {
    let text = raw.trim();

    if (pendingPartBlock !== null) {
      const pb = pendingPartBlock as PendingPartBlock;
      if (text === ']') {
        pb.participant.sections = buildParticipantSections(pb.buffer);
        addParticipant(pb.participant);
        pendingPartBlock = null;
        continue;
      }
      pb.buffer.push(raw);
      continue;
    }

    if (pendingRef !== null) {
      const pr = pendingRef as PendingRef;
      if (REF_END.test(text)) {
        const refStmt: RefStmt = {
          type: 'ref',
          targets: pr.targets,
          text: pr.buffer.join('\n'),
        };
        for (const id of refStmt.targets) addParticipant({ id, label: id, shape: 'participant' });
        ast.statements.push(refStmt);
        pendingRef = null;
      } else {
        pr.buffer.push(raw);
      }
      continue;
    }

    if (pendingNote !== null) {
      const pn = pendingNote as PendingNote;
      if (NOTE_END.test(text)) {
        const noteStmt: NoteStmt = {
          type: 'note',
          shape: pn.shape,
          position: pn.position,
          targets: pn.targets,
          text: pn.buffer.join('\n'),
        };
        if (pn.color) noteStmt.color = pn.color;
        if (pn.shorthand) noteStmt.shorthand = true;
        if (pn.alignToPrev) noteStmt.alignToPrev = true;
        for (const id of noteStmt.targets) addParticipant({ id, label: id, shape: 'participant' });
        ast.statements.push(noteStmt);
        pendingNote = null;
      } else {
        pn.buffer.push(raw);
      }
      continue;
    }

    if (!text) continue;
    if (LINE_COMMENT.test(text)) continue;
    if (WRAPPER.test(text)) continue;

    // `hide unlinked` flips the AST flag so the layout filters out participants
    // never referenced by any statement. Other `hide ...` variants are accepted
    // as no-ops so they don't leak into the message parser as phantom IDs.
    const hideMatch = HIDE.exec(text);
    if (hideMatch) {
      const rest = hideMatch[1]!.trim().toLowerCase();
      if (rest === 'unlinked') ast.hideUnlinked = true;
      else if (rest === 'footbox') ast.hideFootbox = true;
      continue;
    }

    // `ignore newpage` — diagram-level switch: when set, the layout drops every
    // `newpage` statement instead of truncating at the first one. Recognised
    // here (not inside parseStatement) because it's a global AST flag rather
    // than a positional statement.
    if (IGNORE_NEWPAGE.test(text)) {
      ast.ignoreNewpage = true;
      continue;
    }

    if (BOX_END.test(text)) {
      currentBox = (currentBox as ParticipantBox | null)?.parent ?? null;
      continue;
    }
    const boxMatch = BOX_START.exec(text);
    if (boxMatch) {
      const box: ParticipantBox = { id: ++boxCounter };
      const title = (boxMatch[1] ?? boxMatch[2] ?? '').trim();
      if (title) box.title = unescapeLabel(title);
      const stereotypes = [...boxMatch[3]!.matchAll(/<<\s*([^<>]+?)\s*>>/g)].flatMap((m) => m[1]!.split(/,\s*/));
      if (stereotypes.length > 0) box.stereotypes = stereotypes;
      if (boxMatch[4]) box.color = cssColor(boxMatch[4]);
      if (currentBox) box.parent = currentBox;
      currentBox = box;
      continue;
    }

    const create = CREATE.exec(text);
    if (create) {
      // `create Other` / `create control String` — the head is drawn at the
      // next message sent to the participant.
      const declaration = create[1] ? text.replace(/^create\s+/i, '') : text.replace(/^create/i, 'participant');
      const before = ast.participants.length;
      parseStatement(declaration, addParticipant, () => {}, () => {}, () => {}, null);
      const id = ast.participants[before]?.id ?? extractName(create[2], create[3]);
      toCreate.add(id);
      continue;
    }

    // Bare `/` directive: align the NEXT note's y to the most recently drawn
    // note's y (PlantUML side-by-side notes). Set a transient flag that the
    // next NoteStmt consumes; non-note statements between `/` and the note
    // clear it. `/ note …` and `& note …` say the same on one line.
    if (/^\/\s*$/.test(text)) {
      nextNoteAlignsToPrev = true;
      continue;
    }
    if (/^[/&]\s*[rh]?note\b/i.test(text)) {
      nextNoteAlignsToPrev = true;
      text = text.slice(1).trim();
    }

    const stmt = parseStatement(
      text,
      addParticipant,
      (note) => {
        if (nextNoteAlignsToPrev) {
          note.alignToPrev = true;
          nextNoteAlignsToPrev = false;
        }
        pendingNote = note;
      },
      (block) => { pendingPartBlock = block; },
      (ref) => { pendingRef = ref; },
      lastMessage,
    );
    if (stmt) {
      if (stmt.type === 'note' && nextNoteAlignsToPrev) {
        stmt.alignToPrev = true;
        nextNoteAlignsToPrev = false;
      } else if (stmt.type !== 'note') {
        // A non-note statement breaks the `/` chaining (the flag was set but
        // the next statement isn't a note); discard it so it doesn't latch
        // onto a later, unrelated note.
        nextNoteAlignsToPrev = false;
      }
      for (const id of participantsOf(stmt)) addParticipant({ id, label: id, shape: 'participant' });
      ast.statements.push(stmt);
      if (stmt.type === 'message') {
        lastMessage = stmt;
        if (toCreate.delete(stmt.to)) stmt.create = true;
      }
    }
  }

  return ast;
}

function participantsOf(stmt: SequenceStatement): string[] {
  switch (stmt.type) {
    case 'message': return (stmt.reverse ? [stmt.to, stmt.from] : [stmt.from, stmt.to]).filter(Boolean);
    case 'note': case 'ref': return stmt.targets;
    case 'activate': case 'deactivate': case 'destroy': return [stmt.target];
    default: return [];
  }
}

function parseStatement(
  text: string,
  addParticipant: (p: Participant) => void,
  setPendingNote: (n: PendingNote) => void,
  setPendingPartBlock: (b: PendingPartBlock) => void,
  setPendingRef: (r: PendingRef) => void,
  lastMessage: MessageStmt | null,
): SequenceStatement | null {
  let m: RegExpExecArray | null;

  if ((m = PARTICIPANT.exec(text))) {
    const g = m.groups!;
    // `X as "Long name"` and `"Long name" as X` are the same declaration.
    const first = extractName(g['quoted'], g['bare']);
    const [name, id] = g['label'] !== undefined ? [g['label'], first] : [first, g['alias'] ?? unescapeLabel(first)];
    const part: Participant = {
      id, label: unescapeLabel(name), shape: g['shape']!.toLowerCase() as ParticipantShape,
    };
    const color = g['color'] ?? g['late'];
    if (color) part.color = cssColor(color);
    const stereotype = g['stereotype'] ? parseStereotype(g['stereotype']) : null;
    if (stereotype) part.stereotype = stereotype;
    if (g['order'] !== undefined) part.order = Number(g['order']);
    if (g['block']) {
      // Defer registration until `]` is reached so the `sections` field is
      // populated before adding to the diagram. The block-handler in the
      // main loop calls addParticipant when it sees the closing bracket.
      setPendingPartBlock({ participant: part, buffer: [] });
      return null;
    }
    addParticipant(part);
    return null;
  }

  // Colon-shorthand actor: `:Name:`, `:Display: as Id`, `actor :Display: as Id`.
  // The display name (between the colons) may contain spaces and `\n` escape
  // sequences; the id (after `as`) is a bare token. When no alias is given,
  // the display name doubles as the id (using the raw, un-unescaped token).
  if ((m = ACTOR_COLON.exec(text))) {
    const rawDisplay = m[1]!.trim();
    const label = unescapeLabel(rawDisplay);
    const id = m[2] ?? rawDisplay;
    const colorRaw = m[3];
    const part: Participant = { id, label, shape: 'actor' };
    if (colorRaw) part.color = cssColor(colorRaw);
    addParticipant(part);
    return null;
  }

  if ((m = NEWPAGE.exec(text))) {
    const title = m[1] ? unescapeLabel(m[1].trim()) : '';
    const stmt: NewPageStmt = { type: 'newpage', title };
    return stmt;
  }

  if ((m = AUTONUMBER.exec(text))) {
    const modeWord = m[1]?.toLowerCase();
    const incLetter = m[3];
    const mode: 'set' | 'stop' | 'resume' | 'inc' =
      modeWord === 'stop' ? 'stop'
      : modeWord === 'resume' ? 'resume'
      : incLetter ? 'inc'
      : 'set';
    const stmt: AutoNumberStmt = { type: 'autonumber', mode };
    if (mode === 'set') {
      const startTxt = m[4];
      stmt.start = startTxt ? startTxt.split('.').map(Number) : [1];
      stmt.step = m[5] ? Number(m[5]) : 1;
    } else if (mode === 'resume' && m[2]) {
      stmt.step = Number(m[2]);
    } else if (mode === 'inc') {
      // 'A' → 0, 'B' → 1, ...
      stmt.incLevel = incLetter!.toUpperCase().charCodeAt(0) - 'A'.charCodeAt(0);
    }
    if (m[6]) stmt.format = m[6];
    return stmt;
  }

  if ((m = DIVIDER.exec(text))) {
    const stmt: DividerStmt = { type: 'divider', label: m[1]!.trim(), kind: 'divider' };
    return stmt;
  }

  if ((m = DELAY.exec(text))) {
    const stmt: DividerStmt = {
      type: 'divider',
      label: unescapeLabel((m[1] ?? '').trim()),
      kind: 'delay',
    };
    return stmt;
  }

  if ((m = ACTIVATE.exec(text))) {
    const stmt: ActivateStmt = { type: 'activate', target: extractName(m[1], m[2]) };
    if (m[3]) stmt.color = cssColor(m[3]);
    return stmt;
  }

  if ((m = DEACTIVATE.exec(text))) {
    const stmt: DeactivateStmt = { type: 'deactivate', target: extractName(m[1], m[2]) };
    return stmt;
  }

  if ((m = DESTROY.exec(text))) {
    const stmt: DestroyStmt = { type: 'destroy', target: extractName(m[1], m[2]) };
    return stmt;
  }

  if ((m = AUTOACTIVATE.exec(text))) {
    const word = (m[1] ?? 'on').toLowerCase();
    const stmt: AutoActivateStmt = { type: 'autoactivate', enabled: word !== 'off' };
    return stmt;
  }

  if ((m = RETURN.exec(text))) {
    const stmt: ReturnStmt = { type: 'return', text: unescapeLabel((m[1] ?? '').trim()) };
    return stmt;
  }

  if ((m = REF_OVER_INLINE.exec(text))) {
    const targets = parseTargetList(m[1]!);
    if (targets.length === 0) return null;
    const stmt: RefStmt = {
      type: 'ref',
      targets,
      text: unescapeLabel((m[2] ?? '').trim()),
    };
    return stmt;
  }

  if ((m = REF_OVER_BLOCK.exec(text))) {
    const targets = parseTargetList(m[1]!);
    if (targets.length === 0) return null;
    setPendingRef({ targets, buffer: [] });
    return null;
  }

  if ((m = NOTE_SIDE_INLINE.exec(text))) {
    const shape = m[1]!.toLowerCase() as NoteShape;
    const pos = m[2]!.toLowerCase() as NotePosition;
    const explicit = extractName(m[3], m[4]);
    const target = explicit || sideNoteFallback(pos, lastMessage);
    if (!target) return null;
    const colorRaw = m[5];
    const stmt: NoteStmt = {
      type: 'note',
      shape,
      position: pos,
      targets: [target],
      text: unescapeLabel((m[6] ?? '').trim()),
    };
    if (colorRaw) stmt.color = cssColor(colorRaw);
    if (!explicit) stmt.shorthand = true;
    return stmt;
  }

  if ((m = NOTE_SIDE_BLOCK.exec(text))) {
    const shape = m[1]!.toLowerCase() as NoteShape;
    const pos = m[2]!.toLowerCase() as NotePosition;
    const explicit = extractName(m[3], m[4]);
    const target = explicit || sideNoteFallback(pos, lastMessage);
    if (!target) return null;
    const colorRaw = m[5];
    const pending: PendingNote = { position: pos, shape, targets: [target], buffer: [] };
    if (colorRaw) pending.color = cssColor(colorRaw);
    if (!explicit) pending.shorthand = true;
    setPendingNote(pending);
    return null;
  }

  if ((m = NOTE_OVER_INLINE.exec(text))) {
    const shape = m[1]!.toLowerCase() as NoteShape;
    const a = extractName(m[2], m[3]);
    const b = extractName(m[4], m[5]);
    const targets: [string] | [string, string] = b ? [a, b] : [a];
    const colorRaw = m[6];
    const stmt: NoteStmt = {
      type: 'note',
      shape,
      position: 'over',
      targets,
      text: unescapeLabel((m[7] ?? '').trim()),
    };
    if (colorRaw) stmt.color = cssColor(colorRaw);
    return stmt;
  }

  if ((m = NOTE_OVER_BLOCK.exec(text))) {
    const shape = m[1]!.toLowerCase() as NoteShape;
    const a = extractName(m[2], m[3]);
    const b = extractName(m[4], m[5]);
    const colorRaw = m[6];
    const pending: PendingNote = {
      position: 'over',
      shape,
      targets: b ? [a, b] : [a],
      buffer: [],
    };
    if (colorRaw) pending.color = cssColor(colorRaw);
    setPendingNote(pending);
    return null;
  }

  // `rnote over X <text>` / `hnote over X <text>` — block opener where the
  // remainder of the line is the FIRST line of body text (PlantUML quirk).
  // Subsequent lines accumulate normally until `endrnote` / `endhnote`.
  if ((m = NOTE_OVER_BLOCK_FIRST_LINE.exec(text))) {
    const shape = m[1]!.toLowerCase() as NoteShape;
    const target = extractName(m[2], m[3]);
    const firstLine = (m[4] ?? '').trim();
    const pending: PendingNote = {
      position: 'over',
      shape,
      targets: [target],
      buffer: firstLine ? [firstLine] : [],
    };
    setPendingNote(pending);
    return null;
  }

  if ((m = NOTE_ACROSS_INLINE.exec(text))) {
    const shape = m[1]!.toLowerCase() as NoteShape;
    const colorRaw = m[2];
    const stmt: NoteStmt = {
      type: 'note',
      shape,
      position: 'across',
      targets: [],
      text: unescapeLabel((m[3] ?? '').trim()),
    };
    if (colorRaw) stmt.color = cssColor(colorRaw);
    return stmt;
  }

  if ((m = NOTE_ACROSS_BLOCK.exec(text))) {
    const shape = m[1]!.toLowerCase() as NoteShape;
    const colorRaw = m[2];
    const pending: PendingNote = {
      position: 'across',
      shape,
      targets: [],
      buffer: [],
    };
    if (colorRaw) pending.color = cssColor(colorRaw);
    setPendingNote(pending);
    return null;
  }

  if ((m = GROUP_ELSE.exec(text))) {
    const stmt: GroupElseStmt = { type: 'groupElse', label: (m[2] ?? '').trim() };
    if (m[1]) stmt.branchColor = cssColor(m[1]);
    return stmt;
  }

  if (GROUP_END.test(text)) {
    const stmt: GroupEndStmt = { type: 'groupEnd' };
    return stmt;
  }

  // `Par -> A` is a message of somebody called Par.
  if ((m = GROUP_START.exec(text)) && !MESSAGE.test(text)) {
    const rawLabel = (m[4] ?? '').trim();
    // Trailing `[secondary]` after the primary label splits into two fields
    // so the layout can render the bracketed text as a separate annotation
    // to the right of the tab keyword (PlantUML convention).
    let label = rawLabel;
    let label2: string | undefined;
    const splitM = /^(.+?)\s*\[(.+?)\]\s*$/.exec(rawLabel);
    if (splitM) {
      label = splitM[1]!.trim();
      label2 = splitM[2]!.trim();
    }
    const stmt: GroupStartStmt = {
      type: 'groupStart',
      kind: m[1]!.toLowerCase() as GroupKind,
      label,
    };
    if (label2) stmt.label2 = label2;
    if (m[2]) stmt.tabColor = cssColor(m[2]);
    if (m[3]) stmt.branchColor = cssColor(m[3]);
    return stmt;
  }

  if ((m = SPACE.exec(text))) return { type: 'space', size: m[1] ? Number(m[1]) : 25 };

  if ((m = DURATION.exec(text))) {
    return { type: 'duration', from: m[1]!, to: m[2]!, text: unescapeLabel((m[3] ?? '').trim()) };
  }

  return parseMessage(text, addParticipant);
}

/** One side of a message: a participant, or an edge of the diagram. */
interface MessageEnd {
  name: string;
  boundary?: NonNullable<MessageStmt['fromBoundary']>;
}

function parseMessage(text: string, addParticipant: (p: Participant) => void): MessageStmt | null {
  const m = MESSAGE.exec(text)?.groups;
  if (!m) return null;
  const info = parseArrow(m['arrow']!);
  if (!info) return null;

  const end = (side: 'l' | 'r'): MessageEnd => {
    const where = m[`${side}edge`];
    const [far, near] = side === 'l' ? ['left', 'short-left'] as const : ['right', 'short-right'] as const;
    if (where) return { name: '', boundary: where === '?' ? near : far };
    const name = extractName(m[`${side}quoted`], m[`${side}bare`]);
    const aliasLabel = m[`${side}aliasquoted`];
    const alias = m[`${side}alias`];
    if (aliasLabel === undefined && alias === undefined) return { name: unescapeLabel(name) };
    // `"Long name" as X` or `X as "Long name"`.
    const [id, label] = aliasLabel !== undefined ? [name, aliasLabel] : [alias!, name];
    addParticipant({ id, label: unescapeLabel(label), shape: 'participant' });
    return { name: id };
  };
  const left = end('l');
  const right = end('r');
  // A head on the left only points the message right to left.
  const forward = !info.reverse || info.bidirectional;
  const [from, to] = forward ? [left, right] : [right, left];
  const [tail, tip] = forward ? [info.left, info.right] : [info.right, info.left];
  const stmt: MessageStmt = {
    type: 'message',
    from: from.name,
    to: to.name,
    text: unescapeLabel((m['text'] ?? '').trim()),
    style: info.dashed ? 'dashed' : 'solid',
    reverse: !forward,
    startMarker: tail.marker,
    endMarker: tip.marker,
  };
  if (tail.head) stmt.startHead = tail.head;
  if (tip.head) stmt.endHead = tip.head;
  if (from.boundary) stmt.fromBoundary = from.boundary;
  if (to.boundary) stmt.toBoundary = to.boundary;
  if (info.color) stmt.color = info.color;
  if (info.bold) stmt.bold = true;
  if (info.hidden) stmt.hidden = true;
  if (info.duration !== undefined) stmt.duration = info.duration;
  if (m['anchor']) stmt.anchor = m['anchor'];
  if (m['parallel']) stmt.parallel = true;
  // `#color` colours the activation bar, `**` creates the target, `!!`
  // destroys it, `++` activates it and `--` deactivates the sender.
  const suffixes = m['suffix'] ?? '';
  const color = /#(\w+)/.exec(suffixes);
  if (color) stmt.activationColor = cssColor(`#${color[1]}`);
  if (suffixes.includes('**')) stmt.create = true;
  if (suffixes.includes('!!')) stmt.destroy = true;
  if (suffixes.includes('++')) stmt.activateTarget = true;
  if (suffixes.includes('--')) stmt.deactivateSource = true;
  return stmt;
}

/**
 * Builds the multi-section block of a `participant X [ ... ]` declaration.
 * Lines composed of 4+ dashes (`----`) act as section separators. Within each
 * section, creole-style markers are interpreted:
 *   `=text`         → bold (typically section heading)
 *   `""mono""`      → monospace (e.g. for code snippets, subtitles, IDs)
 *   anything else   → normal
 */
function buildParticipantSections(buffer: string[]): ParticipantSection[] {
  const sections: ParticipantSection[] = [];
  let current: ParticipantLine[] = [];
  const flush = (): void => {
    sections.push({ lines: current });
    current = [];
  };
  for (const raw of buffer) {
    const trimmed = raw.trim();
    if (/^-{4,}$/.test(trimmed)) {
      flush();
      continue;
    }
    if (trimmed === '') continue;
    current.push(parseCreoleLine(trimmed));
  }
  flush();
  return sections.length === 0 ? [] : sections;
}

function parseCreoleLine(text: string): ParticipantLine {
  const monoMatch = /^""(.*)""$/.exec(text);
  if (monoMatch) {
    return { text: monoMatch[1]!, style: 'mono' };
  }
  if (text.startsWith('=')) {
    return { text: text.replace(/^=+\s*/, '').trim(), style: 'bold' };
  }
  return { text, style: 'normal' };
}

interface ArrowEnd {
  marker: ArrowMarker;
  /** The head next to a circle, as in `->o`. */
  head?: ArrowMarker;
}

interface ArrowInfo {
  left: ArrowEnd;
  right: ArrowEnd;
  dashed: boolean;
  reverse: boolean;
  bidirectional: boolean;
  color?: string;
  bold?: boolean;
  hidden?: boolean;
  /** `->(10)` / `(10)<-`: how far the far end drops below the near one. */
  duration?: number;
}

/** Split an arrow such as `o<-[#red,dashed]->>` into its parts. */
function parseArrow(arrow: string): ArrowInfo | null {
  const options = /\[([^\]]*)\]/.exec(arrow)?.[1]?.split(',').map((o) => o.trim()) ?? [];
  const duration = /\((\d+)\)/.exec(arrow)?.[1];
  const m = /^([^-]*)(-+)([^-]*)$/.exec(arrow.replace(/\[[^\]]*\]/, '').replace(/\(\d+\)/, ''));
  if (!m) return null;
  const [left, right] = [classifyEnd(m[1]!, 'left'), classifyEnd(m[3]!, 'right')];
  const points = (e: ArrowEnd): boolean => /arrow|half/.test(e.head ?? e.marker);
  const color = options.find((o) => o.startsWith('#'));
  return {
    left, right,
    dashed: m[2]!.length >= 2 || options.some((o) => /^(?:dashed|dotted)$/i.test(o)),
    reverse: points(left) && !points(right),
    bidirectional: points(left) && points(right),
    ...(color ? { color: cssColor(color) } : {}),
    ...(options.some((o) => /^bold$/i.test(o)) ? { bold: true } : {}),
    ...(options.some((o) => /^hidden$/i.test(o)) ? { hidden: true } : {}),
    ...(duration !== undefined ? { duration: Number(duration) } : {}),
  };
}

function classifyEnd(chars: string, side: 'left' | 'right'): ArrowEnd {
  if (/x/i.test(chars)) return { marker: 'x' };
  const slash = /[\\/]+/.exec(chars)?.[0];
  let head: ArrowMarker = 'none';
  if (/>>|<</.test(chars)) head = 'arrow-open';
  else if (/[<>]/.test(chars)) head = 'arrow';
  else if (slash) {
    // The barb slopes the way the slash is written.
    const up = (slash[0] === '\\') === (side === 'right');
    head = `half-${up ? 'up' : 'down'}${slash.length > 1 ? '-open' : ''}` as ArrowMarker;
  }
  if (/o/i.test(chars)) return { marker: 'circle', ...(head !== 'none' ? { head } : {}) };
  return { marker: head };
}

/**
 * Resolves the target for shorthand `note right` / `note left` (no `of NAME`).
 * `note right` attaches to the previous message's target, `note left` to its
 * source. Returns '' when there's no preceding message.
 */
function sideNoteFallback(position: NotePosition, last: MessageStmt | null): string {
  if (!last) return '';
  return position === 'right' ? last.to : last.from;
}

function unescapeLabel(text: string): string {
  // Convert literal `\n` (two chars: backslash + n) inside quoted labels into
  // an actual newline. The lexer keeps the source verbatim, so the parser
  // expands these escape sequences when it sees a quoted name.
  return text.replace(/\\n/g, '\n');
}

/**
 * Parses a `<< ... >>` stereotype block. The interior is stripped of surrounding
 * whitespace; if it begins with `(X,#RRGGBB)` that spot block is peeled off and
 * the remainder becomes the label. Either component may be absent:
 *   `<< Generated >>`            → { label: 'Generated' }
 *   `<< (C,#ADD1B2) Testable >>` → { label: 'Testable', spot: { ... } }
 *   `<< (C,#ADD1B2) >>`          → { spot: { ... } }
 */
function parseStereotype(raw: string): ParticipantStereotype | null {
  const inner = raw.replace(/^<<\s*/, '').replace(/\s*>>$/, '').replace(/\s*>>\s*<<\s*/g, '»\n«');
  if (!inner) return null;
  const spotM = /^\(([^,()]),\s*(#[0-9A-Fa-f]{3,8})\)\s*(.*)$/.exec(inner);
  if (spotM) {
    const st: ParticipantStereotype = {
      spot: { char: spotM[1]!, color: spotM[2]! },
    };
    const rest = spotM[3]!.trim();
    if (rest) st.label = rest;
    return st;
  }
  return { label: inner.trim() };
}
