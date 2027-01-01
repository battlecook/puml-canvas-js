/** Pictures written inside a label: `<img data:image/png;base64,…>`. */
import type { Art } from './art.js';

const DATA = /^data:image\/(?:png|gif|jpe?g);base64,([A-Za-z0-9+/=]+)$/i;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Enough to reach the size in a JPEG behind its metadata. */
const HEAD = 256_000;

function bytesOf(base64: string): number[] {
  const out: number[] = [];
  let bits = 0;
  let count = 0;
  for (let i = 0; i < Math.min(base64.length, HEAD); i++) {
    const v = ALPHABET.indexOf(base64[i]!);
    if (v < 0) break;
    bits = ((bits << 6) | v) & 0xffff;
    count += 6;
    if (count >= 8) {
      count -= 8;
      out.push((bits >> count) & 255);
    }
  }
  return out;
}

/** Width and height as the file itself says. */
function sizeOf(b: number[]): [number, number] | null {
  const at = (i: number): number => b[i] ?? 0;
  const word = (i: number): number => at(i) * 256 + at(i + 1);
  if (at(0) === 0x89 && at(1) === 0x50) return [word(16) * 65536 + word(18), word(20) * 65536 + word(22)];
  if (at(0) === 0x47 && at(1) === 0x49) return [at(6) + at(7) * 256, at(8) + at(9) * 256];
  if (word(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < b.length && at(i) === 0xff;) {
    const kind = at(i + 1);
    // The frame headers, without the tables that share their range.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return [word(i + 7), word(i + 5)];
    i += 2 + word(i + 2);
  }
  return null;
}

/** The picture in a `data:` address, or `null` for any other address. */
export function imageArt(href: string, scale = 1): Art | null {
  const data = DATA.exec(href);
  const size = data && sizeOf(bytesOf(data[1]!));
  if (!size || !(size[0] > 0 && size[1] > 0) || size[0] > 10_000 || size[1] > 10_000) return null;
  const [w, h] = [size[0] * scale, size[1] * scale];
  return { w, h, draw: (x, y) => [{ type: 'image', x, y, w, h, href }] };
}
