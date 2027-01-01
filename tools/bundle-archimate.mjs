// Turns the files of Archimate-PlantUML into `src/stdlib/archimate.ts`, without comments.
// usage: node tools/bundle-archimate.mjs <folder with Archimate.puml, themes/ and LICENSE>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir] = process.argv.slice(2);
if (!dir) throw new Error('usage: node tools/bundle-archimate.mjs <folder>');
const read = (name) => readFileSync(join(dir, name), 'utf8');
const strip = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("'")).join('\n');
const names = ['Archimate', 'ArchimateSequenceDiagramSupport', ...readdirSync(join(dir, 'themes')).map((f) => `themes/${f.replace(/\.puml$/, '')}`)];
const files = names.map((n) => `  ${JSON.stringify(n)}: ${JSON.stringify(strip(read(`${n}.puml`)))},`);
const version = /archimateVersion\s*=\s*"([\d.]+)"/.exec(read('Archimate.puml'))[1];
const licence = read('LICENSE').trim().split('\n').map((l) => ` * ${l}`.trimEnd()).join('\n');
writeFileSync(new URL('../src/stdlib/archimate.ts', import.meta.url), `/*!
 * Archimate-PlantUML ${version}, https://github.com/plantuml-stdlib/Archimate-PlantUML
 *
${licence}
 */

/** The library as published, without its comments. Written by \`tools/bundle-archimate.mjs\`. */
export const ARCHIMATE: Readonly<Record<string, string>> = {
${files.join('\n')}
};
`);
