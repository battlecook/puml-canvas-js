/**
 * The first activity syntax of PlantUML: `(*) --> "Do this"`, `===bar===` and
 * `if "x" then … else … endif` joined by arrows. Such a diagram is a free graph
 * of rounded boxes, so it is written down as a state diagram.
 */

const END = String.raw`\(\*(?:top)?\)`;
const ARROW = String.raw`(?:[-.]+(?:\[#?[\w,]+\])?(?:left|right|up|down|[lrud])?(?:\[#?[\w,]+\])?[-.]*>)`;
const USES = new RegExp(String.raw`^\s*${END}\s*${ARROW}|${ARROW}\s*(?:\[[^\]]*\]\s*)?${END}\s*$`, 'im');
const NODE = String.raw`(${END}|"[^"]*"(?:\s+as\s+\w+)?|===+\s*[\w ]+?\s*===+|[\w.]+)`;
const FLOW = new RegExp(String.raw`^(?:${NODE}\s*)?(${ARROW})\s*(?:\[([^\]]*)\]\s*)?(.*)$`, 'i');

export const isLegacyActivity = (source: string): boolean => /^\s*@startuml\b/im.test(source) && USES.test(source);

export function legacyToState(source: string): string {
  const out: string[] = [];
  /** Activities by the text or alias they are referred to with. */
  const ids = new Map<string, string>();
  let count = 0;
  let last = '';
  /** Diamonds of the open `if`s. */
  const open: string[] = [];

  const declare = (key: string, line: (id: string) => string): string => {
    const known = ids.get(key);
    if (known) return known;
    const id = `act${count++}`;
    ids.set(key, id);
    out.push(line(id));
    return id;
  };
  const node = (token: string): string => {
    if (/^\(/.test(token)) return '[*]';
    const bar = /^===+\s*(.*?)\s*===+$/.exec(token);
    if (bar) return declare(`=${bar[1]}`, (id) => `state ${id} <<fork>>`);
    const m = /^"([^"]*)"(?:\s+as\s+(\w+))?$/.exec(token);
    const [text, alias] = m ? [m[1]!.trim(), m[2]] : [token, undefined];
    const id = declare(text, (id) => `state "${text}" as ${id}`);
    if (alias) ids.set(alias, id);
    return id;
  };

  for (const raw of source.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (/^else\b/i.test(line)) {
      last = open[open.length - 1] ?? last;
      continue;
    }
    if (/^end\s*if\b/i.test(line)) {
      open.pop();
      continue;
    }
    const flow = FLOW.exec(line);
    const branch = /^if\s+"([^"]*)"\s*(?:then)?\s*(?:\[([^\]]*)\])?$/i.exec(flow ? flow[4]! : line);
    if (branch) {
      const from = flow?.[1] ? node(flow[1]) : last || '[*]';
      const id = `act${count++}`;
      out.push(`state ${id} <<choice>>`, `${from} ${flow?.[2] ?? '-->'} ${id} : ${[flow?.[3], branch[1]].filter(Boolean).join('\\n')}`);
      open.push(id);
      last = id;
      continue;
    }
    const target = flow ? new RegExp(String.raw`^${NODE}\s*$`, 'i').exec(flow[4]!) : null;
    if (flow && target) {
      const from = flow[1] ? node(flow[1]) : last || '[*]';
      const to = node(target[1]!);
      out.push(`${from} ${flow[2]} ${to}${flow[3] ? ` : ${flow[3]}` : ''}`);
      last = to;
      continue;
    }
    const note = /^note\s+(left|right|top|bottom)\s*(:.*)?$/i.exec(line);
    if (note && last && last !== '[*]') out.push(`note ${note[1]} of ${last}${note[2] ? ` ${note[2]}` : ''}`);
    else if (/^partition\b/i.test(line)) out.push(line.replace(/^partition\s+("[^"]*"|\S+)/i, (_, name: string) => `state ${name.startsWith('"') ? name : `"${name}"`} as part${count++}`));
    else {
      out.push(raw);
      if (/^@startuml\b/i.test(line)) out.push('hide empty description');
    }
  }
  return out.join('\n');
}
