import type { EbnfAst, RegexAst } from '../../ast/grammar.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { resolveStyle, type StyleRule } from '../../parser/common/style-block.js';
import { creoleBlock, LINE } from '../common/block.js';
import { decoratePage } from '../common/page.js';
import { emptyTree, pageColor } from '../tree/node.js';
import { descriptiveName } from './names.js';
import { buildRail, label, noteBox, type RailLook } from './rail.js';

const INK = '#181818';
const PAGE = 10;
/** Where the track of a rule starts, after its circle. */
const LEAD = 30;

function lookOf(kind: 'ebnf' | 'regex', rules: StyleRule[]): RailLook {
  const tags = [`${kind}diagram`, kind];
  const style = resolveStyle(rules, { tags });
  const note = resolveStyle(rules.filter((r) => r.selectors.includes('note')), { tags: [...tags, 'note'] });
  const stroke = style.stroke ?? INK;
  return {
    stroke, width: style.strokeWidth ?? (kind === 'ebnf' ? 1.5 : 1), text: style.text ?? '#000', fill: style.fill ?? '#F1F1F1',
    size: style.fontSize ?? 14, ...(style.fontFamily ? { family: style.fontFamily } : {}),
    note: { fill: note.fill ?? '#FEFFDD', stroke: note.stroke ?? stroke, text: note.text ?? style.text ?? '#000' },
  };
}

/** Every drawing has this much around it, titles included. */
const MARGIN = { before: 10, after: 10 };

export function layoutEbnf(ast: EbnfAst): Scene {
  if (ast.items.length === 0) return emptyTree('ebnf');
  const rules = ast.styles ?? [];
  const look = lookOf('ebnf', rules);
  const rail: Style = { stroke: look.stroke, strokeWidth: look.width };
  const shapes: Shape[] = [];
  let y = PAGE;
  let right = 0;
  for (const item of ast.items) {
    if (item.kind === 'note') {
      const note = noteBox(item.text, look);
      shapes.push(...note.draw(PAGE, y + 5));
      right = Math.max(right, PAGE + note.w);
      y += note.h + 20;
      continue;
    }
    const name = creoleBlock(item.name, {
      size: look.size, bold: true, color: look.text, linesOnly: true, ...(look.family ? { family: look.family } : {}),
    });
    shapes.push(...name.draw(PAGE, y));
    right = Math.max(right, PAGE + name.w);
    y += name.h + 10;
    if (!item.expr) {
      const h = look.size * LINE;
      shapes.push(label('Syntax error!', PAGE, y + h / 2, look));
      right = Math.max(right, PAGE + 100);
      y += h + 15;
      continue;
    }
    const empty = item.expr.type === 'empty';
    const track = buildRail(item.expr, look);
    y += empty ? 4 : track.up;
    const from = PAGE + LEAD;
    const to = from + track.w;
    shapes.push(
      ...track.draw(from, y),
      { type: 'circle', cx: PAGE + 4, cy: y, r: 4, style: { fill: 'none', stroke: look.stroke, strokeWidth: 2 } },
      { type: 'circle', cx: to + LEAD, cy: y, r: 4, style: { fill: look.stroke, stroke: look.stroke, strokeWidth: 1 } },
      { type: 'line', x1: PAGE + 8, y1: y, x2: from, y2: y, style: rail },
      { type: 'line', x1: to, y1: y, x2: to + LEAD - 4, y2: y, style: rail },
      { type: 'polygon', points: [[to + 11, y - 3], [to + 17, y], [to + 11, y + 3]], style: { fill: look.stroke, stroke: 'none' } },
    );
    right = Math.max(right, to + LEAD + 4);
    y += (empty ? 4 : track.down) + 15;
  }
  return decoratePage({
    width: right + PAGE, height: y + PAGE - 5, background: pageColor(rules, 'ebnf', ast.background), children: shapes,
  }, ast.page, MARGIN);
}

export function layoutRegex(ast: RegexAst): Scene {
  const rules = ast.styles ?? [];
  const background = pageColor(rules, 'regex', ast.background);
  const look = lookOf('regex', rules);
  if (!ast.expr) {
    if (!ast.pattern) return emptyTree('regex');
    const lines = [ast.pattern.replace(/\n/g, ''), `Error parsing: ${ast.parseError}`];
    return decoratePage({
      width: Math.max(...lines.map((l) => l.length)) * 8.5 + 30, height: 70, background,
      children: lines.map((text, i) => label(text, 15, 24 + i * 22, look, { family: 'monospace', color: i === 0 ? look.text : '#A00' })),
    }, ast.page, MARGIN);
  }
  const { names } = ast;
  const track = buildRail(ast.expr, { ...look, ...(names ? { nameOf: (t: string) => descriptiveName(t, names) } : {}) });
  const pad = 15;
  return decoratePage({
    width: track.w + pad * 2, height: track.up + track.down + pad * 2, background,
    children: track.draw(pad, pad + track.up),
  }, ast.page, MARGIN);
}
