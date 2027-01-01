import type { ContainerNode, ContainerNodeKind } from '../../ast/container.js';
import { archimateIcon } from '../../icons/archimate.js';
import {
  SHAPE_KIND_KEYWORDS,
  applyContainerStyleSuffix,
  mapShapeKind,
  parseLabelBlocks,
  resolveArchimateLayer,
  unescapeLabel,
  type DeclResult,
} from './shared.js';

const KEYWORD = new RegExp(
  String.raw`^(${SHAPE_KIND_KEYWORDS}|interface|circle|actor|person|label|boundary|control|entity|collections|` +
  String.raw`portin|portout|port|object|map|json|archimate)(\/)?(?=\s|\[|$)\s*`, 'i');

/**
 * Parse an element declaration:
 *
 *   keyword name ["display"] [as alias] [<<stereotype>>…] [#style] [$tag] [{]
 *
 * in any order after the name, plus the short forms `[Component]`,
 * `() Interface`, `:Actor:` and `(Usecase)`. Returns null for anything else.
 */
export function parseElement(line: string): DeclResult | null {
  const decl = parseWords(line);
  if (decl) return decl;
  // Quotes that do not pair up: everything between the outermost ones is the name.
  const loose = /^(\w+\s+)"(.*"(?=[^"]*").*)"\s*$/.exec(line);
  const plain = loose && parseWords(`${loose[1]}"x"`);
  if (plain) plain.node.id = plain.node.name = unescapeLabel(loose![2]!);
  return plain;
}

function parseWords(line: string): DeclResult | null {
  let kind: ContainerNodeKind;
  let business = false;
  let pos = 0;
  const m = KEYWORD.exec(line);
  const archimate = m?.[1]!.toLowerCase() === 'archimate';
  if (m) {
    kind = archimate ? 'rectangle' : mapShapeKind(m[1]!.toLowerCase());
    business = m[2] !== undefined;
    pos = m[0].length;
  } else if (/^\(\)\s*\S/.test(line)) {
    kind = 'interface';
    pos = 2;
  } else if (line.startsWith('[')) kind = 'component';
  else if (/^\([^)]+\)/.test(line)) kind = 'usecase';
  else if (/^:[^:]+:/.test(line)) kind = 'actor';
  else return null;

  // Each name is remembered with whether it was written as display text.
  let name: { text: string; display: boolean } | undefined;
  let label: string | undefined;
  let alias: { text: string; display: boolean } | undefined;
  let afterAs = false;
  let open = false;
  let bracketed = false;
  const stereotypes: string[] = [];
  const styles: string[] = [];
  const tags: string[] = [];

  const take = (re: RegExp): RegExpExecArray | null => {
    const hit = re.exec(line.slice(pos));
    if (hit) pos += hit[0].length;
    return hit;
  };
  const assign = (text: string, display: boolean): boolean => {
    if (afterAs) {
      if (alias) return false;
      alias = { text, display };
      afterAs = false;
    } else if (!name) name = { text, display };
    else if (display && label === undefined && !alias) label = text;
    else return false;
    return true;
  };

  while (pos < line.length) {
    let t: RegExpExecArray | null;
    if (take(/^\s+/)) continue;
    if (open) return null;
    if ((t = take(/^<<\s*([^>]+?)\s*>>/))) stereotypes.push(t[1]!);
    else if (take(/^\[\[[\s\S]*?\]\]/)) continue;
    else if ((t = take(/^\[((?:[^[\]]|\[[^[\]]*\])*)\]/))) {
      bracketed = true;
      if (!assign(t[1]!.trim(), true)) return null;
    } else if ((t = take(/^"([^"]*)"/))) {
      if (!assign(t[1]!, true)) return null;
    } else if ((t = take(/^#(?![-.=~])[^\s{]+/))) styles.push(t[0]);
    else if (take(/^\{$/)) open = true;
    else if (name && take(/^as(?=\s)/i)) afterAs = true;
    else if (name && !afterAs && (t = take(/^\$\S+/))) tags.push(t[0]);
    else if ((t = take(/^\(([^()]+)\)/) ?? take(/^:([^:]+):/))) {
      if (!assign(t[1]!.trim(), true)) return null;
      if (take(/^\//)) business = true;
    } else if ((t = take(/^[^\s,"<>{}[\]]+/))) {
      if (!assign(t[0], false)) return null;
    } else return null;
  }
  // `cloud { … }` needs no name; the caller supplies an id.
  if (!name && open && !alias) name = { text: '', display: true };
  if (!name || afterAs) return null;

  let id: string;
  let text: string;
  if (alias) {
    // Whichever side is display text is the label; two bare words mean `X as id`.
    [id, text] = alias.display && !name.display ? [name.text, alias.text]
      : alias.display ? [unescapeLabel(name.text), alias.text] : [alias.text, name.text];
  } else if (label !== undefined) [id, text] = [name.text, label];
  else [id, text] = [name.display ? unescapeLabel(name.text) : name.text, name.text];

  const node: ContainerNode = { id, name: unescapeLabel(text), nodeKind: kind, attributes: [], children: [] };
  if (business) node.business = true;
  if (tags.length > 0) node.tags = tags;
  if (stereotypes.length > 0) node.stereotype = stereotypes.join(', ');
  const symbol = archimate && stereotypes.find((s) => archimateIcon(s));
  if (symbol) node.icon = `archimate/${symbol}`;
  if (bracketed) {
    const blocks = parseLabelBlocks(node.name);
    if (blocks) node.labelBlocks = blocks;
  }
  for (const style of styles) {
    const layer = archimate ? resolveArchimateLayer(style) : null;
    if (layer) node.fill = layer;
    else applyContainerStyleSuffix(node, style);
  }
  return { node, hasOpenBrace: open };
}

/** Relationship end written as `[Component]`, `(Usecase)`, `:Actor:` or `() Interface`. */
export function parseEndpoint(raw: string): { name: string; nodeKind?: ContainerNodeKind; explicit?: boolean } {
  const t = raw.trim();
  const short = /^\[([^\]]+)\]$/.exec(t) ?? /^\(([^)]+)\)$/.exec(t) ?? /^:([^:]+):$/.exec(t);
  if (!short) return { name: t.replace(/^\(\)\s*/, '') };
  const nodeKind = t[0] === '[' ? 'component' : t[0] === '(' ? 'usecase' : 'actor';
  return { name: short[1]!.trim(), nodeKind, explicit: true };
}
