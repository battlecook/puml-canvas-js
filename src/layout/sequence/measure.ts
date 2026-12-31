export interface TextMetrics {
  width: number;
  height: number;
  lineCount: number;
}

const LINE_HEIGHT_RATIO = 1.25;

/**
 * Advance widths (in em) of printable ASCII for a typical sans-serif face
 * (Helvetica/Arial metrics). There is no DOM to measure against — layout also
 * runs headless — so text extents come from this table.
 */
const ASCII_WIDTHS: Record<string, string> = {
  '0.22': "ijl'|",
  '0.28': ' ftI.,:;/\\![]',
  '0.33': 'r()-`"{}',
  '0.39': '*',
  '0.5': 'cksvxyzJ^',
  '0.556': 'abdeghnopqu0123456789L$?#_',
  '0.584': '+<=>~',
  '0.61': 'FTZ',
  '0.667': 'ABEKPSVXY&',
  '0.722': 'CDHNRUw',
  '0.778': 'GOQ',
  '0.833': 'Mm',
  '0.9': '%',
  '0.944': 'W',
  '1.015': '@',
};
const WIDTH = new Map<string, number>();
for (const [w, chars] of Object.entries(ASCII_WIDTHS)) {
  for (const c of chars) WIDTH.set(c, Number(w));
}
const DEFAULT_W = 0.6;
/** Hangul, CJK, kana, full-width forms and emoji occupy a full em. */
const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|\p{Extended_Pictographic}/u;
const ZERO = /\p{M}|\u200B|\u200D|\uFE0F/u;
/** Slack for viewers whose sans-serif is wider than Helvetica (e.g. Verdana). */
const SAFETY = 1.06;

function charWidth(c: string): number {
  const known = WIDTH.get(c);
  if (known !== undefined) return known;
  if (c < '\u0300') return DEFAULT_W;
  if (ZERO.test(c)) return 0;
  return WIDE.test(c) ? 1 : DEFAULT_W;
}

export function measureText(text: string, fontSize: number): TextMetrics {
  const lines = text.split('\n');
  let max = 0;
  for (const line of lines) {
    let w = 0;
    for (const c of line) w += charWidth(c);
    if (w > max) max = w;
  }
  return {
    width: max * fontSize * SAFETY,
    height: lines.length * fontSize * LINE_HEIGHT_RATIO,
    lineCount: lines.length,
  };
}
