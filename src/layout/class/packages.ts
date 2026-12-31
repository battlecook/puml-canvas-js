import type { ClassAst, ClassPackage, ClassRelationship } from '../../ast/class.js';
import type { Shape, Style } from '../../scene/types.js';
import type { BoxSize, NodeCenter, Position } from '../common/types.js';
import { richText } from '../common/text.js';
import type { DrawableEdge } from './sugiyama.js';

const PAD = 14;
const EMPTY = { w: 60, h: 30 };

/** Id under which a package takes part in layout and relationships. */
export const packageKey = (id: string): string => `package:${id}`;

export interface LevelResult {
  positions: Map<string, Position>;
  centers?: Map<string, NodeCenter>;
  drawable?: DrawableEdge[];
  width: number;
  height: number;
}

/** Lays out one level: opaque boxes `ids` joined by `rels`, page padding included. */
export type LevelLayout = (ids: string[], sizes: Map<string, BoxSize>, rels: ClassRelationship[]) => LevelResult;

export interface PackagedLayout {
  positions: Map<string, Position>;
  sizes: Map<string, BoxSize>;
  centers: Map<string, NodeCenter>;
  drawable: DrawableEdge[];
  width: number;
  height: number;
  /** Frames, outermost first. */
  frames: Shape[];
}

function headerHeight(pkg: ClassPackage): number {
  return Math.max(16, richText(pkg.name, 13, true).h) + 8;
}

/**
 * Cluster layout for diagrams with packages. Each package is laid out on its
 * own and then takes part in its parent as a single box. A relationship is
 * ranked at the level where the packages of its two ends diverge.
 */
export function layoutPackages(
  ast: ClassAst, classSizes: ReadonlyMap<string, BoxSize>, rels: ClassRelationship[],
  pagePad: number, layoutLevel: LevelLayout, straighten: (rel: ClassRelationship) => DrawableEdge,
): PackagedLayout {
  const parent = new Map<string, string | undefined>();
  const children = new Map<string | undefined, string[]>([[undefined, []]]);
  for (const p of ast.packages) children.set(packageKey(p.id), []);
  const add = (key: string, pkgId: string | undefined): void => {
    const owner = pkgId === undefined ? undefined : packageKey(pkgId);
    parent.set(key, owner);
    children.get(owner)!.push(key);
  };
  for (const c of ast.classes) add(c.id, c.packageId);
  for (const p of ast.packages) add(packageKey(p.id), p.parentId);

  const chain = (key: string): string[] => {
    const out: string[] = [];
    for (let k: string | undefined = key; k !== undefined; k = parent.get(k)) out.unshift(k);
    return out;
  };

  // Assign each relationship to its divergence level.
  const levelRels = new Map<string | undefined, ClassRelationship[]>();
  const direct = new Set<ClassRelationship>();
  const crossing: ClassRelationship[] = [];
  for (const rel of rels) {
    const a = chain(rel.source);
    const b = chain(rel.target);
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (i >= a.length || i >= b.length) continue; // one end contains the other
    const isDirect = i === a.length - 1 && i === b.length - 1;
    if (isDirect) direct.add(rel);
    else crossing.push(rel);
    const level = i === 0 ? undefined : a[i - 1];
    const list = levelRels.get(level) ?? [];
    list.push(isDirect ? rel : { ...rel, source: a[i]!, target: b[i]! });
    levelRels.set(level, list);
  }

  const sizes = new Map<string, BoxSize>(classSizes);
  const results = new Map<string | undefined, LevelResult>();
  const byKey = new Map(ast.packages.map((p) => [packageKey(p.id), p]));

  const measure = (key: string | undefined): void => {
    const ids = children.get(key)!;
    for (const id of ids) if (byKey.has(id)) measure(id);
    let inner = { ...EMPTY };
    if (ids.length > 0) {
      const res = layoutLevel(ids, sizes, levelRels.get(key) ?? []);
      results.set(key, res);
      inner = { w: res.width - pagePad * 2, h: res.height - pagePad * 2 };
    }
    if (key !== undefined) {
      const pkg = byKey.get(key)!;
      const w = Math.max(inner.w, richText(pkg.name, 13, true).w + 24) + PAD * 2;
      sizes.set(key, { w, h: inner.h + headerHeight(pkg) + PAD * 2 });
    }
  };
  measure(undefined);

  const positions = new Map<string, Position>();
  const centers = new Map<string, NodeCenter>();
  const drawable: DrawableEdge[] = [];
  const frames: Shape[] = [];
  let level = 0;
  const place = (key: string | undefined, dx: number, dy: number): void => {
    const res = results.get(key);
    if (!res) return;
    const prefix = `L${level++}:`;
    for (const [id, c] of res.centers ?? []) {
      // Routing dummies are only unique per level.
      const name = sizes.has(id) ? id : prefix + id;
      centers.set(name, { cx: c.cx + dx, cy: c.cy + dy });
    }
    for (const e of res.drawable ?? []) {
      if (direct.has(e.rel)) drawable.push({ ...e, waypoints: e.waypoints.map((w) => prefix + w) });
    }
    for (const [id, p] of res.positions) {
      const pos = { x: p.x + dx, y: p.y + dy };
      positions.set(id, pos);
      const pkg = byKey.get(id);
      if (!pkg) continue;
      const size = sizes.get(id)!;
      frames.push(...drawFrame(pkg, pos, size));
      const innerW = (results.get(id)?.width ?? 0) - pagePad * 2;
      place(id, pos.x + (size.w - innerW) / 2 - pagePad, pos.y + headerHeight(pkg) + PAD - pagePad);
    }
  };
  place(undefined, 0, 0);
  for (const rel of crossing) drawable.push(straighten(rel));

  const root = results.get(undefined)!;
  return { positions, sizes, centers, drawable, width: root.width, height: root.height, frames };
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
