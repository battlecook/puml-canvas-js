import { preprocess, type PreprocessOptions } from '../preprocessor/index.js';
import { tokenize } from '../lexer/index.js';
import type { DiagramAst } from '../ast/index.js';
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
import { extractSprites } from './common/sprites.js';
import { isTheme, themeSkinparams } from '../theme/index.js';
import type { Sprite } from '../scene/sprite.js';

export function parse(source: string, options?: PreprocessOptions): DiagramAst {
  return parsePreprocessed(preprocess(source, options).source);
}

/** Parse a source whose preprocessor directives were already executed. */
export function parsePreprocessed(source: string): DiagramAst {
  const { source: text, sprites } = extractSprites(source);
  let theme: string | undefined;
  const plain = text.replace(/^[ \t]*!theme[ \t]+(\S+).*$/gim, (_, name: string) => {
    if (isTheme(name)) theme = name.toLowerCase() === '_none_' ? undefined : name.toLowerCase();
    return '';
  });
  const ast = parseDiagram(plain, sprites, theme ? themeSkinparams(theme) : '');
  if (theme) ast.theme = theme;
  if (Object.keys(sprites).length > 0) ast.sprites = sprites;
  return ast;
}

function parseDiagram(source: string, sprites: Record<string, Sprite>, themed: string): DiagramAst {
  // The pictures `listsprite` would list are not bundled; say so instead of
  // drawing an empty diagram.
  if (/^\s*listsprites?\s*$/im.test(source)) {
    return {
      kind: 'placeholder',
      detected: 'component',
      label: '(sprite list — no sprites bundled)',
    };
  }
  const plain = source;
  // The settings of a theme come first, so that those of the source win.
  const styling = themed ? `${themed}\n${source}` : source;
  source = preprocessArchimateSource(source, sprites);
  const detection = detectKind(tokenize(source));

  if (detection.kind === 'unknown') {
    return { kind: 'unknown', reason: 'No @start... wrapper found' };
  }

  if (detection.kind === 'sequence') {
    return parseSequence(source, styling);
  }

  if (detection.kind === 'class') {
    return parseClass(source, styling);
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
    return parseMindmap(source);
  }

  if (detection.kind === 'wbs') {
    return parseWbs(source);
  }

  if (detection.kind === 'gantt') {
    return parseGantt(source);
  }

  if (detection.kind === 'json') {
    return parseJson(source);
  }

  if (detection.kind === 'yaml') {
    return parseYaml(source);
  }

  if (detection.kind === 'ebnf') {
    return parseEbnf(source);
  }

  if (detection.kind === 'regex') {
    return parseRegex(source);
  }

  if (detection.kind === 'timing') {
    return parseTiming(plain);
  }

  if (detection.kind === 'nwdiag') {
    return parseNwdiag(plain);
  }

  if (detection.kind === 'salt') {
    return parseSalt(source);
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
