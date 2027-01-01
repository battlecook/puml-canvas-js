import type { MindmapAst, TreeNode } from '../../ast/tree.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { decoratePage } from '../common/page.js';
import { emptyTree, nodeBox, pageColor, type NodeBox, type NodeLook, type Place } from './node.js';

const PAGE = 10;
const MARGIN = 10;

/**
 * Trees are laid out along `u`, away from the root, and `v`, across. For a map
 * from top to bottom `u` is `y`; the left half has `u` pointing left.
 */
interface Rect { u0: number; u1: number; v0: number; v1: number }

interface Branch {
  box: NodeBox;
  /** Extent of the node along and across. */
  size: { u: number; v: number };
  margin: { u: number; v: number };
  /** Everything to keep clear of, relative to the start and middle of the node. */
  rects: Rect[];
  children: Array<{ branch: Branch; u: number; v: number }>;
}

/** Distance between a node and its children, without their margins. */
const gapOf = (vertical: boolean): { gap: number; lead: number } =>
  (vertical ? { gap: 25, lead: 3 } : { gap: 30, lead: 10 });

function branch(node: TreeNode, look: NodeLook, place: Place, vertical: boolean): Branch {
  const box = nodeBox(node, look, place);
  const margin = box.style.margin ?? MARGIN;
  const size = vertical ? { u: box.h, v: box.w } : { u: box.w, v: box.h };
  const own: Branch = {
    box, size, children: [], rects: [],
    // Plain texts stand close together.
    margin: { u: vertical ? 0 : margin, v: node.boxless && !vertical ? 0 : margin },
  };
  arrange(own, node.children.map((c) => branch(c, look, box.below, vertical)), vertical);
  return own;
}

/** Stack children as close as their branches allow and centre them on the node. */
function arrange(parent: Branch, branches: Branch[], vertical: boolean): void {
  const { gap, lead } = gapOf(vertical);
  const taken: Rect[] = [];
  const put = branches.map((b) => {
    const u = parent.size.u + parent.margin.u + gap + b.margin.u;
    const near = b.rects.map((r) => ({ ...r, u0: r.u0 + u, u1: r.u1 + u }));
    // Never above the one before, even where there is room.
    let v = taken.length === 0 ? -Math.min(...near.map((r) => r.v0)) : -Infinity;
    for (const a of near) for (const t of taken) if (a.u0 < t.u1 && t.u0 < a.u1) v = Math.max(v, t.v1 - a.v0);
    taken.push(...near.map((r) => ({ ...r, v0: r.v0 + v, v1: r.v1 + v })));
    return { branch: b, u, v };
  });
  // A later branch may reach higher than the first.
  const middle = taken.length === 0 ? 0 : (Math.min(...taken.map((r) => r.v0)) + Math.max(...taken.map((r) => r.v1))) / 2;
  parent.children = put.map((c) => ({ ...c, v: c.v - middle }));
  parent.rects = [
    // The curve that leads here needs room as well.
    { u0: -(gap + parent.margin.u * 2 - lead), u1: parent.size.u, v0: -parent.size.v / 2 - parent.margin.v, v1: parent.size.v / 2 + parent.margin.v },
    ...taken.map((r) => ({ ...r, v0: r.v0 - middle, v1: r.v1 - middle })),
  ];
}

function draw(b: Branch, u: number, v: number, sign: 1 | -1, vertical: boolean, skipBox = false): Shape[] {
  const { lead } = gapOf(vertical);
  const at = (a: number, c: number): string => {
    const [x, y] = vertical ? [c, a * sign] : [a * sign, c];
    return `${Math.round(x * 100) / 100} ${Math.round(y * 100) / 100}`;
  };
  const corner = (start: number, size: number): number => (sign > 0 ? start : -start - size);
  const out: Shape[] = skipBox ? []
    : vertical ? b.box.draw(v - b.box.w / 2, corner(u, b.box.h)) : b.box.draw(corner(u, b.box.w), v - b.box.h / 2);
  const style: Style = b.box.arrow;
  for (const c of b.children) {
    const [s, e, cv] = [u + b.size.u, u + c.u, v + c.v];
    const bend = vertical ? 10 : 25;
    out.push({
      type: 'path', style,
      d: `M${at(s, v)}L${at(s + lead, v)}C${at(s + bend, v)} ${at(e - bend, cv)} ${at(e - lead, cv)}L${at(e, cv)}`,
    });
    out.push(...draw(c.branch, e, cv, sign, vertical));
  }
  return out;
}

export function layoutMindmap(ast: MindmapAst): Scene {
  if (ast.roots.length === 0) return emptyTree('mindmap');
  const vertical = ast.vertical === true;
  const rules = ast.styles ?? [];
  const look: NodeLook = { kind: 'mindmap', size: 14, round: 25, rules };

  // Each tree has its root at u = 0; the halves share the box.
  const trees = ast.roots.map((root) => {
    const half = (side: 'left' | 'right'): Branch => branch(
      { ...root, children: root.children.filter((c) => (c.side === 'left') === (side === 'left')) }, look, { depth: 0, inherited: [] }, vertical);
    const [far, near] = [half('right'), half('left')];
    if (far.children.length === 0 && root.children.length > 0) far.box = near.box;
    const rects = [...far.rects.slice(1), ...near.rects.slice(1).map((r) => ({ ...r, u0: far.size.u - r.u1, u1: far.size.u - r.u0 }))];
    const own = { u0: 0, u1: far.size.u, v0: -far.size.v / 2 - far.margin.v, v1: far.size.v / 2 + far.margin.v };
    return { far, near, rects: [own, ...rects] };
  });
  const start = Math.min(...trees.flatMap((t) => t.rects.map((r) => r.u0)));
  // A root on its own keeps room for the lines to its children.
  const end = Math.max(...trees.flatMap((t) => t.rects.map((r) => r.u1 + (t.rects.length > 1 ? 0 : vertical ? 25 : 50))));

  const children: Shape[] = [];
  const u = PAGE - start;
  let v = PAGE;
  for (const t of trees) {
    const [v0, v1] = [Math.min(...t.rects.map((r) => r.v0)), Math.max(...t.rects.map((r) => r.v1))];
    children.push(...draw(t.near, -(u + t.far.size.u), v - v0, -1, vertical, true), ...draw(t.far, u, v - v0, 1, vertical));
    v += v1 - v0;
  }
  const [along, across] = [u + end + PAGE, v + PAGE];
  const size = vertical ? { width: across + PAGE, height: along } : { width: along + PAGE, height: across };
  return decoratePage({ ...size, background: pageColor(rules, 'mindmap', ast.background), children }, ast.page);
}
