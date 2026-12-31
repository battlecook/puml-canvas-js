import type { TreeNode, WbsAst } from '../../ast/tree.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { resolveStyle } from '../../parser/common/style-block.js';
import { decoratePage } from '../common/page.js';
import type { Rect } from '../common/shapes.js';
import { emptyTree, nodeBox, pageColor, type NodeLook, type Place } from './node.js';

const PAGE = 20;
/** Between the root, the bar below it and the first row. */
const DROP = 20;
const SIBLING = 20;
const ROW = 15;
const TWIG = 10;

/** A branch, measured from the middle of the top of its node. */
interface Branch {
  left: number;
  right: number;
  h: number;
  /** Middle of the node, where a line from the side arrives. */
  middle: number;
  /** Half the width of the node itself. */
  half: number;
  draw(x: number, y: number, boxes: Map<string, Rect>): Shape[];
}

const line = (x1: number, y1: number, x2: number, y2: number, style: Style): Shape =>
  ({ type: 'line', x1, y1, x2, y2, style });

/** A node with its children hanging from a trunk below it, on either side. */
function branch(node: TreeNode, look: NodeLook, place: Place): Branch {
  const box = nodeBox(node, look, place);
  // Without a text there is only the trunk.
  const bare = node.text === '';
  const [w, h] = bare ? [TWIG * 2, 0] : [box.w, box.h];
  let [left, right, height] = [w / 2, w / 2, h];
  const twigs: Array<{ b: Branch; x: number; y: number; side: 1 | -1 }> = [];
  for (const side of [-1, 1] as const) {
    let y = h;
    for (const child of node.children) {
      if ((child.side === 'left') !== (side < 0)) continue;
      const b = branch(child, look, box.below);
      if (!bare) y += box.style.margin ?? ROW;
      const reach = side < 0 ? b.right : b.left;
      twigs.push({ b, x: side * (TWIG + reach), y, side });
      if (side < 0) left = Math.max(left, TWIG + b.left + b.right);
      else right = Math.max(right, TWIG + b.left + b.right);
      y += b.h;
    }
    height = Math.max(height, y);
  }
  return {
    left, right, h: height, middle: h / 2, half: w / 2,
    draw(x, y, boxes) {
      if (node.id && !bare) boxes.set(node.id, { x: x - w / 2, y, w, h });
      const last = Math.max(0, ...twigs.map((t) => t.y + t.b.middle));
      return [
        ...(twigs.length > 0 ? [line(x, y + h, x, y + last, box.arrow)] : []),
        ...twigs.flatMap(({ b, x: dx, y: dy, side }) => [
          line(x, y + dy + b.middle, x + dx - side * b.half, y + dy + b.middle, box.arrow),
          ...b.draw(x + dx, y + dy, boxes),
        ]),
        ...(bare ? [] : box.draw(x - w / 2, y)),
      ];
    },
  };
}

export function layoutWbs(ast: WbsAst): Scene {
  if (!ast.root) return emptyTree('wbs');
  const rules = ast.styles ?? [];
  const look: NodeLook = { kind: 'wbs', size: 12, round: 0, rules };
  const root = nodeBox(ast.root, look, { depth: 0, inherited: [] });
  const kids = ast.root.children;
  const row = [...kids.filter((c) => c.side === 'left').reverse(), ...kids.filter((c) => c.side !== 'left')]
    .map((c) => branch(c, look, root.below));

  const boxes = new Map<string, Rect>();
  const children: Shape[] = [];
  const bar = PAGE + root.h + DROP;
  let x = PAGE;
  const stems = row.map((b) => {
    const cx = x + b.left;
    x += b.left + b.right + SIBLING;
    return cx;
  });
  // The root is above the middle of the bar, or of its only branch, which may be too close to the edge.
  const middle = stems.length > 1 ? (stems[0]! + stems[stems.length - 1]!) / 2 : stems.length > 0 ? x / 2 : PAGE + root.w / 2;
  const shift = Math.max(0, PAGE + root.w / 2 - middle);
  const cx = middle + shift;
  if (stems.length > 0) {
    children.push(line(cx, PAGE + root.h, cx, bar, root.arrow));
    const [from, to] = [Math.min(stems[0]! + shift, cx), Math.max(stems[stems.length - 1]! + shift, cx)];
    if (to > from) children.push(line(from, bar, to, bar, root.arrow));
  }
  row.forEach((b, i) => {
    children.push(line(stems[i]! + shift, bar, stems[i]! + shift, bar + DROP, root.arrow), ...b.draw(stems[i]! + shift, bar + DROP, boxes));
  });
  if (ast.root.id) boxes.set(ast.root.id, { x: cx - root.w / 2, y: PAGE, w: root.w, h: root.h });
  children.push(...root.draw(cx - root.w / 2, PAGE));

  for (const link of ast.links) {
    const [a, b] = [boxes.get(link.from), boxes.get(link.to)];
    if (!a || !b) continue;
    const style = resolveStyle(rules, { tags: ['wbsdiagram', 'arrow'], classes: link.classes ?? [] });
    const stroke = link.color ?? style.stroke ?? '#181818';
    const [p, q] = [leave(a, b), leave(b, a)];
    const angle = Math.atan2(q.y - p.y, q.x - p.x);
    const spot = (along: number, across: number): [number, number] =>
      [q.x + Math.cos(angle) * along - Math.sin(angle) * across, q.y + Math.sin(angle) * along + Math.cos(angle) * across];
    children.push(
      line(p.x, p.y, q.x, q.y, { stroke, strokeWidth: style.strokeWidth ?? 1, ...(style.dash ? { strokeDasharray: style.dash } : {}) }),
      { type: 'polygon', points: [[q.x, q.y], spot(-9, 4), spot(-5, 0), spot(-9, -4)], style: { fill: stroke, stroke, strokeWidth: 1 } },
    );
  }

  const width = Math.max(x - SIBLING + shift, cx + root.w / 2) + PAGE;
  const height = Math.max(PAGE + root.h, ...row.map((b) => bar + DROP + b.h)) + PAGE;
  return decoratePage({ width, height, background: pageColor(rules, 'wbs', ast.background), children }, ast.page);
}

/** Where the line between two centres leaves the first box. */
function leave(a: Rect, b: Rect): { x: number; y: number } {
  const [x, y] = [a.x + a.w / 2, a.y + a.h / 2];
  const [dx, dy] = [b.x + b.w / 2 - x, b.y + b.h / 2 - y];
  const t = Math.min(dx ? a.w / 2 / Math.abs(dx) : Infinity, dy ? a.h / 2 / Math.abs(dy) : Infinity);
  return Number.isFinite(t) ? { x: x + dx * t, y: y + dy * t } : { x, y };
}
