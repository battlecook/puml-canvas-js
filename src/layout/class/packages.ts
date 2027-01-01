import type { ClassPackage } from '../../ast/class.js';
import type { Shape, Style } from '../../scene/types.js';
import type { ClusterFrame } from '../common/clusters.js';
import type { SkinProps } from '../../parser/common/skin.js';
import { lookOf, radiusOf, setting, sizeOf } from '../common/looks.js';
import { roundedPolygon } from '../common/shapes.js';
import { recolorText, richText, type RichText } from '../common/text.js';
import type { BoxSize, Position } from '../common/types.js';

/** `skinparam packageStyle`; whatever has no shape of its own is a folder. */
const STYLES = new Set(['rectangle', 'cloud', 'node', 'database', 'frame']);

interface Title { text: RichText; look: SkinProps }

function titleOf(pkg: ClassPackage): Title {
  const look = lookOf('package');
  const text = richText(pkg.name, sizeOf(look, 14), !/plain|normal/.test(look.fontStyle ?? ''));
  return {
    look,
    text: {
      ...text, draw: (...at) => recolorText(text.draw(...at), look), drawCentered: (...at) => recolorText(text.drawCentered(...at), look),
    },
  };
}

/** Nothing for a folder. */
const shapeOf = (pkg: ClassPackage): string | undefined => {
  const usual = setting('packageStyle') ?? '';
  return pkg.style ?? (usual === 'rect' ? 'rectangle' : STYLES.has(usual) ? usual : undefined);
};

const headerHeight = (title: Title): number => Math.max(16, title.text.h) + 6;

export function packageFrame(pkg: ClassPackage): ClusterFrame {
  const title = titleOf(pkg);
  const empty = { w: title.text.w + 20, h: title.text.h * 2 + 20 };
  return {
    minWidth: title.text.w + 16,
    // Up to the padding every cluster has.
    header: title.text.h + 2.7,
    empty,
    ...(shapeOf(pkg) ? {} : { tab: { w: title.text.w + 13, h: headerHeight(title) } }),
    // Without anything in it, it is drawn like a class.
    draw: (pos, size) => drawFrame(pkg, title, pos, size, size.w === empty.w && size.h === empty.h),
  };
}

function drawFrame(pkg: ClassPackage, { text: title, look }: Title, pos: Position, size: BoxSize, empty: boolean): Shape[] {
  const { x, y } = pos;
  const { w, h } = size;
  const line: Style = { fill: 'none', stroke: look.stroke ?? (empty ? '#181818' : '#000'), strokeWidth: look.lineWidth ?? (empty ? 0.5 : 1.5) };
  const style: Style = { ...line, fill: pkg.color ?? look.fill ?? (empty ? '#F1F1F1' : 'none') };
  const round = radiusOf(look, 2.5);
  const corners = round > 0 ? { rx: round, ry: round } : {};
  const head = headerHeight({ text: title, look });
  const centered = title.draw(x + w / 2, y + head / 2 + 3, 'middle');
  switch (shapeOf(pkg)) {
    case 'rectangle':
      return [{ type: 'rect', x, y, w, h, ...corners, style }, ...centered];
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
        { type: 'rect', x, y, w, h, ...corners, style },
        { type: 'polyline', points: [[x, y + head], [r - 8, y + head], [r, y + head - 8], [r, y]], style: line },
        ...title.draw(x + 6, y + head / 2, 'start'),
      ];
    }
    default: {
      const tab = Math.min(w, title.w + (empty ? 14 : 6));
      if (round > 0) {
        const outline: Array<[number, number]> = [
          [x, y], [x + tab, y], [x + tab + 7, y + head], [x + w, y + head], [x + w, y + h], [x, y + h]];
        return [
          roundedPolygon(outline, outline.filter((_, i) => i !== 2), round, style),
          { type: 'line', x1: x, y1: y + head, x2: x + tab + 7, y2: y + head, style: line },
          ...title.draw(x + (empty ? 6 : 4), y + (empty ? head : title.h + 4) / 2, 'start'),
        ];
      }
      return [
        { type: 'polygon', points: [[x, y], [x + tab, y], [x + tab + 7, y + head], [x, y + head]], style },
        { type: 'rect', x, y: y + head, w, h: h - head, style },
        ...title.draw(x + (empty ? 6 : 4), y + (empty ? head : title.h + 4) / 2, 'start'),
      ];
    }
  }
}
