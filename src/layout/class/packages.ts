import type { ClassPackage } from '../../ast/class.js';
import type { Shape, Style } from '../../scene/types.js';
import type { ClusterFrame } from '../common/clusters.js';
import { richText } from '../common/text.js';
import type { BoxSize, Position } from '../common/types.js';

function headerHeight(pkg: ClassPackage): number {
  return Math.max(16, richText(pkg.name, 13, true).h) + 8;
}

export function packageFrame(pkg: ClassPackage): ClusterFrame {
  return {
    minWidth: richText(pkg.name, 13, true).w + 24,
    header: headerHeight(pkg),
    draw: (pos, size) => drawFrame(pkg, pos, size),
  };
}

function drawFrame(pkg: ClassPackage, pos: Position, size: BoxSize): Shape[] {
  const { x, y } = pos;
  const { w, h } = size;
  const style: Style = { fill: pkg.color ?? 'none', stroke: '#000', strokeWidth: 1.5 };
  const line: Style = { fill: 'none', stroke: '#000', strokeWidth: 1.5 };
  const title = richText(pkg.name, 13, true);
  const head = headerHeight(pkg);
  const centered = title.draw(x + w / 2, y + head / 2 + 3, 'middle');
  switch (pkg.style) {
    case 'rectangle':
      return [{ type: 'rect', x, y, w, h, style }, ...centered];
    case 'cloud':
      return [{ type: 'rect', x, y, w, h, rx: 22, ry: 22, style }, ...centered];
    case 'node': {
      const d = 8;
      return [
        {
          type: 'polygon',
          points: [[x, y + d], [x + d, y], [x + w, y], [x + w, y + h - d], [x + w - d, y + h], [x, y + h]],
          style,
        },
        { type: 'polyline', points: [[x, y + d], [x + w - d, y + d], [x + w - d, y + h]], style: line },
        { type: 'line', x1: x + w - d, y1: y + d, x2: x + w, y2: y, style: line },
        ...title.draw(x + (w - d) / 2, y + d + title.h / 2 + 2, 'middle'),
      ];
    }
    case 'database': {
      const r = 8;
      const m = x + w / 2;
      return [
        {
          type: 'path',
          d: `M ${x} ${y + r} C ${x} ${y} ${m} ${y} ${m} ${y} C ${m} ${y} ${x + w} ${y} ${x + w} ${y + r} ` +
            `L ${x + w} ${y + h - r} C ${x + w} ${y + h} ${m} ${y + h} ${m} ${y + h} ` +
            `C ${m} ${y + h} ${x} ${y + h} ${x} ${y + h - r} L ${x} ${y + r}`,
          style,
        },
        {
          type: 'path',
          d: `M ${x} ${y + r} C ${x} ${y + r * 2} ${m} ${y + r * 2} ${m} ${y + r * 2} ` +
            `C ${m} ${y + r * 2} ${x + w} ${y + r * 2} ${x + w} ${y + r}`,
          style: line,
        },
        ...title.draw(m, y + r * 2 + title.h / 2, 'middle'),
      ];
    }
    case 'frame': {
      const r = x + title.w + 14;
      return [
        { type: 'rect', x, y, w, h, style },
        { type: 'polyline', points: [[x, y + head], [r - 8, y + head], [r, y + head - 8], [r, y]], style: line },
        ...title.draw(x + 6, y + head / 2, 'start'),
      ];
    }
    default: {
      const tab = Math.min(w, title.w + 14);
      return [
        { type: 'polygon', points: [[x, y], [x + tab, y], [x + tab + 7, y + head], [x, y + head]], style },
        { type: 'rect', x, y: y + head, w, h: h - head, style },
        ...title.draw(x + 6, y + head / 2, 'start'),
      ];
    }
  }
}
