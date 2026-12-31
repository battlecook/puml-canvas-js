import type { PageElements } from '../parser/common/page.js';
import type { StyleRule } from '../parser/common/style-block.js';

export interface ChronologyEvent {
  name: string;
  /** Milliseconds since 1970, in UTC. */
  at: number;
  color?: string;
}

export interface ChronologyAst {
  kind: 'chronology';
  title: string;
  events: ChronologyEvent[];
  page?: PageElements;
  styles?: StyleRule[];
  background?: string;
}
