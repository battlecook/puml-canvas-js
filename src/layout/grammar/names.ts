/** What `!option useDescriptiveNames true` shows in place of the short forms. */
const KEYS = ['\\d', '\\D', '\\w', '\\W', '\\s', '\\S', '.', '\\b', '\\B'];
const NAMES: Record<string, string> = {
  en: 'Digit NonDigit Word NonWord Whitespace NonWhitespace AnyChar WordBoundary NonWordBoundary',
  de: 'Ziffer KeineZiffer Wort NichtWort Leerzeichen KeinLeerzeichen BeliebigesZeichen WortGrenze NichtWortGrenze',
  fr: 'Chiffre NonChiffre Mot NonMot EspaceBlanc NonEspaceBlanc ToutCaractère LimiteMot NonLimiteMot',
  ja: '数字 非数字 単語 非単語 空白文字 非空白文字 任意文字 単語境界 非単語境界',
  ko: '숫자 비숫자 단어 비단어 공백문자 비공백문자 임의문자 단어경계 비단어경계',
};

export function descriptiveName(text: string, language: string): string {
  const names = (NAMES[language] ?? NAMES['en']!).split(' ');
  return names[KEYS.indexOf(text)] ?? text;
}
