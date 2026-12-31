/**
 * Links in a diagram source.
 *
 * An address has colons, slashes and braces in it, which would mislead the
 * parsers. So every `[[…]]` is swapped for a single character while they run,
 * and swapped back in the tree they return. A link that belongs to a whole
 * element (`class A [[url]]`) ends up as its `link`, one inside a text stays
 * in the text for the layout to draw.
 */
import type { DiagramExtras } from '../../ast/index.js';

const LINK = /(\[?)\[\[(?!\s*[-\d]|\s*"[^"\]]*"\s*[,\]])([^[\]\n]+)\]\](\]?)/g;
/** What may start a declaration; its name follows. */
const DECLARATION = new RegExp(
  String.raw`^\s*(?:[-+#~]\s*)?(?:(?:abstract\s+class|abstract|class|interface|enum|annotation|entity|exception|metaclass|protocol|stereotype|` +
  String.raw`struct|dataclass|record|object|map|json|circle|diamond|participant|actor|boundary|control|database|collections|queue|component|` +
  String.raw`package|namespace|node|cloud|folder|frame|rectangle|artifact|file|storage|card|usecase|action|agent|hexagon|process|stack|person|` +
  String.raw`label|portin|portout|port|state)\/?\s|\(\)|\(|\[(?!\*)|:[^:;]+:)`, 'i');
const ARROW = /\s[^\s"\w]*[-.=~](?:\[[^\]]*\]|[-.=~]|left|right|up|down|[lrud])*[^\s"\w]*[ox*+^]?\s/i;
const BLOCK_START = /^\s*(?:(?:title|caption|(?:(?:left|right|center)\s+)?(?:header|footer)|legend(?:\s+(?:left|right|center|top|bottom))*)|[hr]?note\b(?!.*(?:\s:|:\s|"\s+as\s)).*)\s*$/i;
const BLOCK_END = /^\s*end\s*(?:title|caption|header|footer|legend|[hr]?note)\s*$/i;

/** A declared element and the link behind it; the likeliest name comes first. */
interface Target { names: string[]; link: string }

export interface ExtractedLinks {
  source: string;
  /** The source for telling the kind of the diagram, without any trace of links. */
  plain: string;
  /** Put the links back into the tree. */
  restore<T extends object>(ast: T): T;
}

export function extractLinks(source: string): ExtractedLinks {
  const style = readLinkStyle(source);
  const finish = <T extends object>(ast: T): T => (style ? Object.assign(ast, { linkStyle: style }) : ast);
  if (!source.includes('[[') || !/^\s*@start(?:uml|salt)\b/im.test(source)) return { source, plain: source, restore: finish };

  /** Links inside texts, as written. */
  const inline = new Map<string, string>();
  /** Links of what they are written behind: only the part within the brackets. */
  const owned = new Map<string, string>();
  let code = 0xe000;
  const mark = (): string => {
    do code++; while (source.includes(String.fromCharCode(code)));
    return String.fromCharCode(code);
  };
  const encoded = source.replace(LINK, (all, open: string, body: string, close: string) => {
    if (code > 0xf800) return all;
    const char = mark();
    if (open && close) owned.set(char, body.trim());
    else inline.set(char, all.replace(/\\n/g, '\n'));
    return char;
  });

  const targets: Target[] = [];
  const ownOf = (char: string): string => owned.get(char) ?? inline.get(char)!.replace(/^\[+|\]+$/g, '').trim();
  let block = false;
  const lines = encoded.split('\n').map((line) => {
    if (block) {
      if (BLOCK_END.test(line)) block = false;
      return line;
    }
    if (BLOCK_START.test(line)) {
      block = true;
      // On the note as a whole.
      return line.split('').filter((c) => !inline.has(c)).join('');
    }
    const url = /^\s*url\s+(?:of|for)\s+(.+?)\s+is\s+(\S)\s*$/i.exec(line);
    if (url && (inline.has(url[2]!) || owned.has(url[2]!))) {
      targets.push({ names: [url[1]!.replace(/^["[(:]|["\]):]$/g, '')], link: ownOf(url[2]!) });
      return '';
    }
    const action = /^(\s*(?:#[^\s:;]+)?:.*)([;|<>/\\\]}])\s*(\S)\s*$/.exec(line);
    if (action && inline.has(action[3]!)) return `${action[1]}${own(action[3]!)}${action[2]}`;

    const head = headOf(line);
    const at = outside(head).findIndex((c) => inline.has(c) || owned.has(c));
    if (at < 0) return line;
    const char = head[at]!;
    const rest = head.slice(0, at) + head.slice(at + 1);
    if (/^\s*[hr]?note\b/i.test(line)) return rest + line.slice(head.length);
    if (ARROW.test(outside(rest).map((c) => c || '_').join(''))) {
      const label = line.slice(head.length).replace(/^\s*:\s*/, '');
      return `${rest.trimEnd()} : ${label.startsWith('<') ? `${label}${own(char)}` : `${own(char)}${label}`}`;
    }
    if (!DECLARATION.test(rest)) return line;
    targets.push({ names: namesIn(rest), link: ownOf(char) });
    return rest.replace(/[ \t]+(?=\{?\s*$)/, ' ') + line.slice(head.length);
  });

  function own(char: string): string {
    owned.set(char, ownOf(char));
    inline.delete(char);
    return char;
  }

  const text = lines.join('\n');
  const trace = new RegExp(`[ \\t]*:[ \\t]*[${[...owned.keys()].join('') || '\u0000'}][ \\t]*$|[${[...inline.keys(), ...owned.keys()].join('')}]`, 'gm');
  return {
    source: text,
    plain: text.replace(trace, ''),
    restore: (ast) => {
      putBack(ast, inline, owned);
      attach(ast, targets);
      return finish(ast);
    },
  };
}

/** A line up to the colon that starts its text. */
function headOf(line: string): string {
  const chars = outside(line);
  for (let i = 1; i < chars.length; i++) {
    if (chars[i] === ':' && /[\s\ue000-\uf8ff]/.test(line[i - 1]!) && !/^\s*$/.test(line.slice(0, i)) && !/^\s*\S*\s+:[^:]+:/.test(line)) return line.slice(0, i);
  }
  return line;
}

/** The characters of a line; those in quotes, brackets and the like are empty. */
function outside(line: string): string[] {
  let quoted = false;
  let depth = 0;
  return line.split('').map((c) => {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '[' || c === '(')) depth++;
    else if (!quoted && (c === ']' || c === ')')) depth = Math.max(0, depth - 1);
    else if (!quoted && depth === 0) return c;
    return '';
  });
}

/** What an element is called in its declaration, the alias first. */
function namesIn(declaration: string): string[] {
  const bare = declaration.replace(/<<.*?>>/g, ' ').replace(/\s*\{\s*$/, '');
  const names = [...bare.matchAll(/"([^"]*)"|\[([^\]]+)\]|\(([^()]+)\)|:([^:]+):|([^\s"[\]():{}]+)/g)]
    .map((m) => ({ text: (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5])!.trim(), word: m[5] !== undefined }))
    .filter((n) => n.text && !(n.word && /^[#$]/.test(n.text)));
  const as = names.findIndex((n) => n.word && n.text.toLowerCase() === 'as');
  const first = names.findIndex((n) => !(n.word && DECLARATION.test(`${n.text} `)));
  const own = [names[as > 0 ? as + 1 : -1], names[first]].filter((n) => n !== undefined);
  return own.map((n) => n.text.replace(/\\[nlr]/g, '\n').replace(/<.*$/s, (generic) => (n.word ? '' : generic)));
}

/** Swap the characters for the links again, all through the tree. */
function putBack(root: object, inline: Map<string, string>, owned: Map<string, string>): void {
  const seen = new Set<object>();
  const any = new RegExp(`[${[...inline.keys(), ...owned.keys()].join('')}]`, 'g');
  const visit = (node: object): void => {
    if (seen.has(node)) return;
    seen.add(node);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'sprites') continue;
      if (value && typeof value === 'object') visit(value as object);
      if (typeof value !== 'string' || value.search(any) < 0) continue;
      let link: string | undefined;
      const text = value.replace(any, (c) => {
        link ??= owned.get(c);
        return inline.get(c) ?? '';
      });
      (node as Record<string, unknown>)[key] = link === undefined ? text : text.trim();
      if (link !== undefined && !Array.isArray(node)) (node as { link?: string }).link = link;
    }
  };
  visit(root);
}

interface Named { id?: string; name?: string; label?: string; link?: string; children?: Named[] }

/** Give the declared elements their links. */
function attach(ast: object, targets: Target[]): void {
  const elements: Named[] = [];
  const collect = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const item of list as Named[]) {
      elements.push(item);
      collect(item.children);
    }
  };
  for (const key of ['participants', 'classes', 'packages', 'nodes', 'containers', 'states'] as const) {
    collect((ast as Record<string, unknown>)[key]);
  }
  for (const { names, link } of targets) {
    for (const name of names) {
      const hits = elements.filter((e) => e.id === name);
      if (hits.length === 0) {
        hits.push(...elements.filter((e) => [e.name, e.label].some((n) => n === name || n?.replace(/<.*>$/s, '') === name)));
      }
      const hit = hits.find((e) => !e.link) ?? hits[0];
      if (!hit) continue;
      hit.link = link;
      break;
    }
  }
}

function readLinkStyle(source: string): DiagramExtras['linkStyle'] {
  const setting = (name: string): string | undefined =>
    new RegExp(String.raw`^\s*skinparam\s+${name}\s+(\S+)\s*$`, 'im').exec(source)?.[1];
  const color = setting('hyperlinkColor');
  const target = setting('svgLinkTarget');
  const base = setting('topurl');
  const plain = /^false$/i.test(setting('hyperlinkUnderline') ?? '');
  if (!color && !target && !base && !plain) return undefined;
  return {
    ...(color ? { color } : {}), ...(target ? { target } : {}), ...(base ? { base } : {}), ...(plain ? { underline: false } : {}),
  };
}
