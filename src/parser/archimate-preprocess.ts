/**
 * Pre-pass that takes out what the parsers of elements cannot read: directives
 * the preprocessor did not resolve, `sprite` lines without a picture and blocks
 * of `skinparam` for a stereotype, which are read on their own. Stereotypes next
 * to each other become one, and a `$` stays only where it names a picture.
 */

import type { Sprites } from '../scene/sprite.js';

const SKIP_DIRECTIVE_RE =
  /^\s*!(?:define(?:long)?|include(?:url|sub|_many)?|pragma|option|undef|if|elseif|else|endif|while|endwhile|foreach|endfor|function|endfunction|procedure|endprocedure|log|assert|theme|import)\b/i;

const SPRITE_DECL_RE = /^\s*sprite\s+\$?\S+/i;
const LISTSPRITE_RE = /^\s*listsprite\s*$/i;
// `skinparam X<<stereo>> { … }`.
const SKINPARAM_BLOCK_OPEN_RE = /^\s*skinparam\b[^{]*<<[^>]+>>[^{]*\{\s*$/i;

/**
 * Public entry point. Returns the rewritten source string ready for the
 * existing diagram detector + per-kind parser. Operates line-by-line so the
 * original line ordering (and therefore declaration order in the AST) is
 * preserved.
 */
export function preprocessArchimateSource(source: string, sprites: Sprites = {}): string {
  const lines = source.split(/\r\n|\r|\n/);
  const out: string[] = [];
  let inSkinBlock = 0; // depth in case of nested braces inside the block

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const text = raw.trim();

    if (inSkinBlock > 0) {
      // Count braces so a body line containing `{` keeps us in the block.
      for (const c of text) {
        if (c === '{') inSkinBlock++;
        else if (c === '}') inSkinBlock--;
      }
      if (inSkinBlock <= 0) inSkinBlock = 0;
      continue;
    }

    if (SKINPARAM_BLOCK_OPEN_RE.test(text)) {
      inSkinBlock = 1;
      // A `{ ... }` body on the same line as the opener still gets handled by
      // the brace-counting above because we already incremented to 1; subtract
      // any closers present on this line.
      for (let k = 0; k < text.length; k++) {
        if (text[k] === '}') inSkinBlock--;
      }
      if (inSkinBlock <= 0) inSkinBlock = 0;
      continue;
    }
    if (LISTSPRITE_RE.test(text)) continue;
    if (SPRITE_DECL_RE.test(text)) {
      continue;
    }
    if (SKIP_DIRECTIVE_RE.test(text)) continue;

    // Stereotype rewrites: `<<$name>>` → `<<name>>`; adjacent `<<a>><<b>>`
    // collapsed into a single `<<a, b>>` slot so the container decl regex
    // (which captures one `<<…>>`) keeps the combined stereotype text.
    let rewritten = raw.replace(/<<\$([^>]+)>>/g, (all, name: string) => (sprites[name.toLowerCase()] || /^archimate\//i.test(name) ? all : `<<${name}>>`));
    rewritten = rewritten.replace(/<<([^<>]+)>>\s*<<([^<>]+)>>/g, '<<$1, $2>>');

    out.push(rewritten);
  }

  return out.join('\n');
}
