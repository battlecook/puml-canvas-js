import type { HorizontalSide, PageElements } from '../../parser/common/page.js';
import { cssColor } from '../../parser/common/source.js';
import type { Scene, Shape } from '../../scene/types.js';
import { creoleBlock } from './block.js';
import { isHeavy, lookOf, setting } from './looks.js';
import { translateShapes } from './shapes.js';
import { recolorText, richText } from './text.js';

/** Room above, below and beside the texts around a diagram. */
const ROOM: Record<BandKind, { above: number; below: number; side: number }> = {
  header: { above: 0, below: 1, side: 0 },
  title: { above: 10, below: 11, side: 10 },
  legend: { above: 12, below: 12, side: 12 },
  caption: { above: 2, below: 0, side: 1 },
  footer: { above: 2, below: 0, side: 0 },
};
type BandKind = 'title' | 'header' | 'footer' | 'caption' | 'legend';

/** Margin of the page that is part of a scene already, around everything else. */
export interface PageMargin {
  before: number;
  after: number;
}
const USUAL: PageMargin = { before: 5, after: 5 };

/** `mainframe`: a border with the label in a tab at the top left. */
function frame(scene: Scene, text: string): Scene {
  const label = richText(text, 14);
  const [m, tabH, tabW] = [5, label.h + 4, label.w + 16];
  const [w, h] = [Math.max(scene.width, tabW + 20) + m * 2, scene.height + tabH + m * 2];
  translateShapes(scene.children, m + (w - m * 2 - scene.width) / 2, m + tabH);
  const line = { fill: 'none', stroke: '#000', strokeWidth: 1.5 };
  return {
    ...scene, width: w, height: h,
    children: [
      ...scene.children,
      { type: 'rect', x: m, y: m, w: w - m * 2, h: h - m * 2, style: line },
      {
        type: 'polyline', style: line,
        points: [[m + tabW, m], [m + tabW, m + tabH - 10], [m + tabW - 10, m + tabH], [m, m + tabH]],
      },
      ...label.draw(m + 3, m + tabH / 2, 'start'),
    ],
  };
}

/** Stack title, header, legend, caption and footer around a finished scene. */
export function decoratePage(scene: Scene, page: PageElements | undefined, margin = USUAL): Scene {
  if (!page || Object.keys(page).length === 0) return scene;
  const ground = setting('backgroundColor');
  // A theme has a colour of its own for the legend.
  const sheet = ground && !setting('theme') ? cssColor(ground) : undefined;
  type Band = { kind: BandKind; w: number; h: number; align: HorizontalSide; draw(cx: number, cy: number): Shape[] };
  const band = (
    kind: BandKind, usual: number, align: HorizontalSide, bold = false,
  ): Band[] => {
    const item = page[kind];
    if (!item?.text) return [];
    const look = lookOf(kind);
    const legend = kind === 'legend';
    // Text around the diagram keeps its size when the default is another one.
    const size = look.fontSize ?? usual;
    // Tables, lists and rules in a legend.
    const block = legend && /^\s*(?:(?:<#[^>|]*>)?\|.*\||[*#]+\s+\S.*|-{4,}|={4,})\s*$/m.test(item.text)
      ? creoleBlock(item.text, { size, ...(look.text ? { color: look.text } : {}) }) : undefined;
    const t = block ?? richText(item.text, size, isHeavy(look.fontStyle, bold));
    const boxed = legend || look.fill !== undefined || look.stroke !== undefined;
    const pad = legend ? 5 : boxed ? 5 : 0;
    const [w, h] = look.inset ? [t.w + look.inset[0], t.h + look.inset[1]] : [t.w + pad * 2, t.h + pad * 2];
    const round = look.round !== undefined ? look.round / 2 : legend ? 7.5 : 0;
    const color = look.text ?? (/^(?:header|footer)$/.test(kind) ? setting('defaultFontColor') ?? '#888888' : undefined);
    const dress = (shapes: Shape[]): Shape[] => recolorText(shapes, {
      ...(color && !(block && look.text) ? { text: color } : {}),
      ...(look.fontFamily ? { fontFamily: look.fontFamily } : {}), ...(look.fontStyle ? { fontStyle: look.fontStyle } : {}),
    });
    return [{
      kind, w, h, align: item.align ?? align,
      draw: (cx, cy) => [
        ...(boxed ? [{
          type: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, ...(round ? { rx: round, ry: round } : {}),
          style: {
            fill: look.fill ?? (legend ? sheet ?? '#DDDDDD' : 'none'), stroke: look.stroke ?? (legend ? '#000' : 'none'),
            strokeWidth: look.lineWidth ?? 1, shadow: false,
          },
        } satisfies Shape] : []),
        ...dress('drawCentered' in t ? (legend ? t.draw(cx, cy, 'middle') : t.drawCentered(cx, cy))
          : t.draw(cx - t.w / 2, cy - t.h / 2)),
      ],
    }];
  };
  const legend = band('legend', 14, 'center');
  const above = [
    ...band('header', 10, 'right'),
    ...band('title', 14, 'center', true),
    ...(page.legend?.top ? legend : []),
  ];
  const below = [
    ...(page.legend?.top ? [] : legend),
    ...band('caption', 14, 'center'),
    ...band('footer', 10, 'center'),
  ];
  const { before, after } = margin;
  const inner = Math.max(scene.width - before - after, ...[...above, ...below].map((b) => b.w + ROOM[b.kind].side * 2));
  const width = inner + before + after;
  const shapes: Shape[] = [];
  let y = before;
  const stack = (bands: Band[]): void => {
    for (const b of bands) {
      y += ROOM[b.kind].above;
      const cx = b.align === 'left' ? before + b.w / 2 : b.align === 'right' ? before + inner - b.w / 2 : before + inner / 2;
      shapes.push(...b.draw(cx, y + b.h / 2));
      y += b.h + ROOM[b.kind].below;
    }
  };
  stack(above);
  translateShapes(scene.children, (width - scene.width) / 2, y - before);
  y += scene.height - before - after;
  stack(below);
  y += after;
  if (page.mainframe) return frame({ ...scene, width, height: y, children: [...scene.children, ...shapes] }, page.mainframe.text);
  return { ...scene, width, height: y, children: [...scene.children, ...shapes] };
}
