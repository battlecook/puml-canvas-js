/** Decoder for raw DEFLATE data (RFC 1951), which compressed sprites use. */

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073,
  4097, 6145, 8193, 12289, 16385, 24577];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

interface Huffman { counts: number[]; symbols: number[] }

function huffman(lengths: number[]): Huffman {
  const counts = new Array<number>(16).fill(0);
  for (const l of lengths) counts[l]!++;
  counts[0] = 0;
  const symbols = lengths.map((l, s) => [l, s] as const).filter(([l]) => l > 0)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, s]) => s);
  return { counts, symbols };
}

/** Inflate `data`, giving up after `limit` bytes. Throws on broken input. */
export function inflateRaw(data: ArrayLike<number>, limit = 1 << 22): number[] {
  const out: number[] = [];
  let pos = 0;
  const bits = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++, pos++) {
      const byte = data[pos >> 3];
      if (byte === undefined) throw new Error('unexpected end of compressed data');
      v |= ((byte >> (pos & 7)) & 1) << i;
    }
    return v;
  };
  const symbol = ({ counts, symbols }: Huffman): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = counts[len]!;
      if (code - first < count) return symbols[index + code - first]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('invalid code');
  };
  const fixed = huffman(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
  const fixedDistance = huffman(new Array<number>(30).fill(5));

  for (let last = 0; !last;) {
    last = bits(1);
    const type = bits(2);
    if (type === 3) throw new Error('invalid block');
    if (type === 0) {
      pos = (pos + 7) & ~7;
      const length = bits(16);
      bits(16);
      if (out.length + length > limit) throw new Error('too much data');
      for (let i = 0; i < length; i++) out.push(bits(8));
      continue;
    }
    let [literals, distances] = [fixed, fixedDistance];
    if (type === 2) {
      const [nl, nd, nc] = [bits(5) + 257, bits(5) + 1, bits(4) + 4];
      const codes = new Array<number>(19).fill(0);
      for (let i = 0; i < nc; i++) codes[CODE_ORDER[i]!] = bits(3);
      const table = huffman(codes);
      const lengths: number[] = [];
      while (lengths.length < nl + nd) {
        const s = symbol(table);
        if (s < 16) lengths.push(s);
        else {
          const value = s === 16 ? lengths[lengths.length - 1] ?? 0 : 0;
          const times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
          for (let i = 0; i < times; i++) lengths.push(value);
        }
      }
      literals = huffman(lengths.slice(0, nl));
      distances = huffman(lengths.slice(nl, nl + nd));
    }
    for (;;) {
      const s = symbol(literals);
      if (s === 256) break;
      if (s < 256) {
        out.push(s);
      } else {
        const length = LENGTH_BASE[s - 257]! + bits(LENGTH_EXTRA[s - 257]!);
        const d = symbol(distances);
        const from = out.length - DISTANCE_BASE[d]! - bits(d < 4 ? 0 : (d >> 1) - 1);
        if (!(from >= 0)) throw new Error('invalid distance');
        for (let i = 0; i < length; i++) out.push(out[from + i]!);
      }
      if (out.length > limit) throw new Error('too much data');
    }
  }
  return out;
}
