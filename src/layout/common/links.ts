/** Links on shapes: a shape with a `link` can be clicked. */
import { cssColor } from '../../parser/common/source.js';
import type { DiagramExtras } from '../../ast/index.js';
import type { Link, Shape } from '../../scene/types.js';

type LinkStyle = NonNullable<DiagramExtras['linkStyle']>;

let current: LinkStyle = {};

/** Make the `skinparam`s about links known to everything drawn by `run`. */
export function withLinkStyle<T>(style: LinkStyle | undefined, run: () => T): T {
  const before = current;
  current = style ?? {};
  try {
    return run();
  } finally {
    current = before;
  }
}

/** Colour of the text of a link, and whether there is a line below it. */
export const linkLook = (): { color: string; underline: boolean } => ({
  color: current.color ? cssColor(current.color) : '#0000FF', underline: current.underline !== false,
});

/** The inside of `[[…]]`: `url{tooltip} label`, each part optional. */
export function readLink(body: string): { link: Link; label: string } {
  const m = /^\s*(?:"([^"]+)"|([^\s{]*))\s*(?:\{([^}]*)\})?\s*([\s\S]*)$/.exec(body)!;
  const address = m[1] ?? m[2]!;
  const tip = m[3]?.trim();
  // An address without a scheme is relative to `topurl`.
  const url = current.base && address && !/^(?:[a-z][\w+.-]*:|#|\/\/)/i.test(address) ? current.base + address : address;
  return {
    link: { url, ...(tip ? { tip } : {}), ...(current.target ? { target: current.target } : {}) },
    label: m[4]!.trim() || address || tip || '',
  };
}

/** Text as wide as it will be drawn: labels in place of links. */
export const withoutLinks = (text: string): string =>
  (text.includes('[[') ? text.replace(/\[\[([^[\]]+)\]\]/g, (_, body: string) => readLink(body).label) : text);

/** `shapes` as one link; parts with a link of their own keep it. */
export function linked(shapes: Shape[], body: string | undefined): Shape[] {
  if (!body) return shapes;
  const { link } = readLink(body);
  return shapes.map((s) => (s.link ? s : { ...s, link }));
}
