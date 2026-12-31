/** A drawing made of characters. */
export interface DitaaAst {
  kind: 'ditaa';
  title: '';
  /** The drawing without the indentation all lines share. */
  lines: string[];
  /** Keep boxes with a side in common apart (`-E` turns it off). */
  separation: boolean;
  /** `-S` turns them off. */
  shadows: boolean;
  /** `-r`: every corner is round. */
  round: boolean;
  /** `-T`: no background. */
  transparent: boolean;
  /** `scale=0.7` */
  scale?: { factor: number };
}
