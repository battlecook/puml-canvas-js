import type { ClassDecl, ClassKind, ClassMember, Visibility } from '../../ast/class.js';
import { cssColor } from '../../parser/common/source.js';
import type { SkinProps } from '../../parser/common/skin.js';
import type { Shape, Style } from '../../scene/types.js';
import type { Rect } from '../common/shapes.js';
import { linked } from '../common/links.js';
import { inkOn } from '../../theme/index.js';
import { amount, isHeavy, lookOf, setting, sizeOf, stereotypeLook } from '../common/looks.js';
import { recolorText, richText, type RichText } from '../common/text.js';
import type { BoxSize, Position } from '../common/types.js';
import { LINE_HEIGHT_RATIO } from '../sequence/measure.js';
import { buildElement } from '../container/elements.js';

const FONT = 14;
const STEREO_FONT = 12;
const SPOT_FONT = 17;
const PAD_X = 6;
/** Space above and below the rows of a compartment, together. */
const SECTION_PAD = 8;
const HEAD_H = 32;
const SPOT_R = 11;
const SPOT_W = 26;
const ICON_W = 14;
const SYMBOL_R = 8;
const LOLLIPOP_R = 5;
const DIAMOND_R = 12;
const POINT_R = 2;

const FILL = '#F1F1F1';
const STROKE = '#181818';

/** Letter and colour of the badge in front of the name. */
const SPOTS: Partial<Record<ClassKind, [letter: string, color: string]>> = {
  class: ['C', '#ADD1B2'],
  interface: ['I', '#B4A7E5'],
  enum: ['E', '#EB937F'],
  abstract: ['A', '#A9DCDF'],
  annotation: ['@', '#E3664A'],
  record: ['R', '#FF7700'],
  entity: ['E', '#ADD1B2'],
  exception: ['X', '#D94321'],
  metaclass: ['M', '#CCCCCC'],
  protocol: ['P', '#F1F1F1'],
  stereotype: ['S', '#FF77FF'],
  struct: ['S', '#F1F1F1'],
  dataclass: ['D', '#7E57C2'],
};

const ICONS: Partial<Record<Visibility, { char: string; stroke: string; fill: string }>> = {
  private: { char: '-', stroke: '#C82930', fill: '#F24D5C' },
  protected: { char: '#', stroke: '#B38D22', fill: '#FFFF44' },
  package: { char: '~', stroke: '#1963A0', fill: '#4177AF' },
  public: { char: '+', stroke: '#038048', fill: '#84BE84' },
};

/** Marker centred on (cx, cy): hollow for fields, filled for methods. */
export function visibilityIcon(v: Visibility | undefined, filled: boolean, cx: number, cy: number): Shape[] {
  const usual = v ? ICONS[v] : undefined;
  if (!usual) return [];
  const own = (part: string): string | undefined => {
    const color = setting(`icon${v}${part}`);
    return color && cssColor(color);
  };
  const icon = { stroke: own('color') ?? usual.stroke, fill: own('backgroundcolor') ?? usual.fill };
  const style: Style = { fill: filled ? icon.fill : 'none', stroke: icon.stroke, strokeWidth: 1 };
  switch (v) {
    case 'private': return [{ type: 'rect', x: cx - 3, y: cy - 3, w: 6, h: 6, style }];
    case 'protected': return [{ type: 'polygon', points: [[cx, cy - 4], [cx + 4, cy], [cx, cy + 4], [cx - 4, cy]], style }];
    case 'package': return [{ type: 'polygon', points: [[cx, cy - 3], [cx - 4, cy + 3], [cx + 4, cy + 3]], style }];
    default: return [{ type: 'circle', cx, cy, r: 3, style }];
  }
}

export interface ClassBoxOptions {
  hideEmptyMembers: boolean;
  textVisibility: boolean;
  /** Width a class has at least. */
  minWidth?: number;
}

export interface ClassBox {
  size: BoxSize;
  draw(pos: Position): Shape[];
  /** Where the text of a member is, relative to the box. */
  rowOf(member: string): Rect | undefined;
}

const SYMBOLS: ReadonlySet<ClassKind> = new Set(['point', 'diamond', 'circle', 'lollipop', 'element', 'json', 'object']);
/** Whether a class is drawn as the usual box with compartments. */
export const isBox = (c: ClassDecl): boolean => !SYMBOLS.has(c.classKind);

const namesOf = (c: ClassDecl): string[] => c.stereotype.split(', ').filter(Boolean);

export function buildClassBox(c: ClassDecl, opts: ClassBoxOptions): ClassBox {
  const box = buildBox(c, opts);
  return c.link ? { ...box, draw: (pos) => linked(box.draw(pos), c.link) } : box;
}

function buildBox(c: ClassDecl, opts: ClassBoxOptions): ClassBox {
  switch (c.classKind) {
    case 'point': return symbol({ w: POINT_R * 2, h: POINT_R * 2 }, ({ x, y }) => [
      { type: 'circle', cx: x + POINT_R, cy: y + POINT_R, r: POINT_R, style: { fill: STROKE, stroke: STROKE, strokeWidth: 1 } },
    ]);
    case 'diamond': return symbol({ w: DIAMOND_R * 2, h: DIAMOND_R * 2 }, ({ x, y }) => {
      const [cx, cy, r] = [x + DIAMOND_R, y + DIAMOND_R, DIAMOND_R];
      return [{ type: 'polygon', points: [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]], style: boxStyle(c) }];
    });
    case 'circle':
    case 'lollipop': {
      const name = richText(c.name, FONT);
      const w = Math.max(SYMBOL_R * 2, name.w);
      if (c.classKind === 'lollipop') {
        // Centred, so that the stick runs straight into the ball.
        const h = (LOLLIPOP_R + 4 + name.h) * 2;
        return symbol({ w, h }, ({ x, y }) => [
          { type: 'circle', cx: x + w / 2, cy: y + h / 2, r: LOLLIPOP_R, style: { fill: c.fill ?? '#FFF', stroke: c.borderColor ?? STROKE, strokeWidth: 1.5 } },
          ...name.drawCentered(x + w / 2, y + h - name.h / 2),
        ]);
      }
      return symbol({ w, h: SYMBOL_R * 2 + name.h + 4 }, ({ x, y }) => [
        { type: 'circle', cx: x + w / 2, cy: y + SYMBOL_R, r: SYMBOL_R, style: boxStyle(c) },
        ...name.drawCentered(x + w / 2, y + SYMBOL_R * 2 + 4 + name.h / 2),
      ]);
    }
    case 'element': {
      const element = buildElement(c.element!);
      return symbol(element.size, element.draw);
    }
    case 'json':
    case 'object': {
      const table = buildElement({
        id: c.id, name: c.name, nodeKind: c.classKind === 'object' && c.entries ? 'map' : c.classKind, children: [], attributes: c.members.map(rowText),
        ...(c.entries ? { mapEntries: c.entries } : {}),
        ...(c.stereotype ? { stereotype: c.stereotype } : {}),
        ...(c.fill ? { fill: c.fill } : {}),
        ...(c.borderColor ? { lineColor: c.borderColor } : {}),
        ...(c.textColor ? { textColor: c.textColor } : {}),
      });
      return { ...symbol(table.size, table.draw), rowOf: (member) => table.rowOf?.(member) };
    }
    default: return buildCompartments(c, opts);
  }
}

const symbol = (size: BoxSize, draw: (pos: Position) => Shape[]): ClassBox => ({ size, draw, rowOf: () => undefined });

/** Line around a symbol, for edges that should end on it and not on its label. */
export function symbolOutline(c: ClassDecl, pos: Position, size: BoxSize): { pos: Position; size: BoxSize } {
  if (c.classKind === 'lollipop') {
    const r = LOLLIPOP_R;
    return { pos: { x: pos.x + size.w / 2 - r, y: pos.y + size.h / 2 - r }, size: { w: r * 2, h: r * 2 } };
  }
  if (c.classKind !== 'circle') return { pos, size };
  return { pos: { x: pos.x + size.w / 2 - SYMBOL_R, y: pos.y }, size: { w: SYMBOL_R * 2, h: SYMBOL_R * 2 } };
}

function boxStyle(c: ClassDecl): Style {
  const width = c.borderStyle ? undefined : lookOf('class', namesOf(c)).lineWidth;
  const style: Style = { fill: c.fill ?? FILL, stroke: c.borderColor ?? STROKE, strokeWidth: width ?? (c.borderStyle === 'bold' ? 2 : 0.5) };
  if (c.borderStyle === 'dashed') return { ...style, strokeWidth: 1, strokeDasharray: '7,7' };
  if (c.borderStyle === 'dotted') return { ...style, strokeWidth: 1, strokeDasharray: '1,3' };
  return style;
}

function rowText(m: ClassMember): string {
  if (m.displayText !== undefined) return m.displayText;
  return `${m.name}${m.memberKind === 'method' ? `(${m.params})` : ''}${m.type ? `: ${m.type}` : ''}`;
}

interface Row {
  member?: ClassMember;
  text: RichText;
  plain: string;
  h: number;
  /** Offset of the row's top inside its compartment. */
  y: number;
}

interface Section {
  rows: Row[];
  /** Whether any row has a marker; the others line up with it. */
  icons: boolean;
  w: number;
  h: number;
}

function buildSection(members: Array<ClassMember | string>, opts: ClassBoxOptions, look: SkinProps): Section {
  const size = sizeOf(look, FONT);
  const least = size * LINE_HEIGHT_RATIO;
  const icons = !opts.textVisibility && members.some((m) => typeof m !== 'string' && ICONS[m.visibility]);
  let y = SECTION_PAD / 2;
  const rows = members.map((m): Row => {
    const member = typeof m === 'string' ? undefined : m;
    let plain = typeof m === 'string' ? m : rowText(m);
    if (opts.textVisibility && member) plain = (ICONS[member.visibility]?.char ?? '') + plain;
    const text = dressed(richText(plain, size, /bold/.test(look.fontStyle ?? '')), look);
    const row: Row = { text, plain, h: member?.separator && !text.w ? SECTION_PAD : Math.max(least, text.h), y, ...(member ? { member } : {}) };
    y += row.h;
    return row;
  });
  const w = Math.max(0, ...rows.map((r) => r.text.w + (r.member?.separator ? 24 : 0)));
  return { rows, icons, w: w + (icons ? ICON_W : 0), h: y + SECTION_PAD / 2 };
}

function buildCompartments(c: ClassDecl, opts: ClassBoxOptions): ClassBox {
  const hide = c.hide ?? {};
  const set = lookOf('class', namesOf(c));
  // A colour written at the class itself wins.
  const own = c.textColor && c.textColor !== set.text ? c.textColor : undefined;
  const look: SkinProps = own ? { ...set, text: own, nameText: own, stereoColor: own } : set;
  const head: SkinProps = {
    ...(look.nameText ? { text: /^automatic$/i.test(look.nameText) ? inkOn(c.headerFill ?? c.fill ?? FILL) : look.nameText } : {}), ...(look.nameFamily ? { fontFamily: look.nameFamily } : {}),
    ...(look.nameSize ? { fontSize: look.nameSize } : {}), ...(look.nameStyle ? { fontStyle: look.nameStyle } : {}),
  };
  const small = look.stereoSize ?? look.fontSize ?? amount('defaultFontSize') ?? STEREO_FONT;
  const spotR = amount('circledCharacterRadius') ?? SPOT_R;
  const spotW = SPOT_W + (spotR - SPOT_R) * 2;
  const typed = /^([\w$.:]+)<(.+)>$/s.exec(c.name);
  const name = dressed(richText(typed ? typed[1]! : c.name, sizeOf(head, FONT), /bold/.test(head.fontStyle ?? '')), head);
  const generic = richText(c.generic ?? typed?.[2] ?? '', STEREO_FONT);
  const stereo = dressed(richText(
    hide.stereotype || !c.stereotype ? '' : c.stereotype.split(', ').map((s) => `«${s}»`).join('\n'), small, isHeavy(look.stereoStyle)), stereotypeLook(look));
  const spot = hide.circle || setting('style') === 'strictuml' ? undefined : c.spot ? [c.spot.letter, c.spot.color] as const : SPOTS[c.classKind];
  const scope = opts.textVisibility ? undefined : ICONS[c.visibility ?? 'none'];
  // A stereotype needs less room beside it than the name.
  const textW = Math.max(name.w, stereo.w - 4);
  const headW = (spot ? spotW : 0) + (scope ? 9 : 0) + textW;
  const headH = Math.max(HEAD_H, spot ? spotR * 2 + 10 : 0, stereo.h + name.h + (stereo.h > 0 ? 10 : 14));

  const sections: Section[] = [];
  const add = (members: Array<ClassMember | string>, hidden: boolean | undefined): void => {
    if (hidden || (opts.hideEmptyMembers && members.length === 0)) return;
    sections.push(buildSection(members, opts, look));
  };
  const constants = c.enumConstants.map((e) => e.name);
  if (c.members.some((m) => m.separator)) add([...constants, ...c.members], hide.fields && hide.methods);
  else {
    add([...constants, ...c.members.filter((m) => m.memberKind === 'field')], hide.fields);
    add(c.members.filter((m) => m.memberKind === 'method'), hide.methods);
  }

  const w = Math.max(opts.minWidth ?? 0, headW + PAD_X + (generic.w > 0 ? generic.w - 8 : 0), ...sections.map((s) => s.w + PAD_X * 2));
  const h = headH + sections.reduce((sum, s) => sum + s.h, 0);

  const draw = ({ x, y }: Position): Shape[] => {
    const style = boxStyle(c);
    const line: Style = { ...style, fill: 'none' };
    const round = Math.min(c.round !== undefined ? c.round / 2 : 2.5, h / 2);
    const shapes: Shape[] = [{ type: 'rect', x, y, w, h, rx: round, ry: round, style }];
    if (c.headerFill) {
      shapes.push(
        { type: 'rect', x, y, w, h: headH, rx: round, ry: round, style: { fill: c.headerFill, stroke: 'none' } },
        ...(sections.length > 0 && round > 0
          ? [{ type: 'rect', x, y: y + headH - round, w, h: round, style: { fill: c.headerFill, stroke: 'none' } } satisfies Shape] : []),
        { type: 'rect', x, y, w, h, rx: round, ry: round, style: line });
    }

    let cx = x + (w - (generic.w > 0 ? generic.w - 8 : 0) - headW - PAD_X) / 2 + 4;
    const cy = y + headH / 2;
    if (spot) {
      shapes.push(
        { type: 'circle', cx: cx + spotR, cy, r: spotR, style: { fill: spot[1], stroke: spotLine(c.classKind), strokeWidth: 1 } },
        {
          type: 'text', x: cx + spotR, y: cy, text: spot[0], anchor: 'middle', baseline: 'middle',
          font: { family: 'monospace', size: amount('circledCharacterFontSize') ?? SPOT_FONT, weight: 'bold', color: setting('letterInk') ?? '#000' },
        });
      cx += spotW;
    }
    if (scope) {
      shapes.push(...visibilityIcon(c.visibility, true, cx + 1, cy + 1));
      cx += 9;
    }
    const italicName = c.classKind === 'abstract' || c.classKind === 'interface';
    const top = cy - (stereo.h + name.h) / 2;
    shapes.push(
      ...styled(stereo.drawCentered(cx + textW / 2, top + stereo.h / 2), { italic: !look.stereoStyle || /italic/.test(look.stereoStyle), color: c.textColor }),
      ...styled(name.drawCentered(cx + textW / 2, top + stereo.h + name.h / 2), { italic: italicName, color: head.text }));
    if (generic.w > 0) {
      const gx = x + w - generic.w + 1;
      shapes.push(
        {
          type: 'rect', x: gx, y: y - 3, w: generic.w + 2, h: 16,
          style: { fill: '#FFF', stroke: STROKE, strokeWidth: 1, strokeDasharray: '2,2' },
        },
        ...styled(generic.draw(gx + 1, y + 5, 'start'), { italic: true }));
    }

    let sy = y + headH;
    for (const s of sections) {
      shapes.push({ type: 'line', x1: x + 1, y1: sy, x2: x + w - 1, y2: sy, style: line });
      for (const r of s.rows) shapes.push(...linked(drawRow(r, s, x, sy, w, c), r.member?.link));
      sy += s.h;
    }
    return shapes;
  };

  const rowOf = (member: string): Rect | undefined => {
    const bare = (t: string): string => t.replace(/\(.*$/s, '').replace(/\s*:.*$/s, '').trim().split(/\s+/).pop() ?? '';
    const flat = (t: string): string => t.replace(/\s+/g, '');
    for (const same of [(t: string) => flat(t).includes(flat(member)) && /[(]/.test(member), (t: string) => bare(t) === bare(member)]) {
      let sy = headH;
      for (const s of sections) {
        const hit = s.rows.find((r) => !r.member?.separator && same(r.plain));
        if (hit) return { x: PAD_X + (s.icons ? ICON_W : 0), y: sy + hit.y, w: hit.text.w, h: hit.h };
        sy += s.h;
      }
    }
    return undefined;
  };
  return { size: { w, h }, draw, rowOf };
}

/** Colour around the letter: `skinparam stereotypeCBorderColor`. */
function spotLine(kind: ClassKind): string {
  const letter = ({ class: 'C', interface: 'I', enum: 'E', abstract: 'A', annotation: 'N' } as Partial<Record<ClassKind, string>>)[kind];
  const color = letter && setting(`stereotype${letter}BorderColor`);
  return color ? cssColor(color) : STROKE;
}

/** Text in the font of `look`, slanted by `usual` unless that says how. */
function dressed(text: RichText, look: SkinProps): RichText {
  if (!look.text && !look.fontFamily && !look.fontStyle) return text;
  return {
    ...text, draw: (...at) => recolorText(text.draw(...at), look), drawCentered: (...at) => recolorText(text.drawCentered(...at), look),
  };
}

function drawRow(r: Row, s: Section, x: number, top: number, w: number, c: ClassDecl): Shape[] {
  const cy = top + r.y + r.h / 2;
  const m = r.member;
  if (m?.separator) {
    const gap = r.text.w > 0 ? r.text.w / 2 + 4 : 0;
    const mid = x + w / 2;
    const style: Style = {
      stroke: c.borderColor ?? STROKE, strokeWidth: m.separator === 'thick' ? 1.5 : 0.5,
      ...(m.separator === 'dotted' ? { strokeDasharray: '1,2' } : {}),
    };
    return [
      ...(m.separator === 'double' ? [-1, 1] : [0]).flatMap((dy): Shape[] => (gap > 0
        ? [
          { type: 'line', x1: x, y1: cy + dy, x2: mid - gap, y2: cy + dy, style },
          { type: 'line', x1: mid + gap, y1: cy + dy, x2: x + w, y2: cy + dy, style },
        ]
        : [{ type: 'line', x1: x, y1: cy + dy, x2: x + w, y2: cy + dy, style }])),
      ...r.text.drawCentered(mid, cy),
    ];
  }
  const left = x + PAD_X + (s.icons ? ICON_W : 0);
  const shapes = [
    ...(s.icons ? visibilityIcon(m?.visibility, m?.memberKind === 'method', x + PAD_X + 5, cy + 1) : []),
    ...styled(r.text.draw(left, cy, 'start'), { italic: m?.isAbstract, color: c.textColor }),
  ];
  if (m?.isStatic) {
    shapes.push({
      type: 'line', x1: left, y1: cy + 7, x2: left + r.text.w, y2: cy + 7,
      style: { stroke: c.textColor ?? '#000', strokeWidth: 1 },
    });
  }
  return shapes;
}

/** Restyle text, leaving colours the author set in the markup alone. */
function styled(shapes: Shape[], opts: { italic?: boolean | undefined; color?: string | undefined }): Shape[] {
  return shapes.map((s) => {
    if (s.type !== 'text') return s;
    const plain = !s.font?.color || /^#0{3,6}$/.test(s.font.color);
    return {
      ...s,
      font: {
        ...s.font,
        ...(opts.italic ? { style: 'italic' as const } : {}),
        ...(opts.color && plain ? { color: opts.color } : {}),
      },
    };
  });
}
