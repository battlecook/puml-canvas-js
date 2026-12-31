import type { MathAst, MathNode } from '../../ast/math.js';
import type { Sprite } from '../../scene/sprite.js';
import { cssColor } from '../common/source.js';
import { parseAsciiMath } from './ascii.js';
import { parseLatex } from './latex.js';

/** Longer ones are no formulas. */
const LONGEST = 20000;

export function parseFormula(source: string, notation: 'math' | 'latex'): MathNode {
  try {
    if (source.length > LONGEST) throw new Error('too long');
    return notation === 'math' ? parseAsciiMath(source) : parseLatex(source);
  } catch {
    return { type: 'unknown', text: source.slice(0, 80) };
  }
}

/** `<math>…</math>` and `<latex>…</latex>` in labels become pictures `<$name>`. */
export function extractMath(source: string): { source: string; sprites: Record<string, Sprite> } {
  const sprites: Record<string, Sprite> = {};
  if (!/<(?:math|latex)>/i.test(source)) return { source, sprites };
  const out = source.replace(/<(math|latex)>([\s\S]*?)<\/\1>/gi, (_, notation: string, text: string) => {
    const name = `__math${Object.keys(sprites).length}`;
    sprites[name] = { w: 0, h: 0, math: parseFormula(text.trim(), notation.toLowerCase() as 'math' | 'latex') };
    return `<$${name}>`;
  });
  return { source: out, sprites };
}

/** `@startmath` and `@startlatex`. */
export function parseMath(source: string): MathAst {
  const notation = /^\s*@startlatex\b/im.test(source) ? 'latex' : 'math';
  const ast: MathAst = { kind: 'math', title: '', formula: { type: 'row', items: [] } };
  const lines = source.replace(/^[\s\S]*?@start\w+[^\n]*\n?/i, '').replace(/^[ \t]*@end[\s\S]*$/im, '').replace(/<style>[\s\S]*?<\/style>/gi, '').split('\n')
    .filter((line) => {
      const paint = /^\s*(?:skinparam\s+)?(color|backgroundcolor)\s+(#?\w+)\s*$/i.exec(line);
      if (paint) ast[paint[1]!.toLowerCase() === 'color' ? 'color' : 'background'] = cssColor(paint[2]!);
      return !paint && !/^\s*(?:scale\s+[\d.]|skinparam\s|!|mimetype\s)/i.test(line);
    });
  ast.formula = parseFormula(lines.join('\n').trim(), notation);
  return ast;
}
