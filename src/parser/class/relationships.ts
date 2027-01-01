import type {
  ClassRelationship,
  EndMarker,
  LabelDirection,
  RelationDirection,
  RelationKind,
} from '../../ast/class.js';
import { normalizeArrow } from '../common/arrows.js';
import { ARROW, ARROW_FULL, REL_LEFT, REL_RIGHT } from './patterns.js';

/**
 * Inline direction qualifier embedded in an arrow body, e.g. the `left` in
 * `-left->` or the `u` in `--u->`. PlantUML accepts the four cardinal words
 * (`left`/`right`/`up`/`down`) and their single-letter abbreviations
 * (`l`/`r`/`u`/`d`), lowercased.
 *
 * The pattern requires whitespace (or start/end) on either flank so an inner
 * substring like `:left-side:` in an endpoint isn't mistakenly stripped. The
 * arrow head/tail markers (`<|`, `<`, `o`, `*`, `|>`, `>`) are tolerated on
 * the outside of the dash run so the hint can appear in any of:
 *   `-left->`, `--right->`, `<-up-`, `<|-down-|>`, etc.
 */
const DIRECTION_HINT =
  /(^|\s)((?:<\||<|o|\*)?[-.]+)(left|right|up|down|l|r|u|d)([-.]+(?:\|>|>|o|\*)?)(?=\s|$)/;

const DIRECTION_LETTER: Record<string, RelationDirection> = {
  l: 'left',
  r: 'right',
  u: 'up',
  d: 'down',
  left: 'left',
  right: 'right',
  up: 'up',
  down: 'down',
};

/**
 * Detect and strip a `-left-` / `--up-` / `-r-` style direction qualifier
 * from the arrow body. Returns the line with the alpha token removed (the
 * surrounding dashes are preserved so the remainder still classifies as a
 * normal arrow) and the resolved direction. Returns `null` on the direction
 * field if no hint is present.
 */
function stripDirectionHint(line: string): { line: string; direction?: RelationDirection } {
  const m = DIRECTION_HINT.exec(line);
  if (!m) return { line };
  const direction = DIRECTION_LETTER[m[3]!.toLowerCase()]!;
  // Remove the alpha token but KEEP the dashes on either side — together they
  // still form a well-formed arrow body for the downstream tokenizer.
  const start = m.index + m[1]!.length + m[2]!.length;
  const end = start + m[3]!.length;
  return { line: line.slice(0, start) + line.slice(end), direction };
}

/**
 * Inline style/colour bracket embedded in an arrow body, e.g. `-[#red]->`,
 * `-left[#yellow]->`, `-up[#red,dashed]->`, `-[dotted]->`.
 *
 * The bracket sits between the dash run and (optionally) a direction word on
 * one side, and a dash run + arrow head on the other. PlantUML allows a
 * comma-separated list of `#color` tokens and style keywords (`dashed`,
 * `dotted`, `bold`, `plain`, `hidden`, …) in any order.
 *
 * Anatomy of the capture:
 *   group 1: leading marker + dash run + optional direction word (e.g. `-left`)
 *   group 2: bracket contents (without the `[` `]`)
 *   group 3: trailing dash run + optional arrow head (e.g. `->`)
 *
 * We KEEP groups 1 and 3 (minus the direction word, which the direction-hint
 * pass handles next) so the remainder is still a well-formed arrow body for
 * the downstream tokenizer; only the bracket itself is excised.
 */
const ARROW_STYLE_BRACKET =
  /(^|\s)((?:<\||<|o|\*)?-+(?:left|right|up|down|l|r|u|d)?)\[([^\]]*)\](-*(?:\|>|>|o|\*)?)(?=\s|$)/;

/**
 * Resolved contents of an inline arrow-style bracket.
 *   - `lineColor`: the first `#color` (or bare colour) token, normalised.
 *   - `lineStyle`: the first recognised style keyword (`dashed`/`dotted`/
 *     `bold`/`solid`/`plain`/`hidden` → mapped). `plain` collapses to
 *     `solid`; `hidden` is kept verbatim so the renderer can suppress the
 *     stroke if it chooses (currently rendered as solid).
 */
const BRACKET_STYLE_KEYS: Record<string, 'solid' | 'dashed' | 'dotted' | 'bold' | 'hidden'> = {
  dashed: 'dashed',
  dotted: 'dotted',
  bold: 'bold',
  solid: 'solid',
  plain: 'solid',
  hidden: 'hidden',
};

function parseBracketContents(raw: string): {
  lineColor?: string;
  moreColors?: string[];
  lineStyle?: 'solid' | 'dashed' | 'dotted' | 'bold' | 'hidden';
  lineWidth?: number;
} {
  const result: ReturnType<typeof parseBracketContents> = {};
  const setColors = (token: string): void => {
    result.lineColor = normalizeArrowColor(token);
    const more = token.split(';').slice(1).filter((t) => /^\s*#?\w+\s*$/.test(t)).map(normalizeArrowColor);
    if (more.length > 0) result.moreColors = more;
  };
  for (const tokenRaw of raw.split(',')) {
    const token = tokenRaw.trim();
    // `node` places the label on the line, which only `skinparam` users ask for.
    if (!token || token === 'node') continue;
    const width = /^thickness\s*=\s*(\d+(?:\.\d+)?)$/i.exec(token);
    if (width) {
      result.lineWidth = Number(width[1]);
      continue;
    }
    if (token.startsWith('#')) {
      if (result.lineColor === undefined) setColors(token);
      continue;
    }
    const style = BRACKET_STYLE_KEYS[token.toLowerCase()];
    if (style) {
      if (result.lineStyle === undefined) result.lineStyle = style;
      continue;
    }
    // Bare colour names without `#`, e.g. `red` or `blue;green`.
    if (result.lineColor === undefined && /^[A-Za-z]\w*(?:;#?\w+)*$/.test(token)) setColors(token);
  }
  return result;
}

function normalizeArrowColor(raw: string): string {
  // Of `#blue;#green`, which asks for one line per colour, this is the first.
  const trimmed = raw.split(';')[0]!.trim();
  // Strip a leading `#` to inspect the payload: PlantUML uses `#` both for hex
  // colours (`#DD00AA`) and as a named-colour shorthand (`#red`, `#yellow`).
  const body = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  // A run of 3/4/6/8 hex digits is a hex colour — emit it with a single `#`.
  if (/^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(body)) {
    return `#${body.toLowerCase()}`;
  }
  // Otherwise it's a named CSS colour (`red`, `yellow`, `blue`); the renderer
  // expects the bare lowercase name, so we drop any PlantUML `#` shorthand.
  return body.toLowerCase();
}

/**
 * Detect and strip an inline style/colour bracket (`-[#red,dashed]->`) from
 * the arrow body. Returns the line with the bracket excised (surrounding
 * dashes/markers preserved so it still tokenizes as an arrow) plus the parsed
 * colour/style. No-ops (returns the line unchanged) when no bracket is found.
 */
function stripStyleBracket(line: string): {
  line: string;
  lineColor?: string;
  moreColors?: string[];
  lineStyle?: 'solid' | 'dashed' | 'dotted' | 'bold' | 'hidden';
  lineWidth?: number;
} {
  const m = ARROW_STYLE_BRACKET.exec(line);
  if (!m) return { line };
  const bracketStart = m.index + m[1]!.length + m[2]!.length;
  const bracketEnd = bracketStart + m[3]!.length + 2; // include `[` and `]`
  const cleaned = line.slice(0, bracketStart) + line.slice(bracketEnd);
  return { line: cleaned, ...parseBracketContents(m[3]!) };
}

/** An unmarked line; `arrow` gives its dashes and length. */
export function plainLink(source: string, target: string, arrow: string): ClassRelationship {
  const dashed = arrow.includes('.');
  return {
    source, target, sourceMult: '', targetMult: '', arrowToken: arrow,
    kind: dashed ? 'dependency' : 'association', style: dashed ? 'dashed' : 'solid',
    sourceMarker: 'none', targetMarker: 'none', label: '', labelDirection: 'none',
  };
}

/** With `reading`, `>` and `<` around a label say in which direction it is read. */
export function parseRelationship(input: string, reading = true): ClassRelationship | null {
  const { line, style: impliedStyle, closed, middle, joints } = normalizeArrow(input);
  // Order matters: excise the inline style bracket (`-[#red,dashed]->`) FIRST,
  // because a direction word can sit immediately before it (`-left[...]->`)
  // with no dash in between, which would otherwise hide the direction hint.
  const bracket = stripStyleBracket(line);
  const stripped = stripDirectionHint(bracket.line);
  const work = stripped.line;
  const found = findArrow(work);
  if (!found) return null;

  let leftRaw = work.slice(0, found.idx).trim();
  let rightRaw = work.slice(found.idx + found.arrow.length).trim();
  let label = '';
  let labelDirection: LabelDirection = 'none';

  // Trailing inline style: `foo --> bar #line:red;line.bold;text:red : label`.
  // Must go before the label split because the style itself contains colons.
  const inline = /^((?:"[^"]*"(?:\/\S+)?\s+)?(?:"[^"]*"|[^\s":]+))\s+#([^\s"]+)(\s*:.*)?$/.exec(rightRaw);
  if (inline) rightRaw = inline[1]! + (inline[3] ?? '');

  const colonIdx = findUnquotedColon(rightRaw);
  if (colonIdx !== -1) {
    label = rightRaw.slice(colonIdx + 1).trim();
    rightRaw = rightRaw.slice(0, colonIdx).trim();
    // PlantUML reading-direction marker: `< label` (right-to-left in source order)
    // or `label >` (left-to-right). Capture and strip; the layout draws a
    // small triangle next to the label oriented to match.
    const mark = reading ? /^([<>])\s+(?=\S)|(?<=\S)\s+([<>])$/.exec(label) : null;
    if (mark) {
      labelDirection = (mark[1] ?? mark[2]) === '<' ? 'backward' : 'forward';
      label = label.replace(mark[0], '').trim();
    }
  }

  // Qualified association: `Shop [customerId: long] --> Customer`.
  const leftQualifier = /^(.*[^\s])\s+\[([^\]]+)\]$/.exec(leftRaw);
  if (leftQualifier) leftRaw = leftQualifier[1]!;
  const rightQualifier = /^\[([^\]]+)\]\s+(\S.*)$/.exec(rightRaw);
  if (rightQualifier) rightRaw = rightQualifier[2]!;

  // Quotes around a whole label are not part of it.
  const quoted = /^"([^"]*)"$/.exec(label);
  if (quoted) label = quoted[1]!.trim();

  const left = REL_LEFT.exec(leftRaw);
  const right = REL_RIGHT.exec(rightRaw);
  if (!left || !right) return null;

  const source = unquote(left[1]!);
  const joinMult = (...parts: Array<string | undefined>): string => parts.filter(Boolean).join('\n');
  const sourceMult = joinMult(left[2], left[3]);
  const targetMult = joinMult(right[1], right[2]);
  const target = unquote(right[3]!);

  const cls = classify(found.arrow);

  const rel: ClassRelationship = {
    source,
    target,
    sourceMult,
    targetMult,
    arrowToken: found.arrow,
    kind: cls.kind,
    style: cls.style,
    sourceMarker: cls.leftMarker,
    targetMarker: cls.rightMarker,
    label,
    labelDirection,
  };
  // `->>` ends in a plain triangle.
  if (closed?.right && rel.targetMarker === 'arrow') rel.targetMarker = 'arrow-closed';
  if (closed?.left && rel.sourceMarker === 'arrow') rel.sourceMarker = 'arrow-closed';
  if (middle) rel.middle = middle;
  if (joints?.left) rel.sourceMarker = joints.left;
  if (joints?.right) rel.targetMarker = joints.right;
  if (leftQualifier) rel.sourceQualifier = leftQualifier[2]!;
  if (rightQualifier) rel.targetQualifier = rightQualifier[1]!;
  if (inline) applyInlineStyle(inline[2]!, rel);
  if (bracket.lineWidth) rel.lineWidth = bracket.lineWidth;
  if (impliedStyle) rel.lineStyle = impliedStyle;
  if (stripped.direction) rel.direction = stripped.direction;
  // Inline bracket colour overrides the structural stroke colour.
  if (bracket.lineColor) rel.lineColor = bracket.lineColor;
  if (bracket.moreColors) rel.moreColors = bracket.moreColors;
  // Inline bracket style overrides the structural line style for rendering.
  // `hidden` is mapped to a render hint the renderer may special-case; the
  // structural `style` (solid/dashed) is left intact for semantic kind.
  if (bracket.lineStyle) {
    rel.lineStyle = bracket.lineStyle;
    // Keep the structural `style` in sync for dashed/dotted so downstream
    // consumers that only look at `style` still see a dashed line.
    if (bracket.lineStyle === 'dashed' || bracket.lineStyle === 'dotted') {
      rel.style = 'dashed';
    }
  }
  return rel;
}

function applyInlineStyle(block: string, rel: ClassRelationship): void {
  for (const token of block.split(';')) {
    const style = /^line\.(bold|dashed|dotted|plain|hidden)$/i.exec(token);
    const color = /^(?:line:)?#?([a-z0-9]+)$/i.exec(token);
    const text = /^text:#?([a-z0-9]+)$/i.exec(token);
    if (style) rel.lineStyle = BRACKET_STYLE_KEYS[style[1]!.toLowerCase()]!;
    else if (text) rel.textColor = normalizeArrowColor(text[1]!);
    else if (color) rel.lineColor = normalizeArrowColor(color[1]!);
  }
}

function findArrow(input: string): { idx: number; arrow: string } | null {
  // `"0..*"` is a multiplicity, not an arrow.
  const line = input.replace(/"[^"]*"/g, (q) => `"${'_'.repeat(q.length - 2)}"`);
  ARROW.lastIndex = 0;
  let m: RegExpExecArray | null;
  let best: { idx: number; arrow: string } | null = null;
  while ((m = ARROW.exec(line)) !== null) {
    if (!ARROW_FULL.test(m[0])) continue;
    if (!best || m[0].length > best.arrow.length) {
      best = { idx: m.index, arrow: m[0] };
    }
  }
  return best;
}

function findUnquotedColon(s: string): number {
  let inQuote = false;
  // If the right-hand side starts with `:Name:` (use-case actor shorthand),
  // the surrounding `:`s are part of the endpoint, not a label separator.
  // Skip past the second `:` of that shorthand so the search for a label
  // colon doesn't latch onto the actor's opening `:`. The shorthand body
  // must not contain `:` itself (matching the REL_RIGHT pattern `:[^:"]+:`).
  let start = 0;
  if (s.startsWith(':')) {
    const close = s.indexOf(':', 1);
    if (close !== -1) {
      const body = s.slice(1, close);
      if (body.length > 0 && !/["\s]/.test(body)) {
        start = close + 1;
      }
    }
  }
  for (let i = start; i < s.length; i++) {
    if (s[i] === '"') inQuote = !inQuote;
    // `Map::row` / `ns::Name` is part of the endpoint.
    else if (!inQuote && /^::\w/.test(s.slice(i, i + 3)) && /\S/.test(s[i - 1] ?? ' ')) i++;
    else if (s[i] === ':' && !inQuote) return i;
  }
  return -1;
}

function unquote(s: string): string {
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1);
  }
  return s;
}

const MARKERS: Record<string, EndMarker> = {
  '<|': 'triangle', '|>': 'triangle', '^': 'triangle', '<': 'arrow', '>': 'arrow',
  'o<': 'arrow-circle', '>o': 'arrow-circle',
  o: 'diamond-open', '*': 'diamond-filled', '#': 'square', x: 'cross', '+': 'plus', '{': 'crow', '}': 'crow',
};
const markerOf = (head: string): EndMarker => MARKERS[head] ?? 'none';

function classify(arrow: string): {
  kind: RelationKind;
  style: 'solid' | 'dashed';
  leftMarker: EndMarker;
  rightMarker: EndMarker;
} {
  // Any dot in the body of the arrow token makes it dashed. The original
  // grammar only allowed `..` (two-or-more dots); the relaxed grammar also
  // accepts the single-dot shorthand `.>` (PlantUML compat), which must still
  // classify as dashed.
  const style: 'solid' | 'dashed' = arrow.includes('.') ? 'dashed' : 'solid';

  const leftMarker = markerOf(/^(?:<\||o<)/.test(arrow) ? arrow.slice(0, 2) : arrow[0]!);
  const rightMarker = markerOf(/(?:\|>|>o)$/.test(arrow) ? arrow.slice(-2) : arrow[arrow.length - 1]!);

  const has = (marker: EndMarker): boolean =>
    leftMarker === marker || rightMarker === marker;

  let kind: RelationKind;
  if (has('triangle')) {
    kind = style === 'dashed' ? 'realization' : 'inheritance';
  } else if (has('diamond-filled')) {
    kind = 'composition';
  } else if (has('diamond-open')) {
    kind = 'aggregation';
  } else if (style === 'dashed') {
    kind = 'dependency';
  } else {
    kind = 'association';
  }

  return { kind, style, leftMarker, rightMarker };
}
