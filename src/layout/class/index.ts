import type {
  ClassAst,
  ClassDecl,
  ClassKind,
  ClassMember,
  ClassRelationship,
} from '../../ast/class.js';
import type { Scene, Shape } from '../../scene/types.js';
import { measureText } from '../sequence/measure.js';
import {
  SELF_LOOP_OUT,
  computeLateralOffsets,
  drawLayeredEdge,
  drawLayeredSelfLoop,
} from '../common/edges.js';
import { translateShapes } from '../common/shapes.js';
import { placeNotes } from '../common/notes.js';
import { expandTextShapes, richText } from '../common/text.js';
import { layoutClusters, shiftLevel, type ClusterLayout, type LevelResult } from '../common/clusters.js';
import { PAGE_PAD, layoutLevel } from '../common/levels.js';
import { packageFrame } from './packages.js';
import type { BoxSize, EdgeStyle, Position } from '../common/types.js';

const BOX_PAD_X = 10;
const BOX_PAD_Y = 8;
const ROW_HEIGHT = 18;
const SEP_PAD = 6;

// Per-member visibility icons rendered at the LEFT of the member row, mirroring
// the standard PlantUML glyphs:
//   `-` → red square,    `#` → gold diamond,
//   `~` → blue triangle, `+` → green circle.
// Fields use a hollow (outline-only) variant; methods use a filled variant.
// `ICON_BOX` is the bounding box reserved for the icon (square footprint),
// `ICON_GAP` is the gap between the icon and the member text.
const ICON_BOX = 10;
const ICON_GAP = 4;
const VIS_COLOR_PRIVATE = '#c82930';
const VIS_COLOR_PROTECTED = '#e3b505';
const VIS_COLOR_PACKAGE = '#3777c8';
const VIS_COLOR_PUBLIC = '#3aac3d';
const MIN_BOX_W = 120;
const TITLE_FONT = 16;
const TITLE_GAP = 8;
const EDGE_LABEL_FONT = 11;

const FONT_FAMILY = 'sans-serif';
const FONT_NAME = 14;
const FONT_MEMBER = 12;
const FONT_STEREO = 11;

const COLOR_LINE = '#222';
const COLOR_EDGE = '#444';
const COLOR_BG_CLASS = '#fefece';
const COLOR_BG_INTERFACE = '#d6ecdb';
const COLOR_BG_ENUM = '#f5d9b8';
const COLOR_BG_ABSTRACT = '#fefece';
const COLOR_BG_ANNOTATION = '#e7d6f0';
const COLOR_BG_RECORD = '#e6f3ff';

// Compact-badge mode (when `hide empty members` is set and the class has none)
const BADGE_R = 9;
const BADGE_GAP = 6;
const BADGE_PAD_X = 8;
const BADGE_PAD_Y = 6;
const BADGE_NAME_FONT = 13;
const BADGE_STEREO_FONT = 10;
const BADGE_RADIUS = 5;
const BADGE_COLOR_CLASS = '#7cb098';
const BADGE_COLOR_INTERFACE = '#a78bfa';
const BADGE_COLOR_ABSTRACT = '#7dd3c0';
const BADGE_COLOR_ANNOTATION = '#e07a5f';
const BADGE_COLOR_ENUM = '#e58e7b';
const BADGE_COLOR_RECORD = '#f59e0b';

const EDGE_STYLE: EdgeStyle = {
  color: COLOR_EDGE,
  fontFamily: FONT_FAMILY,
  labelFontSize: EDGE_LABEL_FONT,
};

// Header-corner glyphs for class-level visibility markers (e.g. `-class Foo`).
// `none` is unused — visibility is only drawn when explicitly set on the AST.
const VISIBILITY_GLYPH: Record<string, string> = {
  public: '+',
  private: '-',
  protected: '#',
  package: '~',
};

export function layoutClass(ast: ClassAst): Scene {
  if (ast.classes.length === 0 && ast.packages.length === 0) {
    return {
      width: 220,
      height: 60,
      background: '#fff',
      children: [
        {
          type: 'text',
          x: 110,
          y: 30,
          text: '(empty class diagram)',
          anchor: 'middle',
          baseline: 'middle',
          font: { family: FONT_FAMILY, size: 12, color: '#999' },
        },
      ],
    };
  }

  let sizes = new Map<string, BoxSize>(
    ast.classes.map((c) => [c.id, measureClass(c, isCompact(c, ast.hideEmptyMembers))]),
  );
  const titleHeight = ast.title ? TITLE_FONT + TITLE_GAP : 0;

  const selfLoops = ast.relationships.filter((r) => r.source === r.target);
  const nonLoops = ast.relationships.filter((r) => r.source !== r.target);

  const shapes: Shape[] = [];

  const direction: 'TB' | 'LR' = ast.direction === 'LR' ? 'LR' : 'TB';

  let base: LevelResult;
  let packaged: ClusterLayout | undefined;
  if (ast.packages.length === 0) {
    base = shiftLevel(layoutLevel(ast.classes.map((c) => c.id), sizes, nonLoops, direction), titleHeight);
  } else {
    // Self-loops hang off the right edge; give them room inside the package.
    const roomy = new Map(sizes);
    for (const r of selfLoops) {
      const sz = sizes.get(r.source);
      if (sz) roomy.set(r.source, { ...sz, w: sz.w + SELF_LOOP_OUT + 28 });
    }
    packaged = layoutClusters({
      items: ast.classes.map((c) => ({ id: c.id, parentId: c.packageId })),
      clusters: ast.packages.map((p) => ({ id: p.id, parentId: p.parentId, frame: packageFrame(p) })),
      sizes: roomy,
      rels: nonLoops,
      pagePad: PAGE_PAD,
      layoutLevel: (ids, levelSizes, rels) => layoutLevel(ids, levelSizes, rels, direction),
    });
    sizes = new Map([...packaged.sizes, ...sizes]);
    translateShapes(packaged.frames, 0, titleHeight);
    base = shiftLevel(packaged, titleHeight);
    shapes.push(...packaged.frames);
  }

  const extraRight = selfLoopExtraWidth(selfLoops, base.positions, sizes);
  const totalWidth = base.width + extraRight;

  appendTitle(ast, shapes, totalWidth);

  if (base.drawable) {
    const offsets = computeLateralOffsets(base.drawable);
    for (const edge of base.drawable) {
      shapes.push(
        ...drawLayeredEdge({
          fromId: edge.fromId,
          toId: edge.toId,
          waypoints: edge.waypoints,
          rel: edge.rel,
          positions: base.positions,
          sizes,
          centers: base.centers!,
          style: EDGE_STYLE,
          lateralOffset: offsets.get(edge) ?? 0,
        }),
      );
    }
  }

  for (const rel of selfLoops) {
    const pos = base.positions.get(rel.source);
    const sz = sizes.get(rel.source);
    if (pos && sz) shapes.push(...drawLayeredSelfLoop(rel, pos, sz, EDGE_STYLE));
  }

  for (const c of ast.classes) {
    const pos = base.positions.get(c.id);
    if (!pos) continue;
    const compact = isCompact(c, ast.hideEmptyMembers);
    shapes.push(...drawClassBox(c, pos.x, pos.y, sizes.get(c.id)!, compact));
  }

  const boxes = new Map(
    [...base.positions].map(([id, p]) => [id, { ...p, ...sizes.get(id)! }]));
  const canvas = placeNotes(
    shapes, { width: totalWidth, height: base.height }, boxes, ast.notes ?? [], ast.relationships, PAGE_PAD);

  return { ...canvas, background: '#fff', children: expandTextShapes(shapes) };
}




function selfLoopExtraWidth(
  loops: ClassRelationship[],
  positions: Map<string, Position>,
  sizes: Map<string, BoxSize>,
): number {
  let extra = 0;
  for (const r of loops) {
    const pos = positions.get(r.source);
    const sz = sizes.get(r.source);
    if (!pos || !sz) continue;
    const rightEdge = pos.x + sz.w + SELF_LOOP_OUT + 28;
    extra = Math.max(extra, rightEdge);
  }
  return extra > 0 ? Math.max(0, extra - rightMostBox(positions, sizes)) : 0;
}

function rightMostBox(positions: Map<string, Position>, sizes: Map<string, BoxSize>): number {
  let max = 0;
  for (const [id, pos] of positions) {
    const sz = sizes.get(id);
    if (!sz) continue;
    max = Math.max(max, pos.x + sz.w);
  }
  return max;
}

function appendTitle(ast: ClassAst, shapes: Shape[], width: number): void {
  if (!ast.title) return;
  shapes.push({
    type: 'text',
    x: width / 2,
    y: PAGE_PAD + TITLE_FONT,
    text: ast.title,
    anchor: 'middle',
    baseline: 'alphabetic',
    font: { family: FONT_FAMILY, size: TITLE_FONT, weight: 'bold', color: '#000' },
  });
}





function isCompact(c: ClassDecl, hideEmptyMembers: boolean): boolean {
  if (!hideEmptyMembers) return false;
  if (c.members.length > 0) return false;
  if (c.enumConstants.length > 0) return false;
  return true;
}

const SYMBOL = 22;

function isSymbol(c: ClassDecl): boolean {
  return c.classKind === 'circle' || c.classKind === 'diamond';
}

function drawSymbol(c: ClassDecl, x: number, y: number, sz: BoxSize): Shape[] {
  const cx = x + sz.w / 2;
  const r = SYMBOL / 2;
  const style = { fill: c.fill ?? COLOR_BG_CLASS, stroke: c.borderColor ?? COLOR_LINE, strokeWidth: 1 };
  if (c.classKind === 'diamond') {
    return [{ type: 'polygon', points: [[cx, y], [cx + r, y + r], [cx, y + r * 2], [cx - r, y + r]], style }];
  }
  return [
    { type: 'circle', cx, cy: y + r, r: r - 2, style },
    ...richText(c.name, FONT_MEMBER).draw(cx, y + SYMBOL + 10, 'middle'),
  ];
}

function hasSeparators(c: ClassDecl): boolean {
  return c.members.some((m) => m.separator);
}

function measureClass(c: ClassDecl, compact: boolean): BoxSize {
  if (c.classKind === 'diamond') return { w: SYMBOL, h: SYMBOL };
  if (c.classKind === 'circle') {
    const name = richText(c.name, FONT_MEMBER);
    return { w: Math.max(SYMBOL, name.w), h: SYMBOL + name.h + 4 };
  }
  if (compact) return measureCompact(c);
  const stereoLine = computeStereotypeLine(c);
  const stereoH = stereoLine ? Math.ceil(FONT_STEREO * 1.2) : 0;
  const nameW = richText(c.name, FONT_NAME, true).w;
  const stereoW = stereoLine ? measureText(stereoLine, FONT_STEREO).width : 0;

  let memberLinesW = 0;
  if (c.classKind === 'enum') {
    for (const ec of c.enumConstants) {
      memberLinesW = Math.max(memberLinesW, measureText(ec.name, FONT_MEMBER).width);
    }
  } else {
    for (const m of c.members) {
      // Reserve room for the visibility icon (square footprint + gap) at the
      // start of the row so the longest text-plus-icon combination still fits
      // inside the box. Un-prefixed members add 0.
      const rowW = memberIconReserve(m) + measureText(formatMember(m), FONT_MEMBER).width;
      memberLinesW = Math.max(memberLinesW, rowW);
    }
  }

  const contentW = Math.max(nameW, stereoW, memberLinesW);
  const w = Math.max(MIN_BOX_W, contentW + BOX_PAD_X * 2);
  const titleH = BOX_PAD_Y + stereoH + nameHeight(c) + BOX_PAD_Y;
  const sections = bodySections(c);
  let bodyH = 0;
  for (const count of sections) {
    if (count > 0) bodyH += SEP_PAD + ROW_HEIGHT * count + SEP_PAD;
  }
  return { w, h: titleH + bodyH };
}

function measureCompact(c: ClassDecl): BoxSize {
  const stereoText = c.stereotype ? `«${c.stereotype}»` : '';
  const nameW = measureText(c.name, BADGE_NAME_FONT).width;
  const stereoW = stereoText ? measureText(stereoText, BADGE_STEREO_FONT).width : 0;
  const labelW = Math.max(nameW, stereoW);
  const w = BADGE_PAD_X + BADGE_R * 2 + BADGE_GAP + labelW + BADGE_PAD_X;
  const nameH = Math.ceil(BADGE_NAME_FONT * 1.3);
  const stereoH = stereoText ? Math.ceil(BADGE_STEREO_FONT * 1.2) : 0;
  const innerH = stereoH + nameH;
  const minInner = BADGE_R * 2;
  const h = BADGE_PAD_Y + Math.max(innerH, minInner) + BADGE_PAD_Y;
  return { w, h };
}

/** Height of the (possibly multi-line) class name. */
function nameHeight(c: ClassDecl): number {
  return Math.ceil(FONT_NAME * 1.2) * c.name.split('\n').length;
}

function bodySections(c: ClassDecl): number[] {
  if (c.classKind === 'enum') return [c.enumConstants.length];
  if (hasSeparators(c)) return [c.members.length];
  const fields = c.members.filter((m) => m.memberKind === 'field').length;
  const methods = c.members.filter((m) => m.memberKind === 'method').length;
  return [fields, methods];
}

function computeStereotypeLine(c: ClassDecl): string {
  if (c.stereotype) return `«${c.stereotype}»`;
  if (c.classKind === 'interface') return '«interface»';
  if (c.classKind === 'enum') return '«enumeration»';
  if (c.classKind === 'abstract') return '«abstract»';
  if (c.classKind === 'annotation') return '«annotation»';
  if (c.classKind === 'class' || c.classKind === 'object' || c.classKind === 'json') return '';
  return `«${c.classKind}»`;
}

function bgFor(kind: ClassKind): string {
  switch (kind) {
    case 'interface':  return COLOR_BG_INTERFACE;
    case 'enum':       return COLOR_BG_ENUM;
    case 'abstract':   return COLOR_BG_ABSTRACT;
    case 'annotation': return COLOR_BG_ANNOTATION;
    case 'record':     return COLOR_BG_RECORD;
    default:           return COLOR_BG_CLASS;
  }
}

function formatMember(m: ClassMember): string {
  // The visibility character is intentionally omitted here — it's rendered as
  // a colored icon at the left of the row by `drawMemberSection`. We only
  // emit the member body; static/abstract are shown as underline/italic.
  // `displayText` is set by the parser for member lines that didn't fit the
  // UML `name : type` shape (e.g. Java-style `String data`, `void methods()`).
  // Render them verbatim instead of reconstructing from name/type/params.
  const body = m.displayText
    ? m.displayText
    : m.memberKind === 'method'
      ? `${m.name}(${m.params})${m.type ? ': ' + m.type : ''}`
      : `${m.name}${m.type ? ': ' + m.type : ''}`;
  return body;
}

/**
 * Width reserved at the left of a member row to host the visibility icon
 * (icon box + gap). Returns 0 for members without a visibility character so
 * un-prefixed rows (`none`) keep flush with the box padding.
 */
function memberIconReserve(m: ClassMember): number {
  return m.visibility && m.visibility !== 'none' ? ICON_BOX + ICON_GAP : 0;
}

function visibilityColor(v: ClassMember['visibility']): string | undefined {
  switch (v) {
    case 'private':   return VIS_COLOR_PRIVATE;
    case 'protected': return VIS_COLOR_PROTECTED;
    case 'package':   return VIS_COLOR_PACKAGE;
    case 'public':    return VIS_COLOR_PUBLIC;
    default:          return undefined;
  }
}

/**
 * Build the visibility icon for one member row, anchored at `(x, y)` (the
 * row's top-left content position) and centered vertically within `ROW_HEIGHT`.
 *   - private (`-`)   → square   (10×10)
 *   - protected (`#`) → diamond  (4-vertex polygon, 10×10 bounding box)
 *   - package (`~`)   → triangle (3-vertex polygon, 10×10 bounding box)
 *   - public (`+`)    → circle   (r=5)
 * Fields use a hollow icon (white fill + colored stroke); methods use a
 * filled icon (colored fill, no extra stroke). Returns `null` when the
 * member has no visibility (the row is rendered without an icon).
 */
function drawVisibilityIcon(m: ClassMember, x: number, y: number): Shape | null {
  const color = visibilityColor(m.visibility);
  if (!color) return null;
  const filled = m.memberKind === 'method';
  const fill = filled ? color : '#fff';
  const stroke = color;
  const cx = x + ICON_BOX / 2;
  const cy = y + ROW_HEIGHT / 2;
  const half = ICON_BOX / 2;
  switch (m.visibility) {
    case 'private':
      return {
        type: 'rect',
        x: cx - half, y: cy - half, w: ICON_BOX, h: ICON_BOX,
        style: { fill, stroke, strokeWidth: 1 },
      };
    case 'protected':
      return {
        type: 'polygon',
        points: [
          [cx,        cy - half],
          [cx + half, cy       ],
          [cx,        cy + half],
          [cx - half, cy       ],
        ],
        style: { fill, stroke, strokeWidth: 1 },
      };
    case 'package':
      return {
        type: 'polygon',
        points: [
          [cx,        cy - half],
          [cx + half, cy + half],
          [cx - half, cy + half],
        ],
        style: { fill, stroke, strokeWidth: 1 },
      };
    case 'public':
      return {
        type: 'circle',
        cx, cy, r: half,
        style: { fill, stroke, strokeWidth: 1 },
      };
    default:
      return null;
  }
}

function drawClassBox(c: ClassDecl, x: number, y: number, sz: BoxSize, compact: boolean): Shape[] {
  if (isSymbol(c)) return drawSymbol(c, x, y, sz);
  if (compact) return drawCompactBadge(c, x, y, sz);
  const stereoLine = computeStereotypeLine(c);
  const stereoH = stereoLine ? Math.ceil(FONT_STEREO * 1.2) : 0;
  const titleH = BOX_PAD_Y + stereoH + nameHeight(c) + BOX_PAD_Y;
  const bg = c.fill ?? bgFor(c.classKind);
  const stroke = c.borderColor ?? COLOR_LINE;
  // `bold` → thicker stroke; `dashed` / `dotted` → strokeDasharray patterns.
  // `solid` (default) leaves both unset. Note: gradient fills are not rendered
  // (SVG gradients aren't trivially expressible in the Style shape) — we fall
  // back to the first color stored in `fill`.
  const strokeWidth = c.borderStyle === 'bold' ? 2 : 1;
  const strokeDasharray =
    c.borderStyle === 'dashed' ? '4,2' : c.borderStyle === 'dotted' ? '2,3' : undefined;
  const shapes: Shape[] = [];

  const boxStyle: { fill: string; stroke: string; strokeWidth: number; strokeDasharray?: string } = {
    fill: bg,
    stroke,
    strokeWidth,
  };
  if (strokeDasharray) boxStyle.strokeDasharray = strokeDasharray;
  shapes.push({
    type: 'rect',
    x, y, w: sz.w, h: sz.h,
    style: boxStyle,
  });

  // Inline `header:<color>` style fills the top strip (over the name +
  // stereotype area) before the body separator. Gradients fall back to the
  // first stop.
  if (c.headerFill) {
    shapes.push({
      type: 'rect',
      x, y, w: sz.w, h: titleH,
      style: { fill: c.headerFill, stroke: stroke, strokeWidth },
    });
  }

  // Class-level visibility marker (set by `-class Foo` / `#class Foo` etc.).
  // Drawn as a small glyph in the top-left corner of the header so the
  // existing centered name/stereotype layout is undisturbed.
  if (c.visibility && c.visibility !== 'none') {
    const glyph = VISIBILITY_GLYPH[c.visibility];
    if (glyph) {
      shapes.push({
        type: 'text',
        x: x + BOX_PAD_X,
        y: y + BOX_PAD_Y + Math.ceil(FONT_STEREO * 0.9),
        text: glyph,
        anchor: 'start',
        baseline: 'alphabetic',
        font: { family: FONT_FAMILY, size: FONT_STEREO, weight: 'bold', color: '#000' },
      });
    }
  }

  const textY = y + BOX_PAD_Y + Math.ceil(FONT_STEREO * 0.9);
  if (stereoLine) {
    shapes.push({
      type: 'text',
      x: x + sz.w / 2,
      y: textY,
      text: stereoLine,
      anchor: 'middle',
      baseline: 'alphabetic',
      font: { family: FONT_FAMILY, size: FONT_STEREO, color: '#000' },
    });
  }

  const nameFontStyle: 'italic' | 'normal' = c.classKind === 'abstract' ? 'italic' : 'normal';
  shapes.push({
    type: 'text',
    x: x + sz.w / 2,
    y: y + BOX_PAD_Y + stereoH + Math.ceil(FONT_NAME * 0.95),
    text: c.name,
    anchor: 'middle',
    baseline: 'alphabetic',
    font: { family: FONT_FAMILY, size: FONT_NAME, weight: 'bold', style: nameFontStyle, color: '#000' },
  });

  let yCursor = y + titleH;

  if (c.classKind === 'enum') {
    if (c.enumConstants.length > 0) {
      shapes.push(...drawSection(x, yCursor, sz.w, c.enumConstants.map((e) => e.name)));
      yCursor += SEP_PAD + ROW_HEIGHT * c.enumConstants.length + SEP_PAD;
    }
    return shapes;
  }

  if (hasSeparators(c)) {
    shapes.push(...drawMemberSection(x, yCursor, sz.w, c.members));
    return shapes;
  }

  const fields = c.members.filter((m) => m.memberKind === 'field');
  const methods = c.members.filter((m) => m.memberKind === 'method');
  if (fields.length > 0) {
    shapes.push(...drawMemberSection(x, yCursor, sz.w, fields));
    yCursor += SEP_PAD + ROW_HEIGHT * fields.length + SEP_PAD;
  }
  if (methods.length > 0) {
    shapes.push(...drawMemberSection(x, yCursor, sz.w, methods));
  }

  return shapes;
}

const BADGES: Partial<Record<ClassKind, [letter: string, color: string]>> = {
  class: ['C', BADGE_COLOR_CLASS],
  interface: ['I', BADGE_COLOR_INTERFACE],
  enum: ['E', BADGE_COLOR_ENUM],
  abstract: ['A', BADGE_COLOR_ABSTRACT],
  annotation: ['@', BADGE_COLOR_ANNOTATION],
  record: ['R', BADGE_COLOR_RECORD],
  entity: ['E', BADGE_COLOR_CLASS],
  exception: ['X', '#d94321'],
  metaclass: ['M', '#8a8a8a'],
  protocol: ['P', '#8a8a8a'],
  stereotype: ['S', '#d45fd4'],
  struct: ['S', '#8a8a8a'],
  dataclass: ['D', '#6b3fb8'],
};

function badgeFor(c: ClassDecl): [letter: string, color: string] {
  if (c.spot) return [c.spot.letter, c.spot.color];
  return BADGES[c.classKind] ?? ['C', BADGE_COLOR_CLASS];
}

function drawCompactBadge(c: ClassDecl, x: number, y: number, sz: BoxSize): Shape[] {
  const shapes: Shape[] = [];
  shapes.push({
    type: 'rect',
    x, y, w: sz.w, h: sz.h,
    rx: BADGE_RADIUS, ry: BADGE_RADIUS,
    style: { fill: '#fbfbfa', stroke: COLOR_LINE, strokeWidth: 1 },
  });

  const cx = x + BADGE_PAD_X + BADGE_R;
  const cy = y + sz.h / 2;
  shapes.push({
    type: 'circle',
    cx, cy, r: BADGE_R,
    style: { fill: badgeFor(c)[1], stroke: COLOR_LINE, strokeWidth: 1 },
  });
  shapes.push({
    type: 'text',
    x: cx, y: cy,
    text: badgeFor(c)[0],
    anchor: 'middle',
    baseline: 'middle',
    font: { family: FONT_FAMILY, size: BADGE_NAME_FONT - 1, weight: 'bold', color: '#fff' },
  });

  const stereoText = c.stereotype ? `«${c.stereotype}»` : '';
  const labelX = cx + BADGE_R + BADGE_GAP;
  const stereoH = stereoText ? Math.ceil(BADGE_STEREO_FONT * 1.2) : 0;
  const nameH = Math.ceil(BADGE_NAME_FONT * 1.3);
  const blockH = stereoH + nameH;
  let textY = cy - blockH / 2;

  if (stereoText) {
    textY += Math.ceil(BADGE_STEREO_FONT * 0.9);
    shapes.push({
      type: 'text',
      x: labelX, y: textY,
      text: stereoText,
      anchor: 'start',
      baseline: 'alphabetic',
      font: { family: FONT_FAMILY, size: BADGE_STEREO_FONT, style: 'italic', color: '#555' },
    });
    textY += Math.ceil(BADGE_STEREO_FONT * 0.3);
  }

  const italic = c.classKind === 'abstract' || c.classKind === 'interface';
  shapes.push({
    type: 'text',
    x: labelX, y: textY + Math.ceil(BADGE_NAME_FONT * 0.9),
    text: c.name,
    anchor: 'start',
    baseline: 'alphabetic',
    font: {
      family: FONT_FAMILY,
      size: BADGE_NAME_FONT,
      weight: italic ? 'normal' : 'bold',
      style: italic ? 'italic' : 'normal',
      color: '#000',
    },
  });

  return shapes;
}

function drawSection(x: number, yTop: number, w: number, lines: string[]): Shape[] {
  const shapes: Shape[] = [];
  shapes.push({
    type: 'line',
    x1: x, y1: yTop, x2: x + w, y2: yTop,
    style: { stroke: COLOR_LINE, strokeWidth: 1 },
  });
  let y = yTop + SEP_PAD;
  for (const line of lines) {
    shapes.push({
      type: 'text',
      x: x + BOX_PAD_X,
      y: y + ROW_HEIGHT - 4,
      text: line,
      anchor: 'start',
      baseline: 'alphabetic',
      font: { family: FONT_FAMILY, size: FONT_MEMBER, color: '#000' },
    });
    y += ROW_HEIGHT;
  }
  return shapes;
}

function drawMemberSeparator(m: ClassMember, x: number, cy: number, w: number): Shape[] {
  const title = richText(m.displayText ?? '', FONT_MEMBER);
  const gap = title.w > 0 ? title.w / 2 + 4 : 0;
  const mid = x + w / 2;
  const style = {
    stroke: COLOR_LINE,
    strokeWidth: m.separator === 'thick' ? 2 : 1,
    ...(m.separator === 'dotted' ? { strokeDasharray: '1,2' } : {}),
  };
  const shapes: Shape[] = [];
  for (const dy of m.separator === 'double' ? [-1, 1] : [0]) {
    shapes.push({ type: 'line', x1: x, y1: cy + dy, x2: gap > 0 ? mid - gap : x + w, y2: cy + dy, style });
    if (gap > 0) shapes.push({ type: 'line', x1: mid + gap, y1: cy + dy, x2: x + w, y2: cy + dy, style });
  }
  return [...shapes, ...title.draw(mid, cy, 'middle')];
}

/**
 * Member-row variant of {@link drawSection} that draws a visibility icon at
 * the left of each row (private/protected/package/public → square/diamond/
 * triangle/circle, hollow for fields and filled for methods). Rows whose
 * member has no visibility (`none`) render without an icon and start flush
 * with the standard `BOX_PAD_X` left padding so unmarked members aren't
 * indented to align with marked ones.
 */
function drawMemberSection(
  x: number,
  yTop: number,
  w: number,
  members: ClassMember[],
): Shape[] {
  const shapes: Shape[] = [];
  shapes.push({
    type: 'line',
    x1: x, y1: yTop, x2: x + w, y2: yTop,
    style: { stroke: COLOR_LINE, strokeWidth: 1 },
  });
  let y = yTop + SEP_PAD;
  for (const m of members) {
    if (m.separator) {
      shapes.push(...drawMemberSeparator(m, x, y + ROW_HEIGHT / 2, w));
      y += ROW_HEIGHT;
      continue;
    }
    const reserve = memberIconReserve(m);
    if (reserve > 0) {
      const icon = drawVisibilityIcon(m, x + BOX_PAD_X, y);
      if (icon) shapes.push(icon);
    }
    shapes.push({
      type: 'text',
      x: x + BOX_PAD_X + reserve,
      y: y + ROW_HEIGHT - 4,
      text: formatMember(m),
      anchor: 'start',
      baseline: 'alphabetic',
      font: {
        family: FONT_FAMILY, size: FONT_MEMBER, color: '#000',
        ...(m.isAbstract ? { style: 'italic' as const } : {}),
      },
    });
    if (m.isStatic) {
      const left = x + BOX_PAD_X + reserve;
      const width = measureText(formatMember(m), FONT_MEMBER).width;
      shapes.push({
        type: 'line', x1: left, y1: y + ROW_HEIGHT - 2, x2: left + width, y2: y + ROW_HEIGHT - 2,
        style: { stroke: '#000', strokeWidth: 0.75 },
      });
    }
    y += ROW_HEIGHT;
  }
  return shapes;
}
