/** Fetches files of PlantUML's public library for `includes`, before anything is drawn. */
import { bundled } from '../stdlib/index.js';
import { preprocess, type PreprocessOptions } from './index.js';

/** The public repository of the libraries, at a fixed state. */
const LIBRARY = 'https://raw.githubusercontent.com/plantuml/plantuml-stdlib/d41fb0988b533c2cae0fe4b44d698ebfd42e49cd/stdlib/';
/** Names that stand for a version of a library. */
const VERSIONS: Readonly<Record<string, string>> = {
  awslib: 'awslib14', gcp: 'gcp1', material: 'material2.1.19', material2: 'material2.1.19', material7: 'material7.4.47',
  bootstrap: 'bootstrap1.13.1',
};
const MAX_LENGTH = 8_000_000;

export interface LoadOptions extends PreprocessOptions {
  /** Where the files come from, e.g. a copy on your own server. Ends with a slash. */
  base?: string;
  fetch?: (url: string) => Promise<{ ok: boolean; text(): Promise<string> }>;
  /** Most files to fetch for one diagram; 500 by default. */
  maxFiles?: number;
}

/** `<awslib/Compute/EC2>` as an address below `base`. */
function addressOf(path: string, base: string): string | undefined {
  const inner = /^<([\w.+-]+(?:\/[\w.+-]+)+)>$/.exec(path)?.[1];
  if (!inner) return undefined;
  const parts = inner.replace(/^adaml(?=\/)/i, 'adaml').split('/');
  if (parts.some((p) => /^\.+$/.test(p))) return undefined;
  parts[0] = Object.prototype.hasOwnProperty.call(VERSIONS, parts[0]!) ? VERSIONS[parts[0]!]! : parts[0]!;
  return `${base}${parts.map(encodeURIComponent).join('/')}${/\.(?:puml|json)$/i.test(inner) ? '' : '.puml'}`;
}

/**
 * The library files `source` includes, and what these include in turn, to be
 * given to `render` as `includes`. Only the names of these files leave the page.
 */
export async function loadIncludes(source: string, options: LoadOptions = {}): Promise<Record<string, string>> {
  const { base = LIBRARY, fetch: get = (url) => fetch(url), maxFiles = 500, includes, ...rest } = options;
  const given = (path: string): string | undefined => (typeof includes === 'function' ? includes(path)
    : includes && Object.prototype.hasOwnProperty.call(includes, path) ? includes[path] : undefined);
  const loaded = new Map<string, string | undefined>();
  for (;;) {
    const missing = new Map<string, string>();
    preprocess(source, {
      ...rest,
      includes: (path) => {
        const text = given(path) ?? loaded.get(path);
        if (text !== undefined || loaded.has(path) || bundled(path) !== undefined) return text;
        const address = addressOf(path, base);
        if (address && loaded.size + missing.size < maxFiles) missing.set(path, address);
        return undefined;
      },
    });
    if (missing.size === 0) break;
    await Promise.all([...missing].map(async ([path, address]) => {
      let text: string | undefined;
      try {
        const answer = await get(address);
        if (answer.ok) text = await answer.text();
      } catch {
        // Reported as an include that is missing when the diagram is drawn.
      }
      loaded.set(path, text !== undefined && text.length <= MAX_LENGTH ? text : undefined);
    }));
  }
  return Object.fromEntries([...loaded].filter((e): e is [string, string] => e[1] !== undefined));
}
