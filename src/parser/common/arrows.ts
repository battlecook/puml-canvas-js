import type { EndMarker, MiddleMark } from '../../ast/class.js';

/**
 * Rewrites the many arrow spellings into the small set `parseRelationship`
 * understands, returning the line-style the spelling implies.
 */
const HEAD = String.raw`<<\|?|<\|{0,2}|\|>|[ox*+#^@0(){}|\\/:]{1,2}`;
const TAIL = String.raw`\|{0,2}>>?|<\||[ox*+#^@0(){}|\\/:]{1,2}`;
const DIR = 'left|right|up|down|le|ri|do|l|r|u|d';
const ARROW = new RegExp(
  String.raw`^(${HEAD})?([-=.~]+)(${DIR})?(\[[^\]]*\])?(${DIR})?(?:(\(0\)|\(0|0\)|0)(?=[-=.~]))?([-=.~]*)(${TAIL})?$`, 'i');
const MIDDLE: Record<string, MiddleMark> = { '0': 'ring', '(0': 'socket-start', '0)': 'socket-end', '(0)': 'sockets' };
/** Ends that are no arrow heads. */
const JOINTS: Record<string, EndMarker> = {
  '0': 'ring', '(': 'socket', ')': 'socket', '(0': 'ring-socket', '0)': 'ring-socket', '@': 'ball',
  '\\\\': 'half-left', '//': 'half-right', '\\': 'half-left', '/': 'half-right',
};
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
  middle?: MiddleMark;
  joints?: { left?: EndMarker; right?: EndMarker };
}

export function normalizeArrow(line: string): PlainArrow {
  TOKEN.lastIndex = 0;
  let t: RegExpExecArray | null;
  while ((t = TOKEN.exec(line)) !== null) {
    if (t.index === 0) continue;
    if (t[0].startsWith(':') && t[0].length === 1) break; // label starts
    const m = ARROW.exec(t[0]);
    if (!m) continue;
    const body = m[2]! + m[7]!;
    const style = body.includes('=') ? 'bold' : body.includes('~') ? 'dotted' : undefined;
    const plain = (s: string): string => s.replace(/=/g, '-').replace(/~/g, '.');
    const word = m[3] ?? m[5];
    // `<-~` is dotted all along.
    const even = (s: string): string => (/[.~]/.test(body) && /[-=]/.test(body) ? s.replace(/-/g, '.') : s);
    let left = even(plain(m[2]!));
    let right = even(plain(m[7]!));
    // A direction or style bracket needs a dash on both sides downstream.
    if ((word || m[4] || m[6]) && !right) right = left.length > 1 ? left.slice(1) : '';
    if (word && !right) right = left;
    const dir = word ? DIRECTIONS[word[0]!.toLowerCase()]! : '';
    const arrow = (HEADS[m[1]?.toLowerCase() ?? ''] ?? '') + left + dir + (m[4] ?? '') + right +
      (TAILS[m[8]?.toLowerCase() ?? ''] ?? '');
    const out = line.slice(0, t.index) + arrow + line.slice(t.index + t[0].length);
    const closed = { left: m[1] === '<<', right: m[8] === '>>' };
    const [from, to] = [JOINTS[m[1] ?? ''], JOINTS[m[8] ?? '']];
    const joints = from || to ? { ...(from ? { left: from } : {}), ...(to ? { right: to } : {}) } : undefined;
    return { line: out, ...(m[6] ? { middle: MIDDLE[m[6]]! } : {}), ...(joints ? { joints } : {}), ...(style ? { style } : {}), ...(closed.left || closed.right ? { closed } : {}) };
  }
  return { line };
}
