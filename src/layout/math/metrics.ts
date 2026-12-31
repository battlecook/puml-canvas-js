/** Widths and heights of glyphs, in em, for a face like Times. */
import type { MathFont } from '../../ast/math.js';

const widths = (caps: string, small: string): Map<string, number> => {
  const out = new Map<string, number>();
  caps.split(' ').forEach((w, i) => out.set(String.fromCharCode(65 + i), Number(w) / 1000));
  small.split(' ').forEach((w, i) => out.set(String.fromCharCode(97 + i), Number(w) / 1000));
  return out;
};
const ROMAN = widths('722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611',
  '444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444');
const ITALIC = widths('611 611 667 722 611 611 722 722 333 444 667 556 833 667 722 611 722 611 500 556 722 611 833 611 556 556',
  '500 500 444 500 444 278 500 500 278 278 444 278 722 500 500 500 500 389 389 278 500 444 667 444 444 389');
const OTHER = new Map<string, number>();
for (const [w, chars] of [
  [0.18, '′'], [0.2, '|∣'], [0.25, ',.⋅ \u00a0'], [0.28, ':;/\\ιı'], [0.33, '()[]!-'], [0.36, '‖∥∤∦'], [0.42, '⟨⟩⌊⌋⌈⌉?'], [0.45, 'εϵζξτ'], [0.48, '{}γν'], [0.5, '0123456789βδθκλρυχϑ§'],
  [0.56, '∈∉∋παηµμσ⊂⊃⊆⊇¬∗≺≻⪯⪰'], [0.7, '+−±∓×÷=<>≤≥≠≈≡∼≅≃∝'], [0.62, 'φϕΣΓ∂∨∧∩∪∅ℏ∴∵'], [0.68, 'ωψϖΔΛΞΥ∇⊢⊨⊤⊥∀∃'], [0.75, 'ΘΠΦΨΩ∞⊕⊗⊖⊙⊘ℝℕℤℚℂ≪≫⊙'], [1, '→←↔⇒⇐⇔↦…⋯⋱↪↩⇌↠↣⇝'], [1.45, '⟶⟵⟷⟹⟸⟺⟼'],
] as Array<[number, string]>) for (const c of chars) OTHER.set(c, w);

export const WIDE = /[\u1100-\u115F\u2E80-\u303E\u3041-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFF00-\uFF60]/u;

export function charWidth(c: string, font: MathFont): number {
  if (/\p{M}/u.test(c)) return 0;
  if (font === 'tt') return 0.6;
  const letter = (font === 'it' || font === 'bi' ? ITALIC : ROMAN).get(c);
  const w = letter ?? OTHER.get(c) ?? (WIDE.test(c) ? 1 : c.codePointAt(0)! > 0xffff ? 0.7 : 0.6);
  // Slanted letters need some room at their top.
  const lean = letter !== undefined && (font === 'it' || font === 'bi') ? (c === 'f' ? 0.12 : 0.03) : 0;
  return (w + lean) * (font === 'bf' || font === 'bi' ? 1.06 : font === 'sf' ? 1.08 : 1);
}

/** Heights above and below the line of writing. */
export function charHeight(c: string): [number, number] {
  if (/[gpqyηγμρχφϕ]/.test(c)) return [0.46, 0.22];
  if (/[fjβζξψ]/.test(c)) return [0.68, 0.21];
  if (/[acemnorsuvwxzαειικνοπστυω]/.test(c)) return [0.46, 0.01];
  if (/[()[\]{}|/\\‖∣⟨⟩⌊⌋⌈⌉]/.test(c)) return [0.7, 0.2];
  if (/[+−±×÷=<>≤≥∼≈≡→←↔⇒⇔⋅∘∗⋯]/.test(c)) return [0.5, 0];
  if (/[,;]/.test(c)) return [0.1, 0.15];
  if (/[.…]/.test(c)) return [0.1, 0];
  if (WIDE.test(c)) return [0.85, 0.15];
  return [0.68, 0.01];
}

const EXCEPT: Record<string, string> = {
  bbC: 'ℂ', bbH: 'ℍ', bbN: 'ℕ', bbP: 'ℙ', bbQ: 'ℚ', bbR: 'ℝ', bbZ: 'ℤ', calB: 'ℬ', calE: 'ℰ', calF: 'ℱ', calH: 'ℋ', calI: 'ℐ', calL: 'ℒ', calM: 'ℳ', calR: 'ℛ',
  cale: 'ℯ', calg: 'ℊ', calo: 'ℴ', frakC: 'ℭ', frakH: 'ℌ', frakI: 'ℑ', frakR: 'ℜ', frakZ: 'ℨ',
};
const BLOCK: Partial<Record<MathFont, number>> = { bb: 0x1d538, cal: 0x1d49c, frak: 0x1d504 };

/** Double-struck, script and Fraktur letters have places of their own in Unicode. */
export function styled(text: string, font: MathFont): string {
  const start = BLOCK[font];
  if (start === undefined) return text;
  return [...text].map((c) => {
    if (EXCEPT[font + c]) return EXCEPT[font + c]!;
    if (/[A-Z]/.test(c)) return String.fromCodePoint(start + c.charCodeAt(0) - 65);
    if (/[a-z]/.test(c)) return String.fromCodePoint(start + 26 + c.charCodeAt(0) - 97);
    return font === 'bb' && /\d/.test(c) ? String.fromCodePoint(0x1d7d8 + Number(c)) : c;
  }).join('');
}
