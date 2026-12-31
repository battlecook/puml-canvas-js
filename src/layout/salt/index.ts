import type { SaltAst, SaltGrid, SaltWidget } from '../../ast/salt.js';
import type { Scene, Shape } from '../../scene/types.js';
import { creoleBlock, ruleShapes, LINE, type CreoleBlock } from '../common/block.js';
import { decoratePage } from '../common/page.js';

const FONT = 12;
const LINE_H = FONT * LINE;
const ORIGIN = 5;
/** Fields, buttons and lists allow this much for a character. */
const CHAR = 8;
const BLACK = '#000';
const FACE = '#EEE';
const MENU = '#DDD';
const GREY = '#888';
const THIN = { stroke: BLACK, strokeWidth: 1 };

interface Item {
  w: number;
  h: number;
  /** `cell` is the width of the column; `over` is drawn on top of everything. */
  draw(x: number, y: number, cell: number, over: Shape[]): Shape[];
}

const label = (text: string): CreoleBlock => creoleBlock(text, { size: FONT, ruleColor: '#AAA' });
const line = (x1: number, y1: number, x2: number, y2: number, stroke = BLACK): Shape =>
  ({ type: 'line', x1, y1, x2, y2, style: { stroke, strokeWidth: 1 } });

/** Number of characters a text shows, an icon counting as two. */
const visible = (text: string): number =>
  [...text.replace(/<[&$:][^>]*>/g, '##').replace(/<U\+\w+>/g, '#').replace(/<[^>]*>/g, '').replace(/(\*\*|\/\/|""|__)(.+?)\1/g, '$2')].length;

export function layoutSalt(ast: SaltAst): Scene {
  const grid = item(ast.grid, ast.pictures);
  const over: Shape[] = [];
  const children = [...grid.draw(ORIGIN, ORIGIN, grid.w, over), ...over];
  // Open lists and menus may hang out of the drawing.
  const [right, bottom] = over.reduce<[number, number]>(
    ([r, b], s) => (s.type === 'rect' ? [Math.max(r, s.x + s.w), Math.max(b, s.y + s.h)] : [r, b]), [ORIGIN + grid.w, ORIGIN + grid.h]);
  return decoratePage({ width: right + 6, height: bottom + 6, background: '#ffffff', children }, ast.page);
}

function item(w: SaltWidget, pictures: SaltAst['pictures']): Item {
  switch (w.kind) {
    case 'text': {
      const t = label(w.text);
      return { w: t.w, h: t.h, draw: (x, y) => t.draw(x, y) };
    }
    case 'empty': case 'span':
      return { w: 0, h: LINE_H, draw: () => [] };
    case 'button': {
      const t = label(w.label.trim());
      const [bw, bh] = [Math.max(t.w, visible(w.label) * CHAR) + 4, t.h + 4];
      return {
        w: bw + 5, h: bh + 5,
        draw: (x, y) => [
          { type: 'rect', x: x + 2.5, y: y + 2.5, w: bw, h: bh, rx: 5, ry: 5, style: { fill: FACE, stroke: BLACK, strokeWidth: 2.5 } },
          ...t.draw(x + 2.5 + (bw - t.w) / 2, y + 4.5),
        ],
      };
    }
    case 'radio': case 'checkbox': {
      const t = label(w.label || ' ');
      const mark = (x: number, y: number): Shape[] => {
        const cy = y + t.h / 2;
        const style = { fill: 'none', stroke: BLACK, strokeWidth: 1.5 };
        if (w.kind === 'radio') {
          return [
            { type: 'circle', cx: x + 7, cy, r: 5, style },
            ...(w.checked ? [{ type: 'circle', cx: x + 7, cy, r: 2, style: { ...style, fill: BLACK } } satisfies Shape] : []),
          ];
        }
        return [
          { type: 'rect', x: x + 2, y: cy - 5, w: 10, h: 10, style },
          ...(w.checked ? [{
            type: 'polygon', points: [[x + 3, cy - 1], [x + 6, cy + 2], [x + 13, cy - 7], [x + 6, cy]], style: { ...style, fill: BLACK },
          } satisfies Shape] : []),
        ];
      };
      return { w: 20 + t.w, h: t.h, draw: (x, y) => [...mark(x, y), ...t.draw(x + 20, y)] };
    }
    case 'textfield': {
      const t = label(w.text || ' ');
      const fw = Math.max(t.w, visible(w.text) * CHAR) + 3;
      return {
        w: fw + 3, h: t.h + 2,
        draw(x, y) {
          const base = y + t.h;
          return [...t.draw(x + 3, y), line(x + 1, base, x + 1 + fw, base), line(x + 1, base - 3, x + 1, base - 1), line(x + 1 + fw, base - 3, x + 1 + fw, base - 1)];
        },
      };
    }
    case 'droplist': {
      const t = label(w.label);
      const items = w.items.map(label);
      const dw = Math.max(t.w + 2, visible(w.label) * CHAR, ...items.map((i) => i.w - 13)) + 15;
      const dh = t.h + 3;
      return {
        w: dw + 1, h: dh + 1,
        draw(x, y, _, over) {
          if (items.length > 0) {
            let at = y + dh;
            over.push({ type: 'rect', x, y: at, w: dw, h: items.reduce((h, i) => h + i.h, 0), style: { fill: FACE, ...THIN } });
            for (const i of items) {
              over.push(...i.draw(x + 2, at));
              at += i.h;
            }
          }
          return [
            { type: 'rect', x, y, w: dw, h: dh, style: { fill: FACE, ...THIN } },
            ...t.draw(x + 2, y + 2),
            line(x + dw - 11, y, x + dw - 11, y + dh),
            { type: 'polygon', points: [[x + dw - 8, y + 6], [x + dw - 2, y + 6], [x + dw - 5, y + 12]], style: { fill: BLACK, ...THIN } },
          ];
        },
      };
    }
    case 'rule': {
      const t = w.label ? label(w.label) : undefined;
      const h = t?.h ?? 6;
      return {
        w: t ? t.w + 16 : 0, h,
        draw(x, y, cell) {
          const [right, cy] = [x + Math.max(cell - 2, 0), y + (t ? h / 2 : 3.5)];
          if (!t) return ruleShapes(w.style, x, right, cy, '#AAA');
          const at = (x + right - t.w) / 2;
          return [...ruleShapes(w.style, x, at - 2, cy, '#AAA'), ...t.draw(at, y), ...ruleShapes(w.style, at + t.w + 2, right, cy, '#AAA')];
        },
      };
    }
    case 'picture': {
      const rows = pictures[w.name];
      if (!rows) {
        const t = label(`«${w.name}»`);
        return { w: t.w, h: t.h, draw: (x, y) => t.draw(x, y) };
      }
      return {
        w: Math.max(0, ...rows.map((r) => r.length)), h: rows.length,
        draw(x, y) {
          const d = rows.flatMap((row, r) => [...row.matchAll(/X+/gi)].map((m) => {
            const [l, t] = [x + m.index, y + r];
            return `M${l} ${t}L${l + m[0].length} ${t}L${l + m[0].length} ${t + 1}L${l} ${t + 1}Z`;
          })).join('');
          return d ? [{ type: 'path', d, style: { fill: BLACK, stroke: 'none' } }] : [];
        },
      };
    }
    case 'grid':
      if (w.frame.startsWith('tree')) return tree(w);
      if (w.frame === 'menu') return menu(w);
      if (w.frame === 'tabs' || w.frame === 'tabs-vertical') return tabs(w);
      return grid(w, pictures);
  }
}

const sum = (n: number[]): number => n.reduce((a, b) => a + b, 0);
/** Running totals, starting at 0. */
const edges = (sizes: number[]): number[] => sizes.reduce((out, s) => [...out, out[out.length - 1]! + s], [0]);

function grid(g: SaltGrid, pictures: SaltAst['pictures']): Item {
  const cells = g.rows.map((row) => row.map((w, c) => {
    let span = 1;
    while (row[c + span]?.kind === 'span') span++;
    return { item: item(w, pictures), span, hidden: w.kind === 'span' && c > 0 };
  }));
  const cols = Array<number>(Math.max(0, ...cells.map((r) => r.length))).fill(0);
  const rowH = cells.map((r) => Math.max(...r.map((c) => c.item.h)) + 2);
  for (const row of cells) row.forEach((c, i) => { if (c.span === 1 && !c.hidden) cols[i] = Math.max(cols[i]!, c.item.w + 2); });
  for (const row of cells) {
    row.forEach((c, i) => {
      const missing = c.item.w + 2 - sum(cols.slice(i, i + c.span));
      if (c.span > 1 && missing > 0) cols[i + c.span - 1]! += missing;
    });
  }
  const title = g.frame === 'group' ? creoleBlock(g.title ?? '', { size: FONT }) : undefined;
  if (title && cols.length > 0) cols[cols.length - 1]! += Math.max(0, title.w + 12 - sum(cols));
  const [xs, ys] = [edges(cols), edges(rowH)];
  const [w, h] = [xs[xs.length - 1]!, ys[ys.length - 1]!];
  const head = title?.h ?? 0;
  const scroll = { v: g.frame === 'scroll' || g.frame === 'scroll-vertical', h: g.frame === 'scroll' || g.frame === 'scroll-horizontal' };

  return {
    w: w + (scroll.v ? 20 : 0), h: h + head * 2 + (scroll.h ? 20 : 0),
    draw(x, top, _, over) {
      const y = top + head;
      const out: Shape[] = [];
      cells.forEach((row, r) => row.forEach((c, i) => {
        if (!c.hidden) out.push(...c.item.draw(x + xs[i]! + 1, y + ys[r]! + 1, xs[i + c.span]! - xs[i]!, over));
      }));
      const frame = top + head / 2;
      if (g.frame === 'box' || g.frame === 'group' || g.frame.startsWith('scroll')) {
        out.push({ type: 'rect', x, y: frame, w, h: y + h - frame, style: { fill: 'none', ...THIN } });
      }
      if (title && g.title) {
        out.push({ type: 'rect', x: x + 6, y: top, w: title.w, h: head, style: { fill: '#FFF', stroke: 'none' } }, ...title.draw(x + 6, top));
      }
      if (g.frame === 'cells' || g.frame === 'rows') for (const at of ys) out.push(line(x, y + at, x + w, y + at));
      if (g.frame === 'columns') for (const at of xs) out.push(line(x + at, y, x + at, y + h));
      if (g.frame === 'cells') {
        out.push(line(x, y, x, y + h), line(x + w, y, x + w, y + h));
        cells.forEach((row, r) => {
          for (let c = 1; c < cols.length; c++) if (!row[c]?.hidden) out.push(line(x + xs[c]!, y + ys[r]!, x + xs[c]!, y + ys[r + 1]!));
        });
      }
      if (scroll.v) out.push(...scrollBar(x + w + 4, y, h, true));
      if (scroll.h) out.push(...scrollBar(x, y + h + 4, w, false));
      return out;
    },
  };
}

function scrollBar(x: number, y: number, length: number, vertical: boolean): Shape[] {
  // Drawn standing; lying down swaps the axes.
  const at = (a: number, b: number): [number, number] => (vertical ? [x + a, y + b] : [x + b, y + a]);
  const [w, h] = vertical ? [15, length] : [length, 15];
  const across = (b: number): Shape => {
    const [p, q] = [at(0, b), at(15, b)];
    return line(p[0], p[1], q[0], q[1]);
  };
  const arrow = (tip: number, base: number): Shape =>
    ({ type: 'polygon', points: [at(7.5, tip), at(10.5, base), at(4.5, base)], style: { fill: BLACK, stroke: 'none' } });
  return [
    { type: 'rect', x, y, w, h, style: { fill: 'none', ...THIN } },
    across(12), across(length - 12), arrow(4, 9), arrow(length - 4, length - 9),
  ];
}

const textOf = (w: SaltWidget | undefined): string =>
  !w ? '' : w.kind === 'text' || w.kind === 'textfield' ? w.text : 'label' in w ? w.label ?? '' : '';

/** The first row is the bar; the others start with the entry they unfold. */
function menu(g: SaltGrid): Item {
  const bar = (g.rows[0] ?? []).map((w) => ({ name: textOf(w), block: label(textOf(w)) }));
  const xs = edges(bar.map((b) => b.block.w + 10));
  return {
    w: xs[xs.length - 1]!, h: LINE_H,
    draw(x, y, cell, over) {
      for (const [parent, ...entries] of g.rows.slice(1)) {
        const i = bar.findIndex((b) => b.name === textOf(parent));
        const left = x + (xs[i] ?? 0);
        const blocks = entries.map((e) => (e.kind === 'text' && /^-+$/.test(e.text) ? undefined : label(textOf(e))));
        const w = Math.max(0, ...blocks.map((b) => b?.w ?? 0));
        let at = y + LINE_H;
        over.push({ type: 'rect', x: left, y: at, w, h: sum(blocks.map((b) => b?.h ?? 5)), style: { fill: MENU, ...THIN } });
        for (const b of blocks) {
          over.push(...(b ? b.draw(left, at) : [line(left, at + 2.5, left + w, at + 2.5)]));
          at += b?.h ?? 5;
        }
      }
      return [
        { type: 'rect', x, y, w: Math.max(cell - 1, xs[xs.length - 1]!), h: LINE_H + 1, style: { fill: MENU, ...THIN } },
        ...bar.flatMap((b, i) => b.block.draw(x + xs[i]!, y)),
      ];
    },
  };
}

function tabs(g: SaltGrid): Item {
  const names = g.rows.flat().map((w) => label(textOf(w)));
  if (g.frame === 'tabs') {
    const xs = edges(names.map((n) => n.w + 15));
    return {
      w: xs[xs.length - 1]!, h: LINE_H,
      draw: (x, y) => names.flatMap((n, i) => {
        const [l, r, b] = [x + xs[i]!, x + xs[i]! + n.w + 5, y + LINE_H];
        return [...n.draw(l + 2, y), line(l, y, l, b), line(l, y, r, y), line(r, y, r, b), line(r, b, r + 10, b)];
      }),
    };
  }
  const w = Math.max(0, ...names.map((n) => n.w));
  const pitch = LINE_H + 15;
  return {
    w, h: names.length * pitch,
    draw: (x, y) => names.flatMap((n, i) => {
      const [t, b] = [y + i * pitch, y + i * pitch + LINE_H + 5];
      return [...n.draw(x, t + 2), line(x, t, x + w, t), line(x, t, x, b), line(x, b, x + w, b), line(x + w, b, x + w, b + 10)];
    }),
  };
}

function tree(g: SaltGrid): Item {
  const rows = g.rows.map((row) => {
    const m = /^(\++)\s*(.*)$/.exec(textOf(row[0]));
    return { level: m?.[1]!.length ?? 1, cells: [m ? m[2]! : textOf(row[0]), ...row.slice(1).map(textOf)].map(label) };
  });
  const cols = Array.from({ length: Math.max(0, ...rows.map((r) => r.cells.length)) },
    (_, c) => Math.max(0, ...rows.map((r) => (r.cells[c]?.w ?? 0) + (c === 0 ? r.level * 10 : 5))) + 5);
  const [xs, ys] = [edges(cols), edges(rows.map((r) => Math.max(...r.cells.map((c) => c.h))))];
  const [w, h] = [xs[xs.length - 1]!, ys[ys.length - 1]!];
  return {
    w: Math.max(0, w - 2), h,
    draw(x, y) {
      const out = rows.flatMap((r, i) => r.cells.flatMap((c, k) => c.draw(x + xs[k]! + (k === 0 ? r.level * 10 : 5), y + ys[i]!)));
      const mid = (i: number): number => y + (ys[i]! + ys[i + 1]!) / 2;
      rows.forEach((r, i) => {
        const next = rows.findIndex((o, j) => j > i && o.level <= r.level);
        const kids = rows.flatMap((o, j) => (j > i && (next < 0 || j < next) && o.level === r.level + 1 ? [j] : []));
        if (kids.length === 0) return;
        const cx = x + r.level * 10 - 6;
        out.push(
          { type: 'rect', x: cx - 1, y: mid(i) - 1, w: 2, h: 2, style: { fill: 'none', stroke: GREY, strokeWidth: 1 } },
          line(cx, mid(i) + 2, cx, mid(kids[kids.length - 1]!), GREY),
          // A child with a marker of its own has it at the end of the line.
          ...kids.map((k) => line(cx, mid(k), cx + ((rows[k + 1]?.level ?? 0) > rows[k]!.level ? 9 : 8), mid(k), GREY)),
        );
      });
      const all = g.frame === 'tree-cells';
      if (all || g.frame === 'tree-rows') for (const at of ys) out.push(line(x, y + at, x + w, y + at, GREY));
      if (all || g.frame === 'tree-columns') for (const at of xs) out.push(line(x + at, y, x + at, y + h, GREY));
      if (g.frame === 'tree-box') out.push({ type: 'rect', x, y, w, h, style: { fill: 'none', stroke: GREY, strokeWidth: 1 } });
      return out;
    },
  };
}
