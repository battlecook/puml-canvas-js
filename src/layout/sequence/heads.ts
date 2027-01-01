import type { Participant } from '../../ast/sequence.js';
import { linked } from '../common/links.js';
import { resolveSkin, type Skin } from '../../parser/common/skin.js';
import type { Shape, Style } from '../../scene/types.js';
import { cssColor } from '../../parser/common/source.js';
import { amount, setting, sizeOf } from '../common/looks.js';
import { recolorText, richText, type RichText } from '../common/text.js';
import { symbol, symbolHeight } from '../container/elements.js';

export const FILL = '#E2E2F0';
export const STROKE = '#181818';
const FONT = 14;
const PAD = 7;
const SPOT_R = 11;

export interface HeadOptions {
  actorStyle?: 'awesome' | 'hollow' | undefined;
  /** `skinparam guillemet false` keeps `<< … >>`. */
  guillemets: boolean;
  stereotypeBelow?: boolean;
  underline?: boolean;
}

/** The box or figure that stands for a participant. */
export interface Head {
  w: number;
  h: number;
  /** Below the lifelines the name of a figure comes first. */
  draw(cx: number, y: number, bottom?: boolean): Shape[];
}

function stackText(parts: RichText[]): RichText {
  const w = Math.max(0, ...parts.map((p) => p.w));
  const h = parts.reduce((s, p) => s + p.h, 0);
  const drawCentered = (cx: number, cy: number): Shape[] => {
    let y = cy - h / 2;
    return parts.flatMap((p) => {
      y += p.h;
      return p.drawCentered(cx, y - p.h / 2);
    });
  };
  return { w, h, drawCentered, draw: (x, cy, anchor) =>
    drawCentered(anchor === 'middle' ? x : anchor === 'end' ? x - w / 2 : x + w / 2, cy) };
}

export function buildHead(p: Participant, skin: Skin, opts: HeadOptions): Head {
  const head = build(p, skin, opts);
  return p.link ? { ...head, draw: (...at) => linked(head.draw(...at), p.link) } : head;
}

function build(p: Participant, skin: Skin, opts: HeadOptions): Head {
  const names = p.stereotype?.label ? p.stereotype.label.replace(/[«»]/g, '').split('\n') : [];
  const look = { ...resolveSkin(skin, 'participant', names), ...resolveSkin(skin, p.shape, names) };
  const size = sizeOf(look, FONT);
  const line = { stroke: look.stroke ?? STROKE, strokeWidth: look.lineWidth ?? 0.5 };
  const dash = look.dash ?? (look.lineStyle === 'dashed' ? '7,7' : look.lineStyle === 'dotted' ? '1,3' : undefined);
  const style: Style = { fill: p.color ?? look.fill ?? FILL, ...line, ...(dash ? { strokeDasharray: dash } : {}) };
  const round = look.round !== undefined ? look.round / 2 : 2.5;
  const paint = (shapes: Shape[]): Shape[] => recolorText(shapes, look);

  const stereo = p.stereotype?.label
    ? richText(opts.guillemets ? `<i>«${p.stereotype.label}»` : `<i>~<~< ${p.stereotype.label} >>`, look.stereoSize ?? amount('stereotypeFontSize') ?? size) : undefined;
  const name = richText(opts.underline ? `<u>${p.label}` : p.label, size, /bold/.test(look.fontStyle ?? ''));
  const usual = setting('stereotypeFontColor');
  const stereoColor = look.stereoColor ?? (usual && cssColor(usual));
  const own = stereo && {
    ...stereo, drawCentered: (x: number, y: number): Shape[] => recolorText(stereo.drawCentered(x, y), {
      ...(stereoColor && stereoColor !== 'none' ? { text: stereoColor } : {}), ...(look.stereoFamily ? { fontFamily: look.stereoFamily } : {}),
    }),
  };
  const text = stackText(!own ? [name] : opts.stereotypeBelow ? [name, own] : [own, name]);

  if (['actor', 'boundary', 'control', 'entity', 'database'].includes(p.shape)) {
    const figure = p.shape === 'database' ? undefined : {
      nodeKind: p.shape as 'actor', ...(opts.actorStyle && p.shape === 'actor' ? { actorStyle: opts.actorStyle } : {}),
    };
    const figureH = figure ? symbolHeight(figure) + 1 : 46;
    const figureW = opts.actorStyle === 'awesome' && p.shape === 'actor' ? 54 : 36;
    return {
      w: Math.max(figureW, text.w + 6), h: figureH + text.h,
      draw: (cx, y, bottom) => {
        const top = bottom ? y + text.h : y;
        return paint([
          ...(figure ? symbol(figure, cx, top, style) : cylinder(cx - 18, top, 36, 44, style)),
          ...text.drawCentered(cx, bottom ? y + text.h / 2 : y + figureH + text.h / 2),
        ]);
      },
    };
  }

  if (p.shape === 'queue') {
    const [w, h] = [text.w + 20, text.h + 10];
    return {
      w, h,
      draw: (cx, y) => {
        const [l, r, m] = [cx - w / 2 + 5, cx + w / 2 - 5, y + h / 2];
        return paint([
          {
            type: 'path', style,
            d: `M ${l} ${y} L ${r} ${y} C ${r + 5} ${y} ${r + 5} ${m} ${r + 5} ${m} C ${r + 5} ${m} ${r + 5} ${y + h} ${r} ${y + h} ` +
              `L ${l} ${y + h} C ${l - 5} ${y + h} ${l - 5} ${m} ${l - 5} ${m} C ${l - 5} ${m} ${l - 5} ${y} ${l} ${y}`,
          },
          {
            type: 'path', style: { ...style, fill: 'none' },
            d: `M ${r} ${y} C ${r - 5} ${y} ${r - 5} ${m} ${r - 5} ${m} C ${r - 5} ${y + h} ${r} ${y + h} ${r} ${y + h}`,
          },
          ...text.drawCentered((l + r - 5) / 2, m),
        ]);
      },
    };
  }

  if (p.sections?.length) return sectioned(p, style, round, size, paint);

  const back = p.shape === 'collections' ? 4 : 0;
  const spot = p.stereotype?.spot;
  const spotW = spot ? SPOT_R * 2 + 6 : 0;
  const [padW, padH] = look.inset ?? [PAD * 2, PAD * 2];
  const [w, h] = [text.w + padW + spotW, Math.max(text.h + padH, spot ? 36 : 0)];
  return {
    w: w + back, h: h + back,
    draw: (cx, y) => {
      const x = cx - (w + back) / 2;
      const box = (bx: number, by: number): Shape =>
        ({ type: 'rect', x: bx, y: by, w, h, ...(back ? {} : { rx: round, ry: round }), style });
      return paint([
        ...(back ? [box(x + back, y)] : []),
        box(x, y + back),
        ...(spot ? [
          {
            type: 'circle', cx: x + PAD + SPOT_R, cy: y + 18, r: SPOT_R,
            style: { fill: spot.color, stroke: STROKE, strokeWidth: 1 },
          },
          {
            type: 'text', x: x + PAD + SPOT_R, y: y + 18, text: spot.char, anchor: 'middle', baseline: 'middle',
            font: { family: 'monospace', size: 17, weight: 'bold', color: '#000' },
          },
        ] satisfies Shape[] : []),
        ...text.drawCentered(x + padW / 2 + spotW + text.w / 2, y + back + padH / 2 + text.h / 2),
      ]);
    },
  };
}

/** `participant X [ … ]`: free text with rules between its sections. */
function sectioned(
  p: Participant, style: Style, round: number, size: number, paint: (s: Shape[]) => Shape[],
): Head {
  const parts = p.sections!.map((s) => richText(s.lines.map((l) =>
    (l.style === 'bold' ? `= ${l.text}` : l.style === 'mono' ? `""${l.text}""` : l.text)).join('\n'), size));
  const heights = parts.map((t) => t.h + 10);
  const [w, h] = [Math.max(20, ...parts.map((t) => t.w)) + PAD * 2, heights.reduce((a, b) => a + b, 0)];
  return {
    w, h,
    draw: (cx, y) => {
      const shapes: Shape[] = [{ type: 'rect', x: cx - w / 2, y, w, h, rx: round, ry: round, style }];
      let top = y;
      parts.forEach((t, i) => {
        if (i > 0) {
          shapes.push({
            type: 'line', x1: cx - w / 2, y1: top, x2: cx + w / 2, y2: top,
            style: { stroke: style.stroke!, strokeWidth: 1 },
          });
        }
        shapes.push(...t.drawCentered(cx, top + heights[i]! / 2));
        top += heights[i]!;
      });
      return paint(shapes);
    },
  };
}

function cylinder(x: number, y: number, w: number, h: number, style: Style): Shape[] {
  const [r, cx, d] = [x + w, x + w / 2, 10];
  return [
    {
      type: 'path', style,
      d: `M ${x} ${y + d} C ${x} ${y} ${cx} ${y} ${cx} ${y} C ${cx} ${y} ${r} ${y} ${r} ${y + d} L ${r} ${y + h - d} ` +
        `C ${r} ${y + h} ${cx} ${y + h} ${cx} ${y + h} C ${cx} ${y + h} ${x} ${y + h} ${x} ${y + h - d} L ${x} ${y + d}`,
    },
    {
      type: 'path', style: { ...style, fill: 'none' },
      d: `M ${x} ${y + d} C ${x} ${y + 2 * d} ${cx} ${y + 2 * d} ${cx} ${y + 2 * d} C ${cx} ${y + 2 * d} ${r} ${y + 2 * d} ${r} ${y + d}`,
    },
  ];
}
