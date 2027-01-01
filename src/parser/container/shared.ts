import type {
  ContainerAst,
  ContainerLineStyle,
  ContainerNode,
  ContainerNodeKind,
  ContainerRelationship,
} from '../../ast/container.js';
import type { LabelBlock } from '../../ast/usecase.js';
import { parseRelationship } from '../class/relationships.js';
import { readSkin, resolveSkin, type Skin } from '../common/skin.js';
import { extractPage } from '../common/page.js';
import { cssColor, parseNoteAt, stripNonContent } from '../common/source.js';
import { jsonTextRows } from '../common/json-rows.js';

export const WRAPPER = /^@(start|end)\w+/i;
export const LINE_COMMENT = /^\s*'/;
export const NAME = String.raw`(?:"([^"]+)"|([^\s,"<>{}]+))`;
export const BLOCK_CLOSE = /^\}\s*$/;
// `remove <id>` — drops the named node (by id) from the rendered diagram.
// Mirrors the class-diagram form added in Task #30 so component / deployment /
// object diagrams support the same statement. Silently ignored when the id
// was never declared.
export const REMOVE_STMT = /^(hide|show|remove|restore)\s+(<<[^>]+>>|\[[^\]]+\]|\S+)\s*$/i;

// Free-standing inline note with an id: `note "Display" as N : body`.
// Rarely used in practice but accepted for parity with PlantUML. The id is
// captured at m[3] and the body at m[4]; the optional quoted display label
// at m[1] (or the bare form at m[2]) becomes the rendered title prefix.
export const NOTE_AS_INLINE =
  /^note\s+(?:"([^"]+)"|(\S+))\s+as\s+(\S+)\s*:\s*(.*)$/i;

/**
 * Expand `\n` escape sequences in a note body into real newlines so layout
 * can split on `\n` to produce one rendered line per segment.
 */
export function unescapeNoteBody(text: string): string {
  return text.replace(/\\n/g, '\n');
}

/**
 * Expand `\n` escape sequences in a quoted display label into real newlines
 * so layout can split on `\n` to produce one rendered row per segment.
 */
export function unescapeLabel(text: string): string {
  return text.replace(/\\[nlr]/g, '\n');
}

/**
 * Pre-join physical lines that fall inside an unterminated `[...]` block.
 * PlantUML allows the bracket label of `folder X [ ... ]` (and the other
 * container keywords) to span multiple source lines; the parser then sees
 * one logical declaration with `\n`s embedded in the bracket content.
 *
 * Walk lines tracking the bracket nesting: when a line opens `[` without
 * closing it, glue subsequent lines on with real `\n` until balanced.
 * Square brackets that appear inside HTML-style tags (e.g. `<color:blue>`)
 * are not considered — only literal `[` / `]` count.
 */
export function joinBracketContinuations(lines: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    let cur = lines[i]!;
    let depth = bracketDelta(cur);
    while (depth > 0 && i + 1 < lines.length) {
      i++;
      cur = cur + '\n' + lines[i]!;
      depth += bracketDelta(lines[i]!);
    }
    out.push(cur);
    i++;
  }
  return out;
}

function bracketDelta(s: string): number {
  let d = 0;
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (c === '[') d++;
    else if (c === ']') d--;
  }
  return d;
}

/**
 * Split brace boundaries onto their own lines so a single source line like
 * `cloud vpc { node ec2 { stack stack } }` becomes one logical declaration per
 * line and the per-line parser machinery (open-brace pushes parent, `}` pops
 * the stack) keeps working with arbitrarily deep nesting on one physical line.
 *
 * Braces inside an unterminated `[...]` bracket label are NOT split — they're
 * part of the label content, not a block boundary. Also skips brace-less lines
 * for speed (most diagrams are already one-decl-per-line).
 */
export function splitBraceBoundaries(lines: string[]): string[] {
  const out: string[] = [];
  for (const ln of lines) {
    if (!ln.includes('{') && !ln.includes('}')) {
      out.push(ln);
      continue;
    }
    let buf = '';
    let bracketDepth = 0;
    let inQuote = false;
    for (let j = 0; j < ln.length; j++) {
      const c = ln[j]!;
      if (c === '"') inQuote = !inQuote;
      else if (!inQuote) {
        if (c === '[') bracketDepth++;
        else if (c === ']') bracketDepth = Math.max(0, bracketDepth - 1);
        else if (bracketDepth === 0 && (c === '{' || c === '}')) {
          const trimmed = buf.trim();
          if (trimmed.length > 0) out.push(trimmed + (c === '{' ? ' {' : ''));
          else if (c === '{' && out.length > 0) {
            // Bare `{` continues the previous line's declaration as its opener.
            out[out.length - 1] = out[out.length - 1] + ' {';
          }
          if (c === '}') out.push('}');
          buf = '';
          continue;
        }
      }
      buf += c;
    }
    const tail = buf.trim();
    if (tail.length > 0) out.push(tail);
  }
  // Post-pass: a brace body line that lists multiple `[Comp1] [Comp2]`
  // shorthand declarations side-by-side (PlantUML accepts this for
  // inline component lists) is split so each bracket becomes its own
  // declaration line. We only split when the entire line is a sequence of
  // bracket tokens separated by whitespace — otherwise the line is left
  // intact so `agent a` etc. still pass through.
  const out2: string[] = [];
  for (const ln of out) {
    if (/^\s*(?:\[[^\]]+\]\s+){1,}\[[^\]]+\]\s*$/.test(ln)) {
      const m = ln.match(/\[[^\]]+\]/g);
      if (m) for (const t of m) out2.push(t);
      continue;
    }
    out2.push(ln);
  }
  return out2;
}

// Separator line. May appear alone (`----`) or carry an inline label on the
// right (`---- You can use separator`). Captured trailing text is emitted as
// a `text` block immediately after the separator so the rendered row order
// is `sep-solid` / `text` / `sep-double` / ...
const SEP_DASH = /^-{2,}(?:\s+(.+?))?\s*$/;
const SEP_EQUAL = /^={2,}(?:\s+(.+?))?\s*$/;
// Titled dotted separator (`..Title..`) requires the closing dots to be
// present; check this before SEP_DOT_TRAIL so `..center..` doesn't fall
// through to the plain-dotted branch.
const SEP_DOT_TITLE = /^\.{2,}([^.]+?)\.{2,}\s*$/;
const SEP_DOT_TRAIL = /^\.{2,}(?:\s+(.+?))?\s*$/;

/**
 * Split a multi-line bracket label into structured label blocks. Adjacent
 * text lines collapse into a single `text` block (joined by `\n`) so layout
 * can measure them as a paragraph. Returns `null` when the label is a single
 * line with no separators (caller falls back to plain `name` rendering).
 */
export function parseLabelBlocks(label: string): LabelBlock[] | null {
  if (!label.includes('\n')) return null;
  const lines = label.split('\n');
  const blocks: LabelBlock[] = [];
  let textBuf: string[] = [];
  const flushText = (): void => {
    if (textBuf.length > 0) {
      blocks.push({ kind: 'text', text: textBuf.join('\n') });
      textBuf = [];
    }
  };
  let m: RegExpExecArray | null;
  for (const ln of lines) {
    const t = ln.trim();
    if ((m = SEP_DASH.exec(t))) {
      flushText();
      blocks.push({ kind: 'sep-solid' });
      if (m[1]) textBuf.push(m[1]);
      continue;
    }
    if ((m = SEP_EQUAL.exec(t))) {
      flushText();
      blocks.push({ kind: 'sep-double' });
      if (m[1]) textBuf.push(m[1]);
      continue;
    }
    if ((m = SEP_DOT_TITLE.exec(t))) {
      flushText();
      blocks.push({ kind: 'sep-titled', text: m[1]!.trim() });
      continue;
    }
    if ((m = SEP_DOT_TRAIL.exec(t))) {
      flushText();
      blocks.push({ kind: 'sep-dotted' });
      if (m[1]) textBuf.push(m[1]);
      continue;
    }
    textBuf.push(ln);
  }
  flushText();
  return blocks;
}

export interface DeclResult {
  node: ContainerNode;
  hasOpenBrace: boolean;
}

export interface NormalizedEndpoint {
  name: string;
  nodeKind?: ContainerNodeKind;
  /**
   * `true` when the endpoint token used an explicit declaration form
   * (e.g. `[Name]` in the component parser). Explicit endpoints created from
   * a relationship JOIN the active container (Bug C), whereas bare-id
   * endpoints stay at root and are eligible for the interface auto-promotion
   * post-pass (Bug B2).
   */
  explicit?: boolean;
}

export interface ContainerParserOptions {
  diagramKind: ContainerAst['kind'];
  defaultNodeKind: ContainerNodeKind;
  tryDecl: (text: string) => DeclResult | null;
  normalizeEndpoint: (raw: string) => NormalizedEndpoint;
  /**
   * Promote bare, never-declared relationship ends to interfaces, as component
   * diagrams do for `[Comp] --> HTTP`.
   */
  autoInterfaceFromBare?: boolean;
}

const BLOCK_DECL = /^\s*(object|map|json)\b.*\{\s*$/i;
const SPECIAL = /^(?:skinparam|hide|show|scale|allowmixing|left to right|top to bottom|!|header|caption|center|right header|left header)\b/i;

/** Cut `object|map|json X { … }` bodies out before braces get interpreted. */
function extractBodies(source: string): { lines: string[]; bodies: string[][] } {
  const input = source.split(/\r\n|\r|\n/);
  const lines: string[] = [];
  const bodies: string[][] = [];
  for (let i = 0; i < input.length; i++) {
    const line = input[i]!;
    if (!BLOCK_DECL.test(line)) {
      lines.push(line);
      continue;
    }
    const body: string[] = [];
    let depth = 1;
    while (++i < input.length) {
      const text = input[i]!.trim();
      depth += (text.match(/\{/g) ?? []).length - (text.match(/\}/g) ?? []).length;
      if (depth <= 0) break;
      body.push(text);
    }
    lines.push(`${line.trim().slice(0, -1).trimEnd()} \u0001${bodies.length}`);
    bodies.push(body);
  }
  return { lines, bodies };
}

/** `object shop.Cart` stands in a package `shop`, like a class would. */
function packed(nodes: ContainerNode[]): ContainerNode[] {
  const out: ContainerNode[] = [];
  const packages = new Map<string, ContainerNode>();
  for (const node of nodes) {
    const path = (node.nodeKind === 'object' || node.nodeKind === 'map') && /^[\w$]+(?:\.[\w$]+)+$/.test(node.id) ? node.id.split('.') : [];
    let into = out;
    for (let i = 1; i < path.length; i++) {
      const id = `package ${path.slice(0, i).join('.')}`;
      let pkg = packages.get(id);
      if (!pkg) {
        pkg = { id, name: path[i - 1]!, nodeKind: 'package', attributes: [], children: [] };
        packages.set(id, pkg);
        into.push(pkg);
      }
      into = pkg.children;
    }
    if (path.length > 0 && node.nodeKind === 'object' && node.name === node.id) node.name = path[path.length - 1]!;
    into.push(node);
  }
  return out;
}

const MAP_LINK = /^(.+?)\s+(\*-+>)\s*(\S+)\s*$/;

/** `styling` is where skinparams are read from, when `source` had them removed. */
export function runContainerParser(source: string, opts: ContainerParserOptions, styling = source): ContainerAst {
  const ast: ContainerAst = { kind: opts.diagramKind, title: '', nodes: [], relationships: [] };
  const byId = new Map<string, ContainerNode>();
  const parentOf = new Map<string, ContainerNode | undefined>();
  /** Open containers; `undefined` marks a `together` group at root level. */
  const parentStack: Array<ContainerNode | undefined> = [];
  const removals: Array<{ on: boolean; target: string }> = [];
  /** Nodes created by a bare relationship end and not declared so far. */
  const implicit = new Set<string>();
  const skin = readSkin(styling);
  let noteCount = 0;
  let anonymous = 0;
  let last: string | undefined;

  const { page: { title, footer, ...page }, source: content } = extractPage(stripNonContent(source));
  if (title) ast.title = title.text;
  if (footer) ast.footer = footer.text;
  if (Object.keys(page).length > 0) ast.page = page;
  const { lines: withoutBodies, bodies } = extractBodies(content);
  const lines = splitBraceBoundaries(joinBracketContinuations(withoutBodies));

  const siblings = (parent: ContainerNode | undefined): ContainerNode[] => parent?.children ?? ast.nodes;
  const insert = (node: ContainerNode, parent: ContainerNode | undefined): ContainerNode => {
    byId.set(node.id, node);
    parentOf.set(node.id, parent);
    siblings(parent).push(node);
    return node;
  };

  const declare = (node: ContainerNode): ContainerNode => {
    const parent = parentStack[parentStack.length - 1];
    const existing = byId.get(node.id);
    if (!existing) return insert(node, parent);
    if (implicit.delete(node.id)) {
      // Seen in a relationship first: the declaration decides kind and place.
      const from = siblings(parentOf.get(node.id));
      from.splice(from.indexOf(existing), 1);
      Object.assign(existing, node);
      return insert(existing, parent);
    }
    const { id: _id, name: _name, nodeKind, attributes, children: _children, ...rest } = node;
    if (existing.nodeKind === opts.defaultNodeKind) existing.nodeKind = nodeKind;
    existing.attributes.push(...attributes);
    return Object.assign(existing, rest);
  };

  /** Find what a relationship end refers to: an id, a display name or `Map::row`. */
  const lookup = (name: string): string | undefined => {
    if (byId.has(name)) return name;
    for (const n of byId.values()) if (n.name === name) return n.id;
    const row = name.lastIndexOf('::');
    if (row > 0 && byId.has(name.slice(0, row))) return name.slice(0, row);
    const path = name.split('.');
    const leaf = path[path.length - 1]!;
    if (path.length > 1 && parentOf.get(leaf)?.id === path[path.length - 2]) return leaf;
    return undefined;
  };

  /** The row in `Map::row`. */
  const rowIn = (raw: string, id: string): string | undefined => {
    const { name } = opts.normalizeEndpoint(raw);
    return byId.get(id)?.nodeKind === 'map' && name.startsWith(`${id}::`) ? name.slice(id.length + 2) : undefined;
  };

  const endpoint = (raw: string): string => {
    const end = opts.normalizeEndpoint(raw);
    const known = lookup(end.name);
    if (known !== undefined) return known;
    const node: ContainerNode = {
      id: end.name, name: unescapeLabel(end.name), nodeKind: end.nodeKind ?? opts.defaultNodeKind,
      attributes: [], children: [],
    };
    if (end.explicit) declare(node);
    else {
      insert(node, parentStack[parentStack.length - 1]);
      implicit.add(node.id);
    }
    return node.id;
  };

  const addNote = (note: Partial<ContainerNode> & { text: string }, id?: string): void => {
    const node: ContainerNode = {
      id: id ?? `__container_note_${noteCount++}`, name: note.text, nodeKind: 'note', attributes: [], children: [], ...note,
    };
    if (!byId.has(node.id)) insert(node, undefined);
  };

  const relate = (text: string): boolean => {
    // `() Name` as an end: the name alone identifies the interface.
    // `A --> B <<async>> : label`.
    const tagged = /^((?:"[^"]*"|[^":])*?\S)\s*<<\s*([^<>]+?)\s*>>\s*(:.*)?$/s.exec(text);
    if (tagged) text = `${tagged[1]!} ${tagged[3] ?? ''}`.trim();
    const rel = parseRelationship(text.replace(/(^|\s)\(\)\s*(?=["\w])/g, '$1'));
    if (!rel) return false;
    const out: ContainerRelationship = {
      source: endpoint(rel.source),
      target: endpoint(rel.target),
      arrowToken: rel.arrowToken,
      style: rel.style,
      sourceMarker: rel.sourceMarker,
      targetMarker: rel.targetMarker,
      label: unescapeLabel(rel.label),
    };
    if (rel.sourceMult) out.sourceMult = rel.sourceMult;
    if (rel.targetMult) out.targetMult = rel.targetMult;
    if (rel.direction) out.direction = rel.direction;
    if (rel.lineColor) out.lineColor = rel.lineColor;
    if (rel.textColor) out.textColor = rel.textColor;
    if (rel.lineWidth) out.lineWidth = rel.lineWidth;
    if (rel.moreColors) out.moreColors = rel.moreColors;
    if (rel.lineStyle) out.lineStyle = rel.lineStyle;
    if (rel.middle) out.middle = rel.middle;
    if (tagged) out.stereotype = tagged[2]!;
    const [from, to] = [rowIn(rel.source, out.source), rowIn(rel.target, out.target)];
    if (from) out.sourceMember = from;
    if (to) out.targetMember = to;
    ast.relationships.push(out);
    return true;
  };

  const fillBody = (node: ContainerNode, body: string[]): void => {
    const rows = body.filter((l) => l && !LINE_COMMENT.test(l));
    if (node.nodeKind === 'json') node.mapEntries = jsonTextRows(['{', ...rows, '}'].join('\n'));
    else if (node.nodeKind === 'map') {
      node.mapEntries = [];
      for (const row of rows) {
        const link = MAP_LINK.exec(row);
        const cut = row.indexOf('=>');
        if (link) {
          node.mapEntries.push({ key: link[1]!, value: '', line: true });
          // The mark at the start of the line is not drawn.
          if (relate(`${JSON.stringify(node.id)} ${link[2]} ${link[3]}`)) {
            Object.assign(ast.relationships[ast.relationships.length - 1]!, { sourceMember: link[1]!, sourceMarker: 'none' });
          }
        } else if (cut > 0) {
          node.mapEntries.push({ key: row.slice(0, cut).trim(), value: row.slice(cut + 2).trim() });
        }
      }
    } else node.attributes.push(...rows);
  };

  for (let i = 0; i < lines.length; i++) {
    let text = lines[i]!.trim();
    if (!text || LINE_COMMENT.test(text) || WRAPPER.test(text)) continue;
    if (BLOCK_CLOSE.test(text)) {
      parentStack.pop();
      continue;
    }

    if (/^note\b/i.test(text)) {
      // `note right of [Some Component]`: quote the target for the note parser.
      const quoted = text.replace(/(\sof\s+)\[([^\]]+)\]/i, '$1"$2"');
      const parsed = parseNoteAt([quoted, ...lines.slice(i + 1)], 0);
      if (parsed) {
        const { note, onLink } = parsed;
        i += parsed.end;
        const color = note.color ? { fill: note.color } : {};
        if (note.alias) addNote({ text: note.text, ...color }, note.alias);
        else if (onLink) {
          addNote({ text: note.text, anchorSide: note.side, anchorLink: ast.relationships.length - 1, ...color });
        } else {
          const anchorId = note.target ?? last;
          if (anchorId !== undefined) addNote({ text: note.text, anchorId, anchorSide: note.side, ...color });
        }
        continue;
      }
      const named = NOTE_AS_INLINE.exec(text);
      if (named) {
        addNote({ text: unescapeNoteBody(named[4]!.trim()) }, named[3]!);
        continue;
      }
    }

    let m: RegExpExecArray | null;
    if ((m = REMOVE_STMT.exec(text))) {
      const target = m[2]!.replace(/^\[(.*)\]$/, '$1');
      // `hide stereotype` and the like name a part, not an element.
      if (!/^(?:hide|show)$/i.test(m[1]!) || /^(?:\*|[$@]\S+|<<.*>>)$/.test(target)) {
        removals.push({ on: /^(?:show|restore)$/i.test(m[1]!), target });
        continue;
      }
    }
    if (/^left to right direction$/i.test(text)) ast.direction = 'LR';
    if (/^hide\s+stereotypes?$/i.test(text)) ast.hideStereotypes = true;
    if (SPECIAL.test(text)) continue;
    if (/^together\b[^{]*\{$/i.test(text)) {
      parentStack.push(parentStack[parentStack.length - 1]);
      continue;
    }

    const marker = /\s*\u0001(\d+)$/.exec(text);
    if (marker) text = text.slice(0, marker.index);
    const decl = opts.tryDecl(text);
    if (decl) {
      if (!decl.node.id) decl.node.id = `__anonymous_${anonymous++}`;
      const node = declare(decl.node);
      last = node.id;
      if (marker) fillBody(node, bodies[Number(marker[1])]!);
      if (decl.hasOpenBrace) {
        node.group = true;
        parentStack.push(node);
      }
      continue;
    }

    // `Name : attribute` on an object declared earlier.
    if ((m = /^("[^"]+"|\S+)\s*:\s*(.+)$/.exec(text))) {
      const node = byId.get(m[1]!.replace(/^"|"$/g, ''));
      if (node?.nodeKind === 'object') {
        node.attributes.push(m[2]!.trim());
        continue;
      }
    }
    relate(text);
  }

  if (opts.autoInterfaceFromBare) {
    // Next to actors and use cases a name of its own is an actor.
    const people = [...byId.values()].some((n) => !implicit.has(n.id) && (n.nodeKind === 'actor' || n.nodeKind === 'usecase'));
    for (const id of implicit) {
      const node = byId.get(id)!;
      if (node.nodeKind === opts.defaultNodeKind) node.nodeKind = people ? 'actor' : 'interface';
    }
  }
  if (opts.diagramKind === 'object') ast.nodes = packed(ast.nodes);

  if (removals.length > 0) {
    const linked = new Set(ast.relationships.flatMap((r) => [r.source, r.target]));
    const matches = (n: ContainerNode, target: string): boolean => {
      if (target === '*') return true;
      if (target === '@unlinked') return !linked.has(n.id) && !n.children.some((c) => matches(c, target) === false);
      if (target.startsWith('$')) return n.tags?.includes(target) ?? false;
      if (target.startsWith('<<')) return (n.stereotype ?? '').split(', ').includes(target.slice(2, -2).trim());
      return n.id === target;
    };
    const removed = new Set<string>();
    const all = (nodes: ContainerNode[]): ContainerNode[] => nodes.flatMap((n) => [n, ...all(n.children)]);
    for (const { on, target } of removals) {
      for (const n of all(ast.nodes)) {
        if (!matches(n, target)) continue;
        if (on) removed.delete(n.id);
        else for (const inner of all([n])) removed.add(inner.id);
      }
    }
    const keep = (nodes: ContainerNode[]): ContainerNode[] => nodes.flatMap((n) => {
      n.children = keep(n.children);
      return removed.has(n.id) && n.children.length === 0 ? [] : [n];
    });
    ast.nodes = keep(ast.nodes);
    const left = new Set(all(ast.nodes).map((n) => n.id));
    ast.relationships = ast.relationships.filter((r) => ![r.source, r.target].some((id) => removed.has(id) && !left.has(id)));
  }

  applySkin(ast, skin);
  return ast;
}

/** Fill in style fields the source did not set on the element itself. */
export function applySkin(ast: ContainerAst, skin: Skin): void {
  if (skin.globals.get('componentstyle')) ast.componentStyle = skin.globals.get('componentstyle')!.toLowerCase();
  const wrap = Number(skin.globals.get('wrapwidth'));
  if (wrap > 0) ast.wrapWidth = wrap;
  if (skin.globals.get('defaulttextalignment')?.toLowerCase() === 'center') ast.centered = true;
  if (skin.rules.length === 0) return;
  const arrow = resolveSkin(skin, 'arrow', []);
  if (arrow.stroke && arrow.stroke !== 'none') ast.arrowColor = cssColor(arrow.stroke);
  if (arrow.text) ast.arrowTextColor = arrow.text;
  if (arrow.fontSize) ast.arrowFontSize = arrow.fontSize;
  for (const r of ast.relationships) {
    if (!r.stereotype) continue;
    const own = resolveSkin(skin, 'arrow', r.stereotype.split(',').map((s) => s.trim()));
    if (own.stroke && own.stroke !== 'none') r.lineColor ??= own.stroke;
    if (own.text) r.textColor ??= own.text;
    if (own.lineStyle) r.lineStyle ??= own.lineStyle;
    if (own.lineWidth) r.lineWidth ??= own.lineWidth;
  }
  const visit = (n: ContainerNode): void => {
    n.children.forEach(visit);
    const props = resolveSkin(skin, n.nodeKind, n.stereotype?.split(',') ?? []);
    if (props.fill && !n.fill && !n.color) n.fill = props.fill;
    if (props.stroke && !n.lineColor) n.lineColor = props.stroke;
    if (props.text && !n.textColor) n.textColor = props.text;
    if (props.lineStyle && !n.lineStyle) n.lineStyle = props.lineStyle;
    if (props.lineWidth) n.lineWidth = props.lineWidth;
    if (props.round !== undefined) n.round = props.round / 2;
    if (props.diagonal) n.diagonal = props.diagonal;
    if (props.stereoColor) n.stereoColor = props.stereoColor;
    if (props.stereoSize) n.stereoSize = props.stereoSize;
    if (props.fontStyle) n.fontStyle = props.fontStyle;
  };
  ast.nodes.forEach(visit);
}

export function extractName(quoted: string | undefined, bare: string | undefined): string {
  return (quoted ?? bare ?? '').trim();
}

const LINE_STYLE_KEYS = new Set<ContainerLineStyle>(['solid', 'dashed', 'dotted', 'bold']);

/**
 * Parse a multi-property style suffix that begins with a single `#` and apply
 * it to a container node. The grammar is the same as the state-diagram
 * inline-style added in Task #39:
 *
 *   `#fillColor`                                 — bare fill
 *   `#fill;line:red;line.bold;text:white;back:y` — fill + line/text overrides
 *   `#line.dotted;line:gold`                     — leading style with no fill
 *
 * Recognised properties: bare leading fill (or `back:`), `line:<color>`,
 * `line.bold` / `line.dashed` / `line.dotted` / `line.solid`, `text:<color>`.
 * Unknown segments are silently ignored.
 *
 * For backward compatibility with the older `#Color` single-token form, when
 * the suffix carries no `;` separator we ALSO stash the raw token verbatim on
 * `node.color` so existing layout code paths (and goldens) that read
 * `node.color` keep working unchanged.
 */
export function applyContainerStyleSuffix(node: ContainerNode, raw: string): void {
  const trimmed = raw.startsWith('#') ? raw.slice(1) : raw;
  const segments = trimmed.split(';').map((s) => s.trim()).filter(Boolean);
  // Single-token form (`#Yellow`, `#FF0000`) — preserve the legacy `color`
  // field so callers reading the AST still see the raw source token.
  if (
    segments.length === 1 &&
    !/^line[:.]/i.test(segments[0]!) &&
    !/^text:/i.test(segments[0]!) &&
    !/^back:/i.test(segments[0]!)
  ) {
    node.color = segments[0]!;
    return;
  }
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (
      i === 0 &&
      !/^line[:.]/i.test(seg) &&
      !/^text:/i.test(seg) &&
      !/^back:/i.test(seg)
    ) {
      node.fill = normalizeStyleColor(seg);
      continue;
    }
    const back = /^back\s*:\s*(\S+)$/i.exec(seg);
    if (back) {
      node.fill = normalizeStyleColor(back[1]!);
      continue;
    }
    const lineColor = /^line\s*:\s*(\S+)$/i.exec(seg);
    if (lineColor) {
      node.lineColor = normalizeStyleColor(lineColor[1]!);
      continue;
    }
    const lineStyle = /^line\.(bold|dashed|dotted|solid)$/i.exec(seg);
    if (lineStyle) {
      const style = lineStyle[1]!.toLowerCase() as ContainerLineStyle;
      if (LINE_STYLE_KEYS.has(style)) node.lineStyle = style;
      continue;
    }
    const textColor = /^text\s*:\s*(\S+)$/i.exec(seg);
    if (textColor) {
      node.textColor = normalizeStyleColor(textColor[1]!);
      continue;
    }
  }
}

function normalizeStyleColor(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith('#')) return trimmed;
  // Bare hex (`00FFFF`) → `#00FFFF`. Only treat as hex if it contains a
  // letter, so plain digit-only tokens don't get a `#` prefix.
  if (/^[0-9a-fA-F]{3,8}$/.test(trimmed) && /[a-fA-F]/.test(trimmed)) {
    return `#${trimmed}`;
  }
  return trimmed.toLowerCase();
}

/**
 * Archimate layer-color lookup. PlantUML's archimate diagrams tag each element
 * with a layer hint (`#Business`, `#Application`, `#Technology`, …) that
 * conventionally selects a layer-appropriate pastel fill. The table maps the
 * layer name (case-insensitive) to a CSS color string the renderer accepts.
 * Used by the `archimate` declaration in the component parser; layers not in
 * the table fall through as-is so users can still pass a literal color
 * (`#Yellow`, `#FFAA00`).
 */
export const ARCHIMATE_LAYER_COLORS: Record<string, string> = {
  business:       '#FFFFCC',
  application:    '#C2F0FF',
  technology:     '#C9FFC9',
  motivation:     '#CCCCFF',
  strategy:       '#F8E7C0',
  implementation: '#FFE0E0',
  physical:       '#97FF97',
};

/**
 * Resolve a layer hint token (with or without leading `#`) to its conventional
 * pastel fill. Returns `null` when the token is not a known layer name so the
 * caller can fall back to treating it as a literal color.
 */
export function resolveArchimateLayer(raw: string): string | null {
  const trimmed = raw.startsWith('#') ? raw.slice(1) : raw;
  return ARCHIMATE_LAYER_COLORS[trimmed.toLowerCase()] ?? null;
}

/**
 * Common set of shape keywords accepted by both the component and deployment
 * parsers. Centralised so the two parsers stay in sync when a new keyword is
 * added. `interface` is component-only and added separately by that parser.
 */
export const SHAPE_KIND_KEYWORDS =
  'node|cloud|database|folder|frame|rectangle|component|artifact|storage|queue|package|card|usecase|action|agent|hexagon|process|stack|file';

/**
 * Map a raw keyword token (lowercased) to a `ContainerNodeKind`. PlantUML's
 * `file` shape is a folded-corner page icon visually close to `artifact`, so
 * we share the artifact draw function for simplicity (both icons in PlantUML
 * are folded-page silhouettes).
 */
export function mapShapeKind(token: string): ContainerNodeKind {
  if (token === 'circle') return 'interface';
  return token as ContainerNodeKind;
}
