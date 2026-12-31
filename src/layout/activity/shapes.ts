import type { ActionNode } from '../../ast/activity.js';
import type { Shape, Style } from '../../scene/types.js';
import { linked } from '../common/links.js';
import { richText } from '../common/text.js';

const PAD_X = 11;
const PAD_Y = 9;
const NOTCH = 10;

/** Outline variants selected by `<<stereotype>>`. */
export function actionShape(node: ActionNode, minW: number, fill: string, line: string): ActionShape {
  const shape = build(node, minW, fill, line);
  return node.link ? { ...shape, draw: (cx, y) => linked(shape.draw(cx, y), node.link) } : shape;
}

interface ActionShape { w: number; h: number; draw(cx: number, y: number): Shape[] }

function build(node: ActionNode, minW: number, fill: string, line: string): ActionShape {
  const text = richText(node.text || ' ', 12);
  const h = text.h + PAD_Y * 2;
  const style: Style = { fill: node.color ?? fill, stroke: line, strokeWidth: 0.75 };
  const kind = node.shape ?? '';

  // Extra width on each side for shapes whose outline cuts into the box.
  let left = 0;
  let right = 0;
  switch (kind) {
    case 'input': case 'trigger': case 'output': case 'sendsignal': right = NOTCH; break;
    case 'acceptevent': left = NOTCH; break;
    case 'objectsignal': left = right = NOTCH; break;
    case 'load': case 'save': case 'continuous': left = right = NOTCH; break;
    case 'procedure': left = right = 6; break;
  }

  if (kind === 'icon') {
    return { w: text.w, h: text.h, draw: (cx, y) => text.draw(cx, y + text.h / 2, 'middle') };
  }
  if (kind === 'timeevent') {
    const hh = 24;
    return {
      w: text.w + 8, h: hh + text.h + 4,
      draw: (cx, y) => [
        {
          type: 'polygon',
          points: [[cx - 12, y], [cx + 12, y], [cx - 12, y + hh], [cx + 12, y + hh]],
          style,
        },
        ...text.draw(cx, y + hh + 4 + text.h / 2, 'middle'),
      ],
    };
  }

  const w = Math.max(minW, text.w + PAD_X * 2 + left + right);
  return {
    w, h,
    draw(cx, y) {
      const l = cx - w / 2;
      const r = cx + w / 2;
      const b = y + h;
      const m = y + h / 2;
      const poly = (points: Array<[number, number]>): Shape => ({ type: 'polygon', points, style });
      const shapes: Shape[] = [];
      switch (kind) {
        case 'input': case 'trigger':
          shapes.push(poly([[l, y], [r, y], [r - NOTCH, m], [r, b], [l, b]]));
          break;
        case 'output': case 'sendsignal':
          shapes.push(poly([[l, y], [r - NOTCH, y], [r, m], [r - NOTCH, b], [l, b]]));
          break;
        case 'acceptevent':
          shapes.push(poly([[l, y], [r, y], [r, b], [l, b], [l + NOTCH, m]]));
          break;
        case 'objectsignal':
          shapes.push(poly([[l, y], [r - NOTCH, y], [r, m], [r - NOTCH, b], [l, b], [l + NOTCH, m]]));
          break;
        case 'load':
          shapes.push(poly([[l, y], [r - NOTCH, y], [r, b], [l + NOTCH, b]]));
          break;
        case 'save':
          shapes.push(poly([[l + NOTCH, y], [r, y], [r - NOTCH, b], [l, b]]));
          break;
        case 'continuous': {
          const open: Style = { stroke: line, strokeWidth: 0.75, fill: 'none' };
          if (node.color) {
            shapes.push({
              type: 'polygon',
              points: [[l + NOTCH, y], [r - NOTCH, y], [r, m], [r - NOTCH, b], [l + NOTCH, b], [l, m]],
              style: { fill: node.color, stroke: 'none', strokeWidth: 0 },
            });
          }
          shapes.push(
            { type: 'polyline', points: [[l + NOTCH, y], [l, m], [l + NOTCH, b]], style: open },
            { type: 'polyline', points: [[r - NOTCH, y], [r, m], [r - NOTCH, b]], style: open },
          );
          break;
        }
        case 'task': case 'object':
          shapes.push({ type: 'rect', x: l, y, w, h, style });
          break;
        case 'procedure':
          shapes.push({ type: 'rect', x: l, y, w, h, style });
          for (const x of [l + 6, r - 6]) {
            shapes.push({ type: 'line', x1: x, y1: y, x2: x, y2: b, style: { stroke: line, strokeWidth: 0.75 } });
          }
          break;
        default:
          shapes.push({ type: 'rect', x: l, y, w, h, rx: 12, ry: 12, style });
      }
      shapes.push(...text.draw(cx + (left - right) / 2, m, 'middle'));
      return shapes;
    },
  };
}
