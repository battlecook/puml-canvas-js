import type { MathClass, MathNode } from '../../ast/math.js';

/** Symbols by their LaTeX names. */
const TABLE: Record<MathClass, string> = {
  ord: 'alpha α beta β gamma γ delta δ epsilon ϵ varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν xi ξ omicron ο pi π '
    + 'varpi ϖ rho ρ varrho ϱ sigma σ varsigma ς tau τ upsilon υ phi ϕ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π '
    + 'Sigma Σ Upsilon Υ Phi Φ Psi Ψ Omega Ω infty ∞ partial ∂ nabla ∇ forall ∀ exists ∃ nexists ∄ emptyset ∅ varnothing ∅ neg ¬ lnot ¬ top ⊤ bot ⊥ '
    + 'aleph ℵ beth ℶ hbar ℏ ell ℓ Re ℜ Im ℑ wp ℘ angle ∠ triangle △ square □ Box □ blacksquare ■ Diamond ◇ prime ′ degree ° clubsuit ♣ '
    + 'diamondsuit ♢ heartsuit ♡ spadesuit ♠ flat ♭ natural ♮ sharp ♯ checkmark ✓ imath ı jmath ȷ vdots ⋮ backslash \\ pounds £ euro € copyright © S § P ¶ '
    + '$ $ % % # # & & _ _ | ‖ Vert ‖ vert | dag † ddag ‡ complement ∁ surd √ mho ℧ eth ð Bbbk 𝕜',
  op: '',
  bin: 'pm ± mp ∓ times × div ÷ cdot ⋅ ast ∗ star ⋆ circ ∘ bullet ∙ oplus ⊕ ominus ⊖ otimes ⊗ oslash ⊘ odot ⊙ wedge ∧ land ∧ vee ∨ lor ∨ cap ∩ cup ∪ '
    + 'sqcap ⊓ sqcup ⊔ setminus ∖ smallsetminus ∖ uplus ⊎ diamond ⋄ dagger † ddagger ‡ amalg ⨿ ltimes ⋉ rtimes ⋊ wr ≀ triangleleft ◁ triangleright ▷ boxplus ⊞ boxtimes ⊠',
  rel: 'eq = lt < gt > ne ≠ neq ≠ le ≤ leq ≤ ge ≥ geq ≥ leqslant ⩽ geqslant ⩾ ll ≪ gg ≫ lll ⋘ ggg ⋙ equiv ≡ sim ∼ simeq ≃ approx ≈ cong ≅ propto ∝ asymp ≍ doteq ≐ '
    + 'triangleq ≜ coloneq ≔ coloneqq ≔ in ∈ ni ∋ notin ∉ subset ⊂ supset ⊃ subseteq ⊆ supseteq ⊇ subsetneq ⊊ supsetneq ⊋ nsubseteq ⊈ sqsubseteq ⊑ sqsupseteq ⊒ '
    + 'prec ≺ succ ≻ preceq ⪯ succeq ⪰ perp ⊥ parallel ∥ nparallel ∦ mid ∣ nmid ∤ vdash ⊢ dashv ⊣ models ⊨ vDash ⊨ bowtie ⋈ therefore ∴ because ∵ '
    + 'to → rightarrow → gets ← leftarrow ← leftrightarrow ↔ Rightarrow ⇒ implies ⟹ impliedby ⟸ Leftarrow ⇐ Leftrightarrow ⇔ iff ⟺ mapsto ↦ longmapsto ⟼ '
    + 'longrightarrow ⟶ longleftarrow ⟵ longleftrightarrow ⟷ Longrightarrow ⟹ Longleftarrow ⟸ Longleftrightarrow ⟺ uparrow ↑ downarrow ↓ updownarrow ↕ Uparrow ⇑ '
    + 'Downarrow ⇓ nearrow ↗ searrow ↘ swarrow ↙ nwarrow ↖ hookrightarrow ↪ hookleftarrow ↩ rightharpoonup ⇀ rightleftharpoons ⇌ twoheadrightarrow ↠ '
    + 'rightarrowtail ↣ rightsquigarrow ⇝ nrightarrow ↛ frown ⌢ smile ⌣ lesssim ≲ gtrsim ≳',
  open: 'langle ⟨ lfloor ⌊ lceil ⌈ lbrace { { { lbrack [ lvert | lVert ‖',
  close: 'rangle ⟩ rfloor ⌋ rceil ⌉ rbrace } } } rbrack ] rvert | rVert ‖',
  punct: 'colon :',
  inner: 'ldots … dots … dotsc … cdots ⋯ dotsb ⋯ ddots ⋱',
};
const SYMBOLS = new Map<string, { text: string; cls: MathClass }>();
for (const [cls, list] of Object.entries(TABLE) as Array<[MathClass, string]>) {
  const words = list.split(' ');
  for (let i = 0; i + 1 < words.length; i += 2) SYMBOLS.set(words[i]!, { text: words[i + 1]!, cls });
}

const BIG: Record<string, string> = {
  sum: '∑', prod: '∏', coprod: '∐', bigcup: '⋃', bigcap: '⋂', bigvee: '⋁', bigwedge: '⋀', bigoplus: '⨁', bigotimes: '⨂', bigodot: '⨀', bigsqcup: '⨆', biguplus: '⨄',
  int: '∫', iint: '∬', iiint: '∭', oint: '∮',
};
const INTEGRAL = /[∫∬∭∮]/;
/** Nesting beyond this is no formula. */
export const DEEPEST = 200;
export const has = (table: object, name: string): boolean => Object.prototype.hasOwnProperty.call(table, name);
/** Named functions; the first ones have their limits below. */
const LIMITS = new Set('lim limsup liminf max min sup inf det gcd Pr argmax argmin lcm lub glb Lim'.split(' '));
const FUNCTIONS = new Set(('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth sech csch log ln lg exp arg deg dim hom ker mod').split(' '));

/** What stands behind a name such as `alpha`, `sum` or `sin`. */
export function named(name: string): MathNode | undefined {
  const big = has(BIG, name) ? BIG[name] : undefined;
  if (big) return { type: 'operator', text: big, big: true, limits: !INTEGRAL.test(big) };
  if (LIMITS.has(name) || FUNCTIONS.has(name)) {
    const text = { limsup: 'lim sup', liminf: 'lim inf', argmax: 'arg max', argmin: 'arg min' }[name] ?? name;
    return { type: 'operator', text, big: false, limits: LIMITS.has(name) };
  }
  const s = SYMBOLS.get(name);
  return s && { type: 'symbol', ...s };
}

const CLASSES: Array<[MathClass, RegExp]> = [
  ['bin', /[+\-*−±×÷⋅∘]/], ['rel', /[=<>:≤≥≠≈≡∈→⇒]/], ['open', /[([]/], ['close', /[)\]!?]/], ['punct', /[,;]/],
];
/** A character standing for itself. */
export function character(c: string): MathNode {
  return { type: 'symbol', text: { '-': '−', '*': '∗', "'": '′' }[c] ?? c, cls: CLASSES.find(([, re]) => re.test(c))?.[0] ?? 'ord' };
}

export const row = (items: MathNode[]): MathNode => (items.length === 1 ? items[0]! : { type: 'row', items });
