/** An HTML-like label, written `<…>`. */
export interface DotHtml { html: string }
export type DotAttrs = Record<string, string | DotHtml>;

export interface DotNode {
  id: string;
  attrs: DotAttrs;
  /** Cluster the node is in. */
  cluster?: string;
}

export interface DotEdge {
  source: string;
  target: string;
  /** `f0`, `f0:n` or `n`. */
  sourcePort?: string;
  targetPort?: string;
  attrs: DotAttrs;
}

export interface DotCluster {
  id: string;
  attrs: DotAttrs;
  parent?: string;
}

export interface DotAst {
  kind: 'dot';
  title: '';
  name: string;
  directed: boolean;
  attrs: DotAttrs;
  nodes: DotNode[];
  edges: DotEdge[];
  clusters: DotCluster[];
  /** Nodes that share a rank (`{ rank=same; a; b }`). */
  ranks: string[][];
  /** Set when the text is not a graph. */
  parseError?: string;
}
