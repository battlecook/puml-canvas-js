import type { PageElements } from '../parser/common/page.js';
import type { BlockStyle } from '../parser/common/style-block.js';

/** Network diagram (`@startnwdiag`). */
export interface NwdiagNode {
  /** Identifier as written in the source (e.g. `web01`). */
  id: string;
  /** Address of the node in this network; several are comma-separated. */
  address?: string;
}

export interface NwdiagNetwork {
  id: string;
  /** Display name; empty for `network { ... }`. */
  name: string;
  address?: string;
  color?: string;
  /** `width = full`: the bar spans the whole diagram. */
  full?: boolean;
  /** Member nodes, in source order. */
  nodes: NwdiagNode[];
}

/** A node declared outside any `network { ... }` block. */
export interface NwdiagTopNode {
  id: string;
  shape?: string;
  address?: string;
}

/** Undirected link between two nodes: `A -- B`. */
export interface NwdiagLink {
  from: string;
  to: string;
}

export interface NwdiagGroup {
  name: string;
  description?: string;
  color?: string;
  nodes: string[];
}

/** How a node looks, collected from everywhere it is mentioned. */
export interface NwdiagNodeStyle {
  shape?: string;
  description?: string;
  color?: string;
}

export interface NwdiagAst {
  kind: 'nwdiag';
  networks: NwdiagNetwork[];
  nodes?: NwdiagTopNode[];
  links?: NwdiagLink[];
  groups?: NwdiagGroup[];
  nodeStyles?: Record<string, NwdiagNodeStyle>;
  /** Networks and links in source order, as indexes into their lists. */
  order?: Array<{ network: number } | { link: number }>;
  styles?: Record<string, BlockStyle>;
  page?: PageElements;
}
