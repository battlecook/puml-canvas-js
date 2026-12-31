import type { DitaaAst } from '../../ast/ditaa.js';

const START = /^[ \t]*(?:@startditaa\b([^\n]*)|@startuml\b[^\n]*\n(?:[ \t]*\n)*[ \t]*ditaa\b(?!\w)([^\n]*))(?:\n|$)/im;

/** The drawing is taken as it is, without preprocessor and comments. */
export const isDitaa = (source: string): boolean =>
  /^\s*@startditaa\b/i.test(source) || /^\s*@startuml\b[^\n]*\n\s*ditaa[ \t]*(?:\([^\n]*\)[ \t]*)?\r?(?:\n|$)/i.test(source);

const TAB = 8;

export function parseDitaa(source: string): DitaaAst {
  const text = source.replace(/\r\n?/g, '\n');
  const start = START.exec(text);
  const options = start?.[1] ?? start?.[2] ?? '';
  const has = (...names: string[]): boolean => names.some((n) => new RegExp(String.raw`(?:^|[\s,(<])${n}(?=$|[\s,)])`).test(options));
  const lines = text.slice(start ? start.index + start[0].length : 0).replace(/^[ \t]*@end[\s\S]*$/im, '').split('\n').map((line) => {
    let out = '';
    for (const c of line) out += c === '\t' ? ' '.repeat(TAB - (out.length % TAB)) : c;
    return out.trimEnd();
  });
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const indent = Math.min(...lines.filter(Boolean).map((l) => l.search(/\S/)));
  const factor = Number(/\bscale\s*=\s*(\d*\.?\d+)/i.exec(options)?.[1] ?? 1);
  return {
    kind: 'ditaa', title: '', lines: lines.map((l) => l.slice(indent)),
    separation: !has('-E', '--no-separation'), shadows: !has('-S', '--no-shadows'),
    round: has('-r', '--round-corners'), transparent: has('-T', '--transparent'),
    ...(factor > 0 && factor !== 1 ? { scale: { factor } } : {}),
  };
}
