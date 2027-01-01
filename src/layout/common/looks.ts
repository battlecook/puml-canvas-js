/**
 * The `skinparam` and `<style>` settings of the diagram being laid out. They
 * reach every part of a drawing, so they are kept here instead of being handed
 * from function to function.
 */
import { resolveSkin, type Skin, type SkinProps } from '../../parser/common/skin.js';
import type { EdgeStyle } from './types.js';

const NONE: Skin = { rules: [], globals: new Map() };
let current: Skin = NONE;

export function withSkin<T>(skin: Skin | undefined, draw: () => T): T {
  const before = current;
  current = skin ?? NONE;
  try {
    return draw();
  } finally {
    current = before;
  }
}

/** A setting that is not about one kind of element, in lower case. */
export const setting = (name: string): string | undefined => current.globals.get(name.toLowerCase())?.trim().toLowerCase();

/** A setting that is a number above zero. */
export function amount(name: string): number | undefined {
  const n = Number(setting(name));
  return n > 0 ? n : undefined;
}

export const isOn = (name: string): boolean => setting(name) === 'true';

/** How elements of a kind look, `names` being their stereotypes. */
export const lookOf = (kind: string, names: string[] = [], titled = false): SkinProps => resolveSkin(current, kind, names, titled);

/** Font size of an element: its own, the default of the diagram, or the usual one. */
export const sizeOf = (look: { fontSize?: number }, usual: number): number =>
  look.fontSize ?? amount('defaultFontSize') ?? usual;

/** Whether a text is bold: a font style replaces the usual one altogether. */
export const isHeavy = (fontStyle: string | undefined, usual = false): boolean => (fontStyle ? /bold/.test(fontStyle) : usual);

/** The look of rows inside an element, which may have a font style of their own. */
export function attributeLook(look: SkinProps): SkinProps {
  return { ...look, ...(look.attrStyle ? { fontStyle: look.attrStyle } : {}) };
}

/** The look of a stereotype inside an element. */
export const stereotypeLook = (look: SkinProps): SkinProps => ({
  ...(look.stereoColor ?? look.text ? { text: (look.stereoColor ?? look.text)! } : {}),
  ...(look.stereoFamily ?? look.fontFamily ? { fontFamily: (look.stereoFamily ?? look.fontFamily)! } : {}),
});

/** Radius for corners that are rounded by `usual` without a setting. */
export const radiusOf = (look: SkinProps, usual: number): number => (look.round !== undefined ? look.round / 2 : usual);

/** The edges of class, state and element diagrams. */
export function edgeLook(color: string | undefined): EdgeStyle {
  const look = lookOf('arrow');
  return {
    color: color ?? '#181818', fontFamily: look.fontFamily ? fontStack(look.fontFamily) : 'sans-serif',
    labelFontSize: sizeOf(look, 13), labelBeside: true,
    ...(color ? { markerColor: color } : {}), ...(look.text ? { labelColor: look.text } : {}),
    ...(look.fontStyle ? { labelStyle: look.fontStyle } : {}),
    ...(look.lineWidth !== undefined ? { lineWidth: look.lineWidth } : {}),
  };
}

/** A font as a CSS list that ends in a generic family. */
export function fontStack(name: string): string {
  if (name.includes(',') || /^(?:sans-serif|serif|monospace)$/i.test(name)) return name;
  return `${/\s/.test(name) ? `"${name}"` : name}, ${/courier|mono|consolas/i.test(name) ? 'monospace' : 'sans-serif'}`;
}
