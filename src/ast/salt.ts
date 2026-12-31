import type { PageElements } from '../parser/common/page.js';

export type SaltWidget =
  | { kind: 'text'; text: string }
  | { kind: 'button'; label: string }
  | { kind: 'radio'; checked: boolean; label: string }
  | { kind: 'checkbox'; checked: boolean; label: string }
  | { kind: 'textfield'; text: string }
  /** `items` are listed below it when it is open. */
  | { kind: 'droplist'; label: string; items: string[] }
  | { kind: 'rule'; style: 'single' | 'double' | 'dotted' | 'thick'; label?: string }
  /** `<<name>>`, a picture made of characters. */
  | { kind: 'picture'; name: string }
  | { kind: 'empty' }
  /** `*`: the cell to the left continues here. */
  | { kind: 'span' }
  | SaltGrid;

/**
 * What surrounds a `{ … }`: nothing, a border (`+`), a border with a title
 * (`^`), lines between cells (`#`, `!`, `-`), scroll bars (`S`, `SI`, `S-`),
 * tabs (`/`), a menu (`*`) or a tree (`T` with `!`, `-`, `+` or `#` for lines).
 */
export type SaltFrame =
  | 'none' | 'box' | 'group' | 'cells' | 'columns' | 'rows'
  | 'scroll' | 'scroll-vertical' | 'scroll-horizontal'
  | 'tabs' | 'tabs-vertical' | 'menu'
  | 'tree' | 'tree-box' | 'tree-cells' | 'tree-columns' | 'tree-rows';

export interface SaltGrid {
  kind: 'grid';
  frame: SaltFrame;
  title?: string;
  rows: SaltWidget[][];
}

export interface SaltAst {
  kind: 'salt';
  grid: SaltGrid;
  /** Rows of the pictures defined with `<<name … >>`. */
  pictures: Record<string, string[]>;
  page: PageElements;
}
