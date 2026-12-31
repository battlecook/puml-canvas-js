/**
 * Gantt diagrams. Lines about tasks are sentences: a task in brackets followed
 * by statements joined with `and`, in any order. `then` starts a sentence about
 * a task that follows the one before.
 */
import type {
  GanttAst, GanttDuration, GanttLink, GanttMoment, GanttRange, GanttTask, WeekdayName,
} from '../../ast/gantt.js';
import { extractPage } from '../common/page.js';
import { cssColor, expandNewlines, stripNonContent } from '../common/source.js';
import { readStyleRules } from '../common/style-block.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAY = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const DATE = String.raw`(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${MONTHS.join('|')}),?\s+\d{4})`;
const RANGE = String.raw`(?:the\s+)?(${DATE})(?:\s+to\s+(?:the\s+)?(${DATE}))?`;
const SPAN = String.raw`\d+\s+(?:working\s+)?(?:day|week|month)s?(?:\s+and\s+\d+\s+(?:working\s+)?(?:day|week|month)s?)*`;
const COLOR = String.raw`(#?\w+(?:[/\\|-]#?\w+)?)`;

const re = (source: string): RegExp => new RegExp(source, 'i');

const DAYS_CLOSED = re(String.raw`^(${WEEKDAY})s?\s+(?:is|are)\s+(closed?|open(?:ed)?)$`);
const DAYS_ARE = re(String.raw`^${RANGE}\s+(?:is|are)\s+(?:(closed?)|(open(?:ed)?)|colou?red\s+in\s+${COLOR}|named\s+\[(.+)\])$`);
const PROJECT = re(String.raw`^(?:the\s+)?project\s+starts?\s+(?:(?:on|at)\s+)?(?:the\s+)?(${DATE})$`);
const SCALE = /^(?:print|project)\s*scale\s+(daily|weekly|monthly|quarterly|yearly)(?:\s+zoom\s+([\d.]+))?(.*)$/i;
const WEEK_RULE = re(String.raw`^weeks?\s+starts?\s+(?:on\s+)?(${WEEKDAY})(?:\s+and\s+must\s+have\s+at\s+least\s+(\d)\s+days?)?$`);
const PRINT = re(String.raw`^print\s+between\s+(?:the\s+)?(${DATE})\s+and\s+(?:the\s+)?(${DATE})$`);
const TODAY = re(String.raw`^today\s+is\s+(?:(?:the\s+)?(${DATE})|(\d+)\s+days?\s+after\s+start|(?=colou?red))(?:(?:\s+and\s+is\s+)?colou?red\s+in\s+${COLOR})?$`);
const OFF = re(String.raw`^\{([^}]+)\}\s+is\s+(?:off|on)\s+(?:on\s+)?${RANGE}$`);
const MARKER = /^separator\s+just\s+(.+)$/i;
const SEPARATOR = /^--+\s*(.*?)\s*--+$/;
const LINK = /^\[(.+?)\]\s*-+(?:\[([^\]]+)\]-*)?>\s*\[(.+?)\]$/;
const SUBJECT = /^(then\s+)?\[((?:[^[\]]|\[\[[^\]]*\]\])+)\](?:\s+as\s+\[([^\]]+)\])?\s*(.*)$/i;
const LINK_STYLE = /^\s+with\s+([\w#\s]+?)\s+link\b/i;

/** Longest task or gap that is taken as written. */
const LONGEST = 20000;

function isoDate(text: string): string {
  const digits = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text);
  const words = /(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+),?\s+(\d{4})$/i.exec(text);
  const [y, m, d] = digits ? [digits[1], digits[2], digits[3]] : [words![3], MONTHS.indexOf(words![2]!.toLowerCase()) + 1, words![1]];
  // Days past the end of a month run into the next one.
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).toISOString().slice(0, 10);
}

const range = (from: string, to: string | undefined): GanttRange => ({ from: isoDate(from), to: isoDate(to ?? from) });

function duration(text: string): GanttDuration {
  let [days, weeks] = [0, 0];
  for (const [, n, unit] of text.matchAll(/(\d+)\s+(?:working\s+)?(day|week|month)/gi)) {
    if (/week/i.test(unit!)) weeks += Number(n);
    else days += Number(n) * (/month/i.test(unit!) ? 30 : 1);
  }
  weeks = Math.min(weeks, LONGEST / 7);
  return { days: Math.min(days, LONGEST), ...(weeks ? { weeks } : {}) };
}

const colors = (text: string): { color: string; lineColor?: string } => {
  const [fill, line] = text.split(/[/\\|-]/);
  return { color: cssColor(fill!), ...(line ? { lineColor: cssColor(line) } : {}) };
};

function linkStyle(text: string | undefined): Pick<GanttLink, 'color' | 'line'> {
  const out: Pick<GanttLink, 'color' | 'line'> = {};
  for (const word of (text ?? '').split(/[\s,;]+/).filter(Boolean)) {
    if (/^(?:dashed|dotted|bold)$/i.test(word)) out.line = word.toLowerCase() as 'bold';
    else if (!/^(?:solid|plain)$/i.test(word)) out.color = cssColor(word);
  }
  return out;
}

export function parseGantt(source: string, styling = source): GanttAst {
  const { page, source: text } = extractPage(stripNonContent(source, { keepStyle: true }));
  const ast: GanttAst = {
    kind: 'gantt', title: page.title?.text ?? '', startDate: '', calendar: 'daily', closedDays: [], closedRanges: [], openRanges: [],
    coloredRanges: [], namedRanges: [], resourcesOff: [], tasks: [], links: [], separators: [], markers: [],
    styles: readStyleRules(styling),
  };
  if (Object.keys(page).length > 0) ast.page = page;

  const byId = new Map<string, GanttTask>();
  const byName = new Map<string, string>();
  let last: GanttTask | undefined;

  const idOf = (label: string): string => (byId.has(label.trim()) ? label.trim() : byName.get(label.trim()) ?? label.trim());
  const task = (label: string, alias?: string): GanttTask => {
    const id = alias?.trim() ?? idOf(label);
    let t = byId.get(id);
    if (!t) {
      t = { id, name: expandNewlines(label.trim()), isMilestone: false, starts: [], ends: [] };
      byId.set(id, t);
      if (!byName.has(label.trim())) byName.set(label.trim(), id);
      ast.tasks.push(t);
    }
    return t;
  };

  /** A moment at the start of a text, and how much of the text it took. */
  const moment = (s: string): { at: GanttMoment; length: number } | null => {
    const lead = /^(?:(?:at|on|the)\s+)*/i.exec(s)![0].length;
    const body = s.slice(lead);
    const found = (m: RegExpExecArray, at: GanttMoment) => ({ at, length: lead + m[0].length });
    let m = re(`^${DATE}`).exec(body);
    if (m) return found(m, { date: isoDate(m[0]) });
    if ((m = /^D\s*\+\s*(\d+)/i.exec(body))) return found(m, { day: Math.min(Number(m[1]), LONGEST) });
    const edge = String.raw`\[([^\]]+)\]\s*(?:'s|’s)?\s+(start|end)`;
    if ((m = re(`^${edge}`).exec(body))) return found(m, { task: idOf(m[1]!), edge: m[2]!.toLowerCase() as 'end' });
    if ((m = re(String.raw`^(${SPAN})\s+(after|before)\s+(?:${edge}|(?:the\s+)?(?:project(?:'s)?\s+)?start)`).exec(body))) {
      const shift = {
        ...duration(m[1]!), ...(/before/i.test(m[2]!) ? { before: true } : {}), ...(/working/i.test(m[1]!) ? { working: true } : {}),
      };
      return found(m, m[3] ? { task: idOf(m[3]), edge: m[4]!.toLowerCase() as 'end', shift } : { day: 0, shift });
    }
    return null;
  };

  const join = (t: GanttTask, toEdge: 'start' | 'end', at: GanttMoment, style: string | undefined): void => {
    if (at.task && !t.isMilestone) ast.links.push({ from: at.task, fromEdge: at.edge!, to: t.id, toEdge, ...linkStyle(style) });
  };

  /** Read one statement about a task; returns what is left of the sentence. */
  const statement = (t: GanttTask, s: string): string | null => {
    let m: RegExpExecArray | null;
    const rest = (n: number): string => s.slice(n);
    if ((m = /^on((?:\s*(?:\bon\s*)?\{[^}]*\})+)/i.exec(s))) {
      for (const [, body] of m[1]!.matchAll(/\{([^}]*)\}/g)) {
        const part = /^(.*?)(?:\s*:\s*(\d+)\s*%?)?$/.exec(body!.trim())!;
        (t.resources ??= []).push({ name: part[1]!, ...(part[2] ? { percent: Number(part[2]) } : {}) });
      }
      return rest(m[0].length);
    }
    if ((m = /^requires\s+(\d+)\s+(?:people|persons?)\b/i.exec(s))) {
      t.people = Number(m[1]);
      return rest(m[0].length);
    }
    if ((m = re(`^(?:requires|lasts)\\s+(${SPAN})\\b`).exec(s))) {
      t.duration = duration(m[1]!);
      return rest(m[0].length);
    }
    if ((m = /^(starts|ends|happens)\s+(?:just\s+)?/i.exec(s))) {
      const verb = m[1]!.toLowerCase();
      const when = moment(rest(m[0].length));
      if (!when) return null;
      const after = rest(m[0].length + when.length);
      const style = LINK_STYLE.exec(after);
      if (verb === 'happens') t.isMilestone = true;
      const toEdge = verb === 'ends' ? 'end' : 'start';
      t[toEdge === 'end' ? 'ends' : 'starts'].push(when.at);
      join(t, toEdge, when.at, style?.[1]);
      return after.slice(style?.[0].length ?? 0);
    }
    if ((m = /^occurs\s+from\s+\[([^\]]+)\]\s+to\s+\[([^\]]+)\]/i.exec(s))) {
      const [from, to]: GanttMoment[] = [{ task: idOf(m[1]!), edge: 'start' }, { task: idOf(m[2]!), edge: 'end' }];
      t.starts.push(from!);
      t.ends.push(to!);
      join(t, 'start', from!, undefined);
      join(t, 'end', to!, undefined);
      return rest(m[0].length);
    }
    if ((m = re(`^(?:is\\s+)?colou?red\\s+in\\s+${COLOR}`).exec(s))) {
      Object.assign(t, colors(m[1]!));
      return rest(m[0].length);
    }
    if ((m = /^is\s+(\d+)\s*%\s*(?:completed?|done)?/i.exec(s))) {
      t.completed = Math.min(100, Number(m[1]));
      return rest(m[0].length);
    }
    if ((m = /^is\s+deleted\b/i.exec(s))) {
      t.deleted = true;
      return rest(m[0].length);
    }
    if ((m = /^displays?\s+on\s+(?:the\s+)?same\s+row\s+as\s+\[([^\]]+)\]/i.exec(s))) {
      t.sameRowAs = idOf(m[1]!);
      return rest(m[0].length);
    }
    if ((m = /^links?\s+to\s+\[\[\s*(\S+?)\s*(?:\s[^\]]*)?\]\]/i.exec(s))) {
      t.url = m[1]!;
      return rest(m[0].length);
    }
    if ((m = re(String.raw`^pauses?\s+on\s+(?:(${WEEKDAY})s?|${RANGE})`).exec(s))) {
      if (m[1]) (t.pauses ??= []).push(m[1].toLowerCase());
      else {
        const { from, to } = range(m[2]!, m[3]);
        const end = Date.parse(to);
        for (let at = Date.parse(from), n = 0; at <= end && n < LONGEST; at += 86400000, n++) {
          (t.pauses ??= []).push(new Date(at).toISOString().slice(0, 10));
        }
      }
      return rest(m[0].length);
    }
    return null;
  };

  const sentence = (line: string): boolean => {
    const m = SUBJECT.exec(line);
    if (!m) return false;
    const before = last;
    const t = task(m[2]!, m[3]);
    if (m[1] && before && before !== t) {
      t.starts.push({ task: before.id, edge: 'end' });
      ast.links.push({ from: before.id, fromEdge: 'end', to: t.id, toEdge: 'start' });
    }
    let rest = m[4]!;
    while (rest) {
      const next = statement(t, rest);
      if (next === null) {
        // Skip to the next statement that can be read.
        const skip = /\s+and\s+/i.exec(rest);
        if (!skip) break;
        rest = rest.slice(skip.index + skip[0].length);
      } else rest = next.replace(/^\s*(?:,\s*)?(?:and\s+)?/i, '');
    }
    if (!/^(?:is|displays?|links?|pauses?)\s/i.test(m[4]!)) last = t;
    return true;
  };

  const lines = text.split(/\r\n|\r|\n/);
  const late = lines.reduce((n, l, i) => (/<style>/i.test(l) ? i : n), -1);
  let note: string[] | null = null;
  let styled = false;
  lines.forEach((raw, at) => {
    const line = raw.trim();
    if (note) {
      if (/^end\s*note$/i.test(line)) {
        if (last) last.note = [last.note, ...note].filter((l) => l !== undefined).join('\n');
        note = null;
      } else if (!line.startsWith("'")) note.push(line);
      return;
    }
    if (/^<style>/i.test(line)) styled = true;
    if (styled) {
      if (/<\/style>/i.test(line)) styled = false;
      return;
    }
    if (!line || line.startsWith('@')) return;

    let m: RegExpExecArray | null;
    if ((m = /^note\s+\w+(?:\s+of\s+\[[^\]]+\])?(?:\s*:\s*(.+))?$/i.exec(line))) {
      if (m[1] && last) last.note = expandNewlines(m[1]);
      else note = [];
    } else if ((m = LINK.exec(line)) && !m[1]!.includes(']')) {
      const [from, to] = [task(m[1]!), task(m[3]!)];
      to.starts.push({ task: from.id, edge: 'end' });
      ast.links.push({ from: from.id, fromEdge: 'end', to: to.id, toEdge: 'start', ...linkStyle(m[2]) });
      last = to;
    } else if (SUBJECT.test(line)) {
      for (const part of line.split(/\s+(?=then\s+\[)/i)) sentence(part);
    } else if ((m = SEPARATOR.exec(line))) {
      ast.separators.push({
        text: expandNewlines(m[1]!), after: ast.tasks.length,
        ...(at < late ? { styles: readStyleRules(lines.slice(0, at).join('\n')) } : {}),
      });
    } else if ((m = MARKER.exec(line))) {
      const when = moment(m[1]!);
      if (when) ast.markers.push(when.at);
    } else if ((m = PROJECT.exec(line))) ast.startDate = isoDate(m[1]!);
    else if ((m = SCALE.exec(line))) {
      ast.calendar = m[1]!.toLowerCase() as 'daily';
      if (Number(m[2]) > 0) ast.zoom = Math.min(Number(m[2]), 50);
      const from = /numbering\s+from\s+(-?\d+)/i.exec(m[3]!);
      if (from) ast.weeks = { from: Number(from[1]) };
      else if (/calendar\s+date/i.test(m[3]!)) ast.weeks = { dates: true };
    } else if ((m = WEEK_RULE.exec(line))) {
      ast.weekRule = { first: m[1]!.toLowerCase() as WeekdayName, minDays: Math.min(7, Math.max(1, Number(m[2] ?? 4))) };
    } else if ((m = PRINT.exec(line))) ast.print = range(m[1]!, m[2]);
    else if ((m = DAYS_CLOSED.exec(line))) {
      const day = m[1]!.toLowerCase() as WeekdayName;
      ast.closedDays = ast.closedDays.filter((d) => d !== day);
      if (/^close/i.test(m[2]!)) ast.closedDays.push(day);
    } else if ((m = TODAY.exec(line))) {
      ast.today = {
        ...(m[1] ? { date: isoDate(m[1]) } : m[2] ? { day: Number(m[2]) } : { date: new Date().toISOString().slice(0, 10) }),
        ...(m[3] ? { color: colors(m[3]).color } : {}),
      };
    } else if ((m = DAYS_ARE.exec(line))) {
      const days = range(m[1]!, m[2]);
      if (m[3]) ast.closedRanges.push(days);
      else if (m[4]) ast.openRanges.push(days);
      else if (m[5]) ast.coloredRanges.push({ ...days, color: colors(m[5]).color });
      else ast.namedRanges.push({ ...days, label: m[6]! });
    } else if ((m = OFF.exec(line))) ast.resourcesOff.push({ name: m[1]!.trim(), ...range(m[2]!, m[3]) });
    else if (/^hide\s+footbox$/i.test(line)) ast.hideFootbox = true;
    else if (/^hide\s+ress?ources?\s+names?$/i.test(line)) ast.hideResourceNames = true;
    else if (/^hide\s+ress?ources?\s+footbox$/i.test(line)) ast.hideResourceFootbox = true;
    else if ((m = /^language\s+([a-z]{2,3}(?:-\w+)?)$/i.exec(line))) ast.language = m[1]!;
    else if ((m = /^skinparam\s+backgroundcolor\s+(\S+)$/i.exec(line))) ast.background = cssColor(m[1]!);
  });
  return ast;
}
