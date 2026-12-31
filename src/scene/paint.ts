/**
 * Paint values. A `Style.fill` / `stroke` or `Scene.background` is either a CSS
 * colour or a two-stop gradient written as `gradient(<dir> <from> <to>)`, where
 * `dir` is PlantUML's own separator: `|` left to right, `-` top to bottom,
 * `/` and `\` along the diagonals.
 */
export interface Gradient {
  dir: '|' | '-' | '/' | '\\';
  from: string;
  to: string;
}

export const formatGradient = (g: Gradient): string => `gradient(${g.dir} ${g.from} ${g.to})`;

export function parseGradient(paint: string | undefined): Gradient | null {
  const m = /^gradient\(([|/\\-]) (\S+) (\S+)\)$/.exec(paint ?? '');
  return m ? { dir: m[1] as Gradient['dir'], from: m[2]!, to: m[3]! } : null;
}

/** First stop of a gradient, or the colour itself. */
export const flatPaint = (paint: string): string => parseGradient(paint)?.from ?? paint;
