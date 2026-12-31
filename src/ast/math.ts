/** What a symbol is to its neighbours; the space between them depends on it. */
export type MathClass = 'ord' | 'op' | 'bin' | 'rel' | 'open' | 'close' | 'punct' | 'inner';
export type MathFont = 'it' | 'rm' | 'bf' | 'bi' | 'sf' | 'tt' | 'bb' | 'cal' | 'frak';

export type MathNode =
  | { type: 'symbol'; text: string; cls: MathClass; font?: MathFont }
  /** `∑`, `∫` or a name such as `lim`; `limits` go above and below. */
  | { type: 'operator'; text: string; big: boolean; limits: boolean }
  | { type: 'row'; items: MathNode[] }
  | { type: 'fraction'; top: MathNode; bottom: MathNode; bar: boolean; display?: boolean }
  | { type: 'root'; body: MathNode; index?: MathNode }
  | { type: 'script'; base: MathNode; sub?: MathNode; sup?: MathNode }
  /** Brackets as high as what is between them; `size` fixes the height in em. */
  | { type: 'fence'; open: string; close: string; body: MathNode; size?: number; cls?: MathClass }
  /** `hat`, `bar`, `vec`, `underbrace` … */
  | { type: 'accent'; kind: string; body: MathNode }
  /** `align` has `l`, `c` or `r` for every column; `tight` ones are equations. */
  | { type: 'table'; rows: MathNode[][]; align: string; tight?: boolean }
  | { type: 'stack'; base: MathNode; over?: MathNode; under?: MathNode }
  | { type: 'text'; text: string; font: MathFont }
  | { type: 'space'; em: number }
  | { type: 'font'; font: MathFont; body: MathNode }
  | { type: 'color'; color: string; body: MathNode }
  | { type: 'display'; on: boolean; body: MathNode }
  /** A command that is not known, shown as it is. */
  | { type: 'unknown'; text: string };

export interface MathAst {
  kind: 'math';
  title: '';
  formula: MathNode;
  color?: string;
  background?: string;
}
