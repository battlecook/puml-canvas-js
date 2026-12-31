import { describe, it, expect } from 'vitest';
import { compile } from '../../src/index.js';
import type { Scene, Shape } from '../../src/scene/types.js';

type Of<T extends Shape['type']> = Extract<Shape, { type: T }>;
const all = <T extends Shape['type']>(scene: Scene, type: T): Array<Of<T>> =>
  scene.children.filter((s): s is Of<T> => s.type === type);
const textAt = (scene: Scene, text: string): Of<'text'> => all(scene, 'text').find((t) => t.text === text)!;
/** Body, arms and legs of the stick figures. */
const limbs = (scene: Scene): Array<Of<'line'>> => all(scene, 'line').filter((l) => l.style?.strokeWidth === 0.5);

describe('use case layout', () => {
  it('renders two actors, two usecases, two arrows for the mixed-declaration form', () => {
    const scene = compile([
      '@startuml',
      ':User: --> (Use)',
      '"Main Admin" as Admin',
      '"Use the application" as (Use)',
      'Admin --> (Admin the application)',
      '@enduml',
    ].join('\n'));

    // Two ellipse shapes — one per use case.
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(2);

    // Each stick-figure actor is built from circle + 4 lines (no rectangle).
    // With 2 actors we expect at least 2 circles dedicated to the heads.
    const circles = scene.children.filter((s) => s.type === 'circle');
    expect(circles.length).toBeGreaterThanOrEqual(2);

    // Every relationship contributes at least one path/line in the scene.
    // We have two: User→Use, Admin→"Admin the application".
    const edgeShapes = scene.children.filter(
      (s) => s.type === 'path' || s.type === 'line',
    );
    expect(edgeShapes.length).toBeGreaterThanOrEqual(2);

    // Display labels render the human-readable name, not the alias.
    const texts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('User');
    expect(texts).toContain('Main Admin');
    expect(texts).toContain('Use the application');
    expect(texts).toContain('Admin the application');
    // Alias-only strings must NOT leak into the rendered output.
    expect(texts).not.toContain('Admin');
    expect(texts).not.toContain('Use');
  });

  it('renders actors as filled silhouettes when actorStyle=awesome', () => {
    const scene = compile([
      '@startuml',
      'skinparam actorStyle awesome',
      ':User: --> (Use)',
      '"Main Admin" as Admin',
      '"Use the application" as (Use)',
      'Admin --> (Admin the application)',
      '@enduml',
    ].join('\n'));

    // Heads: filled circles (fill must not be 'none' / undefined).
    const filledCircles = scene.children.filter(
      (s) => s.type === 'circle' && s.style?.fill && s.style.fill !== 'none',
    );
    expect(filledCircles.length).toBeGreaterThanOrEqual(2);

    // Torsos: filled rect-or-polygon, one per actor. Filter out other rects
    // (containers, etc.) by requiring a non-'none' fill matching the head's.
    const torsos = scene.children.filter(
      (s) =>
        (s.type === 'rect' || s.type === 'polygon') &&
        s.style?.fill !== undefined &&
        s.style.fill !== 'none',
    );
    expect(torsos.length).toBeGreaterThanOrEqual(2);

    // No stick-figure body lines: the awesome variant emits no `line` shapes
    // styled with the actor stroke color (#222). Layered edges between nodes
    // also use `line` shapes but with the lighter edge color (#444), so we
    // filter on the stick-figure stroke specifically.
    expect(limbs(scene)).toHaveLength(0);

    // Display labels still resolve.
    const texts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('User');
    expect(texts).toContain('Main Admin');
  });

  it('falls back to stick-figure actors when actorStyle is absent (default)', () => {
    const scene = compile('@startuml\n:User: --> (Use)\n"Main Admin" as Admin\n@enduml');
    // Body, arms and two legs for each of the two actors.
    expect(limbs(scene)).toHaveLength(8);
  });

  it('renders actors as an outlined figure when actorStyle=Hollow', () => {
    const scene = compile([
      '@startuml',
      'skinparam actorStyle Hollow',
      ':User: --> (Use)',
      '"Main Admin" as Admin',
      'Admin --> (Admin the application)',
      '@enduml',
    ].join('\n'));
    expect(limbs(scene)).toHaveLength(0);
    const heads = all(scene, 'circle');
    expect(heads).toHaveLength(2);
    const bodies = all(scene, 'polygon').filter((p) => p.points.length === 13);
    for (const h of heads) {
      const body = bodies.find((b) => Math.abs(b.points[6]![0] - h.cx) < 0.01)!;
      expect(body).toBeDefined();
      expect(Math.min(...body.points.map((q) => q[1]))).toBeGreaterThan(h.cy + h.r);
    }
  });

  it('renders a multi-line usecase label as an ELLIPSE with horizontal separators', () => {
    const scene = compile([
      '@startuml',
      '',
      'usecase UC1 as "You can use',
      'several lines to define your usecase.',
      'You can also use separators.',
      '--',
      'Several separators are possible.',
      '==',
      'And you can add titles:',
      '..Conclusion..',
      'This allows large description."',
      '',
      '@enduml',
    ].join('\n'));

    // PlantUML always renders a usecase as an ellipse, even when the label
    // spans multiple lines with separators. The ellipse simply grows large
    // enough (rx/ry) to enclose the content's bounding box.
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(1);
    const roundedRects = scene.children.filter(
      (s) => s.type === 'rect' && typeof s.rx === 'number' && s.rx > 0,
    );
    expect(roundedRects).toHaveLength(0);

    // All interior separators are emitted as `line` shapes spanning the
    // ellipse's chord at their y position.
    const lines = scene.children.filter((s) => s.type === 'line');
    // `--`, `==`, `..Conclusion..` → 3 separator lines minimum.
    expect(lines.length).toBeGreaterThanOrEqual(3);
    // Solid sep: stroke-width 1, no dasharray.
    const solid = lines.filter(
      (l) => l.style?.strokeWidth === 1 && !l.style?.strokeDasharray,
    );
    expect(solid.length).toBeGreaterThanOrEqual(1);
    // Double sep: stroke-width 2.
    const double = lines.filter((l) => (l.style?.strokeWidth ?? 0) >= 2);
    expect(double.length).toBeGreaterThanOrEqual(1);
    // Dotted sep: has a dasharray.
    const dotted = lines.filter((l) => !!l.style?.strokeDasharray);
    expect(dotted.length).toBeGreaterThanOrEqual(1);

    // The titled separator surfaces the title text in the scene.
    const texts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('Conclusion');
    expect(texts.some((t) => t.includes('large description'))).toBe(true);
  });

  it('stacks multi-line usecase rows without overlap (regression: titled separator drew its title on top of the previous row)', () => {
    const scene = compile([
      '@startuml',
      '',
      'usecase UC1 as "You can use',
      'several lines to define your usecase.',
      'You can also use separators.',
      '--',
      'Several separators are possible.',
      '==',
      'And you can add titles:',
      '..Conclusion..',
      'This allows large description."',
      '',
      '@enduml',
    ].join('\n'));

    // Every text row inside the stadium must sit strictly below the previous
    // one by at least one line height (12px font, 1.25 spacing → ~15px).
    // Before the fix, the `..Conclusion..` title was drawn at the same y-band
    // as the preceding "And you can add titles:" line, producing a visible
    // overlap. We additionally require the dotted separator that follows the
    // title sit below the title's baseline.
    const MIN_GAP = 12; // ≤ FONT_LABEL * 1.25, allows small rounding slack.
    const rowYs = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { y: number; text: string }))
      .map((s) => ({ y: s.y, text: s.text }));
    // First text row should be inside the stadium, others strictly increasing.
    for (let i = 1; i < rowYs.length; i++) {
      expect(rowYs[i]!.y - rowYs[i - 1]!.y).toBeGreaterThanOrEqual(MIN_GAP);
    }

    // The "Conclusion" title sits ABOVE its dotted separator line, not below
    // the previous row's text. Find both and assert ordering.
    const conclusionText = rowYs.find((r) => r.text === 'Conclusion');
    expect(conclusionText).toBeDefined();
    const priorText = rowYs.find((r) => r.text === 'And you can add titles:');
    expect(priorText).toBeDefined();
    expect(conclusionText!.y - priorText!.y).toBeGreaterThanOrEqual(MIN_GAP);
    // The dotted rule runs on both sides of its title, not through it.
    const dotted = all(scene, 'line').filter((l) => l.style?.strokeDasharray);
    expect(dotted).toHaveLength(2);
    for (const l of dotted) expect(l.y1).toBeCloseTo(conclusionText!.y, 0);
    expect(dotted[0]!.x2).toBeLessThan(textAt(scene, 'Conclusion').x);
    expect(dotted[1]!.x1).toBeGreaterThan(textAt(scene, 'Conclusion').x);
  });

  it('splits an arrow label containing \\n escapes into stacked text shapes', () => {
    const scene = compile([
      '@startuml',
      'User -> (Start)',
      'User --> (Use the application) : A small label',
      ':Main Admin: ---> (Use the application) : This is\\nyet another\\nlabel',
      '@enduml',
    ].join('\n'));

    const texts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    // The three lines of the multi-line label render as three separate text
    // shapes — the literal `\n` is gone, the words appear on their own rows.
    expect(texts).toContain('This is');
    expect(texts).toContain('yet another');
    expect(texts).toContain('label');
    // No surviving two-char `\n` sequence in any rendered text.
    for (const t of texts) {
      expect(t).not.toContain('\\n');
    }
  });

  it('keeps a simple single-line usecase as an ellipse (regression)', () => {
    const scene = compile('@startuml\nusecase Login\n@enduml');
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(1);
    const roundedRects = scene.children.filter(
      (s) => s.type === 'rect' && typeof s.rx === 'number' && s.rx > 0,
    );
    expect(roundedRects).toHaveLength(0);
    // No separator lines inside a single-line usecase.
    const lines = scene.children.filter((s) => s.type === 'line');
    expect(lines).toHaveLength(0);
  });

  it('treats actorStyle=stickman as the default (no silhouette)', () => {
    const scene = compile('@startuml\nskinparam actorStyle stickman\n:User: --> (Use)\n@enduml');
    expect(limbs(scene)).toHaveLength(4);
  });

  it('renders notes as folded-corner polygons with multi-line text and dashed connectors', () => {
    const scene = compile([
      '@startuml',
      ':Main Admin: as Admin',
      '(Use the application) as (Use)',
      'User -> (Start)',
      'User --> (Use)',
      'Admin ---> (Use)',
      'note right of Admin : This is an example.',
      'note right of (Use)',
      '  A note can also',
      '  be on several lines',
      'end note',
      'note "This note is connected\\nto several objects." as N2',
      '(Start) .. N2',
      'N2 .. (Use)',
      '@enduml',
    ].join('\n'));

    // One ellipse per use case node. Start and Use are use cases; User is
    // auto-declared as an actor (bare ids on relationship endpoints default
    // to actor in PlantUML), so it contributes no ellipse. If the alias-merge
    // bug regressed, this count would be one higher (a separate bare `Use`
    // ellipse next to "Use the application").
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(2);
    // Crucially, neither of the two `Use*` use cases is rendered twice — the
    // alias-merge fix collapses `(Use the application) as (Use)` into one.
    const useTexts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text)
      .filter((t) => t === 'Use' || t === 'Use the application');
    expect(useTexts).toEqual(['Use the application']);

    // Three notes (right-of Admin, right-of Use, free-standing N2). The free
    // standing N2 polygon has 5 points (the folded-corner outline only); the
    // two attached notes also splice a 3-vertex triangular tail into the edge
    // facing the anchor, so they each carry 8 points. Layout may emit other
    // polygons too (awesome-style actor torsos, etc.), so we filter on the
    // note fill colour rather than vertex count.
    const notePolys = scene.children.filter(
      (s) => s.type === 'polygon' && s.style?.fill === '#FEFFDD',
    ) as Array<{ points: Array<[number, number]> }>;
    expect(notePolys.length).toBe(3);
    // Each attached note (`note right of X`) gets a TAIL — its polygon must
    // have more than the 5 base points of a folded-corner outline. The free
    // standing N2 stays at the original 5 points.
    const attachedNotePolys = notePolys.filter((s) => s.points.length > 5);
    expect(attachedNotePolys.length).toBe(2);
    const freeStandingPolys = notePolys.filter((s) => s.points.length === 5);
    expect(freeStandingPolys.length).toBe(1);

    // The fold polyline (3 points: the corner triangle outline) appears once
    // per note.
    const foldLines = scene.children.filter(
      (s) =>
        s.type === 'polyline' &&
        s.points.length === 3 &&
        s.style?.stroke === '#181818',
    );
    expect(foldLines.length).toBe(3);

    // Multi-line note body: the block-form `note right of (Use)` contributes
    // two separate text rows.
    const texts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('A note can also');
    expect(texts).toContain('be on several lines');
    // Free-standing note body lines also surface.
    expect(texts).toContain('This note is connected');
    expect(texts).toContain('to several objects.');
    // Single-line attached note body.
    expect(texts).toContain('This is an example.');

    // Display label, not the alias.
    expect(texts).toContain('Use the application');

    // Dashed connectors between N2 and the use cases — `path` shapes whose
    // stroke-dasharray is set (style='dashed' in the relationship).
    const dashedEdges = scene.children.filter(
      (s) =>
        (s.type === 'path' || s.type === 'line') &&
        !!s.style?.strokeDasharray,
    );
    expect(dashedEdges.length).toBeGreaterThanOrEqual(2);

    // Bug-fix regression: `note right of Admin` must be anchored to the
    // Admin actor's bbox, NOT pinned to a global top-of-diagram coordinate.
    // We assert (a) the note's left edge sits to the RIGHT of Admin's right
    // edge with a positive gap, and (b) the note's vertical span overlaps
    // Admin's vertical span (i.e. it's at mid-height, not floating above
    // the actor). Admin's bbox is reconstructed from its head circle (the
    // only Admin-specific shape with a stable identifier — it lives at the
    // same cx as the "Main Admin" label).
    const adminLabel = scene.children.find(
      (s) => s.type === 'text' && (s as { text: string }).text === 'Main Admin',
    ) as { x: number; y: number } | undefined;
    expect(adminLabel).toBeDefined();
    // The stickman head is the circle whose cx matches the label's x; the
    // label sits at the actor box's horizontal center.
    const adminHead = scene.children.find(
      (s) => s.type === 'circle' && Math.abs(s.cx - adminLabel!.x) < 0.5,
    ) as { cx: number; cy: number; r: number } | undefined;
    expect(adminHead).toBeDefined();
    // Reconstruct Admin's bbox: the head sits at the top of the actor box,
    // the label at the bottom. Width is conservatively bounded by the wider
    // of the head diameter and the label width approximation; the assertion
    // only needs Admin's RIGHT EDGE, which is at most label.x + half-width.
    // We use the label's right edge as a tight upper bound for Admin's
    // right edge in this test (the actor figure is narrower than its label).
    const adminRightEdge = adminLabel!.x + 35; // half of widest "Main Admin"
    const adminTop = adminHead!.cy - adminHead!.r;
    const adminBottom = adminLabel!.y;

    // Find the polygon for "This is an example." — it's the note polygon
    // whose enclosed text is that string.
    const exampleText = scene.children.find(
      (s) => s.type === 'text' && (s as { text: string }).text === 'This is an example.',
    ) as { x: number; y: number } | undefined;
    expect(exampleText).toBeDefined();
    const examplePoly = scene.children.find(
      (s) =>
        s.type === 'polygon' &&
        s.style?.fill === '#FEFFDD' &&
        s.points.some(([px, py]) => px <= exampleText!.x && py <= exampleText!.y) &&
        s.points.some(([px, py]) => px >= exampleText!.x && py >= exampleText!.y),
    ) as { points: Array<[number, number]> } | undefined;
    expect(examplePoly).toBeDefined();
    const noteLeftX = Math.min(...examplePoly!.points.map((p) => p[0]));
    const noteTopY = Math.min(...examplePoly!.points.map((p) => p[1]));
    const noteBottomY = Math.max(...examplePoly!.points.map((p) => p[1]));
    // (a) Note left edge sits to the RIGHT of Admin's right edge.
    expect(noteLeftX).toBeGreaterThan(adminRightEdge);
    // (b) Note vertical span OVERLAPS Admin's vertical span — i.e. it is
    // anchored mid-height, not floating above the actor.
    expect(noteTopY).toBeLessThan(adminBottom);
    expect(noteBottomY).toBeGreaterThan(adminTop);

    // Bug-fix regression: the block note `note right of (Use)` must split
    // its body on `\n` and emit ONE text shape per line. The parser joins
    // body lines with `\n`; the renderer splits on the same separator.
    const blockNoteTexts = scene.children.filter(
      (s) =>
        s.type === 'text' &&
        ((s as { text: string }).text === 'A note can also' ||
          (s as { text: string }).text === 'be on several lines'),
    );
    expect(blockNoteTexts).toHaveLength(2);
    // The two lines must NOT be flattened into one joined string.
    expect(
      scene.children.find(
        (s) =>
          s.type === 'text' &&
          (s as { text: string }).text === 'A note can also be on several lines',
      ),
    ).toBeUndefined();
  });

  it('keeps a long note line on one line, as PlantUML does without a wrap width', () => {
    const scene = compile([
      '@startuml',
      '(Use the application) as (Use)',
      'note right of (Use)',
      '  A note can also be on several lines',
      'end note',
      '@enduml',
    ].join('\n'));
    expect(textAt(scene, 'A note can also be on several lines')).toBeDefined();
  });

  it('attached notes render a triangular tail toward the anchor and sit beside it', () => {
    // Bug-fix regression: `note <side> of X` notes must draw a small speech
    // bubble TAIL on the side of the note's polygon facing the anchor — the
    // base folded-corner outline alone reads as a free-floating box. Also
    // verifies the right-of (Use) note is pinned next to the ellipse's right
    // edge rather than floating far away.
    const scene = compile([
      '@startuml',
      ':Main Admin: as Admin',
      '(Use the application) as (Use)',
      'User -> (Start)',
      'User --> (Use)',
      'Admin ---> (Use)',
      'note right of Admin : This is an example.',
      'note right of (Use)',
      '  A note can also be on several lines',
      'end note',
      'note "This note is connected\\nto several objects." as N2',
      '(Start) .. N2',
      'N2 .. (Use)',
      '@enduml',
    ].join('\n'));

    // Both `note right of X` polygons must carry MORE than the 5 base
    // folded-corner vertices (folded corner + 3-vertex tail = 8 points).
    const attachedTailPolys = scene.children.filter(
      (s) =>
        s.type === 'polygon' &&
        s.style?.fill === '#FEFFDD' &&
        s.points.length > 5,
    ) as Array<{ points: Array<[number, number]> }>;
    expect(attachedTailPolys.length).toBe(2);

    // The (Use) ellipse: identified by its label text. Its right edge sits
    // at `cx + rx`.
    const useLabel = scene.children.find(
      (s) =>
        s.type === 'text' &&
        (s as { text: string }).text === 'Use the application',
    ) as { x: number; y: number } | undefined;
    expect(useLabel).toBeDefined();
    const useEllipse = scene.children.find(
      (s) =>
        s.type === 'ellipse' &&
        Math.abs((s as { cx: number }).cx - useLabel!.x) < 0.5 &&
        Math.abs((s as { cy: number }).cy - useLabel!.y) < 0.5,
    ) as { cx: number; cy: number; rx: number; ry: number } | undefined;
    expect(useEllipse).toBeDefined();
    const useRightEdge = useEllipse!.cx + useEllipse!.rx;

    // Locate the note polygon attached to (Use): the tail polygon whose
    // text content includes the wrapped block-note body.
    const useNoteText = scene.children.find(
      (s) =>
        s.type === 'text' &&
        ((s as { text: string }).text.startsWith('A note can also') ||
          (s as { text: string }).text === 'several lines'),
    ) as { x: number; y: number } | undefined;
    expect(useNoteText).toBeDefined();
    const useNotePoly = attachedTailPolys.find((p) =>
      p.points.some(
        ([px, py]) => px <= useNoteText!.x + 10 && py >= useNoteText!.y - 20,
      ),
    );
    expect(useNotePoly).toBeDefined();
    // The note's LEFT edge (smallest X, including the tail tip) must sit
    // within 20 px of the ellipse's right edge.
    const useNoteLeftX = Math.min(...useNotePoly!.points.map((p) => p[0]));
    expect(useNoteLeftX - useRightEdge).toBeLessThanOrEqual(20);
    expect(useNoteLeftX).toBeGreaterThanOrEqual(useRightEdge);
  });

  it('keeps short note bodies on a single line (no spurious wrap)', () => {
    // Regression: short bodies must remain a single text shape — the wrap
    // only kicks in when the rendered line width exceeds MAX_NOTE_W.
    const scene = compile([
      '@startuml',
      ':Admin:',
      '(Use)',
      'Admin --> (Use)',
      'note right of Admin : short body',
      '@enduml',
    ].join('\n'));
    const shortTexts = scene.children.filter(
      (s) => s.type === 'text' && (s as { text: string }).text === 'short body',
    );
    expect(shortTexts).toHaveLength(1);
  });

  it('places generalization parent above child and merges aliased usecases', () => {
    // `A <|-- B` means A is the parent (hollow triangle on A's side). The
    // layered layout should put parent on top (earlier layer) and child below,
    // mirroring conventional UML rendering. Also exercises the Task #14 alias
    // merge: `(Use the application) as (Use)` must collapse into a single
    // ellipse, not produce a separate bare `Use` node.
    const scene = compile([
      '@startuml',
      ':Main Admin: as Admin',
      '(Use the application) as (Use)',
      '',
      'User <|-- Admin',
      '(Start) <|-- (Use)',
      '',
      '@enduml',
    ].join('\n'));

    const texts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);

    // Exactly four named figures — Admin (actor), User/Start/Use-the-application
    // (use cases). No bare `Use` ellipse should leak from the alias merge.
    expect(texts).toContain('User');
    expect(texts).toContain('Main Admin');
    expect(texts).toContain('Start');
    expect(texts).toContain('Use the application');
    expect(texts).not.toContain('Use');

    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    // Two use-case ellipses: Start, Use-the-application. Admin renders as a
    // stick-figure actor (declared explicitly). User is a bare-id endpoint
    // that auto-declares as an actor too under the PlantUML default.
    expect(ellipses).toHaveLength(2);

    // Locate the User and Admin label texts to compare vertical centers.
    const userText = scene.children.find(
      (s) => s.type === 'text' && (s as { text: string }).text === 'User',
    ) as { y: number } | undefined;
    const adminText = scene.children.find(
      (s) => s.type === 'text' && (s as { text: string }).text === 'Main Admin',
    ) as { y: number } | undefined;
    const startText = scene.children.find(
      (s) => s.type === 'text' && (s as { text: string }).text === 'Start',
    ) as { y: number } | undefined;
    const useText = scene.children.find(
      (s) => s.type === 'text' && (s as { text: string }).text === 'Use the application',
    ) as { y: number } | undefined;
    expect(userText && adminText && startText && useText).toBeTruthy();

    // Parent must sit above child for both generalization edges.
    expect(userText!.y).toBeLessThan(adminText!.y);
    expect(startText!.y).toBeLessThan(useText!.y);

    // Two hollow triangles on the lines.
    const hollowTriangles = all(scene, 'polygon').filter((t) => t.points.length === 3 && t.style?.fill === 'none');
    expect(hollowTriangles).toHaveLength(2);
  });

  it('renders stereotypes as italic guillemet-wrapped text above each node label', () => {
    const scene = compile([
      '@startuml',
      'User << Human >>',
      ':Main Database: as MySql << Application >>',
      '(Start) << One Shot >>',
      '(Use the application) as (Use) << Main >>',
      'User -> (Start)',
      'User --> (Use)',
      'MySql --> (Use)',
      '@enduml',
    ].join('\n'));

    // Two actor stick figures (User + MySql). Each contributes one head circle,
    // so we expect at least two circles in the scene.
    const circles = scene.children.filter((s) => s.type === 'circle');
    expect(circles.length).toBeGreaterThanOrEqual(2);

    // Two usecases → two ellipse shapes.
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(2);

    // All four stereotypes render as italic guillemet-wrapped text.
    const italicStereo = scene.children.filter(
      (s) =>
        s.type === 'text' &&
        (s as { font?: { style?: string } }).font?.style === 'italic' &&
        /^«.+»$/.test((s as { text: string }).text),
    );
    const stereoTexts = italicStereo
      .map((s) => (s as { text: string }).text)
      .sort();
    expect(stereoTexts).toEqual(['«Application»', '«Human»', '«Main»', '«One Shot»']);

    // Display names render (not the alias).
    const allTexts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(allTexts).toContain('Main Database');
    expect(allTexts).not.toContain('MySql');
    expect(allTexts).toContain('Use the application');
    expect(allTexts).not.toContain('Use');
  });

  it('renders reverse-arrow forms `<-` and `<..` with the head on the first element', () => {
    const scene = compile('@startuml\n(Use case 1) <.. :user:\n(Use case 2) <- :user:\n@enduml');
    expect(all(scene, 'ellipse')).toHaveLength(2);
    const ellipseOf = (name: string): Of<'ellipse'> => {
      const t = textAt(scene, name);
      return all(scene, 'ellipse').find((e) => Math.abs(e.cx - t.x) < e.rx && Math.abs(e.cy - t.y) < e.ry)!;
    };
    const user = all(scene, 'circle')[0]!;
    // Written order: the first element is above, or to the left.
    expect(ellipseOf('Use case 1').cy).toBeLessThan(user.cy);
    expect(ellipseOf('Use case 2').cx).toBeLessThan(user.cx);
    const heads = all(scene, 'polygon').filter((h) => h.style?.fill === '#181818');
    expect(heads).toHaveLength(2);
    // The tip lies on the curve of the ellipse.
    for (const name of ['Use case 1', 'Use case 2']) {
      const e = ellipseOf(name);
      const off = heads.flatMap((h) => h.points)
        .map(([x, y]) => Math.abs(Math.hypot((x - e.cx) / e.rx, (y - e.cy) / e.ry) - 1));
      expect(Math.min(...off)).toBeLessThan(0.02);
    }
    const lines = [...all(scene, 'line'), ...all(scene, 'path')].filter((l) => l.style?.strokeWidth === 1);
    expect(lines.filter((l) => l.style?.strokeDasharray)).toHaveLength(1);
    expect(lines.filter((l) => !l.style?.strokeDasharray)).toHaveLength(1);
  });

  it('applies skinparam usecase block: default fill/border, stereotype overrides, arrow color, handwritten notice', () => {
    const scene = compile([
      '@startuml',
      'skinparam handwritten true',
      '',
      'skinparam usecase {',
      'BackgroundColor DarkSeaGreen',
      'BorderColor DarkSlateGray',
      '',
      'BackgroundColor<< Main >> YellowGreen',
      'BorderColor<< Main >> YellowGreen',
      '',
      'ArrowColor Olive',
      'ActorBorderColor black',
      'ActorFontName Courier',
      '',
      'ActorBackgroundColor<< Human >> Gold',
      '}',
      '',
      'User << Human >>',
      ':Main Database: as MySql << Application >>',
      '(Start) << One Shot >>',
      '(Use the application) as (Use) << Main >>',
      '',
      'User -> (Start)',
      'User --> (Use)',
      'MySql --> (Use)',
      '@enduml',
    ].join('\n'));

    // Resolved colors used below.
    const DARK_SEA_GREEN = '#8FBC8F';
    const YELLOW_GREEN = '#9ACD32';
    const OLIVE = '#808000';
    const GOLD = '#FFD700';

    // Canvas background MUST stay white — the `BackgroundColor DarkSeaGreen`
    // inside `skinparam usecase { ... }` is the *ellipse* fill, not the page
    // fill. Only a top-level `skinparam backgroundColor X` should tint the
    // canvas.
    expect(scene.background).toBe('#fff');
    const canvasRect = scene.children.find(
      (s) => s.type === 'rect' && s.style?.fill === DARK_SEA_GREEN && (s as { x: number }).x === 0,
    );
    expect(canvasRect).toBeUndefined();

    // Default usecase ellipse fill = DarkSeaGreen for the un-stereotyped
    // (or non-Main) usecases — `Start` here.
    const defaultEllipses = scene.children.filter(
      (s) => s.type === 'ellipse' && s.style?.fill === DARK_SEA_GREEN,
    );
    expect(defaultEllipses.length).toBeGreaterThanOrEqual(1);

    // `<<Main>>` stereotype overrides fill + border — the `Use` ellipse.
    const mainEllipses = scene.children.filter(
      (s): s is typeof s & { style?: { fill?: string; stroke?: string } } =>
        s.type === 'ellipse' && s.style?.fill === YELLOW_GREEN,
    );
    expect(mainEllipses).toHaveLength(1);
    expect(mainEllipses[0]!.style?.stroke).toBe(YELLOW_GREEN);

    // ArrowColor recolors the edge stroke. Filter on Olive specifically so
    // we don't accidentally match unrelated lines.
    const oliveEdges = scene.children.filter(
      (s) => (s.type === 'path' || s.type === 'line') && s.style?.stroke === OLIVE,
    );
    expect(oliveEdges.length).toBeGreaterThanOrEqual(3);

    // Actor `<<Human>>` (User) gets a Gold-filled head; the other actor
    // (MySql, `<<Application>>`) has no override so its head keeps the
    // default actor fill.
    const goldHeads = scene.children.filter(
      (s) => s.type === 'circle' && s.style?.fill === GOLD,
    );
    expect(goldHeads).toHaveLength(1);

    // All actor strokes are `black` (via ActorBorderColor). The skin module
    // normalises the CSS name to `#000000`. Head circle stroke and stick-
    // figure line strokes both pick this up; at least one of each.
    const BLACK = '#000000';
    const blackStrokeCircle = scene.children.find(
      (s) => s.type === 'circle' && s.style?.stroke === BLACK,
    );
    expect(blackStrokeCircle).toBeTruthy();
    const blackStrokeLine = scene.children.find(
      (s) => s.type === 'line' && s.style?.stroke === BLACK,
    );
    expect(blackStrokeLine).toBeTruthy();

    // Actor label font picks up `ActorFontName Courier` — we expect the CSS
    // chain emitted by the skin module to contain `Courier`.
    const userLabel = scene.children.find(
      (s) => s.type === 'text' && (s as { text: string }).text === 'User',
    ) as { font?: { family?: string } } | undefined;
    expect(userLabel?.font?.family ?? '').toMatch(/Courier/);

    // Handwritten notice text is present somewhere in the scene.
    const notice = scene.children.find(
      (s) =>
        s.type === 'text' &&
        /Please use '!option handwritten true'/.test((s as { text: string }).text),
    );
    expect(notice).toBeTruthy();
  });

  it('keeps nested-block usecase BackgroundColor off the canvas while still tinting un-stereotyped ellipses', () => {
    // Regression guard for the canvas-vs-ellipse conflation bug: a nested
    // `skinparam usecase { BackgroundColor X }` directive used to write to
    // the same flat `backgroundcolor` key as a top-level
    // `skinparam backgroundColor X` one-liner, so the whole page picked up
    // the nested color. After the fix the nested key is stored as
    // `usecase.backgroundcolor` and only the per-ellipse fill consumes it.
    const scene = compile([
      '@startuml',
      '!option handwritten true',
      'skinparam usecase {',
      '  BackgroundColor DarkSeaGreen',
      '  BorderColor DarkSlateGray',
      '  BackgroundColor<< Main >> YellowGreen',
      '  BorderColor<< Main >> YellowGreen',
      '  ArrowColor Olive',
      '  ActorBorderColor black',
      '  ActorFontName Courier',
      '  ActorBackgroundColor<< Human >> Gold',
      '}',
      'User << Human >>',
      ':Main Database: as MySql << Application >>',
      '(Start) << One Shot >>',
      '(Use the application) as (Use) << Main >>',
      'User -> (Start)',
      'User --> (Use)',
      'MySql --> (Use)',
      '@enduml',
    ].join('\n'));

    const DARK_SEA_GREEN = '#8FBC8F';
    const YELLOW_GREEN = '#9ACD32';

    // (1) Canvas stays white/transparent — the nested `BackgroundColor`
    // does NOT leak onto the page.
    expect(scene.background).toBe('#fff');

    // (2) The un-stereotyped `Start` ellipse picks up the default nested
    // `BackgroundColor` (DarkSeaGreen).
    const ellipses = scene.children.filter(
      // Drawn by hand, an ellipse is a path.
      (s): s is typeof s & { style?: { fill?: string } } => s.type === 'path',
    );
    const darkFill = ellipses.find((e) => e.style?.fill === DARK_SEA_GREEN);
    expect(darkFill).toBeTruthy();

    // (3) The `<<Main>>` ellipse `Use` picks up the YellowGreen override.
    const mainFill = ellipses.find((e) => e.style?.fill === YELLOW_GREEN);
    expect(mainFill).toBeTruthy();
  });

  it('renders bare-id endpoints as stick-figure actors and paren endpoints as ellipses', () => {
    // The polish for Task #14: a bare identifier on a relationship endpoint
    // with no prior declaration defaults to actor, not use case. Here `User`
    // and `Admin` are bare → stick-figure actors; `Start` and `Use` are
    // wrapped in parens → ellipses.
    const scene = compile([
      '@startuml',
      'User -> (Start)',
      'User --> (Use)',
      'Admin --> (Use)',
      '@enduml',
    ].join('\n'));
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(2);
    // Each stick-figure actor has one head circle, so at least 2 circles for
    // User and Admin.
    const circles = scene.children.filter((s) => s.type === 'circle');
    expect(circles.length).toBeGreaterThanOrEqual(2);
  });

  it('renders the checkout/actor-rectangle scene in LR with the container wrapping all members', () => {
    // End-to-end render check for the multi-feature example:
    //   - `left to right direction` flips sugiyama's rank axis (X), so actors
    //     end up at the diagram's extreme X positions (not stacked vertically).
    //   - `rectangle checkout { ... }` is the system boundary and must enclose
    //     the three use-case ellipses (`checkout`, `payment`, `help`).
    //   - `.>` shorthand renders as a dashed edge with a label.
    //   - `--` renders as a solid line with no end markers (no arrow heads).
    const scene = compile([
      '@startuml',
      'left to right direction',
      'skinparam packageStyle rectangle',
      'actor customer',
      'actor clerk',
      'rectangle checkout {',
      '  customer -- (checkout)',
      '  (checkout) .> (payment) : include',
      '  (help) .> (checkout) : extends',
      '  (checkout) -- clerk',
      '}',
      '@enduml',
    ].join('\n'));

    // `(checkout)` names the rectangle itself, which leaves two ellipses.
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(2);

    // Two actors → at least two stick-figure head circles.
    const circles = scene.children.filter((s) => s.type === 'circle');
    expect(circles.length).toBeGreaterThanOrEqual(2);

    // Exactly one container rect should enclose all three ellipses. Pick the
    // largest rect (container rectangles dwarf any decorative rects) and check
    // every ellipse's center sits inside its bounds.
    const rects = scene.children.filter((s) => s.type === 'rect') as Array<
      { x: number; y: number; w: number; h: number }
    >;
    expect(rects.length).toBeGreaterThanOrEqual(1);
    const container = rects.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
    for (const e of ellipses as Array<{ cx: number; cy: number }>) {
      expect(e.cx).toBeGreaterThan(container.x);
      expect(e.cx).toBeLessThan(container.x + container.w);
      expect(e.cy).toBeGreaterThan(container.y);
      expect(e.cy).toBeLessThan(container.y + container.h);
    }

    // LR layout: the actors' X positions should occupy the diagram's
    // extremes — one near the left edge, one near the right. We compare each
    // actor head's cx to the midpoint of the scene; one must be < mid and the
    // other must be > mid.
    const heads = circles as Array<{ cx: number; cy: number }>;
    expect(heads.length).toBe(2);
    const midX = scene.width / 2;
    const onLeft = heads.filter((h) => h.cx < midX);
    const onRight = heads.filter((h) => h.cx > midX);
    expect(onLeft.length).toBe(1);
    expect(onRight.length).toBe(1);

    // Edge labels render the verbatim `include` / `extends` text.
    const texts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(texts).toContain('include');
    expect(texts).toContain('extends');

    // Two dashed edges (`.>`) → at least two stroked line/polyline shapes with
    // a dashed strokeDasharray. The `--` edges are solid (no dasharray).
    const dashed = scene.children.filter(
      (s) =>
        (s.type === 'line' || s.type === 'polyline' || s.type === 'path') &&
        s.style?.strokeDasharray !== undefined,
    );
    expect(dashed.length).toBeGreaterThanOrEqual(2);

    // The container label "checkout" is rendered in the rect header.
    expect(texts).toContain('checkout');
  });

  it('renders pre-declared actors OUTSIDE the rectangle they are referenced in', () => {
    // Regression: when an actor is declared before a `rectangle X { ... }`
    // block and only REFERENCED inside (e.g. `customer -- (checkout)`), the
    // sugiyama layered layout puts it in the same column as the use cases
    // and slots it visually inside the rectangle's bounding box. The fix
    // shifts those externals past the container edge so the boundary box
    // wraps only its declared members.
    const scene = compile([
      '@startuml',
      'left to right direction',
      'skinparam packageStyle rectangle',
      'actor customer',
      'actor clerk',
      'rectangle checkout {',
      '  customer -- (checkout)',
      '  (checkout) .> (payment) : include',
      '  (help) .> (checkout) : extends',
      '  (checkout) -- clerk',
      '}',
      '@enduml',
    ].join('\n'));

    const rects = scene.children.filter((s) => s.type === 'rect') as Array<
      { x: number; y: number; w: number; h: number }
    >;
    expect(rects.length).toBeGreaterThanOrEqual(1);
    // Largest rect is the container boundary.
    const container = rects.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));

    // Stick-figure heads stay at the same cx as their actor's label text and
    // are the most stable proxy for actor X positions in the scene.
    const heads = scene.children.filter((s) => s.type === 'circle') as Array<
      { cx: number; cy: number }
    >;
    expect(heads).toHaveLength(2);

    // One head sits LEFT of the container, the other RIGHT — neither lands
    // inside the boundary box along the rank axis.
    const leftOfContainer = heads.filter((h) => h.cx < container.x);
    const rightOfContainer = heads.filter((h) => h.cx > container.x + container.w);
    expect(leftOfContainer).toHaveLength(1);
    expect(rightOfContainer).toHaveLength(1);
    for (const h of heads) {
      // Belt-and-braces: no head's cx is strictly inside the boundary.
      const insideX = h.cx > container.x && h.cx < container.x + container.w;
      expect(insideX).toBe(false);
    }

    // Every use-case ellipse, by contrast, stays INSIDE the boundary.
    const ellipses = scene.children.filter((s) => s.type === 'ellipse') as Array<
      { cx: number; cy: number }
    >;
    expect(ellipses).toHaveLength(2);
    for (const e of ellipses) {
      expect(e.cx).toBeGreaterThan(container.x);
      expect(e.cx).toBeLessThan(container.x + container.w);
    }
  });

  it('renders business actors with a slash across each head', () => {
    const scene = compile([
      '@startuml',
      ':First Actor:/',
      ':Another\\nactor:/ as Man2',
      'actor/ Woman3',
      'actor/ :Last actor: as Person1',
      '@enduml',
    ].join('\n'));
    const heads = all(scene, 'circle');
    expect(heads).toHaveLength(4);
    for (const h of heads) {
      const chords = all(scene, 'line').filter((l) =>
        [[l.x1, l.y1], [l.x2, l.y2]].every(([x, y]) => Math.abs(Math.hypot(x! - h.cx, y! - h.cy) - h.r) < 0.6));
      expect(chords).toHaveLength(1);
    }
    // `\\n` in a name starts a new line.
    expect(textAt(scene, 'Another')).toBeDefined();
    expect(textAt(scene, 'actor').y).toBeGreaterThan(textAt(scene, 'Another').y);
  });

  it('renders business use cases with an extra chord on each ellipse', () => {
    const scene = compile([
      '@startuml',
      '',
      '(First usecase)/',
      '(Another usecase)/ as (UC2)',
      'usecase/ UC3',
      'usecase/ (Last\\nusecase) as UC4',
      '',
      '@enduml',
    ].join('\n'));

    // Four use-case ellipses — one per business use case node.
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(4);

    // Each has one slanted chord whose ends lie on its outline.
    for (const e of all(scene, 'ellipse')) {
      const chords = all(scene, 'line').filter((l) => [[l.x1, l.y1], [l.x2, l.y2]].every(([x, y]) =>
        Math.abs(Math.hypot((x! - e.cx) / e.rx, (y! - e.cy) / e.ry) - 1) < 0.01));
      expect(chords).toHaveLength(1);
      expect(chords[0]!.x1).toBeGreaterThan(e.cx);
    }
  });

  it('places direction-hinted satellites on the named side of the source actor', () => {
    const scene = compile([
      '@startuml',
      ':user: -left-> (dummyLeft)',
      ':user: -right-> (dummyRight)',
      ':user: -up-> (dummyUp)',
      ':user: -down-> (dummyDown)',
      '@enduml',
    ].join('\n'));

    // One actor (stick figure: 1 head circle) and four use case ellipses.
    const ellipses = scene.children.filter((s) => s.type === 'ellipse') as Array<{
      type: 'ellipse';
      cx: number;
      cy: number;
    }>;
    expect(ellipses).toHaveLength(4);
    const heads = scene.children.filter((s) => s.type === 'circle');
    expect(heads).toHaveLength(1);
    const userHead = heads[0] as { cx: number; cy: number };

    // Identify each ellipse by its label.
    const texts = scene.children.filter((s) => s.type === 'text') as Array<{
      type: 'text';
      x: number;
      y: number;
      text: string;
    }>;
    const labelPos = (name: string) => {
      const t = texts.find((tx) => tx.text === name);
      if (!t) throw new Error(`label "${name}" not rendered`);
      return { x: t.x, y: t.y };
    };
    const left = labelPos('dummyLeft');
    const right = labelPos('dummyRight');
    const up = labelPos('dummyUp');
    const down = labelPos('dummyDown');

    expect(left.x).toBeLessThan(userHead.cx);
    expect(right.x).toBeGreaterThan(userHead.cx);
    expect(up.y).toBeLessThan(userHead.cy);
    expect(down.y).toBeGreaterThan(userHead.cy);
  });

  it('renders four arrows with per-relationship #<styleBlock> overrides (color, bold, dashed, dotted, label color)', () => {
    const scene = compile([
      '@startuml',
      'actor foo',
      'foo --> (bar) : normal',
      'foo --> (bar1) #line:red;line.bold;text:red : red bold',
      'foo --> (bar2) #green;line.dashed;text:green : green dashed',
      'foo --> (bar3) #blue;line.dotted;text:blue : blue dotted',
      '@enduml',
    ].join('\n'));

    // All four ellipses must be present (bug: only `bar` rendered).
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(4);
    const texts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    for (const name of ['bar', 'bar1', 'bar2', 'bar3']) {
      expect(texts).toContain(name);
    }

    // Edge line shapes — `drawLayeredEdge` emits one `line` or `polyline`
    // per relationship for the stroke itself. Filter on the per-edge colors
    // to find each styled arrow.
    type LineLike = {
      type: 'line' | 'path';
      style?: { stroke?: string; strokeWidth?: number; strokeDasharray?: string };
    };
    const edgeLines = scene.children.filter(
      (s): s is LineLike & typeof s =>
        (s.type === 'line' || s.type === 'path'),
    ) as LineLike[];

    // Red bold: stroke red, width >= 2, no dasharray.
    const redBold = edgeLines.find(
      (l) => l.style?.stroke === 'red' && (l.style.strokeWidth ?? 0) >= 2,
    );
    expect(redBold).toBeDefined();
    expect(redBold!.style?.strokeDasharray).toBeUndefined();

    // Green dashed: stroke green, dasharray `7,7`.
    const greenDashed = edgeLines.find(
      (l) => l.style?.stroke === 'green' && l.style?.strokeDasharray === '7,7',
    );
    expect(greenDashed).toBeDefined();

    // Blue dotted: stroke blue, dasharray `1,3`.
    const blueDotted = edgeLines.find(
      (l) => l.style?.stroke === 'blue' && l.style?.strokeDasharray === '1,3',
    );
    expect(blueDotted).toBeDefined();

    // The label text shapes must use the matching `text:<color>`. Locate by
    // exact label content.
    type TextShape = {
      type: 'text';
      text: string;
      font?: { color?: string };
    };
    const labelByText = (s: string) =>
      scene.children.find(
        (sh): sh is TextShape & typeof sh => sh.type === 'text' && (sh as TextShape).text === s,
      ) as TextShape | undefined;

    expect(labelByText('red bold')?.font?.color).toBe('red');
    expect(labelByText('green dashed')?.font?.color).toBe('green');
    expect(labelByText('blue dotted')?.font?.color).toBe('blue');
    // The unstyled `normal` label stays at the default colour.
    expect(labelByText('normal')?.font?.color).toBe('#000');
  });

  it('renders actor / usecase declarations with inline #<styleBlock> (fill, stroke, line-style, label color)', () => {
    // Regression: nodes with a trailing `#…` style block silently disappeared.
    // The fix peels the block before pattern-matching and forwards the
    // tokens (fill / lineColor / lineStyle / textColor) to layout.
    const scene = compile([
      '@startuml',
      'actor a',
      'actor b #pink;line:red;line.bold;text:red',
      'usecase c #palegreen;line:green;line.dashed;text:green',
      'usecase d #aliceblue;line:blue;line.dotted;text:blue',
      '@enduml',
    ].join('\n'));

    // Two actor heads (a + b) → at least two circles. Two usecase ellipses.
    const circles = scene.children.filter((s) => s.type === 'circle');
    expect(circles.length).toBeGreaterThanOrEqual(2);
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses).toHaveLength(2);

    // Actor `b`: pink head fill, red stroke, strokeWidth=2 (bold). Find a
    // circle whose fill is `pink` — that's the head of `b` (actor `a` uses
    // the default `COLOR_FILL_ACTOR` = `#fefece`).
    type CircleShape = {
      type: 'circle';
      style?: { fill?: string; stroke?: string; strokeWidth?: number; strokeDasharray?: string };
    };
    const pinkHead = scene.children.find(
      (s): s is CircleShape & typeof s =>
        s.type === 'circle' && (s as CircleShape).style?.fill === 'pink',
    ) as CircleShape | undefined;
    expect(pinkHead).toBeDefined();
    expect(pinkHead!.style?.stroke).toBe('red');
    expect(pinkHead!.style?.strokeWidth).toBe(2);

    // The actor `b` body strokes (lines) carry the same red bold style. We
    // can find them by scanning for `line` shapes with stroke=red.
    type LineShape = {
      type: 'line';
      style?: { stroke?: string; strokeWidth?: number; strokeDasharray?: string };
    };
    const redBodyLines = scene.children.filter(
      (s): s is LineShape & typeof s =>
        s.type === 'line' && (s as LineShape).style?.stroke === 'red',
    ) as LineShape[];
    // Stickman = 4 lines (body, arms, two legs); allow >=4 because the bold
    // marker may add more if other features kick in.
    expect(redBodyLines.length).toBeGreaterThanOrEqual(4);
    for (const ln of redBodyLines) {
      expect(ln.style?.strokeWidth).toBe(2);
    }

    // Usecase `c`: palegreen fill, green dashed stroke (`7,7`).
    type EllipseShape = {
      type: 'ellipse';
      style?: { fill?: string; stroke?: string; strokeDasharray?: string };
    };
    const paleGreenEllipse = ellipses.find(
      (e) => (e as EllipseShape).style?.fill === 'palegreen',
    ) as EllipseShape | undefined;
    expect(paleGreenEllipse).toBeDefined();
    expect(paleGreenEllipse!.style?.stroke).toBe('green');
    expect(paleGreenEllipse!.style?.strokeDasharray).toBe('7,7');

    // Usecase `d`: aliceblue fill, blue dotted stroke (`1,3`).
    const aliceBlueEllipse = ellipses.find(
      (e) => (e as EllipseShape).style?.fill === 'aliceblue',
    ) as EllipseShape | undefined;
    expect(aliceBlueEllipse).toBeDefined();
    expect(aliceBlueEllipse!.style?.stroke).toBe('blue');
    expect(aliceBlueEllipse!.style?.strokeDasharray).toBe('1,3');

    // Label text colours come from the `text:<color>` token of each block.
    type TextShape = {
      type: 'text';
      text: string;
      font?: { color?: string };
    };
    const labelByText = (s: string) =>
      scene.children.find(
        (sh): sh is TextShape & typeof sh =>
          sh.type === 'text' && (sh as TextShape).text === s,
      ) as TextShape | undefined;

    expect(labelByText('b')?.font?.color).toBe('red');
    expect(labelByText('c')?.font?.color).toBe('green');
    expect(labelByText('d')?.font?.color).toBe('blue');
    // Default actor `a` keeps the standard black label.
    expect(labelByText('a')?.font?.color).toBe('#000');
  });

  it('renders actor, usecase, and an embedded JSON table when `allowmixing` is set', () => {
    const scene = compile([
      '@startuml',
      'allowmixing',
      'actor Actor',
      'usecase Usecase',
      'json JSON {',
      '  "fruit":"Apple",',
      '  "size":"Large",',
      '  "color": ["Red", "Green"]',
      '}',
      '@enduml',
    ].join('\n'));

    // Actor stick figure contributes at least one circle (the head). The
    // usecase contributes an ellipse. Both must survive into the scene.
    const circles = scene.children.filter((s) => s.type === 'circle');
    expect(circles.length).toBeGreaterThanOrEqual(1);
    const ellipses = scene.children.filter((s) => s.type === 'ellipse');
    expect(ellipses.length).toBeGreaterThanOrEqual(1);

    // The JSON block is a table with one row per key.
    for (const [key, value] of [['fruit', 'Apple'], ['size', 'Large'], ['color', 'Red']] as const) {
      expect(textAt(scene, key).x).toBeLessThan(textAt(scene, value).x);
    }
    expect(textAt(scene, 'Green').y).toBeGreaterThan(textAt(scene, 'Red').y);

    // Top-level actor and usecase labels are still rendered alongside the
    // JSON block. (They live in the top-level shape list, not inside the
    // translated group.)
    const topTexts = scene.children
      .filter((s) => s.type === 'text')
      .map((s) => (s as { text: string }).text);
    expect(topTexts).toContain('Actor');
    expect(topTexts).toContain('Usecase');
  });
});
