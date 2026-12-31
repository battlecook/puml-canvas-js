import type { ChronologyAst, ChronologyEvent } from '../../ast/chronology.js';
import { extractPage } from '../common/page.js';
import { cssColor, stripNonContent } from '../common/source.js';
import { readStyleRules } from '../common/style-block.js';

const EVENT = /^\[(.+?)\]\s+happens\s+(?:(?:on|at)\s+)?(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,3}))?)?)?\s*$/i;
const COLORED = /^\[(.+?)\]\s+is\s+colou?red\s+in\s+(\S+)\s*$/i;

/** `[Name] happens on 2020-02-13 10:11:12`, one event a line. */
export function parseChronology(source: string, styling = source): ChronologyAst {
  const { page, source: body } = extractPage(stripNonContent(source));
  const events: ChronologyEvent[] = [];
  for (const line of body.split('\n').map((l) => l.trim())) {
    const m = EVENT.exec(line);
    if (m) {
      const [y, mo, d, h, mi, s] = m.slice(2, 8).map((v) => Number(v ?? 0)) as [number, number, number, number, number, number];
      const at = Date.UTC(y, mo - 1, d, h, mi, s, Number((m[8] ?? '').padEnd(3, '0')));
      if (Number.isFinite(at)) events.push({ name: m[1]!, at });
      continue;
    }
    const c = COLORED.exec(line);
    const event = c && events.find((e) => e.name === c[1]);
    if (event) event.color = cssColor(c[2]!);
  }
  const styles = readStyleRules(styling);
  const paint = /^\s*skinparam\s+backgroundcolor\s+(\S+)\s*$/im.exec(source)?.[1];
  return {
    kind: 'chronology', title: page.title?.text ?? '', events,
    ...(Object.keys(page).length > 0 ? { page } : {}), ...(styles.length > 0 ? { styles } : {}),
    ...(paint ? { background: cssColor(paint) } : {}),
  };
}
