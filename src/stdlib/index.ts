/** Libraries that come along, for `!include <C4/C4_Container>` and `!include <archimate/Archimate>`. */
import { ARCHIMATE } from './archimate.js';
import { C4 } from './c4.js';

const LIBRARIES: Array<{ files: Readonly<Record<string, string>>; path: RegExp; address: RegExp }> = [
  {
    files: C4, path: /^<c4\/(\w+)(?:\.puml)?>$/i,
    address: /^https?:\/\/(?:raw\.githubusercontent\.com|github\.com|cdn\.jsdelivr\.net\/gh)\/(?:plantuml-stdlib|RicardoNiepel)\/C4-PlantUML(?:@[^/]+)?\/(?:.*\/)?(C4\w*)\.puml$/i,
  },
  {
    files: ARCHIMATE, path: /^<archimate\/((?:themes\/)?[\w-]+)(?:\.puml)?>$/i,
    address: /^https?:\/\/(?:raw\.githubusercontent\.com|github\.com|cdn\.jsdelivr\.net\/gh)\/(?:plantuml-stdlib|ebbypeter)\/Archimate-PlantUML(?:@[^/]+)?\/(?:.*?\/)??((?:themes\/)?[\w-]+)\.puml$/i,
  },
];

/** Text of a bundled file, by its library path or by where it is published. */
export function bundled(path: string): string | undefined {
  for (const { files, path: inside, address } of LIBRARIES) {
    const name = (inside.exec(path)?.[1] ?? address.exec(path)?.[1])?.toLowerCase();
    const key = name && Object.keys(files).find((k) => k.toLowerCase() === name);
    if (key) return files[key];
  }
  return undefined;
}
