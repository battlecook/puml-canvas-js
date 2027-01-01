import type {
  ActionNode,
  ActivityAst,
  ActivityNode,
  ActivityNoteNode,
  ArrowNode,
  ForkNode,
  IfBranch,
  IfNode,
  PartitionNode,
  RepeatNode,
  SplitNode,
  Swimlane,
  SwitchNode,
  WhileNode,
} from '../../ast/activity.js';
import type { SkinProps } from '../../parser/common/skin.js';
import { cssColor } from '../../parser/common/source.js';
import type { Scene, Shape, Style } from '../../scene/types.js';
import { buildNote } from '../common/notes.js';
import { decoratePage } from '../common/page.js';
import { fitCanvas, shapeBounds, translateShapes } from '../common/shapes.js';
import { lookOf, radiusOf, setting, sizeOf } from '../common/looks.js';
import { recolorText, richText, type RichText } from '../common/text.js';
import { actionShape } from './shapes.js';

/*
 * Layout model
 * ------------
 * Every node becomes a `Box`. Horizontal geometry is expressed relative to
 * swimlane axes rather than absolute x: a box records, per lane, how far it
 * reaches left and right of that lane's axis. Lane axes are only fixed once
 * the whole tree has been measured, which lets one construct (an `if`, a loop)
 * span several lanes. A diagram without swimlanes is simply one unnamed lane.
 *
 * Invariant: flow enters and leaves a box exactly on the axis of its `in` /
 * `out` lane. Composites shift their children off-axis with per-lane offsets.
 */

const PAGE_PAD = 15;
const PAGE_MARGIN = { before: 10, after: 10 };
const FONT = 12;
const LABEL_FONT = 11;
const GAP = 20;
/** Between steps that stand beside the steps of another branch, not next to its arrows. */
const WIDE_GAP = 35;
const BRANCH_GAP = 20;
const FORK_GAP = 28;
const LOOP_GAP = 10;
/** Conditions keep a little more distance than actions do. */
const HEX_ROOM = 2;
const JOIN_ROW = 10;
const MERGE_R = 12;
const HEAD = 10;
const LANE_PAD = 6;
const NOTE_GAP = 20;
const HEAD_W = 8;
/** From a condition to the step beside it that ends the flow. */
const SIDE_GAP = 46.6;

const LINE = '#181818';
const FILL = '#F1F1F1';
const BAR = '#555555';
const DARK = '#222222';

interface Ext {
  l: number;
  r: number;
}
type Extents = Map<number, Ext>;
/** Absolute x of each lane's axis, as seen by the box being drawn. */
type Axes = (lane: number) => number;

interface Box {
  h: number;
  ext: Extents;
  in: number;
  /** `null` when flow does not continue past this box. */
  out: number | null;
  /** Offsets of the entry and exit points from the top of the box. */
  top: number;
  bot: number;
  inArrow?: ArrowNode | undefined;
  outArrow?: ArrowNode | undefined;
  /** Nothing to draw: connectors pass straight through. */
  empty?: boolean;
  /** Suppress the arrow head on the incoming connector. */
  noHead?: boolean;
  /** Exactly one child box; may be drawn beside a condition. */
  single?: boolean;
  /** How much closer than others it stands to the step before. */
  near?: number;
  draw(ax: Axes, y: number): Shape[];
}

interface Point {
  x: number;
  y: number;
}

class Builder {
  private lane = 0;
  /** Distance between the steps of the sequence that is built next. */
  private gap = GAP;
  /** Number of `break`s found in each enclosing loop, innermost last. */
  private loops: number[] = [];
  /** Positions recorded while drawing. */
  private breaks: Point[][] = [];
  private labels = new Map<string, Point>();
  private gotos: Array<Point & { name: string }> = [];

  constructor(
    private readonly lanes: Swimlane[],
    private readonly minActionW: number,
  ) {}

  seq(nodes: ActivityNode[]): Box {
    const items: Box[] = [];
    const before: Array<ArrowNode | undefined> = [];
    const marks: string[][] = [];
    let arrow: ArrowNode | undefined;
    let pendingNotes: ActivityNoteNode[] = [];
    let pendingLabels: string[] = [];
    const entryLane = this.lane;
    const gap = this.gap;
    this.gap = GAP;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      if (node.type === 'swimlane') {
        this.lane = Math.max(0, this.lanes.findIndex((l) => l.id === node.id));
        continue;
      }
      if (node.type === 'arrow') {
        arrow = mergeArrows(arrow, node);
        continue;
      }
      if (node.type === 'label') {
        pendingLabels.push(node.name);
        continue;
      }
      if (node.type === 'note') {
        if (items.length > 0) items.push(this.withNotes(items.pop()!, [node]));
        else pendingNotes.push(node);
        continue;
      }
      // `detach`/`kill` draw nothing: they cut the arrow leaving the last node.
      if ((node.type === 'detach' || node.type === 'kill') && items.length > 0) {
        items.push({ ...items.pop()!, out: null });
        continue;
      }
      let box = this.node(node);
      if (pendingNotes.length > 0) box = this.withNotes(box, pendingNotes);
      items.push(box);
      before.push(arrow);
      marks.push(pendingLabels);
      arrow = undefined;
      pendingNotes = [];
      pendingLabels = [];
    }
    if (pendingNotes.length > 0) {
      items.push(this.withNotes(this.blank(), pendingNotes));
      before.push(arrow);
      marks.push(pendingLabels);
      arrow = undefined;
      pendingLabels = [];
    }

    if (items.length === 0) {
      const box = this.blank();
      box.in = box.out = entryLane;
      box.ext = new Map([[entryLane, { l: 0, r: 0 }]]);
      box.inArrow = arrow;
      box.draw = (ax, y) => {
        for (const name of pendingLabels) this.labels.set(name, { x: ax(entryLane), y });
        return [];
      };
      return box;
    }

    const ext: Extents = new Map();
    const ys: number[] = [];
    let h = 0;
    items.forEach((box, i) => {
      if (i > 0) {
        const prev = items[i - 1]!;
        const style = mergeArrows(prev.outArrow, before[i], box.inArrow);
        // Entry/exit insets (note padding, frame headers) already add space.
        h += prev.out === null && !style?.label ? 10 : style?.label ? connectorHeight(style) : gap - (box.near ?? 0);
        const w = labelWidth(style);
        if (w > 0) grow(ext, box.in, 0, w);
      }
      ys.push(h);
      h += box.h;
      union(ext, box.ext);
    });

    const first = items[0]!;
    const last = items[items.length - 1]!;
    return {
      h,
      ext,
      in: first.in,
      out: last.out,
      top: first.top,
      bot: ys[ys.length - 1]! + last.bot,
      inArrow: mergeArrows(before[0], first.inArrow),
      outArrow: mergeArrows(last.outArrow, arrow),
      single: items.length === 1,
      ...(items.length === 1 && first.empty ? { empty: true } : {}),
      ...(first.noHead ? { noHead: true } : {}),
      draw: (ax, y) => {
        const shapes: Shape[] = [];
        items.forEach((box, i) => {
          const top = y + ys[i]! + box.top;
          if (i > 0) {
            const prev = items[i - 1]!;
            if (prev.out !== null) {
              shapes.push(...connector(
                { x: ax(prev.out), y: y + ys[i - 1]! + prev.bot },
                { x: ax(box.in), y: top },
                mergeArrows(prev.outArrow, before[i], box.inArrow),
                !box.noHead,
              ));
            }
          }
          for (const name of marks[i]!) this.labels.set(name, { x: ax(box.in), y: top - 10 });
          shapes.push(...box.draw(ax, y + ys[i]!));
        });
        for (const name of pendingLabels) {
          this.labels.set(name, { x: ax(last.out ?? last.in), y: y + h });
        }
        return shapes;
      },
    };
  }

  /** Connect `goto`s to their labels; call after everything is drawn. */
  gotoLines(): Shape[] {
    const shapes: Shape[] = [];
    for (const g of this.gotos) {
      const to = this.labels.get(g.name);
      if (!to) continue;
      const midY = g.y + 8;
      shapes.push(...polyline([[g.x, g.y], [g.x, midY], [to.x, midY], [to.x, to.y]], undefined, true));
    }
    return shapes;
  }

  private node(node: ActivityNode): Box {
    const dots = lookOf('activity');
    switch (node.type) {
      case 'action': return this.action(node);
      case 'start':
        return this.leaf(20, 20, (cx, y) => [circle(cx, y + 10, 10, dots.startColor ?? lookOf('start').fill ?? DARK, DARK)]);
      case 'stop':
        return this.leaf(22, 22, (cx, y) => [
          circle(cx, y + 11, 11, 'none', dots.stopColor ?? DARK),
          circle(cx, y + 11, 6, lookOf('stop').fill ?? DARK, dots.stopColor ?? DARK),
        ], true);
      case 'end':
        return this.leaf(22, 22, (cx, y) => {
          const d = 6.2;
          const color = dots.endColor ?? DARK;
          const style: Style = { stroke: color, strokeWidth: 2.5 };
          return [
            { type: 'circle', cx, cy: y + 11, r: 10, style: { fill: 'none', stroke: color, strokeWidth: 1.5 } },
            { type: 'line', x1: cx - d, y1: y + 11 - d, x2: cx + d, y2: y + 11 + d, style },
            { type: 'line', x1: cx - d, y1: y + 11 + d, x2: cx + d, y2: y + 11 - d, style },
          ];
        }, true);
      case 'connector': {
        const label = inFont(node.name, dots, FONT);
        const d = Math.max(22, label.w + 10);
        return this.leaf(d, d, (cx, y) => [
          circle(cx, y + d / 2, d / 2, node.color ?? dots.fill ?? FILL, dots.stroke ?? LINE),
          ...label.draw(cx, y + d / 2, 'middle'),
        ]);
      }
      case 'detach':
      case 'kill': {
        const box = this.blank();
        box.out = null;
        box.inArrow = { type: 'arrow', label: '', style: 'hidden' };
        return box;
      }
      case 'break': {
        if (this.loops.length > 0) this.loops[this.loops.length - 1]!++;
        return this.jump((p) => this.breaks[this.breaks.length - 1]?.push(p));
      }
      case 'goto':
        return this.jump((p) => this.gotos.push({ ...p, name: node.name }));
      case 'if': return this.if(node);
      case 'switch': return this.switch(node);
      case 'while': return this.while(node);
      case 'repeat': return this.repeat(node);
      case 'fork': return this.fork(node);
      case 'split': return this.fork(node);
      case 'partition': return this.partition(node);
      default: return this.blank();
    }
  }

  private blank(): Box {
    return {
      h: 0, ext: new Map([[this.lane, { l: 0, r: 0 }]]), in: this.lane, out: this.lane,
      top: 0, bot: 0, empty: true, draw: () => [],
    };
  }

  private jump(record: (p: Point) => void): Box {
    const lane = this.lane;
    return {
      ...this.blank(), empty: false, out: null, noHead: true,
      draw: (ax, y) => {
        record({ x: ax(lane), y });
        return [];
      },
    };
  }

  private leaf(w: number, h: number, draw: (cx: number, y: number) => Shape[], ends = false): Box {
    const lane = this.lane;
    return {
      h, ext: new Map([[lane, { l: w / 2, r: w / 2 }]]), in: lane, out: ends ? null : lane,
      top: 0, bot: h, draw: (ax, y) => draw(ax(lane), y),
    };
  }

  private action(node: ActionNode): Box {
    const shape = actionShape(node, this.minActionW, FILL, LINE);
    const box = this.leaf(shape.w, shape.h, shape.draw);
    if (!node.children?.length) return box;

    const INDENT = 24;
    const child = this.seq(node.children);
    const childY = shape.h + GAP;
    const ext: Extents = new Map(box.ext);
    for (const [l, e] of child.ext) grow(ext, l, e.l - INDENT, e.r + INDENT);
    return {
      ...box, h: childY + child.h, bot: childY + child.h, ext,
      draw: (ax, y) => [
        ...box.draw(ax, y),
        ...connector(
          { x: ax(box.in), y: y + shape.h },
          { x: ax(box.in) + INDENT, y: y + childY }, undefined, true),
        ...child.draw((l) => ax(l) + INDENT, y + childY),
      ],
    };
  }

  private withNotes(box: Box, notes: ActivityNoteNode[]): Box {
    const lane = box.in;
    const e = box.ext.get(lane) ?? { l: 0, r: 0 };
    const built = notes.map((n) => ({ n, b: buildNote(n.text, n.color) }));
    const column = (side: 'left' | 'right'): typeof built => built.filter((x) => x.n.side === side);
    const height = (list: typeof built): number =>
      list.reduce((s, x) => s + x.b.h, 0) + Math.max(0, list.length - 1) * 8;
    const width = (list: typeof built): number => Math.max(0, ...list.map((x) => x.b.w + NOTE_GAP));
    const left = column('left');
    const right = column('right');
    const h = Math.max(box.h, height(left), height(right));
    const shift = (h - box.h) / 2;
    const ext: Extents = new Map(box.ext);
    grow(ext, lane, e.l + width(left), e.r + width(right));
    return {
      ...box, h, ext, top: box.top + shift, bot: box.bot + shift, empty: false,
      draw: (ax, y) => {
        const shapes = box.draw(ax, y + shift);
        for (const list of [left, right]) {
          let ny = y + (h - height(list)) / 2;
          for (const { n, b } of list) {
            const isLeft = n.side === 'left';
            const edge = ax(lane) + (isLeft ? -e.l : e.r);
            const tip = n.floating || box.empty ? undefined : { x: edge, y: y + h / 2 };
            shapes.push(...b.draw(isLeft ? edge - NOTE_GAP - b.w : edge + NOTE_GAP, ny, tip));
            ny += b.h + 8;
          }
        }
        return shapes;
      },
    };
  }

  private partition(node: PartitionNode): Box {
    const PAD = 10;
    const body = this.seq(node.body);
    const look = lookOf('partition');
    const title = inFont(node.name, look, 14);
    const line = { stroke: look.stroke ?? '#000', strokeWidth: look.lineWidth ?? 1.5 };
    const round = radiusOf(look, node.frame === 'card' ? 6 : 0);
    const header = node.name ? title.h + 20 : PAD;
    const ext: Extents = new Map(body.ext);
    const [first, last] = laneRange(ext);
    const fe = ext.get(first)!;
    ext.set(first, { l: fe.l + PAD, r: fe.r });
    const le = ext.get(last)!;
    ext.set(last, { l: le.l, r: le.r + PAD });
    if (first === last) {
      const e = ext.get(first)!;
      const lack = Math.max(0, title.w + 30 - e.l - e.r);
      ext.set(first, { l: e.l + lack / 2, r: e.r + lack / 2 });
    }
    const h = header + body.h + PAD;
    return {
      ...body, ext, h, single: false, empty: false, near: 10,
      top: body.empty ? 0 : header + body.top,
      bot: body.empty ? h : header + body.bot,
      draw: (ax, y) => {
        const x1 = ax(first) - ext.get(first)!.l;
        const x2 = ax(last) + ext.get(last)!.r;
        const shapes: Shape[] = [{
          type: 'rect', x: x1, y, w: x2 - x1, h,
          ...(round > 0 ? { rx: round, ry: round } : {}),
          style: { fill: node.color ?? look.fill ?? 'none', ...line },
        }];
        if (node.name) {
          if (node.frame === 'rectangle' || node.frame === 'card') {
            shapes.push(...title.draw((x1 + x2) / 2, y + header / 2 - 2, 'middle'));
          } else {
            const tabR = x1 + title.w + 14;
            const tabB = y + title.h + 3;
            shapes.push({
              type: 'polyline',
              points: [[x1, tabB], [tabR - 8, tabB], [tabR, tabB - 8], [tabR, y]],
              style: { fill: 'none', ...line },
            });
            shapes.push(...title.draw(x1 + 3, y + title.h / 2 + 1, 'start'));
          }
        }
        shapes.push(...body.draw(ax, y + header));
        return shapes;
      },
    };
  }

  // --- branching ---------------------------------------------------------

  private if(node: IfNode): Box {
    if (node.branches.length > 1) return this.elseifChain(node);
    const lane = this.lane;
    const hex = hexagon(node.condition);
    const thenB = node.branches[0]!;
    const elseB: IfBranch = node.elseBranch ?? { label: '', body: [] };
    const a = this.seq(thenB.body);
    const b = this.seq(elseB.body);
    const thenLabel = label(thenB.label);
    const elseLabel = label(elseB.label);

    if (a.empty && !b.empty) return this.oneArmed(hex, b, a, lane, elseLabel, thenLabel);
    if (b.empty) {
      return a.single && a.out === null && sameLane(a, lane)
        ? this.sideExit(hex, a, lane, thenLabel, elseLabel)
        : this.oneArmed(hex, a, b, lane, thenLabel, elseLabel);
    }

    const [ea, eb] = [a, b].map((x) => x.ext.get(lane));
    const spread = ea && eb ? (ea.r + eb.l + BRANCH_GAP) / 2 : 0;
    const reach = hex.w / 2 + 10;
    // A branch alone in its lane stays clear of the diamond at the end.
    const clear = (e: Ext | undefined, side: 'l' | 'r', other: Ext | undefined): number => (e && !other ? e[side] + MERGE_R + 5 : 0);
    const offsets = [
      new Map([[lane, -Math.max(spread, reach, clear(ea, 'r', eb))]]),
      new Map([[lane, Math.max(spread, reach, clear(eb, 'l', ea))]]),
    ];
    return this.fan(hex, [a, b], offsets, [thenLabel, elseLabel], lane, true);
  }

  private switch(node: SwitchNode): Box {
    const lane = this.lane;
    const hex = hexagon(node.condition);
    const boxes = node.cases.map((c) => this.seq(c.body));
    const labels = node.cases.map((c) => label(c.label));
    if (boxes.length === 0) return this.leaf(hex.w, hex.h, hex.draw);
    const padded = boxes.map((box, i) => {
      const e: Extents = new Map(box.ext);
      grow(e, box.in, 0, labels[i]!.w);
      return e;
    });
    return this.fan(hex, boxes, pack(padded, lane), labels, lane, false, padded);
  }

  /**
   * Condition on top, branches side by side underneath, merging into a small
   * diamond. Lines leave the condition from its left/right corners.
   */
  private fan(
    hex: Hex, boxes: Box[], offsets: Array<Map<number, number>>, labels: RichText[],
    lane: number, labelsOnTop: boolean, exts: Extents[] = boxes.map((b) => b.ext),
  ): Box {
    const labelH = labelsOnTop ? 0 : Math.max(0, ...labels.map((l) => l.h));
    const lanes = new Set(boxes.map((b) => b.in)).size > 1;
    const enter = labelsOnTop ? (lanes ? 20 : 10) : labelH > 0 ? labelH + 22.8 : 20;
    const bodyY = hex.h + Math.max(enter, ...boxes.map((b) => (b.inArrow?.label ? connectorHeight(b.inArrow) : 0)));
    const bodyH = Math.max(...boxes.map((b) => b.h + connectorHeight(b.outArrow) - GAP));
    const live = boxes.filter((b) => b.out !== null).length;
    const mergeY = bodyY + bodyH + (labelsOnTop ? (lanes ? 10 : 6) : 20);
    const ext: Extents = new Map([[lane, { l: hex.w / 2, r: hex.w / 2 }]]);
    exts.forEach((e, i) => {
      for (const [l, v] of e) {
        const o = offsets[i]!.get(l) ?? 0;
        grow(ext, l, v.l - o, v.r + o);
      }
    });
    const h = live === 0 ? bodyY + bodyH : live === 1 ? mergeY : mergeY + MERGE_R * 2;

    return {
      h, ext, in: lane, out: live > 0 ? lane : null, top: 0, bot: h,
      draw: (ax, y) => {
        const shapes: Shape[] = [];
        const cx = ax(lane);
        const midY = y + hex.h / 2;
        const ends: Array<Point & { arrow?: ArrowNode | undefined }> = [];
        boxes.forEach((box, i) => {
          const at: Axes = (l) => ax(l) + (offsets[i]!.get(l) ?? 0);
          const x = at(box.in);
          const top = y + bodyY + box.top;
          const label = labels[i]!;
          const inside = Math.abs(x - cx) <= hex.w / 2;
          const dir = x < cx ? -1 : 1;
          const mid = y + Math.max(hex.h, bodyY - (labelsOnTop ? 5 : 23.7));
          const path: Array<[number, number]> = inside
            ? [[cx, y + hex.h], [cx, mid], [x, mid], [x, top]]
            : [[cx + (dir * hex.w) / 2, midY], [x, midY], [x, top]];
          // An empty branch draws straight through to the merge row.
          if (box.empty) path[path.length - 1]![1] = y + mergeY + (live > 1 ? MERGE_R : 0);
          else {
            shapes.push(...polyline(path, box.inArrow, !box.noHead));
            shapes.push(...box.draw(at, y + bodyY));
          }
          if (label.w > 0) {
            if (labelsOnTop && !inside) {
              shapes.push(...label.draw(cx + (dir * hex.w) / 2, midY - label.h / 2, dir < 0 ? 'end' : 'start'));
            } else {
              shapes.push(...label.draw(x + (labelsOnTop ? 4 : 0), y + bodyY - 17.4 - label.h / 2, 'start'));
            }
          }
          if (box.inArrow?.label) shapes.push(...arrowLabel(x, (midY + top) / 2, box.inArrow));
          if (box.empty) {
            shapes.push(...polyline(path, box.inArrow, false));
            ends.push({ x, y: path[path.length - 1]![1], arrow: box.inArrow });
          } else if (box.out !== null) {
            ends.push({ x: at(box.out), y: y + bodyY + box.bot, arrow: box.outArrow });
          }
        });
        shapes.push(...hex.draw(cx, y));
        shapes.push(...merge(ends, cx, y + mergeY));
        return shapes;
      },
    };
  }

  /** `if` whose single action ends the flow: drawn to the right. */
  private sideExit(hex: Hex, a: Box, lane: number, thenLabel: RichText, elseLabel: RichText): Box {
    const e = a.ext.get(lane)!;
    const dx = hex.w / 2 + SIDE_GAP + thenLabel.w + e.l;
    const h = Math.max(hex.h, a.h);
    const hexY = (h - hex.h) / 2;
    const aY = (h - a.h) / 2;
    const elseH = elseLabel.w > 0 ? elseLabel.h : 0;
    return {
      h: h - hexY + elseH, ext: new Map([[lane, { l: hex.w / 2, r: dx + e.r }]]), in: lane, out: lane,
      top: 0, bot: hex.h,
      draw: (ax, top) => {
        const y = top - hexY;
        const cx = ax(lane);
        const mid = y + h / 2;
        const shapes = [
          ...hex.draw(cx, y + hexY),
          ...polyline([[cx + hex.w / 2, mid], [cx + dx - e.l, mid]], a.inArrow, !a.noHead),
          ...a.draw((l) => ax(l) + dx, y + aY),
          ...thenLabel.draw(cx + hex.w / 2, mid - thenLabel.h / 2, 'start'),
        ];
        if (elseH > 0) shapes.push(...elseLabel.draw(cx + 4, y + hexY + hex.h + elseLabel.h / 2, 'start'));
        return shapes;
      },
    };
  }

  /** `if` without an else body: the body stays on-axis, the bypass goes right. */
  private oneArmed(
    hex: Hex, a: Box, b: Box, lane: number, thenLabel: RichText, elseLabel: RichText,
  ): Box {
    const bodyY = hex.h + Math.max(connectorHeight(a.inArrow), thenLabel.w > 0 ? thenLabel.h + 11.6 : 0);
    const both = a.out !== null;
    const joinY = bodyY + a.h + (both ? connectorHeight(a.outArrow) : 22);
    const h = both ? joinY + MERGE_R * 2 : joinY;
    const ext: Extents = new Map(a.ext);
    grow(ext, lane, hex.w / 2, hex.w / 2 + Math.max(HEX_ROOM, elseLabel.w - LOOP_GAP));
    grow(ext, a.in, 0, thenLabel.w + 4);
    const last = laneRange(ext)[1];
    const edge = ext.get(last)!.r + LOOP_GAP;
    grow(ext, last, 0, edge);
    return {
      h, ext, in: lane, out: lane, top: 0, bot: h, outArrow: undefined,
      draw: (ax, y) => {
        const cx = ax(lane);
        const side = ax(last) + edge;
        const midY = y + hex.h / 2;
        const shapes = [
          ...hex.draw(cx, y),
          ...connector({ x: cx, y: y + hex.h }, { x: ax(a.in), y: y + bodyY + a.top }, a.inArrow, !a.noHead && !a.empty),
          ...a.draw(ax, y + bodyY),
          ...thenLabel.draw(ax(a.in) + 4, y + hex.h + thenLabel.h / 2, 'start'),
          ...elseLabel.draw(cx + hex.w / 2, midY - elseLabel.h / 2, 'start'),
        ];
        const endY = both ? y + joinY + MERGE_R : y + joinY;
        shapes.push(...polyline(
          [[cx + hex.w / 2, midY], [side, midY], [side, endY], [both ? cx + MERGE_R : cx, endY]],
          b.inArrow, both));
        shapes.push(...marker(side, midY, endY, b.inArrow));
        if (both) {
          shapes.push(...connector(
            { x: ax(a.out!), y: y + bodyY + a.bot }, { x: cx, y: y + joinY }, a.outArrow, true));
          shapes.push(diamond(cx, y + joinY));
        }
        return shapes;
      },
    };
  }

  /** `if / elseif / … / else` as a row of conditions chained left to right. */
  private elseifChain(node: IfNode): Box {
    const lane = this.lane;
    const hexes = node.branches.map((b) => hexagon(b.condition ?? node.condition));
    const branches = [...node.branches, node.elseBranch ?? { label: '', body: [] }];
    const boxes = branches.map((b) => this.seq(b.body));
    const labels = branches.map((b) => label(b.label));
    const elseIdx = branches.length - 1;
    const columns = boxes.map((box, i) => {
      const e: Extents = new Map(box.ext);
      const hw = i === elseIdx ? 15 : hexes[i]!.w / 2;
      grow(e, lane, Math.max(hw, i === elseIdx ? labels[i]!.w - 5 : 0), hw);
      if (i !== elseIdx) grow(e, box.in, 0, labels[i]!.w + 4);
      return e;
    });
    const offsets = pack(columns, lane);
    // The line in turns on its way from the step before.
    const rowY = 0;
    const hexH = Math.max(...hexes.map((x) => x.h));
    const bodyY = rowY + hexH + Math.max(GAP, ...labels.map((l) => (l.w > 0 ? l.h + 20 : 0)));
    const bodyH = Math.max(...boxes.map((b) => b.h));
    const live = boxes.filter((b) => b.out !== null).length;
    const busY = bodyY + bodyH + 20;
    const ext: Extents = new Map();
    columns.forEach((e, i) => {
      for (const [l, v] of e) {
        const o = offsets[i]!.get(l) ?? 0;
        grow(ext, l, v.l - o, v.r + o);
      }
    });
    const h = live > 0 ? busY : bodyY + bodyH;
    return {
      h, ext, in: lane, out: live > 0 ? lane : null, top: -15, bot: h, noHead: true,
      draw: (ax, y) => {
        const shapes: Shape[] = [];
        const cx = ax(lane);
        const cols = offsets.map((o) => cx + (o.get(lane) ?? 0));
        const midY = y + rowY + hexH / 2;
        const hexTop = (i: number): number => midY - hexes[i]!.h / 2;
        shapes.push(...polyline([[cx, y - 15], [cols[0]!, y - 15], [cols[0]!, hexTop(0)]], undefined, true));
        const drops: number[] = [];
        boxes.forEach((box, i) => {
          const at: Axes = (l) => ax(l) + (offsets[i]!.get(l) ?? 0);
          const x = at(box.in);
          const to = { x, y: box.empty ? y + busY : y + bodyY + box.top };
          const head = !box.noHead;
          if (i === elseIdx) {
            const prev = cols[i - 1]! + hexes[i - 1]!.w / 2;
            shapes.push(...polyline([[prev, midY], [x, midY], [to.x, to.y]], box.inArrow, head));
            shapes.push(...labels[i]!.draw(prev, midY - labels[i]!.h / 2, 'start'));
          } else {
            const hex = hexes[i]!;
            if (i > 0) {
              shapes.push(...polyline(
                [[cols[i - 1]! + hexes[i - 1]!.w / 2, midY], [cols[i]! - hex.w / 2, midY]], undefined, true));
            }
            shapes.push(...hex.draw(cols[i]!, hexTop(i)));
            shapes.push(...connector({ x: cols[i]!, y: hexTop(i) + hex.h }, to, box.inArrow, head));
            shapes.push(...labels[i]!.draw(cols[i]! + 4, hexTop(i) + hex.h + labels[i]!.h / 2, 'start'));
          }
          shapes.push(...box.draw(at, y + bodyY));
          if (box.out !== null) {
            const ox = at(box.out);
            if (!box.empty) {
              shapes.push(...polyline([[ox, y + bodyY + box.bot], [ox, y + busY]], box.outArrow, true));
            }
            drops.push(ox);
          }
        });
        if (live > 0) {
          drops.push(cx);
          shapes.push(...polyline([[Math.min(...drops), y + busY], [Math.max(...drops), y + busY]], undefined, false));
        }
        return shapes;
      },
    };
  }

  private fork(node: ForkNode | SplitNode): Box {
    const lane = this.lane;
    const isFork = node.type === 'fork';
    const steps = node.branches.map((b) => b.filter((n) => !/^(?:arrow|note|label|swimlane|detach|kill)$/.test(n.type)).length);
    const boxes = node.branches.map((b) => {
      if (new Set(steps).size > 1) this.gap = WIDE_GAP;
      const box = this.seq(b);
      this.gap = GAP;
      return box;
    });
    const caption = label(isFork ? node.label ?? '' : '');
    const columns = boxes.map((b) => {
      const e: Extents = new Map(b.ext);
      grow(e, b.in, 10, Math.max(10, labelWidth(b.inArrow)));
      if (isFork) for (const v of e.values()) [v.l, v.r] = [v.l + FORK_GAP - 16, v.r + FORK_GAP - 16];
      return e;
    });
    const offsets = pack(columns, lane, isFork ? 4 : BRANCH_GAP);
    const barH = isFork ? 6 : 1.5;
    const bodyY = (isFork ? barH : 0) + Math.max(...boxes.map((b) => connectorHeight(b.inArrow)));
    const bodyH = Math.max(...boxes.map((b) => b.h));
    const live = boxes.filter((b) => b.out !== null).length;
    const toDiamond = isFork && node.merge;
    const endY = bodyY + bodyH + Math.max(...boxes.map((b) => connectorHeight(b.outArrow))) - (toDiamond ? 10 : 0);
    const h = live === 0 ? bodyY + bodyH : endY + (toDiamond ? MERGE_R * 2 : isFork ? barH : 0);
    const ext: Extents = new Map();
    columns.forEach((e, i) => {
      for (const [l, v] of e) {
        const o = offsets[i]!.get(l) ?? 0;
        grow(ext, l, v.l - o, v.r + o);
      }
    });
    const barLanes = laneRange(ext);
    if (caption.w > 0) grow(ext, barLanes[1], 0, ext.get(barLanes[1])!.r + caption.w + 6);
    const labelRoom = caption.w > 0 ? caption.w + 6 : 0;
    const hiddenIn = (b: Box): boolean => b.inArrow?.style === 'hidden';
    const multiStart = boxes.every(hiddenIn);

    return {
      h, ext, in: lane, out: live > 0 ? lane : null, top: 0, bot: h,
      ...(multiStart ? { inArrow: { type: 'arrow', label: '', style: 'hidden' } as ArrowNode } : {}),
      draw: (ax, y) => {
        const shapes: Shape[] = [];
        const ports = boxes.map((b, i) => {
          const at: Axes = (l) => ax(l) + (offsets[i]!.get(l) ?? 0);
          return { b, at, inX: at(b.in), outX: b.out === null ? null : at(b.out) };
        });
        const bar = (by: number, xs: number[]): void => {
          if (xs.length === 0) return;
          const x1 = isFork ? ax(barLanes[0]) - ext.get(barLanes[0])!.l : Math.min(...xs, ax(lane));
          const x2 = isFork
            ? ax(barLanes[1]) + ext.get(barLanes[1])!.r - labelRoom
            : Math.max(...xs, ax(lane));
          const color = isFork ? lookOf('activity').barColor ?? BAR : lookOf('arrow').stroke ?? LINE;
          shapes.push({
            type: 'rect', x: x1, y: by, w: x2 - x1, h: barH, ...(isFork ? { rx: 2.5, ry: 2.5 } : {}),
            style: { fill: color, stroke: color, strokeWidth: isFork ? 1 : 0 },
          });
          if (caption.w > 0 && by > y) shapes.push(...caption.draw(x2 + 5, by + barH / 2, 'start'));
        };
        bar(y, ports.filter((p) => !hiddenIn(p.b)).map((p) => p.inX));
        const ends: Array<Point & { arrow?: ArrowNode | undefined }> = [];
        for (const p of ports) {
          const by = y + bodyY + (bodyH - p.b.h) / 2;
          const passThrough = p.b.empty && p.outX !== null;
          shapes.push(...connector(
            { x: p.inX, y: y + barH }, { x: p.inX, y: passThrough ? y + endY : by + p.b.top },
            p.b.inArrow, !p.b.noHead));
          shapes.push(...p.b.draw(p.at, by));
          if (p.outX === null || passThrough) continue;
          if (toDiamond) ends.push({ x: p.outX, y: by + p.b.bot, arrow: p.b.outArrow });
          else shapes.push(...connector({ x: p.outX, y: by + p.b.bot }, { x: p.outX, y: y + endY }, p.b.outArrow, true));
        }
        if (live > 0) {
          if (toDiamond) shapes.push(...merge(ends, ax(lane), y + endY, true));
          else bar(y + endY, ports.flatMap((p) => (p.outX === null ? [] : [p.outX])));
        }
        return shapes;
      },
    };
  }

  // --- loops -------------------------------------------------------------

  private loopBody(body: ActivityNode[], backward?: ActivityNode[]): {
    box: Box; back: Box | null; breaks: number;
  } {
    this.loops.push(0);
    const box = this.seq(body);
    const back = backward ? this.seq(backward) : null;
    return { box, back, breaks: this.loops.pop()! };
  }

  private while(node: WhileNode): Box {
    const lane = this.lane;
    const hex = hexagon(node.condition);
    const { box, back } = this.loopBody(node.body, node.backward);
    const yes = label(node.yesLabel);
    const no = label(node.noLabel);
    const bodyY = hex.h + Math.max(connectorHeight(box.inArrow), yes.w > 0 ? yes.h + 18.9 : 0) + (back ? 5 : 0);
    const bodyH = Math.max(box.h, back ? back.h - 10 : 0, box.empty ? 10 : 0);
    const backY = bodyY + bodyH + JOIN_ROW;
    const h = backY + 12;
    const ext: Extents = new Map(box.ext);
    grow(ext, lane, hex.w / 2 + HEX_ROOM, hex.w / 2 + HEX_ROOM);
    grow(ext, box.in, 0, yes.w + 4);
    const sides = loopSides(ext, back);
    grow(sides.ext, lane, hex.w / 2 + no.w, 0);

    return {
      h, ext: sides.ext, in: lane, out: lane, top: 0, bot: h,
      draw: (ax, y) => {
        const cx = ax(lane);
        const midY = y + hex.h / 2;
        const leftX = ax(sides.first) - sides.left;
        this.breaks.push([]);
        const shapes = [
          ...hex.draw(cx, y),
          ...connector(
            { x: cx, y: y + hex.h }, { x: ax(box.in), y: y + bodyY + box.top }, box.inArrow,
            !box.noHead && !box.empty),
          ...box.draw(ax, y + bodyY),
          ...yes.draw(ax(box.in) + 4, y + hex.h + yes.h / 2, 'start'),
          ...no.draw(cx - hex.w / 2, midY - no.h / 2, 'end'),
        ];
        const breaks = this.breaks.pop()!;
        if (box.out !== null) {
          shapes.push(...backPath(
            { x: ax(box.out), y: y + bodyY + box.bot }, y + backY, ax(sides.last) + sides.right,
            { x: cx + hex.w / 2, y: midY }, back, box.outArrow));
        }
        shapes.push(...polyline([[cx - hex.w / 2, midY], [leftX, midY], [leftX, y + h], [cx, y + h]], undefined, false));
        shapes.push(...marker(leftX, midY, y + h));
        for (const b of breaks) shapes.push(...polyline([[b.x, b.y], [leftX, b.y]], undefined, true));
        return shapes;
      },
    };
  }

  private repeat(node: RepeatNode): Box {
    const lane = this.lane;
    const entry = node.entry
      ? this.action(node.entry)
      : this.leaf(MERGE_R * 2, MERGE_R * 2, (cx, y) => [diamond(cx, y)]);
    // An arrow head halfway up the line back takes the place between two halves.
    const steps = node.body.filter((n) => n.type === 'action').length;
    if (!node.backward && steps === node.body.length && steps % 2 === 0) this.gap = 27.5;
    const { box, back, breaks: breakCount } = this.loopBody(node.body, node.backward);
    this.gap = GAP;
    const condLane = this.lane;
    const hex = hexagon(node.condition);
    const yes = label(node.yesLabel);
    const no = label(node.noLabel);
    const bodyY = entry.h + connectorHeight(box.inArrow);
    const bodyH = Math.max(box.h, back ? back.h - 10 : 0);
    const hexY = bodyY + bodyH + (box.empty ? 0 : connectorHeight(box.outArrow));
    const exitH = Math.max(no.w > 0 ? no.h - 1.1 : 0, breakCount > 0 ? 12 : 0);
    const h = hexY + hex.h + exitH;
    const ext: Extents = new Map(box.ext);
    union(ext, entry.ext);
    grow(ext, condLane, hex.w / 2, hex.w / 2 + Math.max(HEX_ROOM, back ? 0 : yes.w - LOOP_GAP));
    grow(ext, condLane, 0, no.w + 4);
    const sides = loopSides(ext, back, breakCount > 0);

    return {
      h, ext: sides.ext, in: lane, out: condLane, top: 0, bot: h,
      draw: (ax, y) => {
        const cx = ax(condLane);
        const midY = y + hexY + hex.h / 2;
        this.breaks.push([]);
        const shapes = [
          ...entry.draw(ax, y),
          ...connector(
            { x: ax(lane), y: y + entry.h }, { x: ax(box.in), y: y + bodyY + box.top }, box.inArrow,
            !box.noHead && !box.empty),
          ...box.draw(ax, y + bodyY),
          ...hex.draw(cx, y + hexY),
          ...yes.draw(cx + hex.w / 2, midY - yes.h / 2, 'start'),
          ...no.draw(cx + 4, y + hexY + hex.h + no.h / 2, 'start'),
        ];
        const breaks = this.breaks.pop()!;
        if (box.out !== null) {
          shapes.push(...connector(
            { x: ax(box.out), y: y + bodyY + box.bot }, { x: cx, y: y + hexY }, box.outArrow, true));
        }
        shapes.push(...backPath(
          { x: cx + hex.w / 2, y: midY }, midY, ax(sides.last) + sides.right,
          { x: ax(lane) + entry.ext.get(lane)!.r, y: y + entry.h / 2 }, back));
        if (exitH > 0) {
          shapes.push(...polyline([[cx, y + hexY + hex.h], [cx, y + h]], undefined, false));
        }
        const leftX = ax(sides.first) - sides.left;
        for (const b of breaks) {
          shapes.push(...polyline([[b.x, b.y], [leftX, b.y], [leftX, y + h], [cx, y + h]], undefined, false));
        }
        return shapes;
      },
    };
  }
}

// --- extents ---------------------------------------------------------------

function grow(ext: Extents, lane: number, l: number, r: number): void {
  const e = ext.get(lane) ?? { l: 0, r: 0 };
  ext.set(lane, { l: Math.max(e.l, l), r: Math.max(e.r, r) });
}

function union(into: Extents, from: Extents): void {
  for (const [lane, e] of from) grow(into, lane, e.l, e.r);
}

function laneRange(ext: Extents): [number, number] {
  const keys = [...ext.keys()];
  return [Math.min(...keys), Math.max(...keys)];
}

function sameLane(box: Box, lane: number): boolean {
  return box.ext.size === 1 && box.ext.has(lane);
}

/**
 * Arrange columns side by side within each lane they use. Columns are centred
 * on the axis; a lone column in a lane other than `home` stays on-axis.
 */
function pack(columns: Extents[], home: number, gap = BRANCH_GAP): Array<Map<number, number>> {
  const offsets = columns.map(() => new Map<number, number>());
  const lanes = new Set(columns.flatMap((c) => [...c.keys()]));
  lanes.add(home);
  for (const lane of lanes) {
    let x = 0;
    const centers: number[] = [];
    const members: number[] = [];
    columns.forEach((c, i) => {
      const e = c.get(lane);
      if (!e) return;
      if (members.length > 0) x += gap;
      centers.push(x + e.l);
      members.push(i);
      x += e.l + e.r;
    });
    if (members.length === 0) continue;
    const middle = (centers[0]! + centers[centers.length - 1]!) / 2;
    members.forEach((col, k) => offsets[col]!.set(lane, centers[k]! - middle));
  }
  return offsets;
}

/** Reserve room beside a loop for its return path and its exit line. */
function loopSides(ext: Extents, back: Box | null, exitLeft = true): {
  ext: Extents; first: number; last: number; left: number; right: number;
} {
  const [first, last] = laneRange(ext);
  const b = back ? back.ext.get(back.in)! : { l: 0, r: 0 };
  const left = ext.get(first)!.l + LOOP_GAP;
  const right = ext.get(last)!.r + LOOP_GAP + b.l;
  const out: Extents = new Map(ext);
  grow(out, last, 0, right + b.r + (back ? 0 : HEAD_W / 2));
  if (exitLeft) grow(out, first, left + HEAD_W / 2, 0);
  return { ext: out, first, last, left, right };
}

// --- drawing primitives ------------------------------------------------------

interface Hex {
  w: number;
  h: number;
  draw(cx: number, y: number): Shape[];
}

function hexagon(condition: string): Hex {
  const look = lookOf('activitydiamond');
  const text = inFont(condition, look, LABEL_FONT);
  const beside = setting('conditionStyle') === 'diamond';
  if (text.w === 0 || beside) {
    const d = MERGE_R * 2;
    return { w: d, h: d, draw: (cx, y) => [diamond(cx, y), ...text.draw(cx + 6, y - text.h / 2 - 1, 'start')] };
  }
  const w = Math.max(24, text.w) + 24;
  const h = Math.max(24, text.h + 10);
  return {
    w, h,
    draw(cx, y) {
      const l = cx - w / 2;
      const r = cx + w / 2;
      return [
        {
          type: 'polygon',
          points: [[l + 12, y], [r - 12, y], [r, y + h / 2], [r - 12, y + h], [l + 12, y + h], [l, y + h / 2]],
          style: diamondStyle(),
        },
        ...text.draw(cx, y + h / 2, 'middle'),
      ];
    },
  };
}

function diamondStyle(): Style {
  const look = lookOf('activitydiamond');
  return { fill: look.fill ?? FILL, stroke: look.stroke ?? LINE, strokeWidth: look.lineWidth ?? lookOf('activity').lineWidth ?? 0.5 };
}

function diamond(cx: number, y: number): Shape {
  const r = MERGE_R;
  return {
    type: 'polygon',
    points: [[cx, y], [cx + r, y + r], [cx, y + r * 2], [cx - r, y + r]],
    style: diamondStyle(),
  };
}

function circle(cx: number, cy: number, r: number, fill: string, stroke: string): Shape {
  return { type: 'circle', cx, cy, r, style: { fill, stroke, strokeWidth: 1 } };
}

function mergeArrows(...arrows: Array<ArrowNode | undefined>): ArrowNode | undefined {
  const set = arrows.filter((a): a is ArrowNode => a !== undefined);
  if (set.length < 2) return set[0];
  return {
    type: 'arrow',
    label: set.map((a) => a.label).filter(Boolean).join('\n'),
    ...Object.assign({}, ...set.map((a) => ({
      ...(a.color ? { color: a.color } : {}),
      ...(a.style ? { style: a.style } : {}),
    }))),
  };
}

function connectorHeight(arrow: ArrowNode | undefined): number {
  return arrow?.label ? label(arrow.label).h + 28.6 : GAP;
}

function labelWidth(arrow: ArrowNode | undefined): number {
  return arrow?.label ? label(arrow.label).w + 4 : 0;
}

function arrowLabel(x: number, cy: number, arrow: ArrowNode): Shape[] {
  return label(arrow.label).draw(x + 4, cy, 'start');
}

/** Text in the font of `look`. */
function inFont(text: string, look: SkinProps, usual: number, bold = false): RichText {
  const block = richText(text, sizeOf(look, usual), bold || /bold/.test(look.fontStyle ?? ''));
  if (!look.text && !look.fontFamily && !look.fontStyle) return block;
  return {
    ...block, draw: (...at) => recolorText(block.draw(...at), look), drawCentered: (...at) => recolorText(block.drawCentered(...at), look),
  };
}

/** What is written at arrows, `yes` and `no` included. */
const label = (text: string): RichText => inFont(text, lookOf('arrow'), LABEL_FONT);

/** Vertical connector with an elbow when the two ends are not aligned. */
function connector(from: Point, to: Point, arrow: ArrowNode | undefined, head: boolean): Shape[] {
  const aligned = Math.abs(from.x - to.x) < 0.5;
  const elbow = Math.max(from.y, to.y - 15);
  const shapes = polyline(
    aligned
      ? [[from.x, from.y], [to.x, to.y]]
      : [[from.x, from.y], [from.x, elbow], [to.x, elbow], [to.x, to.y]],
    arrow, head);
  if (arrow?.label && arrow.style !== 'hidden') {
    shapes.push(...arrowLabel(to.x, (from.y + to.y) / 2 - 3, arrow));
  }
  return shapes;
}

function polyline(
  raw: Array<[number, number]>, arrow: ArrowNode | undefined, head: boolean,
): Shape[] {
  if (arrow?.style === 'hidden') return [];
  const pts = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1]![0], p[1] - raw[i - 1]![1]) > 0.01);
  if (pts.length < 2) return [];
  const look = lookOf('arrow');
  const color = arrow?.color ?? look.stroke ?? LINE;
  const style: Style = { stroke: color, strokeWidth: arrow?.style === 'bold' ? 2 : look.lineWidth ?? 1 };
  if (arrow?.style === 'dashed') style.strokeDasharray = '7,7';
  if (arrow?.style === 'dotted') style.strokeDasharray = '1,3';
  const shapes: Shape[] = pts.length === 2
    ? [{ type: 'line', x1: pts[0]![0], y1: pts[0]![1], x2: pts[1]![0], y2: pts[1]![1], style }]
    : [{ type: 'polyline', points: pts, style: { ...style, fill: 'none' } }];
  if (head) {
    const [tx, ty] = pts[pts.length - 1]!;
    const [px, py] = pts[pts.length - 2]!;
    const len = Math.hypot(tx - px, ty - py);
    const ux = (tx - px) / len;
    const uy = (ty - py) / len;
    const back = (along: number, side: number): [number, number] =>
      [tx - ux * along - uy * side, ty - uy * along + ux * side];
    shapes.push({
      type: 'polygon',
      points: [[tx, ty], back(HEAD, HEAD_W / 2), back(HEAD * 0.6, 0), back(HEAD, -HEAD_W / 2)],
      style: { fill: color, stroke: color, strokeWidth: 1 },
    });
  }
  return shapes;
}

/** Arrow head halfway along the vertical line at `x`. */
function marker(x: number, from: number, to: number, arrow?: ArrowNode): Shape[] {
  const half = (from + to) / 2;
  return polyline([[x, half - Math.sign(to - from) * HEAD * 0.6], [x, half]], arrow, true);
}

/** Bring branch ends together at `(cx, y)`: a diamond when several are live. */
function merge(
  ends: Array<Point & { arrow?: ArrowNode | undefined }>, cx: number, y: number, always = false,
): Shape[] {
  if (ends.length === 0) return [];
  if (ends.length === 1 && !always) {
    const e = ends[0]!;
    return polyline([[e.x, e.y], [e.x, y], [cx, y]], e.arrow, false);
  }
  const shapes: Shape[] = [];
  const mid = y + MERGE_R;
  if (!always && setting('conditionEndStyle') === 'hline') {
    const xs = [cx, ...ends.map((e) => e.x)];
    for (const e of ends) shapes.push(...connector(e, { x: e.x, y: mid }, e.arrow, true));
    return [
      ...shapes, ...polyline([[Math.min(...xs), mid], [Math.max(...xs), mid]], undefined, false),
      ...polyline([[cx, mid], [cx, y + MERGE_R * 2]], undefined, false),
    ];
  }
  for (const e of ends) {
    if (Math.abs(e.x - cx) <= MERGE_R) {
      shapes.push(...connector(e, { x: cx, y }, e.arrow, true));
      continue;
    }
    const side = e.x < cx ? cx - MERGE_R : cx + MERGE_R;
    shapes.push(...polyline([[e.x, e.y], [e.x, mid], [side, mid]], e.arrow, true));
    if (e.arrow?.label) shapes.push(...arrowLabel(e.x, (e.y + mid) / 2, e.arrow));
  }
  shapes.push(diamond(cx, y));
  return shapes;
}

/** Loop return line up the right-hand side, through `back` when present. */
function backPath(
  from: Point, rowY: number, x: number, to: Point, back: Box | null, arrow?: ArrowNode,
): Shape[] {
  if (!back) {
    const shapes = polyline([[from.x, from.y], [from.x, rowY], [x, rowY], [x, to.y], [to.x, to.y]], arrow, true);
    // Mid-way direction marker on the long vertical run.
    shapes.push(...marker(x, rowY, to.y, arrow));
    return shapes;
  }
  const top = (rowY + to.y - back.h) / 2;
  return [
    ...polyline([[from.x, from.y], [from.x, rowY], [x, rowY], [x, top + back.bot]], arrow, true),
    ...back.draw(() => x, top),
    ...polyline([[x, top + back.top], [x, to.y], [to.x, to.y]], undefined, true),
  ];
}

/**
 * Moves everything to the margins of the page. Boxes with slanted sides ask
 * for more room to their left and right than others.
 */
function trimmed(shapes: Shape[]): { width: number; height: number } {
  const all = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
  const add = (l: number, t: number, r: number, b: number): void => {
    all.l = Math.min(all.l, l);
    all.t = Math.min(all.t, t);
    all.r = Math.max(all.r, r);
    all.b = Math.max(all.b, b);
  };
  const walk = (list: Shape[]): void => list.forEach((s) => {
    if (s.type === 'group') return walk(s.children);
    const box = shapeBounds(s);
    if (!box) return;
    if (s.type === 'rect') add(box.x - 1, box.y - 1, box.x + box.w - 1, box.y + box.h - 1);
    else if (s.type === 'polygon') add(box.x - 10, box.y, box.x + box.w + 10, box.y + box.h);
    else if (s.type === 'circle') add(box.x, box.y, box.x + box.w - 1, box.y + box.h - 1);
    else add(box.x, box.y, box.x + box.w, box.y + box.h);
  });
  walk(shapes);
  if (!Number.isFinite(all.l)) return { width: 40, height: 40 };
  translateShapes(shapes, PAGE_PAD - all.l, PAGE_PAD - all.t);
  return { width: Math.ceil(all.r - all.l + PAGE_PAD + 20), height: Math.ceil(all.b - all.t + PAGE_PAD + 20) };
}

// --- entry point -------------------------------------------------------------

export function layoutActivity(ast: ActivityAst): Scene {
  // A lane of its own needs no borders.
  const lanes = (ast.swimlanes?.length ?? 0) > 1 ? ast.swimlanes! : [];
  const minW = parseFloat(ast.styles?.element?.minimumwidth ?? '');
  const builder = new Builder(lanes, Number.isFinite(minW) && minW > 0 ? minW : 0);
  const body = builder.seq(ast.body);

  const laneLook = lookOf('swimlane');
  const headers = lanes.map((l) => inFont(l.name, laneLook, 18));
  const headerH = lanes.length > 0 ? Math.max(...headers.map((x) => x.h)) + 5 : 0;
  const count = Math.max(1, lanes.length);

  const axes: number[] = [];
  const edges: number[] = [PAGE_PAD + (lanes.length > 0 ? 5 : 0)];
  for (let i = 0; i < count; i++) {
    const e = body.ext.get(i) ?? { l: 0, r: 0 };
    const pad = lanes.length > 0 ? LANE_PAD : 0;
    const natural = e.l + e.r + pad * 2;
    const w = Math.max(natural, headers[i] ? headers[i]!.w + 10 : 0);
    axes.push(edges[i]! + pad + e.l + (w - natural) / 2);
    edges.push(edges[i]! + w);
  }
  const contentRight = edges[count]!;
  const width = contentRight + PAGE_PAD;
  const top = PAGE_PAD + (lanes.length > 0 ? 2.7 : 0);
  const bodyY = top + headerH;
  const bottom = bodyY + body.h;

  const shapes: Shape[] = [];
  lanes.forEach((lane, i) => {
    if (!lane.color) return;
    shapes.push({
      type: 'rect', x: edges[i]!, y: top, w: edges[i + 1]! - edges[i]!, h: bottom - top,
      style: { fill: lane.color, stroke: 'none', strokeWidth: 0 },
    });
  });
  if (lanes.length > 0) {
    for (const x of edges) {
      shapes.push({
        type: 'line', x1: x, y1: top, x2: x, y2: bottom,
        style: { stroke: laneLook.stroke ?? '#000', strokeWidth: laneLook.lineWidth ?? 1.5 },
      });
    }
    headers.forEach((text, i) => {
      shapes.push(...text.draw((edges[i]! + edges[i + 1]!) / 2, top + (headerH - 5) / 2, 'middle'));
    });
  }
  shapes.push(...body.draw((l) => axes[l]!, bodyY));
  shapes.push(...builder.gotoLines());

  const size = lanes.length > 0
    ? fitCanvas(shapes, width + 13, bottom + 20, PAGE_PAD)
    : trimmed(shapes);
  const ground = setting('backgroundColor');
  return decoratePage({ ...size, background: ground ? cssColor(ground) : '#fff', children: shapes },
    { ...ast.page, ...(ast.title ? { title: { text: ast.title } } : {}) }, PAGE_MARGIN);
}
