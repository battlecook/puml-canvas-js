export interface TextMetrics {
  width: number;
  height: number;
  lineCount: number;
}

/** Height of a line of text, in em. */
export const LINE_HEIGHT_RATIO = 1.1640625;

/**
 * Advance widths (in em) of printable ASCII in the sans-serif face PlantUML
 * draws with. There is no DOM to measure against — layout also runs headless —
 * so text extents come from these tables.
 */
const PLAIN: Record<string, string> = {
  '.275': '\'',
  '.278': 'ijl',
  '.295': 'IJ',
  '.318': ' ,.',
  '.337': '/:;\\|',
  '.352': 'f',
  '.361': '-',
  '.39': '()[]',
  '.392': 't',
  '.401': '!',
  '.411': 'r',
  '.46': '"',
  '.5': '*_`',
  '.521': 's',
  '.525': 'z',
  '.531': '?',
  '.55': 'c',
  '.557': 'L',
  '.575': 'F',
  '.579': 'k',
  '.592': 'vxy',
  '.603': 'P',
  '.611': 'TY',
  '.612': 'o«»',
  '.613': 'a',
  '.615': 'e',
  '.632': 'E',
  '.634': 'hnu',
  '.635': 'Sbdgpq',
  '.636': '$0123456789{}',
  '.656': 'K',
  '.684': 'AV',
  '.685': 'XZ',
  '.686': 'B',
  '.695': 'R',
  '.698': 'C',
  '.732': 'U',
  '.748': 'N',
  '.752': 'H',
  '.77': 'D',
  '.775': 'G',
  '.78': '&',
  '.787': 'OQ',
  '.818': 'w',
  '.838': '#+<=>^~',
  '.863': 'M',
  '.95': '%',
  '.974': 'm',
  '.989': 'W',
  '1': '@',
};
const BOLD: Record<string, string> = {
  '.306': '\'',
  '.343': 'ijl',
  '.348': ' ',
  '.365': '/\\|',
  '.372': 'IJ',
  '.38': ',.',
  '.4': ':;',
  '.415': '-',
  '.435': 'f',
  '.456': '!',
  '.457': '()[]',
  '.478': 't',
  '.493': 'r',
  '.5': '_`',
  '.521': '"',
  '.523': '*',
  '.58': '?',
  '.582': 'z',
  '.593': 'c',
  '.595': 's',
  '.637': 'L',
  '.645': 'x',
  '.65': '«»',
  '.652': 'vy',
  '.665': 'k',
  '.675': 'a',
  '.678': 'e',
  '.682': 'T',
  '.683': 'EF',
  '.687': 'o',
  '.696': '$0123456789',
  '.712': 'hnu{}',
  '.716': 'bdgpq',
  '.72': 'S',
  '.724': 'Y',
  '.725': 'Z',
  '.733': 'P',
  '.734': 'C',
  '.762': 'B',
  '.77': 'R',
  '.771': 'X',
  '.774': 'AV',
  '.775': 'K',
  '.812': 'U',
  '.821': 'G',
  '.83': 'D',
  '.837': 'HN',
  '.838': '#+<=>^~',
  '.85': 'OQ',
  '.872': '&',
  '.924': 'w',
  '.995': 'M',
  '1': '@',
  '1.002': '%',
  '1.042': 'm',
  '1.103': 'W',
};
const widths = (table: Record<string, string>): Map<string, number> =>
  new Map(Object.entries(table).flatMap(([w, chars]) => [...chars].map((c) => [c, Number(w)] as const)));
const WIDTH = widths(PLAIN);
const BOLD_WIDTH = widths(BOLD);
/** Of every glyph of a fixed-width face. */
const MONO_W = 0.602;
const DEFAULT_W = 0.636;
const HANGUL = /[\uAC00-\uD7A3]/;
/** CJK, kana, full-width forms and emoji occupy a full em. */
const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|\p{Extended_Pictographic}/u;
const ZERO = /\p{M}|\u200B|\u200D|\uFE0F/u;

export interface Face {
  bold?: boolean | undefined;
  mono?: boolean | undefined;
}

function charWidth(c: string, face: Face): number {
  const table = face.bold ? BOLD_WIDTH : WIDTH;
  // An accented letter is as wide as the letter.
  const known = table.get(c) ?? (c > '~' && c < '\u0250' ? table.get(c.normalize('NFD')[0]!) : undefined);
  if (known !== undefined) return face.mono ? MONO_W : known;
  if (c === '\u00a0') return face.mono ? MONO_W : table.get(' ')!;
  if (ZERO.test(c)) return 0;
  if (HANGUL.test(c)) return 0.92;
  if (c >= '\u0300' && WIDE.test(c)) return 1;
  return face.mono ? MONO_W : DEFAULT_W;
}

export function measureText(text: string, fontSize: number, face: Face = {}): TextMetrics {
  const lines = text.split('\n');
  let max = 0;
  for (const line of lines) {
    let w = 0;
    for (const c of line) w += charWidth(c, face);
    if (w > max) max = w;
  }
  return {
    width: max * fontSize,
    height: lines.length * fontSize * LINE_HEIGHT_RATIO,
    lineCount: lines.length,
  };
}

/** Width a run of text on one line is meant to have, where it is known for its font. */
export function runWidth(text: string, family: string | undefined, size: number, bold: boolean): number | undefined {
  const shown = text.replace(/^[ \n\t]+|[ \n\t]+$/g, '').replace(/[ \n\t]+/g, ' ');
  const mono = /^(?:monospace|courier(?: new)?)\b/i.test(family ?? '');
  if (!mono && family !== undefined && family !== 'sans-serif') return undefined;
  // Letters that join or stack must not be spaced out.
  if ([...shown].length < 2 || /[^\u0020-\u024F\u3000-\u9FFF\uAC00-\uD7A3\uFF00-\uFFEF]/.test(shown)) return undefined;
  return measureText(shown, size, { bold, mono }).width;
}
