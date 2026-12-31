import type { PageElements } from '../parser/common/page.js';
import type { StyleRule } from '../parser/common/style-block.js';

/** A value as it was written: keys in order, repeated ones included, numbers unchanged. */
export type DataNode =
  | { kind: 'scalar'; type: 'string' | 'number' | 'boolean' | 'null'; text: string }
  | { kind: 'array'; items: DataNode[] }
  | { kind: 'object'; entries: Array<{ key: string; value: DataNode }> };

export interface DataAst {
  title: string;
  /** The value as plain JavaScript; `null` when it could not be read. */
  data: unknown;
  /** What is drawn; absent when the text could not be read. */
  root?: DataNode;
  /** Paths of `#highlight "a" / "b"`. `*` stands for one level, `**` for any number. */
  highlights: string[][];
  /** Parallel to `highlights`: the name given with `<<name>>`, lower-cased. */
  highlightClassNames: Array<string | undefined>;
  styles?: StyleRule[];
  background?: string;
  page?: PageElements;
  parseError: string;
}
