import type { PageElements } from '../parser/common/page.js';
import type { StyleRule } from '../parser/common/style-block.js';

export interface TreeNode {
  /** Lines are separated by `\n`; empty for a WBS node that only branches. */
  text: string;
  children: TreeNode[];
  /** The side of the parent the node is on; a `-` marker, `<` or `left side`. */
  side?: 'left' | 'right';
  /** `_` after the marker: plain text without a box. */
  boxless?: boolean;
  /** `[#Color]` after the marker, as a paint value. */
  color?: string;
  /** Names given with `<<name>>`, lower-cased, for `<style>`. */
  classes?: string[];
  /** Name for links: `**(id) text` or `** "text" as id`. */
  id?: string;
}

interface TreeAst {
  title: string;
  root: TreeNode | null;
  styles?: StyleRule[];
  background?: string;
  page?: PageElements;
}

export interface MindmapAst extends TreeAst {
  kind: 'mindmap';
  /** Every tree; `root` is the first. */
  roots: TreeNode[];
  /** `top to bottom direction`. */
  vertical?: boolean;
}

/** `a -> b` between two nodes of a WBS. */
export interface TreeLink {
  from: string;
  to: string;
  color?: string;
  classes?: string[];
  dashed?: boolean;
}

export interface WbsAst extends TreeAst {
  kind: 'wbs';
  links: TreeLink[];
}
