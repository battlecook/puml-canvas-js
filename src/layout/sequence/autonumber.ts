import type { SequenceStatement } from '../../ast/sequence.js';

/**
 * Text of every message, note and reference with `autonumber` applied:
 * messages get their number in front, notes and texts have `%autonumber%`
 * replaced. Indexed like `stmts`.
 */
export function numberedTexts(stmts: SequenceStatement[]): string[] {
  let enabled = false;
  let levels: number[] = [];
  let step = 1;
  let format: string | undefined;
  let last = '';
  const insert = (text: string, value: string): string => text.replace(/%autonumber%/g, value);
  const trimLines = (text: string): string => text.split('\n').map((l) => l.trimStart()).join('\n');

  return stmts.map((s) => {
    switch (s.type) {
      case 'autonumber':
        if (s.mode === 'stop') enabled = false;
        else if (s.mode === 'inc') {
          const at = s.incLevel ?? 0;
          levels = levels.map((n, i) => (i < at ? n : i === at ? n + 1 : 1));
        } else {
          enabled = true;
          if (s.mode === 'set') [levels, step, format] = [s.start ? [...s.start] : [1], s.step ?? 1, s.format];
          else [step, format] = [s.step ?? step, s.format ?? format];
        }
        return '';
      case 'message': {
        if (!enabled || levels.length === 0) return insert(s.text, last);
        last = levels.join('.');
        const prefix = format === undefined ? `**${last}**`
          : closeOpenTags(format.replace(/0+|#+/g, (run) =>
            (levels.length > 1 ? last : String(levels[0]).padStart(run.length, '0'))));
        levels[levels.length - 1]! += step;
        return `${prefix} ${insert(s.text, last)}`;
      }
      case 'note': return insert(trimLines(s.text), last);
      case 'ref': return trimLines(s.text);
      default: return '';
    }
  });
}

/** Close `<b>`, `<font …>` … left open, so the message text stays plain. */
function closeOpenTags(s: string): string {
  const open: string[] = [];
  for (const m of s.matchAll(/<\s*(\/?)([A-Za-z]+)[^>]*>/g)) {
    const tag = m[2]!.toLowerCase();
    if (!m[1]) open.push(tag);
    else if (open.includes(tag)) open.splice(open.lastIndexOf(tag), 1);
  }
  return s + open.reverse().map((t) => `</${t}>`).join('');
}
