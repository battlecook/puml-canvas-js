import type {
  ClassAst,
  ClassDecl,
  ClassKind,
  ClassMember,
  ClassPackage,
  ClassRelationship,
  EnumConstant,
  Visibility,
} from '../../ast/class.js';
import {
  ASSOCIATION_CLASS,
  ASSOCIATION_CLASS_REV,
  BODY_CLOSE,
  BODY_OPEN,
  CLASS_DECL,
  DIRECTION_LR,
  DIRECTION_TB,
  ENUM_CONSTANT,
  JSON_OPEN,
  MAP_OPEN,
  LEADING_TAG,
  MEMBER_FIELD,
  MEMBER_LINE,
  MEMBER_METHOD,
  MEMBER_MODIFIER,
  MEMBER_SEPARATOR,
  MEMBER_VISIBILITY,
  PACKAGE_OPEN,
  PART_STMT,
  SET_SEPARATOR,
  SYMBOL_DECL,
  TOGETHER_OPEN,
  VISIBILITY_STMT,
  extractName,
} from './patterns.js';
import { cssColor, expandNewlines, parseNoteAt, stripNonContent, type DiagramNote } from '../common/source.js';
import { parseElement } from '../container/element.js';
import { jsonTextRows } from '../common/json-rows.js';
import { extractPage } from '../common/page.js';
import { readSkin, resolveSkin } from '../common/skin.js';
import { applyHiding, type HideStmt } from './hiding.js';
import { parseRelationship, plainLink } from './relationships.js';

const DEFAULT_SEPARATOR = '.';
/** Joins package names into ids; cannot occur in a name. */
const PATH = '\u0000';

const WRAPPER = /^@(start|end)\w+/i;
const LINE_COMMENT = /^\s*'/;
const HIDE_EMPTY_MEMBERS = /^hide\s+empty\s+members\s*$/i;

interface BodyContext {
  decl: ClassDecl;
}

/** `styling` is the source `skinparam` and `<style>` are read from. */
export function parseClass(source: string, styling = source): ClassAst {
  const extracted = extractPage(source);
  const { title, ...page } = extracted.page;
  const ast: ClassAst = {
    kind: 'class',
    title: title?.text ?? '',
    classes: [],
    relationships: [],
    hideEmptyMembers: false,
    packages: [],
  };
  if (Object.keys(page).length > 0) ast.page = page;
  const byId = new Map<string, ClassDecl>();
  const packageByPath = new Map<string, ClassPackage>();
  const hiding: HideStmt[] = [];
  const notes: DiagramNote[] = [];
  /** Enclosing blocks, innermost last. `together` groups carry no package. */
  const scopes: Array<{ packageId?: string; namespace: boolean; together?: string }> = [];
  let groupCount = 0;
  const packageAliases = new Map<string, string>();
  let lastClass: string | undefined;
  const lines = stripNonContent(extracted.source).split('\n');
  let body: BodyContext | null = null;
  // Current namespace separator. `undefined` means default (`.`); a string
  // value comes from `set separator <token>`. `null` means `set separator
  // none` was used — auto package creation is disabled.
  let separator: string | null = DEFAULT_SEPARATOR;
  /** Packages with a declaration of their own. */
  const opened = new Set<string>();

  const upsert = (decl: ClassDecl): ClassDecl => {
    const existing = byId.get(decl.id);
    if (existing) return existing;
    byId.set(decl.id, decl);
    ast.classes.push(decl);
    return decl;
  };

  /**
   * Resolve (creating as needed) the package chain corresponding to the
   * supplied segments. Returns the leaf package's id. Reuses any previously
   * created intermediate package with the same path so multiple namespaced
   * classes can share parent frames.
   */
  /** The `together` groups open right inside of a package, outermost first. */
  const openGroups = (packageId: string | undefined): string[] | undefined => {
    const groups: string[] = [];
    let k = scopes.length - 1;
    for (; k >= 0 && scopes[k]!.together !== undefined; k--) groups.unshift(scopes[k]!.together!);
    return groups.length > 0 && packageId === scopes[k]?.packageId ? groups : undefined;
  };

  const ensurePackageChain = (segments: string[], base?: string): string | undefined => {
    let parentId = base;
    let path = base ?? '';
    for (const seg of segments) {
      path = path === '' ? seg : `${path}${PATH}${seg}`;
      let pkg = packageByPath.get(path);
      if (!pkg) {
        pkg = { id: path, name: seg, classIds: [] };
        if (parentId !== undefined) pkg.parentId = parentId;
        const groups = openGroups(parentId);
        if (groups) pkg.together = groups;
        packageByPath.set(path, pkg);
        ast.packages.push(pkg);
      }
      parentId = pkg.id;
    }
    return parentId;
  };

  /**
   * Split a class name on the active namespace separator. The last segment
   * becomes the class name; preceding segments form a nested package chain.
   * Returns the bare class name unchanged when no separator is active
   * (`set separator none`) or the name contains no separator. Names that
   * arrived quoted are also kept verbatim — quoting opts out of splitting.
   */
  const splitName = (
    name: string,
    wasQuoted: boolean,
  ): { name: string; packageId?: string } => {
    const scope = currentPackage();
    const inScope = scope !== undefined ? { name, packageId: scope } : { name };
    if (wasQuoted || separator === null) return inScope;
    const sep = separator ?? DEFAULT_SEPARATOR;
    if (!name.includes(sep)) return inScope;
    const absolute = name.startsWith(sep);
    const parts = name.split(sep).filter((p) => p.length > 0);
    const className = parts[parts.length - 1] ?? name;
    if (parts.length < 2) return absolute ? { name: className } : inScope;
    const pkgSegments = parts.slice(0, -1);
    // A path that already exists from the root wins over a relative one.
    const fromRoot = absolute || scope === undefined || packageByPath.has(pkgSegments[0]!);
    const packageId = ensurePackageChain(pkgSegments, fromRoot ? undefined : scope);
    return packageId !== undefined ? { name: className, packageId } : { name: className };
  };

  const currentPackage = (): string | undefined => {
    for (let k = scopes.length - 1; k >= 0; k--) {
      if (scopes[k]!.packageId !== undefined) return scopes[k]!.packageId;
    }
    return undefined;
  };

  const findIn = (packageId: string | undefined, name: string): ClassDecl | undefined =>
    ast.classes.find((c) => c.packageId === packageId && (c.name === name || c.id === name));

  /** Register a declaration, keeping same-named classes in different packages apart. */
  const declare = (decl: ClassDecl): ClassDecl => {
    const same = findIn(decl.packageId, decl.name);
    if (same && same.id !== decl.id && byId.get(decl.id) === undefined && same.name === same.id) return same;
    const clash = byId.get(decl.id);
    if (clash && clash.packageId !== decl.packageId && decl.packageId !== undefined) {
      const qualified = `${decl.packageId.split(PATH).join(separator ?? DEFAULT_SEPARATOR)}${separator ?? DEFAULT_SEPARATOR}${decl.id}`;
      const known = byId.get(qualified);
      if (known) return known;
      decl.id = qualified;
    }
    const groups = openGroups(decl.packageId);
    if (groups && !byId.has(decl.id)) decl.together = groups;
    const stored = upsert(decl);
    if (stored !== decl && stored.classKind === 'class' && decl.classKind !== 'class') {
      stored.classKind = decl.classKind; // first seen as a bare arrow endpoint
    }
    attachToPackage(stored, packageByPath);
    lastClass = stored.id;
    return stored;
  };

  /** Resolve a relationship endpoint to a class or package id, creating the class if needed. */
  const resolve = (ref: string, anywhere = false): string => {
    let name = ref;
    if (separator !== '::' && name.includes('::')) name = name.slice(0, name.indexOf('::'));
    // Members are declared as `Map<K,V>` but referenced as `Map`.
    const exact = byId.get(name);
    const sep = separator ?? DEFAULT_SEPARATOR;
    if (separator !== null && name.startsWith(sep)) name = name.slice(sep.length);
    else {
      for (let k = scopes.length - 1; k >= 0; k--) {
        const scope = scopes[k]!;
        const hit = scope.packageId !== undefined ? findIn(scope.packageId, name) : undefined;
        if (hit) return hit.id;
        if (scope.namespace) {
          if (!name.includes(sep)) {
            // The only class of that name, wherever it is.
            const all = anywhere ? ast.classes.filter((c) => c.name === name) : [];
            return all.length === 1 ? all[0]!.id : createRef(name, ref);
          }
          break;
        }
      }
      if (exact) return exact.id;
    }
    const known = byId.get(name) ?? ast.classes.find(
      (c) => c.name === name || c.name.replace(/<.*>$/, '') === name);
    if (known) return known.id;
    const aliased = packageAliases.get(name);
    if (aliased) return `package:${aliased}`;
    if (separator !== null) {
      const path = name.split(sep);
      const pkg = packageByPath.get(path.join(PATH));
      if (pkg) return `package:${pkg.id}`;
      const qualified = path.length > 1
        ? findIn(packageByPath.get(path.slice(0, -1).join(PATH))?.id, path[path.length - 1]!) : undefined;
      if (qualified) return qualified.id;
    }
    return createRef(name, ref);
  };

  const createRef = (name: string, ref: string): string => {
    const path = separator !== null && new RegExp(`^[\\w$]+(?:${separator === '::' ? '::' : '\\.'}[\\w$]+)+$`).test(name);
    const split = path || !ref.startsWith('.') ? splitName(name, !path) : { name };
    return declare({
      id: path ? name : split.name,
      name: split.name,
      classKind: 'class', stereotype: '', members: [], enumConstants: [],
      ...('packageId' in split && split.packageId !== undefined ? { packageId: split.packageId } : {}),
    }).id;
  };

  /** Hang an association class off the middle of the line joining `a` and `b`. */
  const associate = (a: string, b: string, cls: string, arrow: string, first: boolean): void => {
    const at = ast.relationships.findIndex((r) =>
      (r.source === a && r.target === b) || (r.source === b && r.target === a));
    const link = at >= 0 ? ast.relationships[at]! : plainLink(a, b, '--');
    const point = `association:${ast.classes.length}`;
    const owner = byId.get(link.source)?.packageId;
    ast.classes.push({
      id: point, name: '', classKind: 'point', stereotype: '', members: [], enumConstants: [],
      ...(owner !== undefined && owner === byId.get(link.target)?.packageId ? { packageId: owner } : {}),
    });
    const { targetQualifier, targetMember, sourceQualifier, sourceMember, ...rest } = link;
    const halves: ClassRelationship[] = [
      {
        ...rest, target: point, targetMarker: 'none', targetMult: '',
        ...(sourceQualifier ? { sourceQualifier } : {}), ...(sourceMember ? { sourceMember } : {}),
      },
      {
        ...rest, source: point, sourceMarker: 'none', sourceMult: '', label: '', labelDirection: 'none',
        ...(targetQualifier ? { targetQualifier } : {}), ...(targetMember ? { targetMember } : {}),
      },
    ];
    ast.relationships.splice(at >= 0 ? at : ast.relationships.length, at >= 0 ? 1 : 0, ...halves);
    if (at >= 0) for (const n of notes) if (n.link !== undefined && n.link > at) n.link++;
    // It stands beside a line downwards, and below one to the side.
    const level = link.direction ? /left|right/.test(link.direction) : (link.arrowToken.match(/[-.=~]/g) ?? []).length === 1;
    const own = arrow.includes('.') ? '.' : '-';
    ast.relationships.push(level ? plainLink(point, cls, own.repeat(Math.max(2, arrow.length)))
      : first ? plainLink(cls, point, own) : plainLink(point, cls, own));
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    // Accept the reversed alias form: `class Foo as "Long name"`.
    const text = raw.trim().replace(
      /^((?:abstract\s+)?[a-z]+)\s+([^\s"]+)\s+as\s+("[^"]+")/i, '$1 $3 as $2');

    if (body) {
      if (BODY_CLOSE.test(text)) {
        body = null;
        continue;
      }
      if (!text) continue;
      if (LINE_COMMENT.test(text)) continue;
      parseMemberInto(text, body.decl);
      continue;
    }

    if (!text) continue;
    if (LINE_COMMENT.test(text)) continue;
    if (WRAPPER.test(text)) continue;

    const noted = parseNoteAt(lines, i);
    if (noted) {
      const { note, onLink, end } = noted;
      if (onLink) {
        if (ast.relationships.length > 0) note.link = ast.relationships.length - 1;
      } else if (note.target) {
        const member = separator === '::' ? null : /::(.+)$/.exec(note.target);
        note.target = resolve(note.target);
        if (member) note.member = member[1]!.replace(/^"(.*)"$/, '$1');
      } else if (!note.alias && lastClass) {
        note.target = lastClass;
      }
      const scope = currentPackage();
      if (scope !== undefined) note.scope = scope;
      notes.push(note);
      i = end;
      continue;
    }

    let pm: RegExpExecArray | null;
    if ((pm = PACKAGE_OPEN.exec(text))) {
      const name = expandNewlines(pm[2] ?? pm[3] ?? '');
      const split = pm[2] === undefined && separator !== null ? name.split(separator) : [name];
      const id = ensurePackageChain(split.filter(Boolean), currentPackage());
      const pkg = id !== undefined ? packageByPath.get(id) : undefined;
      if (pkg) opened.add(pkg.id);
      if (pkg) {
        if (pm[4]) packageAliases.set(pm[4], pkg.id);
        packageAliases.set(name, pkg.id);
        const style = pm[5]?.toLowerCase();
        if (style && /^(?:node|rectangle|frame|cloud|database)$/.test(style)) {
          pkg.style = style as NonNullable<ClassPackage['style']>;
        }
        if (pm[6]) pkg.color = cssColor(pm[6]);
      }
      if (!pm[7]) {
        scopes.push({
          ...(id !== undefined ? { packageId: id } : {}),
          namespace: pm[1]!.toLowerCase() === 'namespace',
        });
      }
      continue;
    }
    if (TOGETHER_OPEN.test(text)) {
      scopes.push({ namespace: false, together: `together:${groupCount++}` });
      continue;
    }
    if (BODY_CLOSE.test(text)) {
      scopes.pop();
      continue;
    }

    if ((pm = SYMBOL_DECL.exec(text))) {
      const name = pm[2] ?? pm[3]!;
      declare({
        id: pm[4] ?? name, name, classKind: pm[1] === '()' ? 'circle' : 'diamond',
        stereotype: '', members: [], enumConstants: [],
      });
      continue;
    }

    if ((pm = MAP_OPEN.exec(text))) {
      const name = pm[1] ?? pm[2]!;
      const id = pm[3] ?? name;
      const entries: Array<{ key: string; value: string; line?: boolean }> = [];
      const links: ClassRelationship[] = [];
      while (!pm[5] && i + 1 < lines.length && !BODY_CLOSE.test(lines[++i]!.trim())) {
        const row = lines[i]!.trim();
        const link = /^(.+?)\s+(\*-+>)\s*(\S+)$/.exec(row);
        const cut = row.indexOf('=>');
        if (link) {
          entries.push({ key: link[1]!, value: '', line: true });
          const rel = parseRelationship(`"${id}" ${link[2]} ${link[3]}`);
          // The mark at the start of the line is not drawn.
          if (rel) links.push({ ...rel, sourceMember: link[1]!, sourceMarker: 'none' });
        } else if (cut > 0) entries.push({ key: row.slice(0, cut).trim(), value: row.slice(cut + 2).trim() });
      }
      declare({
        id, name, classKind: 'object', stereotype: '', enumConstants: [], members: [], entries,
        ...(pm[4] ? { fill: cssColor(pm[4]) } : {}),
      });
      ast.relationships.push(...links);
      continue;
    }

    if ((pm = JSON_OPEN.exec(text))) {
      const name = pm[1] ?? pm[2]!;
      const json: string[] = ['{'];
      let depth = 1;
      while (depth > 0 && i + 1 < lines.length) {
        const line = lines[++i]!;
        depth += (line.match(/[{[]/g) ?? []).length - (line.match(/[}\]]/g) ?? []).length;
        json.push(line);
      }
      declare({
        id: pm[3] ?? name, name, classKind: 'json', stereotype: '', enumConstants: [], members: [],
        entries: jsonTextRows(json.join('\n')),
      });
      continue;
    }

    const sepMatch = SET_SEPARATOR.exec(text);
    if (sepMatch) {
      const token = sepMatch[1]!;
      if (token.toLowerCase() === 'none') {
        separator = null;
        ast.separator = null;
      } else {
        separator = token;
        ast.separator = token;
      }
      continue;
    }

    if (HIDE_EMPTY_MEMBERS.test(text)) {
      ast.hideEmptyMembers = true;
      continue;
    }

    if (DIRECTION_LR.test(text)) {
      ast.direction = 'LR';
      continue;
    }
    if (DIRECTION_TB.test(text)) {
      ast.direction = 'TB';
      continue;
    }

    const part = PART_STMT.exec(text);
    if (part) {
      hiding.push({
        on: part[1]!.toLowerCase() === 'show', part: part[4]!.toLowerCase().replace(/s$/, ''),
        empty: part[3] !== undefined, target: part[2] ?? '*',
      });
      continue;
    }
    const whole = VISIBILITY_STMT.exec(text);
    if (whole) {
      const verb = whole[1]!.toLowerCase();
      hiding.push({
        on: verb === 'show' || verb === 'restore', part: /^(?:hide|show)$/.test(verb) ? 'hidden' : 'removed',
        empty: false, target: whole[2]!,
      });
      continue;
    }

    const assoc = ASSOCIATION_CLASS.exec(text);
    const reversed = assoc ? null : ASSOCIATION_CLASS_REV.exec(text);
    if (assoc) {
      associate(resolve(assoc[1]!), resolve(assoc[2]!), resolve(assoc[4]!), assoc[3]!, false);
      continue;
    }
    if (reversed) {
      associate(resolve(reversed[3]!), resolve(reversed[4]!), resolve(reversed[1]!), reversed[2]!, true);
      continue;
    }

    if (BODY_OPEN.test(text)) {
      const last = ast.classes[ast.classes.length - 1];
      if (last) body = { decl: last };
      continue;
    }

    // PlantUML accepts a leading tag-style attribute (e.g. `$C2`) before the
    // `class` keyword. Strip it; the tag itself is a no-op decorator here.
    const declText = text.replace(LEADING_TAG, '');

    const inline = /^(.+?)\s*\{(.+)\}\s*$/.exec(declText);
    if (inline) {
      const m = CLASS_DECL.exec(inline[1]!.trim());
      if (m) {
        const decl = makeDecl(m, splitName);
        const stored = declare(decl);
        applyDeclTail(m[7], stored, ast, resolve);
        for (const part of inline[2]!.split(/;|\n/)) {
          const t = part.trim();
          if (t) parseMemberInto(t, stored);
        }
        continue;
      }
    }

    const m = CLASS_DECL.exec(declText);
    if (m) {
      const decl = makeDecl(m, splitName);
      const stored = declare(decl);
      applyDeclTail(m[7], stored, ast, resolve);
      if (m[8]) body = { decl: stored };
      continue;
    }

    const ml = MEMBER_LINE.exec(text);
    if (ml) {
      parseMemberInto(ml[3]!.trim(), byId.get(resolve(ml[1] ?? ml[2]!))!);
      continue;
    }

    // Lollipop: `bar ()- foo` / `foo -() bar`.
    let lollipop: 'source' | 'target' | undefined;
    const relText = text
      .replace(/^(\S+)\s+\(\)(-+)/, (_, name: string, dash: string) => {
        lollipop = 'source';
        return `${name} ${dash}`;
      })
      .replace(/(-+)\(\)\s+(\S+)$/, (_, dash: string, name: string) => {
        lollipop = 'target';
        return `${dash} ${name}`;
      });
    const rel = parseRelationship(relText);
    if (rel) {
      const joined = notes.find((n) => n.alias === rel.source || n.alias === rel.target);
      if (joined) {
        const first = joined.alias === rel.source;
        const other = resolve(first ? rel.target : rel.source);
        joined.connections.push(other);
        (joined.arrows ??= []).push(rel.arrowToken);
        if (first) (joined.below ??= []).push(other);
        continue;
      }
      const last = lastClass;
      if (separator !== '::') {
        const from = /::(.+)$/.exec(rel.source)?.[1];
        const to = /::(.+)$/.exec(rel.target)?.[1];
        if (from) rel.sourceMember = from.replace(/^"(.*)"$/, '$1');
        if (to) rel.targetMember = to.replace(/^"(.*)"$/, '$1');
      }
      const scope = /^([-+#~])\s*(?=[A-Za-z_])/.exec(rel.label);
      if (scope) {
        rel.labelVisibility = mapVisibility(scope[1]!);
        rel.label = rel.label.slice(scope[0].length);
      }
      rel.source = resolve(rel.source, true);
      rel.target = resolve(rel.target, true);
      rel.label = expandNewlines(rel.label);
      rel.sourceMult = expandNewlines(rel.sourceMult);
      rel.targetMult = expandNewlines(rel.targetMult);
      lastClass = last ?? rel.target;
      if (lollipop) byId.get(rel[lollipop])!.classKind = 'lollipop';
      ast.relationships.push(rel);
      continue;
    }

    // Elements of other diagrams mixed in, as `allowmixing` permits.
    const mixed = parseElement(text);
    if (mixed && !mixed.hasOpenBrace && !byId.has(mixed.node.id)) {
      const { node } = mixed;
      const owner = currentPackage();
      const decl: ClassDecl = {
        id: node.id, name: node.name, classKind: 'element', stereotype: node.stereotype ?? '', members: [],
        enumConstants: [], element: node, ...(owner !== undefined ? { packageId: owner } : {}),
      };
      byId.set(node.id, decl);
      ast.classes.push(decl);
    }
  }

  applyHiding(ast, hiding);
  applySkin(ast, styling);
  if (notes.length > 0) ast.notes = notes;
  if (/^\s*!pragma\s+useIntermediatePackages\s+false\b/im.test(styling)) joinPackages(ast, opened, separator ?? DEFAULT_SEPARATOR);
  return ast;
}

/** A package that only exists as a part of a longer name, and holds one other, goes into the name of that. */
function joinPackages(ast: ClassAst, opened: ReadonlySet<string>, separator: string): void {
  for (const outer of [...ast.packages]) {
    if (opened.has(outer.id) || outer.classIds.length > 0) continue;
    const [p, other] = ast.packages.filter((q) => q.parentId === outer.id);
    if (!p || other) continue;
    p.name = `${outer.name}${separator}${p.name}`;
    if (outer.parentId !== undefined) p.parentId = outer.parentId;
    else delete p.parentId;
    ast.packages.splice(ast.packages.indexOf(outer), 1);
  }
}

/** Fold `skinparam` / `<style>` settings into the declarations; inline styles win. */
function applySkin(ast: ClassAst, styling: string): void {
  const skin = readSkin(styling);
  const setting = (name: string): string | undefined => skin.globals.get(name);
  const background = setting('backgroundcolor');
  if (background) ast.background = cssColor(background);
  const arrow = resolveSkin(skin, 'arrow', []).stroke ?? skin.rules.find((r) => r.props.arrow)?.props.arrow;
  if (arrow) ast.arrowColor = arrow;
  if (/^skinparam\s+(?:class)?AttributeIconSize\s+0\s*$/im.test(styling)
    || /^\s*(?:class)?AttributeIconSize\s+0\s*$/im.test(styling)) ast.textVisibility = true;

  const spots = new Map<string, string>();
  for (const m of styling.matchAll(/\bstereotype([CIEAN])BackgroundColor\s*(<<[^>]+>>)?\s+(\S+)/gi)) {
    spots.set(m[1]!.toUpperCase() + (m[2] ?? '').replace(/[<>\s]/g, '').toLowerCase(), cssColor(m[3]!));
  }
  const letters: Partial<Record<ClassKind, string>> = { class: 'C', interface: 'I', enum: 'E', abstract: 'A', annotation: 'N' };

  for (const c of ast.classes) {
    if (c.classKind === 'point') continue;
    const names = c.stereotype.split(', ').filter(Boolean);
    const kind = c.classKind === 'object' ? 'object' : 'class';
    const props = resolveSkin(skin, kind, names);
    if (props.fill) c.fill ??= props.fill;
    if (props.header) c.headerFill ??= props.header;
    if (props.stroke) c.borderColor ??= props.stroke;
    if (props.lineStyle) c.borderStyle ??= props.lineStyle;
    if (props.text) c.textColor ??= props.text;
    if (props.round !== undefined) c.round = props.round;
    const letter = letters[c.classKind];
    const spot = letter && (names.map((n) => spots.get(letter + n.replace(/\s/g, '').toLowerCase())).find(Boolean) ?? spots.get(letter));
    if (spot && !c.spot) c.spot = { letter: letter === 'N' ? '@' : letter, color: spot };
  }
}

function verbatimField(text: string): ClassMember {
  return {
    memberKind: 'field', visibility: 'none', name: text, type: '', params: '',
    isStatic: false, isAbstract: false, displayText: text,
  };
}

function makeDecl(
  m: RegExpExecArray,
  splitName: (name: string, wasQuoted: boolean) => { name: string; packageId?: string },
): ClassDecl {
  // Capture groups (CLASS_DECL):
  //   1 = visibility marker (+/-/#/~) — optional, BEFORE the keyword
  //   2 = kind keyword (class/interface/…)
  //   3 = quoted display name
  //   4 = bare name
  //   5 = alias (after `as`)
  //   6 = stereotype body
  //   7 = trailing `{` (signals body opens on same line)
  const visToken = m[1];
  const kindToken = m[2]!.toLowerCase().replace(/\s+/g, ' ');
  const classKind = mapKind(kindToken);
  const fullName = extractName(m[3], m[4]);
  const wasQuoted = m[3] !== undefined;
  const split = splitName(fullName, wasQuoted);
  const alias = m[5];
  const stereotype = (m[6] ?? '').trim();
  // When the name was split into a package chain + class name, the original
  // dotted/namespaced text is still useful as the diagram-unique id (and as
  // a fallback when no alias was supplied). Otherwise the bare name doubles
  // as the id, matching prior behaviour for un-namespaced classes.
  const id = alias ?? (split.packageId !== undefined ? fullName : split.name);
  const decl: ClassDecl = {
    id,
    name: split.name,
    classKind,
    stereotype,
    members: [],
    enumConstants: [],
  };
  const spot = /^\(\s*(\S)\s*,\s*#?(\w+)\s*\)\s*(.*)$/.exec(stereotype);
  if (spot) {
    decl.spot = { letter: spot[1]!, color: cssColor(spot[2]!) };
    decl.stereotype = spot[3]!;
  }
  if (visToken) decl.visibility = mapVisibility(visToken);
  if (split.packageId !== undefined) decl.packageId = split.packageId;
  return decl;
}

/**
 * Record the class id on its owning package so layout can iterate members in
 * declaration order. No-op when the class has no package. Safe to call again
 * on the same class — duplicates are skipped (the parser path already runs
 * `upsert` for re-declarations).
 */
function attachToPackage(decl: ClassDecl, packageByPath: Map<string, ClassPackage>): void {
  if (!decl.packageId) return;
  const pkg = packageByPath.get(decl.packageId);
  if (!pkg) return;
  if (!pkg.classIds.includes(decl.id)) pkg.classIds.push(decl.id);
}

function mapKind(token: string): ClassKind {
  switch (token) {
    case 'abstract class': return 'abstract';
    case 'abstract':       return 'abstract';
    case 'interface':      return 'interface';
    case 'enum':           return 'enum';
    case 'annotation':     return 'annotation';
    default:               return token as ClassKind;
  }
}

function parseMemberInto(text: string, decl: ClassDecl): void {
  if (decl.classKind === 'enum') {
    const em = ENUM_CONSTANT.exec(text);
    if (em) {
      const ec: EnumConstant = { name: em[1]! };
      decl.enumConstants.push(ec);
      return;
    }
  }

  const sep = MEMBER_SEPARATOR.exec(text);
  if (sep) {
    const kinds = { '--': 'solid', '..': 'dotted', '==': 'double', '__': 'thick' } as const;
    decl.members.push({ ...verbatimField((sep[2] ?? '').trim()), separator: kinds[sep[1] as keyof typeof kinds] });
    return;
  }

  // `{field}` / `{method}` override the parentheses-based classification.
  const forced = /^\{(field|method)\}\s*(.+)$/i.exec(text);
  if (forced) {
    decl.members.push({ ...verbatimField(forced[2]!), memberKind: forced[1]!.toLowerCase() as 'field' | 'method' });
    return;
  }

  let rest = text;
  let isStatic = false;
  let isAbstract = false;

  rest = rest.replace(MEMBER_MODIFIER, (_, what: string) => {
    if (what.toLowerCase() === 'abstract') isAbstract = true;
    else isStatic = true;
    return '';
  }).trim();

  let visibility: Visibility = 'none';
  const vis = MEMBER_VISIBILITY.exec(rest);
  if (vis) {
    visibility = mapVisibility(vis[1]!);
    rest = rest.slice(vis[0].length);
  }

  const mm = MEMBER_METHOD.exec(rest);
  if (mm) {
    const member: ClassMember = {
      memberKind: 'method',
      visibility,
      name: mm[1]!,
      type: (mm[3] ?? '').trim(),
      params: mm[2]!.trim(),
      isStatic,
      isAbstract,
      ...asWritten(rest, `${mm[1]!}(${mm[2]!.trim()})`, mm[3]),
    };
    decl.members.push(member);
    return;
  }

  const mf = MEMBER_FIELD.exec(rest);
  if (mf) {
    const member: ClassMember = {
      memberKind: 'field',
      visibility,
      name: mf[1]!,
      type: (mf[2] ?? '').trim(),
      params: '',
      isStatic,
      isAbstract,
      ...asWritten(rest, mf[1]!, mf[2]),
    };
    decl.members.push(member);
    return;
  }

  // Fallback for Java-style member declarations that don't fit the UML
  // `name : type` shape — e.g. `String data` (type-first field) or
  // `void methods()` (type-first method). Rather than try to parse out a
  // name/type split, store the line verbatim in `displayText`; layout
  // renders it as-is after any visibility/modifier prefix. Methods are
  // classified by the presence of `(...)` so they still land in the
  // method section beneath the field separator.
  const trimmed = rest.trim();
  if (!trimmed) return;
  const looksLikeMethod = /\(.*\)/.test(trimmed);
  const member: ClassMember = {
    memberKind: looksLikeMethod ? 'method' : 'field',
    visibility,
    name: trimmed,
    type: '',
    params: '',
    isStatic,
    isAbstract,
    displayText: trimmed,
  };
  decl.members.push(member);
}

/** Keep the author's spacing when it differs from `name: type`. */
function asWritten(text: string, head: string, type: string | undefined): { displayText?: string } {
  return text.trim() === head + (type ? `: ${type.trim()}` : '') ? {} : { displayText: text.trim() };
}

function mapVisibility(c: string): Visibility {
  switch (c) {
    case '+': return 'public';
    case '-': return 'private';
    case '#': return 'protected';
    case '~': return 'package';
    default:  return 'none';
  }
}

/**
 * Parse the trailing "tail" of a class declaration captured by `CLASS_DECL`
 * group 7. The tail may contain (in either order, separated by whitespace):
 *   - An inline `#<styleBlock>` (`#back:red;line:00FFFF`, `#lightblue`, …).
 *   - One or more `extends NameList` / `implements NameList` clauses.
 *
 * Synthetic relationships are emitted for each parent named after `extends`
 * (`Parent <|-- This` — inheritance, solid) and `implements` (`Parent <|.. This`
 *  — realization, dashed). Parents not previously declared are auto-registered
 * as plain classes (matches PlantUML behavior).
 */
function applyDeclTail(
  tail: string | undefined,
  decl: ClassDecl,
  ast: ClassAst,
  resolve: (ref: string) => string,
): void {
  if (!tail) return;
  let rest = tail.trim();
  if (!rest) return;

  rest = rest.replace(/(^|\s)(\$[^\s{}<>#]+)/g, (_, pre: string, tag: string) => {
    (decl.tags ??= []).push(tag);
    return pre;
  });
  // Border shorthand: `##[dashed]green`.
  rest = rest.replace(/(^|\s)##(?:\[(bold|dashed|dotted)\])?(\w+)?/i, (_, pre: string, line?: string, color?: string) => {
    if (line) decl.borderStyle = line.toLowerCase() as 'bold' | 'dashed' | 'dotted';
    if (color) decl.borderColor = cssColor(color);
    return pre;
  });
  // Pull the `#styleBlock` out first (may appear anywhere in the tail).
  const styleMatch = /(?:^|\s)#(\S+)/.exec(rest);
  if (styleMatch) {
    applyStyleBlock(styleMatch[1]!, decl);
    rest = (rest.slice(0, styleMatch.index) + rest.slice(styleMatch.index + styleMatch[0].length)).trim();
  }

  // Walk through any number of `(extends|implements) NameList` clauses.
  // PlantUML allows mixing: `class A extends B implements C, D` is valid.
  const clauseRe = /(extends|implements)\s+([A-Za-z_$][\w$.]*(?:\s*,\s*[A-Za-z_$][\w$.]*)*)/gi;
  let cm: RegExpExecArray | null;
  while ((cm = clauseRe.exec(rest)) !== null) {
    const keyword = cm[1]!.toLowerCase();
    const names = cm[2]!.split(',').map((n) => n.trim()).filter(Boolean);
    for (const parent of names) {
      ast.relationships.push(makeSyntheticRelation(resolve(parent), decl.id, keyword === 'extends'));
    }
  }
}

function makeSyntheticRelation(parent: string, child: string, isExtends: boolean): ClassRelationship {
  // `extends`     → `Parent <|-- Child` (inheritance, solid).
  // `implements`  → `Parent <|.. Child` (realization, dashed).
  // The triangle sits on the parent (source) side.
  return {
    source: parent,
    target: child,
    sourceMult: '',
    targetMult: '',
    arrowToken: isExtends ? '<|--' : '<|..',
    kind: isExtends ? 'inheritance' : 'realization',
    style: isExtends ? 'solid' : 'dashed',
    sourceMarker: 'triangle',
    targetMarker: 'none',
    label: '',
    labelDirection: 'none',
  };
}

/**
 * Parse a `;`-separated inline style block (the text after `#` in a class
 * declaration) and set the matching style fields on the class declaration.
 */
function applyStyleBlock(block: string, decl: ClassDecl): void {
  for (const rawTok of block.split(';')) {
    const tok = rawTok.trim();
    if (!tok) continue;
    applyStyleToken(tok, decl);
  }
}

function applyStyleToken(tok: string, decl: ClassDecl): void {
  // `line.bold`, `line.dashed[:color]`, `line.dotted[:color]`
  const lineStyleMatch = /^line\.(bold|dashed|dotted)(?::(.+))?$/i.exec(tok);
  if (lineStyleMatch) {
    decl.borderStyle = lineStyleMatch[1]!.toLowerCase() as 'bold' | 'dashed' | 'dotted';
    const color = lineStyleMatch[2];
    if (color) decl.borderColor = normalizeColor(color);
    return;
  }

  // `line:<color>`
  const lineMatch = /^line:(.+)$/i.exec(tok);
  if (lineMatch) {
    decl.borderColor = normalizeColor(lineMatch[1]!);
    return;
  }

  const part = /^(back|header|text):(.+)$/i.exec(tok);
  if (part) {
    const paint = normalizeColor(part[2]!);
    const what = part[1]!.toLowerCase();
    if (what === 'back') decl.fill = paint;
    else if (what === 'header') decl.headerFill = paint;
    else decl.textColor = paint;
    return;
  }

  // Bare color (no `back:`/`line:` prefix) — treated as fill.
  decl.fill = normalizeColor(tok);
}

/** `00FFFF` and `#00FFFF` alike; names keep the author's spelling. */
function normalizeColor(raw: string): string {
  const s = raw.trim();
  return /^[a-z]+$/i.test(s) && !/^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) ? s : cssColor(s);
}
