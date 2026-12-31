import type { ArrowMarker } from '../../ast/sequence.js';
import type { Shape, Style } from '../../scene/types.js';

type Point = [number, number];

export interface ArrowEnds {
  start?: ArrowMarker | undefined;
  startHead?: ArrowMarker | undefined;
  end?: ArrowMarker | undefined;
  endHead?: ArrowMarker | undefined;
}

export interface ArrowLook {
  color: string;
  width: number;
  dash?: string | undefined;
  /** `skinparam style strictuml`: plain triangles instead of barbs. */
  triangle?: boolean;
}

const HEAD_L = 10;
const HEAD_W = 4;
const CIRCLE_R = 4;

export const hasHead = (marker: ArrowMarker | undefined, head: ArrowMarker | undefined): boolean =>
  /arrow|half/.test(head ?? marker ?? '');

/** Marker pointing at `tip` from `from`; also where the line has to stop. */
function drawEnd(
  marker: ArrowMarker | undefined, head: ArrowMarker | undefined, from: Point, tip: Point, look: ArrowLook,
): { shapes: Shape[]; line: Point } {
  const len = Math.hypot(tip[0] - from[0], tip[1] - from[1]) || 1;
  const [ux, uy] = [(tip[0] - from[0]) / len, (tip[1] - from[1]) / len];
  // `down` always is the lower side, whichever way the arrow points.
  const [dx, dy] = ux < 0 ? [uy, -ux] : [-uy, ux];
  const at = (back: number, down: number): Point =>
    [tip[0] - ux * back + dx * down, tip[1] - uy * back + dy * down];
  const solid: Style = { fill: look.color, stroke: look.color, strokeWidth: 1 };
  const stroke = (a: Point, b: Point, width = 1): Shape => ({
    type: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], style: { stroke: look.color, strokeWidth: width },
  });

  if (marker === 'x') {
    const c = at(12, 0);
    return {
      line: c,
      shapes: [
        stroke([c[0] - 5, c[1] - 5], [c[0] + 5, c[1] + 5], 2), stroke([c[0] - 5, c[1] + 5], [c[0] + 5, c[1] - 5], 2),
      ],
    };
  }
  const circle: Shape[] = marker === 'circle'
    ? [{ type: 'circle', cx: tip[0], cy: tip[1], r: CIRCLE_R, style: { ...solid, strokeWidth: 1.5 } }] : [];
  const kind = marker === 'circle' ? head ?? 'none' : marker ?? 'none';
  const gap = marker === 'circle' ? CIRCLE_R + 3 : 1;
  const triangle = (...points: Array<[number, number]>): Shape =>
    ({ type: 'polygon', points: points.map(([b, d]) => at(b + gap, d)), style: solid });
  switch (kind) {
    case 'arrow':
      return look.triangle
        ? { line: at(gap + HEAD_L, 0), shapes: [...circle, triangle([0, 0], [HEAD_L, HEAD_W], [HEAD_L, -HEAD_W])] }
        : {
          line: at(gap + 4, 0),
          shapes: [...circle, triangle([0, 0], [HEAD_L, HEAD_W], [HEAD_L - 4, 0], [HEAD_L, -HEAD_W])],
        };
    case 'half-up':
      return { line: at(gap, 0), shapes: [...circle, triangle([0, 0], [HEAD_L, 0], [HEAD_L, -HEAD_W])] };
    case 'half-down':
      return { line: at(gap, 0), shapes: [...circle, triangle([0, 0], [HEAD_L, 0], [HEAD_L, HEAD_W])] };
    case 'arrow-open': case 'half-up-open': case 'half-down-open': {
      const barbs = kind === 'arrow-open' ? [-HEAD_W, HEAD_W] : [kind === 'half-up-open' ? -HEAD_W : HEAD_W];
      return { line: at(gap, 0), shapes: [...circle, ...barbs.map((d) => stroke(at(gap, 0), at(gap + HEAD_L, d)))] };
    }
    default:
      return { line: marker === 'circle' ? at(CIRCLE_R, 0) : tip, shapes: circle };
  }
}

/** A message arrow; `points` has more than two entries for a self message. */
export function drawArrow(points: Point[], ends: ArrowEnds, look: ArrowLook): Shape[] {
  const n = points.length;
  const head = drawEnd(ends.end, ends.endHead, points[n - 2]!, points[n - 1]!, look);
  const tail = drawEnd(ends.start, ends.startHead, points[1]!, points[0]!, look);
  const line = [tail.line, ...points.slice(1, -1), head.line];
  const style: Style = {
    stroke: look.color, strokeWidth: look.width, ...(look.dash ? { strokeDasharray: look.dash } : {}),
  };
  const body: Shape = n === 2
    ? { type: 'line', x1: line[0]![0], y1: line[0]![1], x2: line[1]![0], y2: line[1]![1], style }
    : { type: 'polyline', points: line, style: { ...style, fill: 'none' } };
  return [body, ...head.shapes, ...tail.shapes];
}
