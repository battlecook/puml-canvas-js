import type {
  ActionNode,
  ActivityAst,
  ActivityNode,
  ArrowNode,
  ForkNode,
  IfBranch,
  IfNode,
  PartitionNode,
  RepeatNode,
  SplitNode,
  Swimlane,
  SwitchNode,
  WhileNode,
} from '../../ast/activity.js';
import { extractPage } from '../common/page.js';
import { cssColor, expandNewlines, stripNonContent } from '../common/source.js';

const WRAPPER = /^@(start|end)\w+/i;
const LINE_COMMENT = /^\s*'/;
const IGNORED = /^(?:!|skinparam\b|scale\b|hide\b)/i;

// Extension: `- Some text` lines are treated as action steps, equivalent to
// `:Some text;`. The official docs don't describe this but several
// PlantUML-compatible viewers accept it as a markdown-style shortcut.
const DASH_ACTION = /^-(?:\s+|<<(\w+)>>\s*)(.+?)\s*$/;
// Extension: `* Some text` bullets; the star count is the nesting level.
const STAR_ACTION = /^(\*+)\s+(.+?)\s*$/;

// `if (cond) [is|equals (label)] then [(label)]`. Labels may contain markup.
const CONDITION = String.raw`\((.*?)\)(?:\s*(?:is|equals?)\s*\((.*?)\))?\s*then(?:\s*\((.*)\))?\s*$`;
const IF = new RegExp(String.raw`^if\s*` + CONDITION, 'i');
const ELSEIF = new RegExp(String.raw`^(?:\((.*?)\)\s*)?else\s*if\s*` + CONDITION, 'i');
const ELSE = /^else(?:\s*\((.*)\))?\s*$/i;
const ENDIF = /^end\s*if\s*$/i;
const SWITCH = /^switch\s*\((.*)\)\s*$/i;
const CASE = /^case\s*\((.*)\)\s*$/i;
const ENDSWITCH = /^end\s*switch\s*$/i;
const WHILE = /^while\s*\((.*?)\)(?:\s*is\s*\((.*)\))?\s*$/i;
const ENDWHILE = /^end\s*while(?:\s*\((.*)\))?\s*$/i;
const REPEAT = /^repeat(?:\s*(#[^\s:]+)?\s*(:.*))?\s*$/i;
const REPEAT_WHILE =
  /^repeat\s*while(?:\s*\((.*?)\)(?:\s*is\s*\((.*?)\))?(?:\s*not\s*\((.*?)\))?(?:\s*->\s*(.*?);?)?)?\s*$/i;
const BACKWARD = /^backward\s*(:.*)$/i;
const FORK = /^fork\s*$/i;
const FORK_AGAIN = /^fork\s*again\s*$/i;
const END_FORK = /^end\s*fork(?:\s*(\{.*\}))?\s*$/i;
const END_MERGE = /^end\s*merge\s*$/i;
const SPLIT = /^split\s*$/i;
const SPLIT_AGAIN = /^split\s*again\s*$/i;
const END_SPLIT = /^end\s*split\s*$/i;
const START = /^start\s*$/i;
const STOP = /^stop\s*$/i;
const END_NODE = /^end\s*$/i;
const DETACH = /^detach\s*$/i;
const KILL = /^kill\s*$/i;
const BREAK = /^break\s*$/i;
const FRAME_OPEN =
  /^(partition|group|package|rectangle|card)\b\s*(?:(#[^\s{]+)\s*)?(?:"([^"]*)"|([^{]*?))\s*(?:(#[^\s{]+)\s*)?\{?\s*$/i;
const BLOCK_CLOSE = /^(?:\}|end\s*(?:group|partition)\s*$)/i;
const ARROW = /^-(?:\[([^\]]*)\])?-*>\s*(.*)$/;
const LINK_COLOR = /^link\s+(#\S+)\s*$/i;
const NOTE = /^(floating\s+)?note(?:\s+(left|right))?(?:\s+(#[^\s:]+))?\s*(?::\s*(.+))?$/i;
const NOTE_END = /^end\s*note\s*$/i;
const CONNECTOR = /^(?:(#[^\s:]+):)?\(([^()\s]+)\)\s*$/;
const LANE = /^\|(?:(#[^|]+)\|)?([^|]*)\|\s*(.*)$/;
const LABEL = /^label\s+(\S+)\s*$/i;
const GOTO = /^goto\s+(\S+)\s*$/i;

const ACTION_OPEN = /^(?:(#[^\s:]+):|:)(.*)$/;
/** End of an action: `;` optionally followed by `<<stereotype>>` markers. */
const ACTION_END = /^([\s\S]*?);\s*((?:<<[^>]*>>\s*)*)$/;
/** Pre-stereotype SDL syntax: the last character selects the shape. */
const LEGACY_SHAPES: Record<string, string> = {
  '|': 'procedure', '<': 'input', '>': 'output', '/': 'save',
  '\\': 'load', ']': 'task', '}': 'continuous',
};

interface Ctx {
  lines: string[];
  i: number;
  lanes: Swimlane[];
}

export function parseActivity(source: string): ActivityAst {
  const ast: ActivityAst = { kind: 'activity', title: '', body: [] };
  const { page: { title, ...page }, source: content } = extractPage(stripNonContent(source, { keepStyle: true }));
  if (title) ast.title = title.text;
  if (Object.keys(page).length > 0) ast.page = page;
  const rawLines = content.split('\n');
  const { lines: afterStyle, styles } = extractStyleBlocks(rawLines);
  if (Object.keys(styles).length > 0) ast.styles = styles;

  const lines: string[] = [];
  for (const raw of afterStyle) {
    const t = raw.trim();
    if (!t) continue;
    if (LINE_COMMENT.test(t)) continue;
    if (WRAPPER.test(t)) continue;
    if (IGNORED.test(t)) continue;
    lines.push(t);
  }

  const ctx: Ctx = { lines, i: 0, lanes: [] };
  while (ctx.i < ctx.lines.length) {
    ast.body.push(...parseStatements(ctx));
    // A terminator with no matching opener would otherwise stop the parse and
    // silently drop the rest of the diagram; skip it instead.
    ctx.i++;
  }
  if (ctx.lanes.length > 0) ast.swimlanes = ctx.lanes;
  return ast;
}

/**
 * Pre-pass that lifts `<style> selector { Property Value ... } </style>` blocks
 * out of the source. Mirrors the sequence-diagram implementation in
 * `src/parser/sequence/index.ts`. Selectors and property names are stored
 * lower-cased; values keep their raw whitespace-separated tail. Layout reads
 * `element.minimumwidth` this round; other captured properties are no-ops.
 */
function extractStyleBlocks(
  rawLines: string[],
): { lines: string[]; styles: Record<string, Record<string, string>> } {
  const out: string[] = [];
  const styles: Record<string, Record<string, string>> = {};
  let inStyleBlock = false;
  let currentSelector: string | null = null;

  for (const raw of rawLines) {
    const text = raw.trim();

    if (!inStyleBlock) {
      if (/^<style>\s*$/i.test(text)) {
        inStyleBlock = true;
        currentSelector = null;
        continue;
      }
      out.push(raw);
      continue;
    }

    if (/^<\/style>\s*$/i.test(text)) {
      inStyleBlock = false;
      currentSelector = null;
      continue;
    }
    if (!text) continue;

    if (currentSelector === null) {
      // Single-line form: `selector {Property Value}` — closed on same line.
      const oneLine = /^([A-Za-z_][A-Za-z0-9_-]*)\s*\{\s*(\S+)\s+(.+?)\s*\}\s*$/.exec(text);
      if (oneLine) {
        const sel = oneLine[1]!.toLowerCase();
        if (!styles[sel]) styles[sel] = {};
        styles[sel]![oneLine[2]!.toLowerCase()] = oneLine[3]!.trim();
        continue;
      }
      const open = /^([A-Za-z_][A-Za-z0-9_-]*)\s*\{?\s*$/.exec(text);
      if (open) {
        currentSelector = open[1]!.toLowerCase();
        if (!styles[currentSelector]) styles[currentSelector] = {};
      }
      continue;
    }

    if (text === '}' || /^\}\s*$/.test(text)) {
      currentSelector = null;
      continue;
    }
    const prop = /^(\S+)\s+(.+)$/.exec(text);
    if (prop) {
      styles[currentSelector]![prop[1]!.toLowerCase()] = prop[2]!.trim();
    }
  }

  return { lines: out, styles };
}

const TERMINATORS = [
  ENDIF, ELSE, ELSEIF, CASE, ENDSWITCH, ENDWHILE, REPEAT_WHILE, END_FORK,
  END_MERGE, FORK_AGAIN, SPLIT_AGAIN, END_SPLIT, BLOCK_CLOSE, BACKWARD,
];

function isTerminator(text: string): boolean {
  return TERMINATORS.some((re) => re.test(text));
}

/** A note after a partition belongs to the last thing in it. */
function landing(out: ActivityNode[], node: ActivityNode): ActivityNode[] {
  const last = out[out.length - 1];
  return node.type === 'note' && !node.floating && last?.type === 'partition' && last.body.length > 0 ? landing(last.body, node) : out;
}

function parseStatements(ctx: Ctx): ActivityNode[] {
  const out: ActivityNode[] = [];
  while (ctx.i < ctx.lines.length && !isTerminator(ctx.lines[ctx.i]!)) {
    const node = parseStatement(ctx);
    if (node) landing(out, node).push(node);
  }
  return out;
}

const SIMPLE: Array<[RegExp, 'start' | 'stop' | 'end' | 'detach' | 'kill' | 'break']> = [
  [START, 'start'], [STOP, 'stop'], [END_NODE, 'end'],
  [DETACH, 'detach'], [KILL, 'kill'], [BREAK, 'break'],
];

function parseStatement(ctx: Ctx): ActivityNode | null {
  const line = ctx.lines[ctx.i]!;
  for (const [re, type] of SIMPLE) {
    if (re.test(line)) {
      ctx.i++;
      return { type };
    }
  }
  if (IF.test(line)) return parseIf(ctx);
  if (SWITCH.test(line)) return parseSwitch(ctx);
  if (WHILE.test(line)) return parseWhile(ctx);
  if (REPEAT.test(line)) return parseRepeat(ctx);
  if (FORK.test(line)) return parseFork(ctx);
  if (SPLIT.test(line)) return parseSplit(ctx);
  if (FRAME_OPEN.test(line)) return parseFrame(ctx);
  if (NOTE.test(line)) return parseNote(ctx);

  let m: RegExpExecArray | null;
  if ((m = CONNECTOR.exec(line))) {
    ctx.i++;
    return { type: 'connector', name: m[2]!, ...(m[1] ? { color: cssColor(m[1]) } : {}) };
  }
  if (ACTION_OPEN.test(line)) return parseAction(ctx);
  if ((m = LANE.exec(line))) {
    ctx.i++;
    return { type: 'swimlane', id: declareLane(ctx.lanes, m[2]!.trim(), m[3]!.trim(), m[1]) };
  }
  if ((m = LINK_COLOR.exec(line))) {
    ctx.i++;
    return { type: 'arrow', label: '', color: cssColor(m[1]!) };
  }
  if ((m = LABEL.exec(line))) {
    ctx.i++;
    return { type: 'label', name: m[1]! };
  }
  if ((m = GOTO.exec(line))) {
    ctx.i++;
    return { type: 'goto', name: m[1]! };
  }
  if ((m = DASH_ACTION.exec(line))) {
    ctx.i++;
    return { type: 'action', text: m[2]!.trim(), ...(m[1] ? { shape: m[1].toLowerCase() } : {}) };
  }
  if ((m = ARROW.exec(line))) {
    ctx.i++;
    return makeArrow(m[1] ?? '', m[2]!);
  }
  if ((m = STAR_ACTION.exec(line))) return parseBulletAction(ctx, m[1]!.length);

  ctx.i++;
  return null;
}

function declareLane(lanes: Swimlane[], id: string, name: string, color?: string): string {
  let lane = lanes.find((l) => l.id === id);
  if (!lane) {
    lane = { id, name: name || id };
    lanes.push(lane);
  } else if (name) {
    lane.name = name;
  }
  if (color) lane.color = cssColor(color);
  return id;
}

function makeArrow(bracket: string, label: string): ArrowNode {
  const node: ArrowNode = {
    type: 'arrow',
    label: expandNewlines(label.replace(/;\s*$/, '').trim()),
  };
  // `;` separates parallel strokes; one stroke is drawn, using the first.
  for (const tok of bracket.split(';')[0]!.split(',')) {
    const t = tok.trim();
    if (/^(?:dashed|dotted|bold|hidden)$/i.test(t)) {
      node.style = t.toLowerCase() as NonNullable<ArrowNode['style']>;
    } else if (t && !/^plain$/i.test(t)) {
      node.color = cssColor(t);
    }
  }
  return node;
}

/** Parse `:text;` starting at the current line, joining continuation lines. */
function parseAction(ctx: Ctx): ActionNode {
  const open = ACTION_OPEN.exec(ctx.lines[ctx.i]!)!;
  ctx.i++;
  return readAction(ctx, open[2]!, open[1]);
}

function readAction(ctx: Ctx, first: string, color?: string): ActionNode {
  const node: ActionNode = { type: 'action', text: first.trim() };
  if (color) node.color = cssColor(color);

  let text = first;
  let end = ACTION_END.exec(text);
  if (!end) {
    const last = first.slice(-1);
    // Markup such as `</b>`, `]]` or `>>` also ends in these characters.
    if (LEGACY_SHAPES[last] && !/(?:<\/?\w[^<>]*>|\]\]|>>)$/.test(first)) {
      node.text = expandNewlines(first.slice(0, -1).trim());
      node.shape = LEGACY_SHAPES[last]!;
      return node;
    }
    for (let k = ctx.i; k < ctx.lines.length; k++) {
      text += `\n${ctx.lines[k]!}`;
      end = ACTION_END.exec(text);
      if (end) {
        ctx.i = k + 1;
        break;
      }
    }
    if (!end) return node; // unterminated: keep the first line only
  }

  node.text = expandNewlines(end[1]!.trim());
  for (const s of end[2]!.matchAll(/<<\s*([^>]*?)\s*>>/g)) {
    if (s[1]!.startsWith('#')) node.color = cssColor(s[1]!);
    else if (s[1]) node.shape = s[1].toLowerCase();
  }
  return node;
}

function parseNote(ctx: Ctx): ActivityNode {
  const m = NOTE.exec(ctx.lines[ctx.i]!)!;
  ctx.i++;
  let text = m[4];
  if (text === undefined) {
    const body: string[] = [];
    while (ctx.i < ctx.lines.length && !NOTE_END.test(ctx.lines[ctx.i]!)) {
      body.push(ctx.lines[ctx.i]!);
      ctx.i++;
    }
    ctx.i++;
    text = body.join('\n');
  }
  return {
    type: 'note',
    side: m[2]?.toLowerCase() === 'right' ? 'right' : 'left',
    floating: Boolean(m[1]),
    text: expandNewlines(text),
    ...(m[3] ? { color: cssColor(m[3]) } : {}),
  };
}

const clean = (s: string | undefined): string => expandNewlines((s ?? '').trim());

function parseIf(ctx: Ctx): IfNode {
  const m = IF.exec(ctx.lines[ctx.i]!)!;
  ctx.i++;
  const node: IfNode = { type: 'if', condition: clean(m[1]), branches: [], elseBranch: null };
  node.branches.push({ label: clean(m[2] ?? m[3]), body: parseStatements(ctx) });

  let em: RegExpExecArray | null;
  while (ctx.i < ctx.lines.length && (em = ELSEIF.exec(ctx.lines[ctx.i]!))) {
    ctx.i++;
    node.branches.push({
      condition: clean(em[2]),
      label: clean(em[3] ?? em[4]),
      body: parseStatements(ctx),
    });
  }
  if (ctx.i < ctx.lines.length && (em = ELSE.exec(ctx.lines[ctx.i]!))) {
    ctx.i++;
    node.elseBranch = { label: clean(em[1]), body: parseStatements(ctx) };
  }
  skip(ctx, ENDIF);
  return node;
}

function parseSwitch(ctx: Ctx): SwitchNode {
  const condition = clean(SWITCH.exec(ctx.lines[ctx.i]!)![1]);
  ctx.i++;
  const cases: IfBranch[] = [];
  parseStatements(ctx); // nothing is drawable before the first `case`
  let m: RegExpExecArray | null;
  while (ctx.i < ctx.lines.length && (m = CASE.exec(ctx.lines[ctx.i]!))) {
    ctx.i++;
    cases.push({ label: clean(m[1]), body: parseStatements(ctx) });
  }
  skip(ctx, ENDSWITCH);
  return { type: 'switch', condition, cases };
}

/** Loop body plus the optional `backward:` section that may close it. */
function parseLoopBody(ctx: Ctx): { body: ActivityNode[]; backward?: ActivityNode[] } {
  const body = parseStatements(ctx);
  const m = ctx.i < ctx.lines.length ? BACKWARD.exec(ctx.lines[ctx.i]!) : null;
  if (!m) return { body };
  ctx.i++;
  const action = readAction(ctx, m[1]!.slice(1));
  return { body, backward: [action, ...parseStatements(ctx)] };
}

function parseWhile(ctx: Ctx): WhileNode {
  const m = WHILE.exec(ctx.lines[ctx.i]!)!;
  ctx.i++;
  const loop = parseLoopBody(ctx);
  let noLabel = '';
  const em = ctx.i < ctx.lines.length ? ENDWHILE.exec(ctx.lines[ctx.i]!) : null;
  if (em) {
    noLabel = clean(em[1]);
    ctx.i++;
  }
  return { type: 'while', condition: clean(m[1]), yesLabel: clean(m[2]), noLabel, ...loop };
}

function parseRepeat(ctx: Ctx): RepeatNode {
  const open = REPEAT.exec(ctx.lines[ctx.i]!)!;
  ctx.i++;
  const entry = open[2] ? readAction(ctx, open[2].slice(1), open[1]) : undefined;
  const loop = parseLoopBody(ctx);
  const node: RepeatNode = { type: 'repeat', ...loop, condition: '', yesLabel: '', noLabel: '' };
  if (entry) node.entry = entry;
  const m = ctx.i < ctx.lines.length ? REPEAT_WHILE.exec(ctx.lines[ctx.i]!) : null;
  if (m) {
    node.condition = clean(m[1]);
    node.yesLabel = clean(m[2]);
    node.noLabel = clean(m[3] ?? m[4]);
    ctx.i++;
  }
  return node;
}

function parseFrame(ctx: Ctx): PartitionNode {
  const m = FRAME_OPEN.exec(ctx.lines[ctx.i]!)!;
  ctx.i++;
  const node: PartitionNode = { type: 'partition', name: clean(m[3] ?? m[4]), body: [] };
  const color = m[2] ?? m[5];
  if (color) node.color = cssColor(color);
  const keyword = m[1]!.toLowerCase();
  if (keyword !== 'partition') node.frame = keyword as NonNullable<PartitionNode['frame']>;
  node.body = parseStatements(ctx);
  skip(ctx, BLOCK_CLOSE);
  return node;
}

function skip(ctx: Ctx, re: RegExp): void {
  if (ctx.i < ctx.lines.length && re.test(ctx.lines[ctx.i]!)) ctx.i++;
}

function parseBranches(ctx: Ctx, again: RegExp): ActivityNode[][] {
  ctx.i++;
  const branches = [parseStatements(ctx)];
  while (ctx.i < ctx.lines.length && again.test(ctx.lines[ctx.i]!)) {
    ctx.i++;
    branches.push(parseStatements(ctx));
  }
  return branches;
}

function parseSplit(ctx: Ctx): SplitNode {
  const branches = parseBranches(ctx, SPLIT_AGAIN);
  skip(ctx, END_SPLIT);
  return { type: 'split', branches };
}

function parseFork(ctx: Ctx): ForkNode {
  const node: ForkNode = { type: 'fork', branches: parseBranches(ctx, FORK_AGAIN), merge: false };
  const line = ctx.lines[ctx.i];
  if (line === undefined) return node;
  const m = END_FORK.exec(line);
  if (m) {
    if (m[1]) node.label = m[1];
    ctx.i++;
  } else if (END_MERGE.test(line)) {
    node.merge = true;
    ctx.i++;
  }
  return node;
}

/**
 * Consumes the current bullet-list line at the given star `depth` and
 * recursively attaches subsequent bullets whose depth is strictly greater as
 * its `children`. Bullets at the same depth (siblings) are left for the outer
 * `parseStatements` loop to pick up as separate top-level entries. Bullets
 * with depth gaps (e.g. `*` followed by `***`) still nest — any depth > parent
 * counts as a descendant of the parent.
 */
function parseBulletAction(ctx: Ctx, depth: number): ActionNode {
  const sm = STAR_ACTION.exec(ctx.lines[ctx.i]!)!;
  ctx.i++;
  const node: ActionNode = { type: 'action', text: sm[2]!.trim() };
  const children: ActionNode[] = [];
  while (ctx.i < ctx.lines.length) {
    const next = STAR_ACTION.exec(ctx.lines[ctx.i]!);
    if (!next) break;
    const nextDepth = next[1]!.length;
    if (nextDepth <= depth) break;
    children.push(parseBulletAction(ctx, nextDepth));
  }
  if (children.length > 0) node.children = children;
  return node;
}
