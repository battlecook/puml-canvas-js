import { preprocess, type PreprocessOptions } from '../preprocessor/index.js';
import { tokenize } from '../lexer/index.js';
import type { DiagramAst, DiagramExtras } from '../ast/index.js';
import { detectKind } from './detect.js';
import { preprocessArchimateSource } from './archimate-preprocess.js';
import { parseSequence } from './sequence/index.js';
import { parseClass } from './class/index.js';
import { parseUseCase } from './usecase/index.js';
import { parseState } from './state/index.js';
import { parseComponent } from './container/component.js';
import { parseDeployment } from './container/deployment.js';
import { parseObject } from './container/object.js';
import { parseActivity } from './activity/index.js';
import { isLegacyActivity, legacyToState } from './activity/legacy.js';
import { parseMindmap } from './mindmap/index.js';
import { parseWbs } from './wbs/index.js';
import { parseGantt } from './gantt/index.js';
import { parseJson } from './json/index.js';
import { parseYaml } from './yaml/index.js';
import { parseEbnf } from './grammar/ebnf.js';
import { parseRegex } from './grammar/regex.js';
import { parseTiming } from './timing/index.js';
import { parseNwdiag } from './nwdiag/index.js';
import { parseSalt } from './salt/index.js';
import { isDot, parseDot } from './dot/index.js';
import { parseChronology } from './chronology/index.js';
import { extractMath, parseMath } from './math/index.js';
import { isDitaa, parseDitaa } from './ditaa/index.js';
import { ARCHIMATE_ICONS } from '../icons/archimate.js';
import { OPEN_ICONIC } from '../icons/open-iconic.js';
import { extractEmbedded } from './common/embedded.js';
import { extractLinks } from './common/links.js';
import { extractPage } from './common/page.js';
import { readSkin } from './common/skin.js';
import { extractSprites } from './common/sprites.js';
import { isTheme, themeSkinparams } from '../theme/index.js';
import type { Sprite } from '../scene/sprite.js';

/** Elements of component and deployment diagrams, next to which use cases may stand. */
const OTHER_ELEMENTS =
  /^\s*(?:\[[^\]\n]+\]|(?:component|interface|node|boundary|control|entity|collections|artifact|agent|card|cloud|file|folder|frame|hexagon|stack|storage|person)\s+[^\s:=.-]|rectangle\s+[^{\n]*$)|[-.=~>]\s+\[[^\]\n]+\]\s*(?::.*)?$/im;

export function parse(source: string, options?: PreprocessOptions): DiagramAst {
  return parsePreprocessed(preprocess(source, options).source);
}

/** Parse a source whose preprocessor directives were already executed. */
export function parsePreprocessed(source: string): DiagramAst {
  if (isDitaa(source)) return parseDitaa(source);
  const isMath = /^\s*@start(?:math|latex)\b/im.test(source);
  // First of all, since a formula may have anything in it.
  const formulas = isMath ? { source, sprites: {} } : extractMath(source);
  const embedded = extractEmbedded(formulas.source);
  const { source: text, sprites } = extractSprites(embedded.source);
  Object.assign(sprites, formulas.sprites);
  for (const [name, diagram] of Object.entries(embedded.diagrams)) {
    sprites[name] = { w: 0, h: 0, diagram: parsePreprocessed(diagram) };
  }
  let theme: string | undefined;
  let sketched = false;
  const plain = text.replace(/^[ \t]*!option[ \t]+handwritten[ \t]+true[ \t]*$/gim, () => {
    sketched = true;
    return '';
  }).replace(/^[ \t]*!theme[ \t]+(\S+).*$/gim, (_, name: string) => {
    if (isTheme(name)) theme = name.toLowerCase() === '_none_' ? undefined : name.toLowerCase();
    return '';
  });
  const links = extractLinks(plain);
  const themed = theme ? themeSkinparams(theme) : '';
  const ast = links.restore(parseDiagram(links.source, sprites, themed, links.plain));
  if (/^\s*skinparam\b|<style>/im.test(plain) || themed) ast.look = readSkin(`${themed}\n${plain}`);
  if (theme) ast.look!.globals.set('theme', theme);
  if (sketched) ast.sketched = true;
  if (theme) ast.theme = theme;
  const scale = readScale(`${themed}\n${plain}`);
  // `scale` means something else in a timing diagram.
  if (scale && !(ast.kind === 'timing' && ast.scale)) (ast as DiagramExtras).scale = scale;
  if (Object.keys(sprites).length > 0) ast.sprites = sprites;
  return ast;
}

/** A line between two bare names that is drawn with `dash`. */
const LOOSE_LINE = (dash: '~' | '=' | '@[-.]'): RegExp =>
  new RegExp(String.raw`^[ \t]*[\w.]+[ \t]+${dash}+(?:\[[^\]]*\]${dash}*)?[>|*o#+^(0)]*[ \t]+[\w.]+[ \t]*(?::.*)?$`, 'm');
/** A line with a ring or socket, which only elements have. */
const SOCKET_LINE = /^[ \t]*[\w.]+[ \t]+(?=[-0()]*[0()])(?=[-0()]*-)[-0()]+[ \t]+[\w.]+[ \t]*(?::.*)?$/m;
const BOX_KEYWORDS = /^\s*(?:class|enum|interface|abstract|annotation|exception|struct|participant|actor|boundary|control|entity|database|collections|queue)\b/im;

function readScale(source: string): DiagramExtras['scale'] {
  const num = String.raw`(\d*\.?\d+)`;
  let scale: DiagramExtras['scale'];
  let density = 1;
  for (const line of source.split('\n')) {
    let m: RegExpExecArray | null;
    if ((m = new RegExp(String.raw`^\s*scale\s+${num}(?:\s*/\s*${num})?\s*$`, 'i').exec(line))) {
      scale = { factor: Number(m[1]) / Number(m[2] ?? 1) };
    } else if ((m = new RegExp(String.raw`^\s*scale\s+(max\s+)?${num}\s*[*x]\s*${num}\s*$`, 'i').exec(line))) {
      scale = { width: Number(m[2]), height: Number(m[3]), ...(m[1] ? { max: true } : {}) };
    } else if ((m = new RegExp(String.raw`^\s*scale\s+(max\s+)?${num}\s+(width|height)\s*$`, 'i').exec(line))) {
      scale = { [m[3]!.toLowerCase()]: Number(m[2]), ...(m[1] ? { max: true } : {}) };
    } else if ((m = new RegExp(String.raw`^\s*skinparam\s+dpi\s+${num}\s*$`, 'i').exec(line))) {
      density = Number(m[1]) / 96;
    }
  }
  // The resolution comes on top of a factor; a given size is that of the picture.
  return density === 1 || (scale && scale.factor === undefined) ? scale : { factor: (scale?.factor ?? 1) * density };
}

/** Pictures with their names, as a table. */
function listing(title: string, icons: string[], columns: number): DiagramAst {
  const rows = Math.ceil(icons.length / columns);
  const table = Array.from({ length: rows }, (_, r) => icons.filter((__, i) => i % rows === r).join(' | '));
  return parseSalt(`@startsalt\ntitle ${title}\n{\n${table.join('\n')}\n}\n@endsalt`);
}

function parseDiagram(source: string, sprites: Record<string, Sprite>, themed: string, linkless: string): DiagramAst {
  if (/^\s*listsprites?\s*$/im.test(source)) {
    return listing('List Current Sprites', [
      ...Object.keys(sprites).map((name) => `<$${name}> ${name}`),
      ...ARCHIMATE_ICONS.map((name) => `<$archimate/${name}> archimate/${name}`),
    ], 4);
  }
  if (/^\s*listopeniconic\s*$/im.test(source)) {
    return listing('List of the Open Iconic icons', Object.keys(OPEN_ICONIC).map((name) => `<&${name}> ${name}`), 7);
  }
  const plain = source;
  // The settings of a theme come first, so that those of the source win.
  const styling = themed ? `${themed}\n${source}` : source;
  source = preprocessArchimateSource(source, sprites);
  // Wireframes also work inside `@startuml` when their first word says so.
  if (/^\s*@startuml\b.*\n\s*salt\s*$/im.test(plain)) return parseSalt(plain);
  if (/^\s*@startdot\b/im.test(plain) || isDot(plain)) return parseDot(plain);
  if (isLegacyActivity(plain)) {
    return parseState(legacyToState(plain), styling);
  }
  // The text of a title or legend says nothing about the kind.
  const detection = detectKind(tokenize(extractPage(preprocessArchimateSource(linkless.replace(/<style>[\s\S]*?<\/style>/gi, ''), sprites)).source));

  // `a ~~ b` only joins elements that are not classes, `a == b` only classes.
  if (detection.kind === 'unknown' || detection.kind === 'sequence' || detection.kind === 'class') {
    const body = extractPage(source).source;
    if (!BOX_KEYWORDS.test(body)) {
      if (/^\s*archimate\s+[#"\w]/im.test(body) || LOOSE_LINE('~').test(body) || LOOSE_LINE('@[-.]').test(body)) return parseDeployment(source, styling);
      if (SOCKET_LINE.test(body)) return (/^\s*label\s/im.test(body) ? parseDeployment : parseClass)(source, styling);
      if (LOOSE_LINE('=').test(body)) return parseClass(source, styling);
    }
  }

  // Classes next to elements of other diagrams.
  if (/^\s*allow_?mixing\s*$/im.test(source) && /^\s*(?:abstract\s+)?(?:class|enum|annotation)\s+[\w"]/im.test(source)) {
    return parseClass(source, styling);
  }

  if (detection.kind === 'unknown') {
    return { kind: 'unknown', reason: 'No @start... wrapper found' };
  }

  // Boxes do not occur in sequences.
  if (detection.kind === 'sequence' && /^\s*(?:rectangle|usecase)\s/im.test(extractPage(source).source)) {
    return parseDeployment(source, styling);
  }

  if (detection.kind === 'sequence') {
    return parseSequence(source, styling);
  }

  if (detection.kind === 'class' && /^\s*(?:\(\)\s*["\w]|(?:label|component|node|cloud|artifact|storage|agent|card|file|hexagon)\s+[\w"])/im.test(source) && !/^\s*(?:class|enum|abstract|annotation|exception|struct)\b/im.test(source)) {
    return parseDeployment(source, styling);
  }

  if (detection.kind === 'class') {
    return parseClass(source, styling);
  }

  if (detection.kind === 'usecase' && OTHER_ELEMENTS.test(extractPage(source).source.replace(/^\s*note\b.*$/gim, ''))) {
    return parseDeployment(source, styling);
  }

  if (detection.kind === 'usecase') {
    return parseUseCase(themed ? source.replace(/^\s*@startuml\b.*$/im, `$&\n${themed}`) : source);
  }

  if (detection.kind === 'state') {
    return parseState(source, styling);
  }

  if (detection.kind === 'component') {
    return parseComponent(source, styling);
  }

  if (detection.kind === 'deployment') {
    return parseDeployment(source, styling);
  }

  if (detection.kind === 'object') {
    return parseObject(source, styling);
  }

  if (detection.kind === 'activity') {
    return parseActivity(source);
  }

  if (detection.kind === 'mindmap') {
    return parseMindmap(plain);
  }

  if (detection.kind === 'wbs') {
    return parseWbs(plain);
  }

  if (detection.kind === 'gantt') {
    return parseGantt(plain, styling);
  }

  if (detection.kind === 'json') {
    return parseJson(plain, styling);
  }

  if (detection.kind === 'yaml') {
    return parseYaml(plain, styling);
  }

  if (detection.kind === 'ebnf') {
    return parseEbnf(plain, styling);
  }

  if (detection.kind === 'regex') {
    return parseRegex(plain, styling);
  }

  if (detection.kind === 'timing') {
    return parseTiming(plain);
  }

  if (detection.kind === 'nwdiag') {
    return parseNwdiag(plain);
  }

  if (detection.kind === 'math') {
    return parseMath(plain);
  }

  if (detection.kind === 'chronology') {
    return parseChronology(plain, styling);
  }

  if (detection.kind === 'salt') {
    return parseSalt(plain);
  }

  return {
    kind: 'placeholder',
    detected: detection.kind,
    label: `${detection.kind} — parser pending`,
  };
}

export { detectKind } from './detect.js';
export { parseSequence } from './sequence/index.js';
export { parseClass } from './class/index.js';
export { parseUseCase } from './usecase/index.js';
export { parseState } from './state/index.js';
export { parseComponent } from './container/component.js';
export { parseDeployment } from './container/deployment.js';
export { parseObject } from './container/object.js';
export { parseActivity } from './activity/index.js';
export { parseMindmap } from './mindmap/index.js';
export { parseWbs } from './wbs/index.js';
export { parseGantt } from './gantt/index.js';
export { parseJson } from './json/index.js';
export { parseYaml } from './yaml/index.js';
export { parseEbnf } from './grammar/ebnf.js';
export { parseRegex } from './grammar/regex.js';
export { parseTiming } from './timing/index.js';
export { parseNwdiag } from './nwdiag/index.js';
export { parseSalt } from './salt/index.js';
export { parseDot } from './dot/index.js';
export { parseChronology } from './chronology/index.js';
export { parseDitaa } from './ditaa/index.js';
export { parseMath } from './math/index.js';
