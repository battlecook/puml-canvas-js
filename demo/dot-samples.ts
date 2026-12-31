export interface DotSample {
  readonly title: string;
  readonly source: string;
}

export const SAMPLES_DOT_LIST: ReadonlyArray<DotSample> = [
  {
    title: '1. Shapes and styles',
    source: `@startdot
digraph foo {
  node [style=rounded]
  node1 [shape=box]
  node2 [fillcolor=yellow, style="rounded,filled", shape=diamond]
  node3 [shape=record, label="{ a | b | c }"]
  node1 -> node2 -> node3
}
@enddot`,
  },
  {
    title: '2. Edge label',
    source: `@startdot
digraph foo {
  PlantUML -> Dot [label=use];
}
@enddot`,
  },
  {
    title: '3. Clusters',
    source: `@startdot
digraph G {
  subgraph cluster_0 {
    style=filled; color=lightgrey;
    node [style=filled, color=white];
    a0 -> a1 -> a2;
    label="build";
  }
  subgraph cluster_1 {
    color=blue; label="deploy";
    b0 -> b1 -> b2;
  }
  start -> a0; start -> b0;
  a1 -> b2; a2 -> end; b2 -> end;
  start [shape=Mdiamond];
  end [shape=Msquare];
}
@enddot`,
  },
  {
    title: '4. Records with ports',
    source: `@startdot
digraph structs {
  rankdir=LR;
  node [shape=record];
  list [label="<head>head|<tail>tail"];
  n1 [label="{<v>1|<next>}"];
  n2 [label="{<v>2|<next>}"];
  list:head -> n1:v; n1:next -> n2:v; list:tail -> n2;
}
@enddot`,
  },
  {
    title: '5. HTML-like label',
    source: `@startdot
digraph {
  user [shape=plaintext, label=<
    <TABLE BORDER="0" CELLBORDER="1" CELLSPACING="0" CELLPADDING="4">
      <TR><TD BGCOLOR="lightblue" COLSPAN="2"><B>user</B></TD></TR>
      <TR><TD PORT="id">id</TD><TD>int</TD></TR>
      <TR><TD>name</TD><TD>text</TD></TR>
    </TABLE>>];
  order [shape=box];
  order -> user:id [label="belongs to", style=dashed];
}
@enddot`,
  },
  {
    title: '6. Undirected, orthogonal',
    source: `@startdot
graph {
  splines=ortho;
  node [shape=box];
  a -- {b c d};
  b -- e; d -- e;
}
@enddot`,
  },
];
