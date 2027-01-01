// Turns the files of C4-PlantUML into `src/stdlib/c4.ts`, without comments.
// usage: node tools/bundle-c4.mjs <folder with C4*.puml and LICENSE> <version>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, version] = process.argv.slice(2);
if (!dir || !version) throw new Error('usage: node tools/bundle-c4.mjs <folder> <version>');
const names = ['C4', 'C4_Context', 'C4_Container', 'C4_Component', 'C4_Deployment', 'C4_Dynamic', 'C4_Sequence'];
const strip = (text) => text
  // Every file asks for the one before it, by path or by address.
  .replace(/^!if %variable_exists\("RELATIVE_INCLUDE"\)\n\s*!include \.\/(\w+)\.puml\n!else\n.*\n!endif$/m, '!include <C4/$1>')
  // PlantUML has the names of the options with a dollar sign: `!$NEW_C4_STYLE = 1`.
  .replace(/(?<![$\w])(NEW_C4_STYLE|ROUNDED_STYLE|ENABLE_ALL_PLANT_ELEMENTS|NO_LAY_ROTATE)\b/g, '$$$1')
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("'")).join('\n');
const files = names.map((n) => `  ${n}: ${JSON.stringify(strip(readFileSync(join(dir, `${n}.puml`), 'utf8')))},`);
const licence = readFileSync(join(dir, 'LICENSE'), 'utf8').trim().split('\n').map((l) => ` * ${l}`.trimEnd()).join('\n');
writeFileSync(new URL('../src/stdlib/c4.ts', import.meta.url), `/*!
 * C4-PlantUML ${version}, https://github.com/plantuml-stdlib/C4-PlantUML
 *
${licence}
 */

/** The library as published, without its comments. Written by \`tools/bundle-c4.mjs\`. */
export const C4: Readonly<Record<string, string>> = {
${files.join('\n')}
};
`);
