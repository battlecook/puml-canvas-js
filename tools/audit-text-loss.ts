// Text-loss audit: renders every demo sample and lists source words that never
// reach the SVG. Heuristic (keywords/styling are filtered out), so treat the
// output as a triage list, not a pass/fail verdict.
//
// Run: npm run audit:text -- [<kind> ...] [--verbose]
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { render } from '../src/index.js';

const DEMO = join(dirname(fileURLToPath(import.meta.url)), '..', 'demo');
const args = process.argv.slice(2).filter((a) => a !== '--');
const verbose = args.includes('--verbose');
const kinds = args.filter((a) => !a.startsWith('--'));
const document = new JSDOM('').window.document;

interface Sample { title: string; source: string }

/** Remove constructs whose words are legitimately absent from the drawing. */
function visibleSource(src: string): string {
  return src
    .replace(/\/'[\s\S]*?'\//g, ' ')
    .replace(/<style>[\s\S]*?<\/style>/gi, ' ')
    .replace(/^\s*skinparam\b[^\n{]*\{[\s\S]*?^\s*\}/gim, ' ')
    .replace(/^\s*(?:'|!|@|skinparam\b|hide\b|show\b|remove\b|restore\b|scale\b|use date format\b).*$/gim, ' ')
    // nwdiag colours and shapes, and the time points of a timing highlight.
    .replace(/\b(?:color|shape)\s*=\s*(?:"[^"\n]*"|\w+)/gi, ' ')
    .replace(/^\s*highlight\s+\S+\s+to\s+\S+/gim, ' ')
    .replace(/<<[^>\n]*>>/g, ' ')
    .replace(/<\/?[a-z][^>\n]*>/gi, ' ')
    .replace(/#[\w:;.,|\\/-]+/g, ' ')
    .replace(/\[[^\]\n]*\](?=[-.>])/g, ' ')
    .replace(/\\[nlrt]/g, ' ');
}

const words = (s: string): string[] => s.match(/[\p{L}\p{N}_]{2,}/gu) ?? [];

/** Quoted names and text after a colon are almost always meant to be drawn. */
function mustAppear(src: string): Set<string> {
  const out = new Set<string>();
  for (const line of visibleSource(src).split('\n')) {
    for (const m of line.matchAll(/"([^"]+)"/g)) words(m[1]!).forEach((w) => out.add(w));
    const label = line.match(/\s:\s*(.+)$/);
    if (label) words(label[1]!).forEach((w) => out.add(w));
  }
  return out;
}

let total = 0;
let lossy = 0;
for (const file of readdirSync(DEMO).filter((f) => f.endsWith('-samples.ts')).sort()) {
  const kind = file.replace('-samples.ts', '');
  if (kinds.length && !kinds.includes(kind)) continue;
  const mod = (await import(pathToFileURL(join(DEMO, file)).href)) as Record<string, unknown>;
  const list = Object.values(mod).find(Array.isArray) as Sample[];
  const rows: string[] = [];
  list.forEach((s, i) => {
    const texts = [...render(s.source, { document }).querySelectorAll('text')];
    const drawn = texts.map((t) => t.textContent ?? '').join(' ');
    const missing = [...mustAppear(s.source)].filter((w) => !drawn.includes(w));
    if (missing.length) rows.push(`  #${i + 1} ${s.title}: ${missing.slice(0, 12).join(', ')}`);
  });
  total += list.length;
  lossy += rows.length;
  console.log(`${kind}: ${rows.length}/${list.length} samples with missing text`);
  if (verbose || kinds.length) rows.forEach((r) => console.log(r));
}
console.log(`TOTAL: ${lossy}/${total}`);
