import type { HorizontalSide, LegendLook, PageElements } from '../../parser/common/page.js';
import type { Scene, Shape } from '../../scene/types.js';
import { creoleBlock } from './block.js';
import { translateShapes } from './shapes.js';
import { richText } from './text.js';

const GAP = 10;
const PAD = 10;

const recolor = (shapes: Shape[], color: string): Shape[] => shapes.map((s) =>
  (s.type === 'text' && (!s.font?.color || /^#0{3,6}$/.test(s.font.color)) ? { ...s, font: { ...s.font, color } } : s));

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
export function decoratePage(scene: Scene, page: PageElements | undefined): Scene {
  if (!page || Object.keys(page).length === 0) return scene;
  type Band = { w: number; h: number; align: HorizontalSide; draw(cx: number, cy: number): Shape[] };
  const band = (
    item: { text: string; align?: HorizontalSide } | undefined, size: number, align: HorizontalSide,
    opts: { bold?: boolean; color?: string; boxed?: boolean; look?: LegendLook | undefined } = {},
  ): Band[] => {
    if (!item?.text) return [];
    // Tables, lists and rules in a legend.
    const block = opts.boxed && /^\s*(?:(?:<#[^>|]*>)?\|.*\||[*#]+\s+\S.*|-{4,}|={4,})\s*$/m.test(item.text) ? creoleBlock(item.text, { size, ...(opts.look?.text ? { color: opts.look.text } : {}) }) : undefined;
    const t = block ?? richText(item.text, size, opts.bold);
    const pad = opts.boxed ? 7 : 0;
    const [w, h] = [t.w + pad * 2, t.h + pad * 2];
    return [{
      w, h, align: item.align ?? align,
      draw: (cx, cy) => [
        ...(opts.boxed ? [{
          type: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, rx: 7.5, ry: 7.5,
          style: { fill: opts.look?.fill ?? '#DDDDDD', stroke: opts.look?.stroke ?? '#000', strokeWidth: 1 },
        } satisfies Shape] : []),
        ...(block && opts.look?.text ? (shapes: Shape[]): Shape[] => shapes : (shapes: Shape[]): Shape[] => recolor(shapes, opts.color ?? opts.look?.text ?? '#000'))('drawCentered' in t ? (opts.boxed ? t.draw(cx, cy, 'middle') : t.drawCentered(cx, cy))
          : t.draw(cx - t.w / 2, cy - t.h / 2)),
      ],
    }];
  };
  const legend = band(page.legend, 14, 'center', { boxed: true, look: page.legend?.look });
  const above = [
    ...band(page.header, 10, 'right', { color: '#888888' }),
    ...band(page.title, 14, 'center', { bold: true }),
    ...(page.legend?.top ? legend : []),
  ];
  const below = [
    ...(page.legend?.top ? [] : legend),
    ...band(page.caption, 14, 'center'),
    ...band(page.footer, 10, 'center', { color: '#888888' }),
  ];
  const width = Math.max(scene.width, ...[...above, ...below].map((b) => b.w + PAD * 2));
  const shapes: Shape[] = [];
  let y = PAD;
  const stack = (bands: Band[]): void => {
    for (const b of bands) {
      const cx = b.align === 'left' ? PAD + b.w / 2 : b.align === 'right' ? width - PAD - b.w / 2 : width / 2;
      shapes.push(...b.draw(cx, y + b.h / 2));
      y += b.h + GAP;
    }
  };
  stack(above);
  const top = above.length > 0 ? y - GAP : 0;
  translateShapes(scene.children, (width - scene.width) / 2, top);
  y = top + scene.height;
  stack(below);
  if (page.mainframe) return frame({ ...scene, width, height: Math.max(y, top + scene.height), children: [...scene.children, ...shapes] }, page.mainframe.text);
  return { ...scene, width, height: below.length > 0 ? y : top + scene.height, children: [...scene.children, ...shapes] };
}
