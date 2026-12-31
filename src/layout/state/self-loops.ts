import type { StateTransition } from '../../ast/state.js';
import type { Shape } from '../../scene/types.js';
import { drawMarker, markerLength, shortenPolyline, type Vec } from '../class/markers.js';
import type { Rect } from '../common/shapes.js';
import { measureText } from '../sequence/measure.js';

const OUT = 24;
const FONT = 11;
const COLOR = '#444';

/** Width needed to the right of a state for its self-transitions. */
export function selfLoopRoom(loops: StateTransition[]): number {
  if (loops.length === 0) return 0;
  return OUT + 12 + Math.max(...loops.map((t) => measureText(t.label, FONT).width));
}

/** Draw self-transitions down the right edge of `box`, one band per loop. */
export function drawSelfLoops(loops: StateTransition[], box: Rect): Shape[] {
  const shapes: Shape[] = [];
  const band = box.h / Math.max(1, loops.length);
  loops.forEach((t, i) => {
    const x = box.x + box.w;
    const mid = box.y + band * (i + 0.5);
    const half = Math.min(band * 0.3, 14);
    const points: Vec[] = [
      { x, y: mid - half },
      { x: x + OUT, y: mid - half },
      { x: x + OUT, y: mid + half },
      { x, y: mid + half },
    ];
    const line = shortenPolyline(points, markerLength(t.sourceMarker), markerLength(t.targetMarker));
    const stroke = t.lineColor ?? COLOR;
    const dash = t.lineStyle === 'dotted' ? '2,2'
      : t.lineStyle === 'dashed' || t.style === 'dashed' ? '5,3' : undefined;
    shapes.push({
      type: 'polyline',
      points: line.map((p): [number, number] => [p.x, p.y]),
      style: {
        stroke, fill: 'none', strokeWidth: t.lineStyle === 'bold' ? 2 : 1,
        ...(dash ? { strokeDasharray: dash } : {}),
      },
    });
    const head = drawMarker(t.targetMarker, points[3]!, points[2]!, stroke);
    if (head) shapes.push(head);
    const tail = drawMarker(t.sourceMarker, points[0]!, points[1]!, stroke);
    if (tail) shapes.push(tail);
    const lines = t.label ? t.label.split('\n') : [];
    lines.forEach((text, k) => {
      shapes.push({
        type: 'text', x: x + OUT + 5, y: mid + (k - (lines.length - 1) / 2) * FONT * 1.2, text,
        anchor: 'start', baseline: 'middle', font: { family: 'sans-serif', size: FONT, color: '#000' },
      });
    });
  });
  return shapes;
}
