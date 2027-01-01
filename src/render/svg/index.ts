import type { Renderer } from '../renderer.js';
import { runWidth } from '../../layout/sequence/measure.js';
import type {
  Baseline,
  CircleShape,
  EllipseShape,
  FontStyle,
  GroupShape,
  ImageShape,
  Link,
  LineShape,
  PathShape,
  PolygonShape,
  PolylineShape,
  RectShape,
  Scene,
  Shape,
  Style,
  TextAnchor,
  TextShape,
} from '../../scene/types.js';
import { flatPaint, parseGradient } from '../../scene/paint.js';
import { svgEl } from './dom.js';

const XLINK_NS = 'http://www.w3.org/1999/xlink';
const SHADOW_ID = 'puml-shadow';

export interface SvgRendererOptions {
  document?: Document;
}

export class SvgRenderer implements Renderer<SVGSVGElement> {
  private readonly doc: Document;
  /** Gradients used by the scene being rendered: paint → element id. */
  private gradients = new Map<string, string>();
  private shadows = false;

  constructor(opts: SvgRendererOptions = {}) {
    const doc = opts.document ?? (typeof document !== 'undefined' ? document : undefined);
    if (!doc) {
      throw new Error('SvgRenderer requires a Document (none found in environment)');
    }
    this.doc = doc;
  }

  render(scene: Scene): SVGSVGElement {
    this.gradients = new Map();
    this.shadows = false;
    const root = svgEl(this.doc, 'svg', {
      width: scene.width * (scene.scale ?? 1),
      height: scene.height * (scene.scale ?? 1),
      viewBox: `0 0 ${scene.width} ${scene.height}`,
    });

    if (scene.background) {
      root.appendChild(
        svgEl(this.doc, 'rect', {
          x: 0,
          y: 0,
          width: scene.width,
          height: scene.height,
          fill: this.paint(scene.background),
        }),
      );
    }

    this.renderAll(scene.children, root);
    if (this.gradients.size > 0 || this.shadows) root.insertBefore(this.renderDefs(), root.firstChild);

    return root;
  }

  /** Neighbours with the same link share one element. */
  private renderAll(shapes: Shape[], parent: SVGElement): void {
    let link: Link | undefined;
    let into = parent;
    for (const shape of shapes) {
      if (!sameLink(link, shape.link)) {
        link = shape.link;
        into = link ? this.renderLink(link) : parent;
        if (link) parent.appendChild(into);
      }
      into.appendChild(this.renderShape(shape));
    }
  }

  private renderLink(link: Link): SVGElement {
    const href = safeUrl(link.url);
    const target = link.target ?? '_top';
    const el = href
      ? svgEl(this.doc, 'a', { href, target, rel: target === '_blank' ? 'noopener' : undefined })
      : svgEl(this.doc, 'g', {});
    if (href) el.setAttributeNS(XLINK_NS, 'xlink:href', href);
    const title = svgEl(this.doc, 'title', {});
    title.textContent = link.tip ?? link.url;
    el.appendChild(title);
    return el;
  }

  private renderShape(shape: Shape): SVGElement {
    switch (shape.type) {
      case 'rect': return this.renderRect(shape);
      case 'circle': return this.renderCircle(shape);
      case 'ellipse': return this.renderEllipse(shape);
      case 'line': return this.renderLine(shape);
      case 'polyline': return this.renderPolyline(shape);
      case 'polygon': return this.renderPolygon(shape);
      case 'path': return this.renderPath(shape);
      case 'text': return this.renderText(shape);
      case 'group': return this.renderGroup(shape);
      case 'image': return this.renderImage(shape);
    }
  }

  private styleAttrs(
    style: Style | undefined,
    defaults: { defaultFill?: string; defaultStroke?: string } = {},
  ): Record<string, string | number | undefined> {
    return {
      fill: this.paint(style?.fill ?? defaults.defaultFill),
      stroke: this.paint(style?.stroke ?? defaults.defaultStroke),
      'stroke-width': style?.strokeWidth,
      'stroke-dasharray': style?.strokeDasharray,
      opacity: style?.opacity,
      filter: style?.shadow ? this.shadow() : undefined,
    };
  }

  /** Resolve a gradient to a reference; plain colours pass through. */
  private paint(value: string | undefined): string | undefined {
    if (value === undefined || !parseGradient(value)) return value;
    let id = this.gradients.get(value);
    if (!id) {
      // Named after its value, so equal ids in one page always mean equal gradients.
      id = `puml-${[...value].map((c) => (/[a-z0-9]/i.test(c) ? c : c.charCodeAt(0).toString(16))).join('')}`;
      this.gradients.set(value, id);
    }
    return `url(#${id})`;
  }

  private shadow(): string {
    this.shadows = true;
    return `url(#${SHADOW_ID})`;
  }

  private renderDefs(): SVGElement {
    const defs = svgEl(this.doc, 'defs', {});
    for (const [paint, id] of this.gradients) {
      const g = parseGradient(paint)!;
      const [x1, y1, x2, y2] = {
        '|': [0, 50, 100, 50], '-': [50, 0, 50, 100], '/': [0, 0, 100, 100], '\\': [0, 100, 100, 0],
      }[g.dir] as [number, number, number, number];
      const el = svgEl(this.doc, 'linearGradient', { id, x1: `${x1}%`, y1: `${y1}%`, x2: `${x2}%`, y2: `${y2}%` });
      el.appendChild(svgEl(this.doc, 'stop', { offset: '0%', 'stop-color': g.from }));
      el.appendChild(svgEl(this.doc, 'stop', { offset: '100%', 'stop-color': g.to }));
      defs.appendChild(el);
    }
    if (this.shadows) defs.appendChild(this.renderShadow());
    return defs;
  }

  private renderShadow(): SVGElement {
    const el = svgEl(this.doc, 'filter', { id: SHADOW_ID, x: -1, y: -1, width: '300%', height: '300%' });
    el.appendChild(svgEl(this.doc, 'feGaussianBlur', { result: 'blurred', stdDeviation: 2 }));
    el.appendChild(svgEl(this.doc, 'feColorMatrix', {
      type: 'matrix', in: 'blurred', result: 'grey', values: '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .4 0',
    }));
    el.appendChild(svgEl(this.doc, 'feOffset', { result: 'moved', in: 'grey', dx: 4, dy: 4 }));
    el.appendChild(svgEl(this.doc, 'feBlend', { in: 'SourceGraphic', in2: 'moved', mode: 'normal' }));
    return el;
  }

  private renderRect(s: RectShape): SVGElement {
    return svgEl(this.doc, 'rect', {
      x: s.x, y: s.y, width: s.w, height: s.h,
      rx: s.rx, ry: s.ry,
      ...this.styleAttrs(s.style),
    });
  }

  private renderCircle(s: CircleShape): SVGElement {
    return svgEl(this.doc, 'circle', {
      cx: s.cx, cy: s.cy, r: s.r,
      ...this.styleAttrs(s.style),
    });
  }

  private renderEllipse(s: EllipseShape): SVGElement {
    return svgEl(this.doc, 'ellipse', {
      cx: s.cx, cy: s.cy, rx: s.rx, ry: s.ry,
      ...this.styleAttrs(s.style),
    });
  }

  private renderLine(s: LineShape): SVGElement {
    return svgEl(this.doc, 'line', {
      x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2,
      ...this.styleAttrs(s.style, { defaultFill: 'none', defaultStroke: '#000' }),
    });
  }

  private renderPolyline(s: PolylineShape): SVGElement {
    return svgEl(this.doc, 'polyline', {
      points: s.points.map(([x, y]) => `${x},${y}`).join(' '),
      ...this.styleAttrs(s.style, { defaultFill: 'none', defaultStroke: '#000' }),
    });
  }

  private renderPolygon(s: PolygonShape): SVGElement {
    return svgEl(this.doc, 'polygon', {
      points: s.points.map(([x, y]) => `${x},${y}`).join(' '),
      ...this.styleAttrs(s.style),
      // The heads of thick lines are pointed.
      ...((s.style?.strokeWidth ?? 1) >= 2 ? { 'stroke-miterlimit': 10 } : {}),
    });
  }

  private renderPath(s: PathShape): SVGElement {
    return svgEl(this.doc, 'path', {
      d: s.d,
      ...this.styleAttrs(s.style, { defaultFill: 'none', defaultStroke: '#000' }),
    });
  }

  private renderText(s: TextShape): SVGElement {
    // Spaces at the ends and in a row would be dropped.
    const text = s.text.replace(/\t/g, '    ').replace(/^ | $| (?= )|(?<= ) /g, '\u00a0');
    // The layout counts on a certain width, whatever font the viewer has.
    const width = runWidth(text, s.font?.family, s.font?.size ?? 12, s.font?.weight === 'bold');
    const el = svgEl(this.doc, 'text', {
      x: s.x, y: s.y,
      textLength: width === undefined ? undefined : Math.round(width * 100) / 100,
      'text-anchor': anchorAttr(s.anchor),
      'dominant-baseline': baselineAttr(s.baseline),
      ...fontAttrs(s.font),
    });
    el.textContent = text;
    return el;
  }

  private renderGroup(s: GroupShape): SVGElement {
    const el = svgEl(this.doc, 'g', { transform: s.transform });
    this.renderAll(s.children, el);
    return el;
  }

  private renderImage(s: ImageShape): SVGElement {
    // SVG2 prefers `href`; older browsers (including some legacy renderers and
    // PDF exporters) still need `xlink:href`. Setting both keeps the image
    // visible across the widest range of consumers. Failures to load are left
    // to the browser — no fallback glyph here for this iteration.
    const el = svgEl(this.doc, 'image', {
      x: s.x, y: s.y, width: s.w, height: s.h,
      href: s.href,
    });
    el.setAttributeNS(XLINK_NS, 'xlink:href', s.href);
    return el;
  }
}

const sameLink = (a: Link | undefined, b: Link | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.url === b.url && a.tip === b.tip && a.target === b.target);

/**
 * The address if a click on it is harmless. A diagram may come from anyone, so
 * `javascript:` and the like must not get into the page. Browsers skip control
 * characters and blanks in front of and inside a scheme.
 */
function safeUrl(url: string): string {
  // eslint-disable-next-line no-control-regex
  const scheme = /^([^/?#:]*):/.exec(url.replace(/[\u0000-\u0020\u007f-\u00a0]/g, ''))?.[1];
  return scheme === undefined || /^(?:https?|ftps?|mailto|tel|news|file)$/i.test(scheme) ? url.trim() : '';
}

function fontAttrs(font: FontStyle | undefined): Record<string, string | number | undefined> {
  return {
    'font-family': font?.family,
    'font-size': font?.size,
    'font-weight': font?.weight,
    'font-style': font?.style,
    fill: font?.color === undefined ? undefined : flatPaint(font.color),
  };
}

function anchorAttr(a: TextAnchor | undefined): string | undefined {
  return a;
}

function baselineAttr(b: Baseline | undefined): string | undefined {
  return b;
}
