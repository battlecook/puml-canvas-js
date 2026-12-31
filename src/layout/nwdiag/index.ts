import type { ContainerNode, ContainerNodeKind } from '../../ast/container.js';
import type { NwdiagAst } from '../../ast/nwdiag.js';
import { cssColor } from '../../parser/common/source.js';
import type { BlockStyle } from '../../parser/common/style-block.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { decoratePage } from '../common/page.js';
import { expandTextShapes, richText, type RichText } from '../common/text.js';
import { buildElement, type Element } from '../container/elements.js';

const PAD = 5;
const BAR = 5;
const FONT = 12;
const ADDRESS_FONT = 11;
const DROP = 24;
const COLUMN_PAD = 10;
const GROUP_PAD = 10;
const LABEL_GAP = 5;
const LINE = '#181818';
const BAR_FILL = '#E2E2F0';
const GROUP_FILL = '#E7E7E7';

const SHAPES = new Set<string>([
  'actor', 'agent', 'artifact', 'boundary', 'card', 'cloud', 'collections', 'component', 'control', 'database',
  'entity', 'file', 'folder', 'frame', 'hexagon', 'interface', 'label', 'node', 'package', 'person', 'queue',
  'stack', 'rectangle', 'storage', 'usecase',
]);

/** A bar, or the invisible stretch between two linked nodes. */
interface Net {
  network?: number;
  members: Array<{ id: string; address?: string | undefined }>;
}

interface Placed {
  id: string;
  /** The node sits below net `row`; -1 is above everything. */
  row: number;
  /** Nets the node is attached to, ascending. */
  nets: number[];
  group: number;
}

interface Grid {
  columns: Map<string, number>;
  cost: number;
}

export function layoutNwdiag(ast: NwdiagAst): Scene {
  const styles = ast.styles ?? {};
  const nets = buildNets(ast);
  const placed = assignRows(ast, nets);
  if (nets.length === 0 && placed.length === 0) return emptyScene();

  const groups = (ast.groups ?? []).map((g, index) => {
    const members = placed.filter((p) => p.group === index);
    return { ...g, index, rows: [Math.min(...members.map((m) => m.row)), Math.max(...members.map((m) => m.row))] as const };
  }).filter((g) => placed.some((p) => p.group === g.index));
  const columns = assignColumns(nets, placed, groups.map((g) => ({ index: g.index, rows: g.rows })));

  // --- sizes ---
  const elements = new Map(placed.map((p) => [p.id, nodeElement(p.id, ast)]));
  const arrow = styles['arrow'] ?? {};
  const addressOf = new Map<string, RichText>();
  nets.forEach((net, k) => net.members.forEach((m) => {
    const text = (m.address ?? '').split(',').map((s) => s.trim()).filter(Boolean).join('\n');
    addressOf.set(`${k}:${m.id}`, richText(text, arrow.fontSize ?? ADDRESS_FONT, arrow.bold));
  }));
  const groupText = groups.map((g) => richText(g.description ?? '', styles['group']?.fontSize ?? FONT, styles['group']?.bold));

  const columnCount = Math.max(1, ...[...columns.values()].map((c) => c + 1));
  const left = new Array<number>(columnCount).fill(20);
  const right = new Array<number>(columnCount).fill(20);
  for (const p of placed) {
    const c = columns.get(p.id)!;
    const half = elements.get(p.id)!.size.w / 2 + COLUMN_PAD;
    left[c] = Math.max(left[c]!, half);
    right[c] = Math.max(right[c]!, half, ...p.nets.map((k) => addressOf.get(`${k}:${p.id}`)!.w).filter((w) => w > 0).map((w) => w * (arrow.fontFamily === 'monospace' ? 1.25 : 1) + 22));
  }
  const span = (ids: string[]): [number, number] => {
    const cs = ids.map((id) => columns.get(id)!);
    return [Math.min(...cs), Math.max(...cs)];
  };
  groups.forEach((g, i) => {
    const [a, b] = span(placed.filter((p) => p.group === g.index).map((p) => p.id));
    let w = 0;
    for (let c = a; c <= b; c++) w += left[c]! + right[c]!;
    right[b]! += Math.max(0, groupText[i]!.w + 16 - w);
  });

  const labels = nets.map((n) => {
    const net = n.network === undefined ? undefined : ast.networks[n.network];
    const text = net ? [net.name, net.address].filter(Boolean).join('\n') : '';
    return rightAligned(text, styles['network']?.fontSize ?? FONT, styles['network']?.bold);
  });
  const labelW = Math.max(0, ...labels.map((l) => l.w));
  const x0 = PAD + (labelW > 0 ? labelW + LABEL_GAP : 0);
  const edges = [x0];
  for (let c = 0; c < columnCount; c++) edges.push(edges[c]! + left[c]! + right[c]!);
  const centre = (id: string): number => edges[columns.get(id)!]! + left[columns.get(id)!]!;

  const leadOf = (i: number): number => GROUP_PAD + Math.max(0, groupText[i]!.h - 2);

  // --- vertical positions ---
  const barY: number[] = [];
  const rowY: number[] = [];
  const rowH: number[] = [];
  let y = PAD;
  for (let row = -1; row < nets.length; row++) {
    const here = placed.filter((p) => p.row === row);
    if (row >= 0) {
      barY.push(y + (row > 0 ? 0 : 5.8));
      y = barY[row]! + (nets[row]!.network === undefined ? 0 : BAR);
      const lead = groups.map((g, i) => (g.rows[0] === row ? leadOf(i) : 0));
      const address = here.map((p) => (p.nets.includes(row) ? addressOf.get(`${row}:${p.id}`)!.h : 0));
      if (here.length > 0) y += Math.max(DROP, ...address.map((h) => h + 4)) + Math.max(0, ...lead);
    } else if (here.length > 0) {
      y += Math.max(0, ...groups.map((g, i) => (g.rows[0] === row ? leadOf(i) : 0)));
    }
    rowY[row + 1] = y;
    rowH[row + 1] = Math.max(0, ...here.map((p) => elements.get(p.id)!.size.h));
    y += rowH[row + 1]!;
    if (row + 1 < nets.length && (here.length > 0 || row >= 0)) {
      const next = row + 1;
      const address = placed.filter((p) => p.row < next && p.nets.includes(next)).map((p) => addressOf.get(`${next}:${p.id}`)!.h);
      const tail = groups.some((g) => g.rows[1] === row) ? GROUP_PAD : 0;
      y += Math.max(DROP, ...address.map((h) => h + 4)) + tail;
    }
  }
  const lastGroup = groups.some((g) => g.rows[1] === nets.length - 1) ? GROUP_PAD : 0;
  const lastLabel = nets.length > 0 ? barY[nets.length - 1]! + BAR / 2 + labels[nets.length - 1]!.h - labels[nets.length - 1]!.first / 2 : 0;
  const height = Math.max(y + lastGroup, lastLabel) + PAD;

  // --- drawing, back to front ---
  const shapes: Shape[] = [];
  groups.forEach((g, i) => {
    const members = placed.filter((p) => p.group === g.index);
    const [a, b] = span(members.map((p) => p.id));
    const top = rowY[g.rows[0] + 1]! - leadOf(i);
    const bottom = rowY[g.rows[1] + 1]! + rowH[g.rows[1] + 1]! + GROUP_PAD;
    const style = styles['group'] ?? {};
    shapes.push({
      type: 'rect', x: edges[a]!, y: top, w: edges[b + 1]! - edges[a]!, h: bottom - top,
      style: { fill: g.color ? cssColor(g.color) : style.fill ?? GROUP_FILL, stroke: style.stroke ?? GROUP_FILL, strokeWidth: style.strokeWidth ?? 1 },
    });
  });

  const wire: Style = { stroke: arrow.stroke ?? LINE, strokeWidth: arrow.strokeWidth ?? 1, ...(arrow.dash ? { strokeDasharray: arrow.dash } : {}) };
  const texts: Shape[] = [];
  const bars: Shape[] = [];
  for (const p of placed) {
    const x = centre(p.id);
    const top = rowY[p.row + 1]!;
    const bottom = top + elements.get(p.id)!.size.h;
    const below = p.nets.filter((k) => k > p.row);
    if (p.nets.includes(p.row)) shapes.push({ type: 'line', x1: x, y1: barY[p.row]!, x2: x, y2: top, style: wire });
    if (below.length > 0) shapes.push({ type: 'line', x1: x, y1: bottom, x2: x, y2: barY[below[below.length - 1]!]!, style: wire });
    for (const k of p.nets) {
      const t = addressOf.get(`${k}:${p.id}`)!;
      const cy = k === p.row ? barY[k]! + BAR + 2 + t.h / 2 : barY[k]! - 2 - t.h / 2;
      texts.push(...restyle(t.draw(x + 4, cy, 'start'), arrow));
    }
  }
  nets.forEach((net, k) => {
    const xs = net.members.map((m) => m.id);
    if (net.network === undefined) {
      const [a, b] = [Math.min(...xs.map(centre)), Math.max(...xs.map(centre))];
      if (a < b) shapes.push({ type: 'line', x1: a, y1: barY[k]!, x2: b, y2: barY[k]!, style: wire });
      return;
    }
    const info = ast.networks[net.network]!;
    const style = styles['network'] ?? {};
    const [a, b] = info.full || xs.length === 0 ? [0, columnCount - 1] : span(xs);
    bars.push({
      type: 'rect', x: edges[a]!, y: barY[k]!, w: Math.max(60, edges[b + 1]! - edges[a]!), h: BAR,
      style: { fill: info.color ? cssColor(info.color) : style.fill ?? BAR_FILL, stroke: style.stroke ?? LINE, strokeWidth: style.strokeWidth ?? 0.5 },
    });
    bars.push(...restyle(labels[k]!.draw(x0 - LABEL_GAP, barY[k]! + BAR / 2, 'end'), style));
  });
  shapes.push(...bars);
  for (const p of placed) {
    const e = elements.get(p.id)!;
    shapes.push(...e.draw({ x: centre(p.id) - e.size.w / 2, y: rowY[p.row + 1]! }));
  }
  groups.forEach((g, i) => {
    const [a, b] = span(placed.filter((p) => p.group === g.index).map((p) => p.id));
    texts.push(...restyle(
      groupText[i]!.draw((edges[a]! + edges[b + 1]!) / 2, rowY[g.rows[0] + 1]! - leadOf(i) + 4 + groupText[i]!.h / 2, 'middle'),
      styles['group'] ?? {}));
  });
  shapes.push(...texts);

  const width = Math.max(edges[columnCount]!, x0 + 60) + PAD;
  return decoratePage({ width, height, background: styles['document']?.fill ?? '#fff', children: expandTextShapes(shapes) }, ast.page);
}

/** Every line ends at `x`. */
function rightAligned(text: string, size: number, bold?: boolean): Pick<RichText, 'w' | 'h' | 'draw'> & { first: number } {
  const lines = text ? text.split('\n').map((l) => richText(l, size, bold)) : [];
  const h = lines.reduce((s, l) => s + l.h, 0);
  return {
    w: Math.max(0, ...lines.map((l) => l.w)), h,
    first: lines[0]?.h ?? 0,
    // The first line is level with the bar.
    draw(x, cy) {
      let y = cy - (lines[0]?.h ?? 0) / 2;
      return lines.flatMap((l) => {
        y += l.h;
        return l.draw(x, y - l.h / 2, 'end');
      });
    },
  };
}

function restyle(shapes: Shape[], style: BlockStyle): Shape[] {
  if (!style.text && !style.fontFamily) return shapes;
  return shapes.map((s) => (s.type === 'text' ? {
    ...s, font: { ...s.font, ...(style.text ? { color: style.text } : {}), ...(style.fontFamily ? { family: style.fontFamily } : {}) },
  } : s));
}

function nodeElement(id: string, ast: NwdiagAst): Element {
  const own = ast.nodeStyles?.[id] ?? {};
  const server = ast.styles?.['server'] ?? {};
  const text = own.description ?? id;
  const size = server.fontSize ?? FONT;
  const node: ContainerNode = {
    id, attributes: [], children: [], round: 0,
    name: text.split('\n').map((l) => `<size:${size}>${l}</size>`).join('\n'),
    nodeKind: own.shape && SHAPES.has(own.shape) ? own.shape as ContainerNodeKind : 'rectangle',
  };
  const fill = own.color ?? server.fill;
  if (fill) node.fill = fill;
  if (server.stroke) node.lineColor = server.stroke;
  if (server.strokeWidth !== undefined) node.lineWidth = server.strokeWidth;
  if (server.text) node.textColor = server.text;
  return buildElement(node);
}

function buildNets(ast: NwdiagAst): Net[] {
  const order = ast.order ?? [
    ...ast.networks.map((_, network) => ({ network })), ...(ast.links ?? []).map((_, link) => ({ link })),
  ];
  const addresses = new Map((ast.nodes ?? []).map((n) => [n.id, n.address]));
  return order.map((o): Net => {
    if ('network' in o) return { network: o.network, members: ast.networks[o.network]!.nodes };
    const { from, to } = ast.links![o.link]!;
    // The label belongs to the end the link leads to.
    return { members: from === to ? [{ id: from }] : [{ id: from }, { id: to, address: addresses.get(to) }] };
  });
}

function assignRows(ast: NwdiagAst, nets: Net[]): Placed[] {
  const placed = new Map<string, Placed>();
  const groupOf = (id: string): number => (ast.groups ?? []).findIndex((g) => g.nodes.includes(id));
  const add = (id: string, row: number): void => {
    placed.set(id, { id, row, nets: [], group: groupOf(id) });
  };
  nets.forEach((net, k) => {
    net.members.forEach((m, i) => {
      // The first end of a link goes above it, everything else hangs below.
      if (!placed.has(m.id)) add(m.id, net.network === undefined && i === 0 && net.members.length > 1 ? k - 1 : k);
      placed.get(m.id)!.nets.push(k);
    });
  });
  // Declared or grouped, but on no network.
  for (const id of [...(ast.nodes ?? []).map((n) => n.id), ...(ast.groups ?? []).flatMap((g) => g.nodes)]) {
    if (!placed.has(id)) add(id, -1);
  }
  return [...placed.values()];
}

type GroupRows = { index: number; rows: readonly [number, number] };

/** Try a few node orders and keep the one whose wires cross the fewest bars. */
function assignColumns(nets: Net[], placed: Placed[], groups: GroupRows[]): Map<string, number> {
  const reach = (p: Placed): number => Math.max(p.row, ...p.nets);
  const orders: Array<(a: Placed, b: Placed) => number> = [
    () => 0, (a, b) => reach(b) - reach(a), (a, b) => reach(a) - reach(b),
  ];
  let best: Grid | null = null;
  for (const order of orders) {
    const grid = fillColumns(nets, placed, groups, order);
    if (!best || grid.cost < best.cost) best = grid;
    if (best.cost === 0) break;
  }
  return best!.columns;
}

function fillColumns(nets: Net[], placed: Placed[], groups: GroupRows[], order: (a: Placed, b: Placed) => number): Grid {
  const columns = new Map<string, number>();
  const taken = new Set<string>();
  const ranges = new Map<number, [number, number]>();
  let width = 0;
  let cost = 0;
  const inRows = (g: GroupRows, row: number): boolean => row >= g.rows[0] && row <= g.rows[1];

  const fits = (p: Placed, c: number): boolean => {
    if (taken.has(`${p.row}:${c}`)) return false;
    const group = groups.find((g) => g.index === p.group);
    if (!group) {
      return !groups.some((g) => {
        const r = ranges.get(g.index);
        return r && inRows(g, p.row) && c >= r[0] && c <= r[1];
      });
    }
    const old = ranges.get(group.index);
    const [a, b] = old ? [Math.min(old[0], c), Math.max(old[1], c)] : [c, c];
    const intruder = placed.some((q) => q.group !== p.group && columns.has(q.id) && inRows(group, q.row)
      && columns.get(q.id)! >= a && columns.get(q.id)! <= b);
    return !intruder && !groups.some((g) => {
      const r = ranges.get(g.index);
      return g !== group && r && g.rows[0] <= group.rows[1] && group.rows[0] <= g.rows[1] && r[0] <= b && a <= r[1];
    });
  };

  for (let row = -1; row < nets.length; row++) {
    const here = placed.filter((p) => p.row === row).sort(order);
    // Keep the members of one group together, at the group's first position.
    const first = new Map<number, number>();
    here.forEach((p, i) => {
      if (p.group >= 0 && !first.has(p.group)) first.set(p.group, i);
    });
    const rank = new Map(here.map((p, i) => [p, p.group >= 0 ? first.get(p.group)! : i]));
    here.sort((a, b) => rank.get(a)! - rank.get(b)!);
    for (const p of here) {
      let c = 0;
      while (c < width && !fits(p, c)) c++;
      if (!fits(p, c)) cost += 5;
      columns.set(p.id, c);
      width = Math.max(width, c + 1);
      // The wire down to the last net keeps the column busy on the way.
      for (let r = p.row; r < Math.max(p.row + 1, ...p.nets); r++) taken.add(`${r}:${c}`);
      if (p.group >= 0) {
        const old = ranges.get(p.group);
        ranges.set(p.group, old ? [Math.min(old[0], c), Math.max(old[1], c)] : [c, c]);
      }
    }
  }

  nets.forEach((net, k) => {
    const cs = net.members.map((m) => columns.get(m.id)!);
    if (cs.length === 0) return;
    const [a, b] = [Math.min(...cs), Math.max(...cs)];
    for (const p of placed) {
      const c = columns.get(p.id)!;
      if (!p.nets.includes(k) && p.row < k && Math.max(p.row, ...p.nets) > k && c >= a && c <= b) cost++;
    }
  });
  return { columns, cost };
}

function emptyScene(): Scene {
  return {
    width: 220, height: 60, background: '#fff',
    children: [{
      type: 'text', x: 110, y: 30, text: '(empty network diagram)', anchor: 'middle', baseline: 'middle',
      font: { family: 'sans-serif', size: 12, color: '#999' },
    }],
  };
}
