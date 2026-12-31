/** Libraries that come along, for `!include <C4/C4_Container>`. */
import { C4 } from './c4.js';

const ADDRESS = /^https?:\/\/(?:raw\.githubusercontent\.com|github\.com|cdn\.jsdelivr\.net\/gh)\/(?:plantuml-stdlib|RicardoNiepel)\/C4-PlantUML(?:@[^/]+)?\/(?:.*\/)?(C4\w*)\.puml$/i;

/** Text of a bundled file, by its library path or by where it is published. */
export function bundled(path: string): string | undefined {
  const name = /^<c4\/(\w+)(?:\.puml)?>$/i.exec(path)?.[1] ?? ADDRESS.exec(path)?.[1];
  const key = name && Object.keys(C4).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? C4[key] : undefined;
}
