/** Labels: plain text, the fields of a record, and the tables of HTML-like ones. */
import type { DotHtml } from '../../ast/dot.js';
import type { Shape, Style } from '../../scene/types.js';
import { colorOf, fillOf, fontOf, lineHeight, textShape, widthOf, type Font, type Rect } from './look.js';

export interface Label {
  w: number;
  h: number;
  /** Fills `at`, which may be larger than the label. */
  draw(at: Rect): Shape[];
  /** Parts an edge may end on. */
  ports?(at: Rect): Map<string, Rect>;
}

type Align = 'l' | 'n' | 'r';

/** `\N`, `\G`, `\E` … by what they stand for. */
export const expand = (text: string, names: Record<string, string>): string =>
  text.replace(/\\([A-Z])/g, (all, key: string) => names[key] ?? all);

/** Lines end with `\n`, or with `\l` and `\r` when they are not centred. */
function splitLines(text: string): Array<{ text: string; align: Align }> {
  const lines: Array<{ text: string; align: Align }> = [];
  let line = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const next = text[i + 1];
    if (c === '\n' || (c === '\\' && (next === 'n' || next === 'l' || next === 'r'))) {
      lines.push({ text: line, align: c === '\n' ? 'n' : next as Align });
      line = '';
      if (c === '\\') i++;
    } else if (c === '\\' && next !== undefined) line += text[++i]!;
    else if (c !== '\r') line += c;
  }
  if (line || lines.length === 0) lines.push({ text: line, align: 'n' });
  return lines.map((l) => ({ ...l, text: entities(l.text) }));
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', larr: '←', rarr: '→', uarr: '↑', darr: '↓',
  harr: '↔', middot: '·', bull: '•', hellip: '…', ndash: '–', mdash: '—', times: '×', deg: '°', alpha: 'α', beta: 'β', gamma: 'γ', lambda: 'λ', pi: 'π',
};
const entities = (text: string): string => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
  if (name) return NAMED[name] ?? all;
  const code = dec ? Number(dec) : parseInt(hex!, 16);
  return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
});

export function textLabel(text: string, font: Font): Label {
  const lines = splitLines(text);
  const lh = lineHeight(font);
  const w = Math.max(...lines.map((l) => widthOf(l.text, font)));
  const h = text === '' ? 0 : lines.length * lh;
  return {
    w, h,
    draw: (at) => lines.flatMap((l, i) => {
      if (!l.text.trim()) return [];
      const y = at.y + (at.h - h) / 2 + (i + 0.5) * lh;
      const x = at.x + at.w / 2 + (l.align === 'l' ? -w / 2 : l.align === 'r' ? w / 2 : 0);
      return [textShape(l.text, x, y, font, l.align === 'l' ? 'start' : l.align === 'r' ? 'end' : 'middle')];
    }),
  };
}

const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });

/** `{ a | <port> b } | c`: braces turn the direction. */
export function recordLabel(source: string, font: Font, across: boolean, line: Style): Label {
  let at = 0;
  const fields = (turned: boolean): Label => {
    const parts: Label[] = [];
    let [text, port, inner] = ['', '', undefined as Label | undefined];
    const close = (): void => {
      const own = inner ?? textLabel(text.trim(), font);
      const pad = inner ? 0 : 1;
      const name = port;
      parts.push({
        w: own.w + 16 * pad, h: own.h + 8 * pad, draw: own.draw,
        ports: (r) => new Map([...(own.ports?.(r) ?? []), ...(name ? [[name, r] as const] : [])]),
      });
      [text, port, inner] = ['', '', undefined];
    };
    while (at < source.length && source[at] !== '}') {
      const c = source[at++]!;
      if (c === '|') close();
      else if (c === '{') {
        inner = fields(!turned);
        at++;
      } else if (c === '<') {
        const end = source.indexOf('>', at);
        port = source.slice(at, end < 0 ? undefined : end).trim();
        at = end < 0 ? source.length : end + 1;
      } else if (c === '\\' && at < source.length) {
        const next = source[at++]!;
        text += /[nlr\\]/.test(next) ? c + next : next === ' ' ? '\u00a0' : next;
      } else text += /\s/.test(c) ? ' ' : c;
    }
    close();
    const total = (key: 'w' | 'h'): number => parts.reduce((s, p) => s + p[key], 0);
    const most = (key: 'w' | 'h'): number => Math.max(...parts.map((p) => p[key]));
    const [w, h] = turned ? [most('w'), total('h')] : [total('w'), most('h')];
    const cells = (r: Rect): Rect[] => {
      const extra = (turned ? r.h - h : r.w - w) / parts.length;
      let pos = turned ? r.y : r.x;
      return parts.map((p) => {
        const size = (turned ? p.h : p.w) + extra;
        const cell = turned ? { x: r.x, y: pos, w: r.w, h: size } : { x: pos, y: r.y, w: size, h: r.h };
        pos += size;
        return cell;
      });
    };
    return {
      w, h,
      draw: (r) => cells(r).flatMap((c, i): Shape[] => [
        ...(i > 0 ? [{ type: 'line', x1: c.x, y1: c.y, x2: turned ? c.x + c.w : c.x, y2: turned ? c.y : c.y + c.h, style: line } satisfies Shape] : []),
        ...parts[i]!.draw(c),
      ]),
      ports: (r) => new Map(cells(r).flatMap((c, i) => [...parts[i]!.ports!(c)])),
    };
  };
  return fields(across);
}

/* HTML-like labels */

interface Tag { name: string; attrs: Record<string, string>; children: Array<Tag | string> }

function parseTags(html: string): Tag {
  const root: Tag = { name: '', attrs: {}, children: [] };
  const open = [root];
  for (const [token] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<[^>]*>|[^<]+/g)) {
    const top = open[open.length - 1]!;
    const m = /^<(\/?)\s*([\w-]+)([\s\S]*?)(\/?)>$/.exec(token);
    if (!m) {
      top.children.push(token);
      continue;
    }
    const name = m[2]!.toLowerCase();
    if (m[1]) {
      const at = open.map((t) => t.name).lastIndexOf(name);
      if (at > 0) open.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of m[3]!.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g)) attrs[a[1]!.toLowerCase()] = entities(a[2] ?? a[3] ?? a[4] ?? '');
    const tag: Tag = { name, attrs, children: [] };
    top.children.push(tag);
    if (!m[4] && !/^(?:br|img|hr|vr)$/.test(name)) open.push(tag);
  }
  return root;
}

interface Run { text: string; font: Font; under?: boolean; strike?: boolean; shift?: number }
interface Line { runs: Run[]; align: string }

export function htmlLabel(source: DotHtml, font: Font): Label {
  return content(parseTags(source.html), font, 'center');
}

function content(tag: Tag, font: Font, align: string): Label {
  const lines: Line[] = [{ runs: [], align }];
  let table: Label | undefined;
  const visit = (node: Tag | string, look: Omit<Run, 'text'>): void => {
    if (typeof node === 'string') {
      const text = entities(node.replace(/\s+/g, ' '));
      const line = lines[lines.length - 1]!;
      if (text.trim() || (text && line.runs.length > 0)) line.runs.push({ ...look, text: line.runs.length === 0 ? text.trimStart() : text });
      return;
    }
    const f = look.font;
    if (node.name === 'table') {
      table = tableLabel(node, f);
      return;
    }
    if (node.name === 'br') {
      const side = node.attrs['align']?.toLowerCase();
      if (side) lines[lines.length - 1]!.align = side;
      lines.push({ runs: [], align });
      return;
    }
    const a = node.attrs;
    const small = { ...f, size: f.size * 0.7 };
    const next: Omit<Run, 'text'> = {
      b: { ...look, font: { ...f, bold: true } }, i: { ...look, font: { ...f, italic: true } },
      u: { ...look, under: true }, s: { ...look, strike: true },
      sub: { ...look, font: small, shift: f.size * 0.2 }, sup: { ...look, font: small, shift: -f.size * 0.3 },
      font: {
        ...look,
        font: {
          ...f, ...(a['color'] ? { color: colorOf(a['color']) } : {}), ...(Number(a['point-size']) > 0 ? { size: Number(a['point-size']) } : {}),
          ...(a['face'] ? { family: fontOf({}, a['face']).family } : {}),
        },
      },
    }[node.name] ?? look;
    for (const child of node.children) visit(child, next);
  };
  for (const child of tag.children) visit(child, { font });
  if (table) return table;
  if (lines.length > 1 && lines[lines.length - 1]!.runs.length === 0) lines.pop();
  const rows = lines.map((l) => {
    const last = l.runs[l.runs.length - 1];
    if (last) last.text = last.text.trimEnd() || last.text;
    return {
      ...l, w: l.runs.reduce((s, r) => s + widthOf(r.text, r.font), 0), h: Math.max(...(l.runs.length ? l.runs : [{ font }]).map((r) => lineHeight(r.font))),
    };
  });
  const w = Math.max(...rows.map((r) => r.w));
  const h = rows.reduce((s, r) => s + r.h, 0);
  return {
    w, h,
    draw: (at) => {
      let y = at.y + (at.h - h) / 2;
      return rows.flatMap((row) => {
        let x = row.align === 'left' ? at.x : row.align === 'right' ? at.x + at.w - row.w : at.x + (at.w - row.w) / 2;
        const middle = y + row.h / 2;
        y += row.h;
        return row.runs.flatMap((r) => {
          const [from, width] = [x, widthOf(r.text, r.font)];
          x += width;
          const rule = (dy: number): Shape =>
            ({ type: 'line', x1: from, y1: middle + dy, x2: from + width, y2: middle + dy, style: { stroke: r.font.color, strokeWidth: 1 } });
          return [
            ...(r.text.trim() ? [textShape(r.text, from, middle + (r.shift ?? 0), r.font)] : []),
            ...(r.under ? [rule(r.font.size * 0.45)] : []), ...(r.strike ? [rule(0)] : []),
          ];
        });
      });
    },
  };
}

interface Cell { label: Label; attrs: Record<string, string>; row: number; col: number; rows: number; cols: number; pad: number; border: number; w: number; h: number }

function tableLabel(table: Tag, font: Font): Label {
  const int = (attrs: Record<string, string>, name: string, fallback: number): number => {
    const v = parseInt(attrs[name] ?? '', 10);
    return v >= 0 ? Math.min(v, 5000) : fallback;
  };
  const border = int(table.attrs, 'border', 1);
  const spacing = int(table.attrs, 'cellspacing', 2);
  const tags = (t: Tag, name: string): Tag[] => t.children.filter((c): c is Tag => typeof c !== 'string' && c.name === name);
  const cells: Cell[] = [];
  const taken = new Set<string>();
  tags(table, 'tr').forEach((tr, row) => {
    let col = 0;
    for (const td of tags(tr, 'td')) {
      while (taken.has(`${row},${col}`)) col++;
      const [rows, cols] = ['rowspan', 'colspan'].map((n) => Math.min(100, Math.max(1, int(td.attrs, n, 1)))) as [number, number];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) taken.add(`${row + r},${col + c}`);
      const label = content(td, font, (td.attrs['balign'] ?? td.attrs['align'] ?? 'center').toLowerCase());
      const own = int(td.attrs, 'border', int(table.attrs, 'cellborder', border));
      const pad = int(td.attrs, 'cellpadding', int(table.attrs, 'cellpadding', 2));
      cells.push({
        label, attrs: td.attrs, row, col, rows, cols, pad, border: own,
        w: Math.max(label.w + (pad + own) * 2, int(td.attrs, 'width', 0)), h: Math.max(label.h + (pad + own) * 2, int(td.attrs, 'height', 0)),
      });
      col += cols;
    }
  });
  const tracks = (start: 'row' | 'col', span: 'rows' | 'cols', size: 'w' | 'h'): number[] => {
    const out: number[] = Array(Math.max(0, ...cells.map((c) => c[start] + c[span]))).fill(0);
    for (const c of [...cells].sort((a, b) => a[span] - b[span])) {
      const covered = Array.from({ length: c[span] }, (_, i) => c[start] + i);
      const missing = c[size] - covered.reduce((s, i) => s + out[i]!, 0) - spacing * (c[span] - 1);
      if (missing > 0) for (const i of covered) out[i]! += missing / c[span];
    }
    return out;
  };
  const [cols, rows] = [tracks('col', 'cols', 'w'), tracks('row', 'rows', 'h')];
  const sum = (v: number[]): number => v.reduce((s, x) => s + x, 0);
  const [w0, h0] = [cols, rows].map((t) => sum(t) + spacing * (t.length + 1) + border * 2) as [number, number];
  const [w, h] = [Math.max(w0, int(table.attrs, 'width', 0)), Math.max(h0, int(table.attrs, 'height', 0))];
  const place = (at: Rect): { box: Rect; cells: Rect[] } => {
    const box = { x: at.x + (at.w - w) / 2, y: at.y + (at.h - h) / 2, w, h };
    const [wide, high] = [cols.map((c) => c + (w - w0) / cols.length), rows.map((r) => r + (h - h0) / rows.length)];
    const start = (t: number[], i: number): number => border + spacing + sum(t.slice(0, i)) + spacing * i;
    const extent = (t: number[], i: number, n: number): number => sum(t.slice(i, i + n)) + spacing * (n - 1);
    return {
      box,
      cells: cells.map((c) => ({ x: box.x + start(wide, c.col), y: box.y + start(high, c.row), w: extent(wide, c.col, c.cols), h: extent(high, c.row, c.rows) })),
    };
  };
  const frame = (r: Rect, attrs: Record<string, string>, width: number, ink = 'black'): Shape[] => {
    const fill = attrs['bgcolor'] ? fillOf(attrs['bgcolor']) : 'none';
    if (width === 0 && fill === 'none') return [];
    const rounded = /rounded/i.test(attrs['style'] ?? '');
    return [{
      type: 'rect', ...grow(r, -width / 2), ...(rounded ? { rx: 8, ry: 8 } : {}),
      style: { fill, ...(width > 0 ? { stroke: colorOf(attrs['color'] ?? ink), strokeWidth: width } : { stroke: 'none' }) },
    }];
  };
  return {
    w, h,
    draw: (at) => {
      const p = place(at);
      return [
        ...frame(p.box, table.attrs, border),
        ...cells.flatMap((c, i) => {
          const [r, inset] = [p.cells[i]!, c.pad + c.border];
          const inner = grow(r, -inset);
          const [side, up] = [c.attrs['align']?.toLowerCase(), c.attrs['valign']?.toLowerCase()];
          if (side === 'left') inner.w = c.label.w;
          if (side === 'right') Object.assign(inner, { x: inner.x + inner.w - c.label.w, w: c.label.w });
          if (up === 'top') inner.h = c.label.h;
          if (up === 'bottom') Object.assign(inner, { y: inner.y + inner.h - c.label.h, h: c.label.h });
          return [...frame(r, c.attrs, c.border, table.attrs['color']), ...c.label.draw(inner)];
        }),
      ];
    },
    ports: (at) => {
      const p = place(at);
      return new Map([
        ...(table.attrs['port'] ? [[table.attrs['port'], p.box] as const] : []),
        ...cells.flatMap((c, i) => [...(c.label.ports?.(grow(p.cells[i]!, -c.pad - c.border)) ?? []), ...(c.attrs['port'] ? [[c.attrs['port'], p.cells[i]!] as const] : [])]),
      ]);
    },
  };
}
