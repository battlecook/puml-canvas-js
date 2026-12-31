import type { PageElements } from '../parser/common/page.js';
import type { StyleRule } from '../parser/common/style-block.js';

/** What a rule or a pattern consists of, as it is drawn. */
export type GrammarExpr =
  /** Text that stands for itself. */
  | { type: 'literal'; text: string }
  /** Another rule in EBNF; an escape or an anchor in a regular expression. */
  | { type: 'name'; text: string }
  /** `? … ?`, without the question marks. */
  | { type: 'special'; text: string }
  /** `[a-z_]` as its entries: `a-z` and `_`. */
  | { type: 'chars'; items: string[]; negated: boolean }
  | { type: 'seq'; items: GrammarExpr[] }
  | { type: 'alt'; items: GrammarExpr[] }
  | { type: 'opt'; body: GrammarExpr }
  /** Once or more; `label` says how often, as `4×` or `{1,2}`. */
  | { type: 'rep'; body: GrammarExpr; label?: string }
  /** `- b` in EBNF: anything but `b`. */
  | { type: 'not'; body: GrammarExpr }
  /** A group with a name, or one that looks ahead or behind (`?=`, `?<!`). */
  | { type: 'group'; body: GrammarExpr; label: string; look?: boolean }
  /** `(* … *)` behind an element. */
  | { type: 'note'; body: GrammarExpr; text: string }
  | { type: 'empty' };

export interface EbnfRule {
  kind: 'rule';
  name: string;
  /** The text after `=`. */
  body: string;
  /** Absent when the text could not be read. */
  expr?: GrammarExpr;
}

/** A comment outside the rules. */
export interface EbnfNote {
  kind: 'note';
  text: string;
}

interface GrammarAst {
  title: string;
  page?: PageElements;
  styles?: StyleRule[];
  background?: string;
}

export interface EbnfAst extends GrammarAst {
  kind: 'ebnf';
  rules: EbnfRule[];
  /** Rules and comments in the order of the source. */
  items: Array<EbnfRule | EbnfNote>;
}

export interface RegexAst extends GrammarAst {
  kind: 'regex';
  pattern: string;
  /** Absent when the pattern could not be read. */
  expr?: GrammarExpr;
  parseError: string;
  /** Language of the names set with `!option useDescriptiveNames true`. */
  names?: string;
}
