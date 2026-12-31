/**
 * Rewrites the many arrow spellings into the small set `parseRelationship`
 * understands, returning the line-style the spelling implies.
 */
const HEAD = String.raw`<<\|?|<\|{0,2}|\|>|[ox*+#^@0(){}|\\/:]{1,2}`;
const TAIL = String.raw`\|{0,2}>>?|<\||[ox*+#^@0(){}|\\/:]{1,2}`;
const DIR = 'left|right|up|down|le|ri|do|l|r|u|d';
const ARROW = new RegExp(
  String.raw`^(${HEAD})?([-=.~]+)(${DIR})?(\[[^\]]*\])?(${DIR})?([-=.~]*)(${TAIL})?$`, 'i');
const TOKEN = /"[^"]*"(?!\S)|\[[^\]]*\](?!\S)|\([^)]*\)(?!\S)|:[^:]+:(?!\S)|\S+/g;

const HEADS: Record<string, string> = {
  '<': '<', '<<': '<', '<|': '<|', '<||': '<|', '<<|': '<|', '^': '<|', o: 'o', '*': '*', '+': '+', '#': '#', x: 'x', '}': '}',
};
const TAILS: Record<string, string> = {
  '>': '>', '>>': '>', '|>': '|>', '||>': '|>', '|>>': '|>', '^': '|>', o: 'o', '*': '*', '+': '+', '#': '#', x: 'x', '{': '{',
};
const DIRECTIONS: Record<string, string> = { l: 'left', r: 'right', u: 'up', d: 'down' };

export interface PlainArrow {
  line: string;
  style?: 'bold' | 'dotted';
  /** Ends written `<<` or `>>`. */
  closed?: { left: boolean; right: boolean };
}

export function normalizeArrow(line: string): PlainArrow {
  TOKEN.lastIndex = 0;
  let t: RegExpExecArray | null;
  while ((t = TOKEN.exec(line)) !== null) {
    if (t.index === 0) continue;
    if (t[0].startsWith(':') && t[0].length === 1) break; // label starts
    const m = ARROW.exec(t[0]);
    if (!m) continue;
    const body = m[2]! + m[6]!;
    const style = body.includes('=') ? 'bold' : body.includes('~') ? 'dotted' : undefined;
    const plain = (s: string): string => s.replace(/=/g, '-').replace(/~/g, '.');
    const word = m[3] ?? m[5];
    let left = plain(m[2]!);
    let right = plain(m[6]!);
    // A direction or style bracket needs a dash on both sides downstream.
    if ((word || m[4]) && !right) right = left.length > 1 ? left.slice(1) : '';
    if (word && !right) right = left;
    const dir = word ? DIRECTIONS[word[0]!.toLowerCase()]! : '';
    const arrow = (HEADS[m[1]?.toLowerCase() ?? ''] ?? '') + left + dir + (m[4] ?? '') + right +
      (TAILS[m[7]?.toLowerCase() ?? ''] ?? '');
    const out = line.slice(0, t.index) + arrow + line.slice(t.index + t[0].length);
    const closed = { left: m[1] === '<<', right: m[7] === '>>' };
    return { line: out, ...(style ? { style } : {}), ...(closed.left || closed.right ? { closed } : {}) };
  }
  return { line };
}
