import type { DiagramAst, DiagramExtras, PlaceholderAst, UnknownAst } from '../ast/index.js';
import type { Scene, Shape } from '../scene/types.js';
import { layoutSequence } from './sequence/index.js';
import { layoutClass } from './class/index.js';
import { layoutUseCase } from './usecase/index.js';
import { layoutState } from './state/index.js';
import { layoutContainer } from './container/index.js';
import { layoutActivity } from './activity/index.js';
import { layoutWbs } from './tree/wbs.js';
import { layoutMindmap } from './tree/mindmap.js';
import { layoutGantt } from './gantt/index.js';
import { layoutData } from './data/index.js';
import { layoutEbnf, layoutRegex } from './grammar/index.js';
import { layoutTiming } from './timing/index.js';
import { layoutNwdiag } from './nwdiag/index.js';
import { layoutSalt } from './salt/index.js';
import { layoutDot } from './dot/index.js';
import { layoutChronology } from './chronology/index.js';
import { layoutDitaa } from './ditaa/index.js';
import { layoutMath } from './math/index.js';
import { applyPalette } from '../theme/index.js';
import { translateShapes } from './common/shapes.js';
import { withLinkStyle } from './common/links.js';
import { withSprites } from './common/art.js';
import { finish } from './common/finish.js';
import { withSkin } from './common/looks.js';
import { sketch } from './common/sketch.js';

export function layout(ast: DiagramAst): Scene {
  let scene = withLinkStyle(ast.linkStyle, () => withSprites(drawEmbedded(ast.sprites), () =>
    withSkin(ast.look, () => layoutDiagram(ast))));
  // Graphs in DOT have their own colours.
  if (ast.theme && ast.kind !== 'dot') scene = applyPalette(scene, ast.theme, ast.kind, 'title' in ast ? ast.title : '');
  if (ast.look) scene = finish(scene, ast.look);
  const around = Number(ast.look?.globals.get('pagemargin'));
  if (around > 0) {
    translateShapes(scene.children, around, around);
    scene = { ...scene, width: scene.width + around * 2, height: scene.height + around * 2 };
  }
  if (ast.sketched) scene = sketch(scene);
  const scale = scaleOf(scene, (ast as DiagramExtras).scale);
  return scale === 1 ? scene : { ...scene, scale };
}

/** Lay out the diagrams inside labels, which then are pictures like any other. */
function drawEmbedded(sprites: DiagramExtras['sprites']): DiagramExtras['sprites'] {
  if (!sprites) return sprites;
  return Object.fromEntries(Object.entries(sprites).map(([name, sprite]) => {
    if (!sprite.diagram) return [name, sprite];
    const scene = layout(sprite.diagram);
    // A wireframe brings no more than a hair of its page.
    const trim = sprite.diagram.kind === 'salt' ? 4 : 0;
    translateShapes(scene.children, -trim, -trim);
    return [name, { w: scene.width - trim * 2, h: scene.height - trim * 2, shapes: scene.children }];
  }));
}

function scaleOf(scene: Scene, wish: DiagramExtras['scale']): number {
  if (!wish) return 1;
  const fits = [
    ...(wish.width ? [wish.width / scene.width] : []), ...(wish.height ? [wish.height / scene.height] : []),
  ];
  const factor = wish.factor ?? (fits.length > 0 ? Math.min(...fits, ...(wish.max ? [1] : [])) : 1);
  return Number.isFinite(factor) && factor > 0 ? Math.min(factor, 20) : 1;
}

function layoutDiagram(ast: DiagramAst): Scene {
  switch (ast.kind) {
    case 'sequence':   return layoutSequence(ast);
    case 'class':      return layoutClass(ast);
    case 'usecase':    return layoutUseCase(ast);
    case 'state':      return layoutState(ast);
    case 'component':
    case 'deployment':
    case 'object':     return layoutContainer(ast);
    case 'activity':   return layoutActivity(ast);
    case 'mindmap':    return layoutMindmap(ast);
    case 'wbs':        return layoutWbs(ast);
    case 'gantt':      return layoutGantt(ast);
    case 'json':       return layoutData(ast);
    case 'yaml':       return layoutData(ast);
    case 'ebnf':       return layoutEbnf(ast);
    case 'regex':      return layoutRegex(ast);
    case 'timing':     return layoutTiming(ast);
    case 'nwdiag':     return layoutNwdiag(ast);
    case 'salt':       return layoutSalt(ast);
    case 'dot':        return layoutDot(ast);
    case 'chronology': return layoutChronology(ast);
    case 'ditaa':      return layoutDitaa(ast);
    case 'math':       return layoutMath(ast);
    case 'unknown':
    case 'placeholder': return layoutPlaceholder(ast);
  }
}

const PAD = 16;
const FONT_SIZE = 14;
const CHAR_W = 7.2;

function layoutPlaceholder(ast: UnknownAst | PlaceholderAst): Scene {
  const message =
    ast.kind === 'unknown' ? `Unknown diagram: ${ast.reason}` : ast.label;
  const textWidth = Math.max(message.length * CHAR_W, 120);
  const width = textWidth + PAD * 2;
  const height = FONT_SIZE + PAD * 2;
  const children: Shape[] = [
    {
      type: 'rect',
      x: 0.5,
      y: 0.5,
      w: width - 1,
      h: height - 1,
      style: { stroke: '#888', strokeWidth: 1, fill: '#fafafa' },
    },
    {
      type: 'text',
      x: width / 2,
      y: height / 2,
      text: message,
      anchor: 'middle',
      baseline: 'middle',
      font: { family: 'sans-serif', size: FONT_SIZE, color: '#333' },
    },
  ];
  return { width, height, background: '#ffffff', children };
}
