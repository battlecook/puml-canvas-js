# puml-canvas-js

A native JavaScript / TypeScript implementation of [PlantUML](https://plantuml.com)
diagram rendering for the browser. No Java, no WASM, no server round-trip — parse
PlantUML text and render to SVG directly.

**[Live demo](https://battlecook.github.io/puml-canvas-js/)** — examples of every diagram type,
editable in the browser, each next to the original from plantuml.com.

From left to right: the source, the drawing of puml-canvas-js, and the original from plantuml.com.

[![Sequence diagram: source, puml-canvas-js and plantuml.com side by side](https://raw.githubusercontent.com/battlecook/puml-canvas-js/main/docs/images/compare-sequence.png)](https://battlecook.github.io/puml-canvas-js/)

[![Class diagram: source, puml-canvas-js and plantuml.com side by side](https://raw.githubusercontent.com/battlecook/puml-canvas-js/main/docs/images/compare-class.png)](https://battlecook.github.io/puml-canvas-js/)

<details>
<summary>More: activity and state diagrams</summary>

[![Activity diagram: source, puml-canvas-js and plantuml.com side by side](https://raw.githubusercontent.com/battlecook/puml-canvas-js/main/docs/images/compare-activity.png)](https://battlecook.github.io/puml-canvas-js/)

[![State diagram: source, puml-canvas-js and plantuml.com side by side](https://raw.githubusercontent.com/battlecook/puml-canvas-js/main/docs/images/compare-state.png)](https://battlecook.github.io/puml-canvas-js/)

</details>

Most drawings are close to the original; some still differ in placement, as the state diagram shows.

- **22 diagram types** (Sequence, Class, Activity, Use case, State, Component,
  Deployment, Object, Timing, Network, Wireframe, Gantt, Mindmap, WBS, JSON, YAML,
  EBNF, Regex, DOT, Ditaa, Math, Chronology), **plus C4 and ArchiMate**.
- **Zero runtime dependencies**. About 290 KB gzipped.
- **MIT licensed**. Independent re-implementation — does not embed or derive
  from the upstream PlantUML project (GPL-3.0-licensed).
- Works in any DOM-capable environment (browser, jsdom).

## Install

```bash
npm install puml-canvas-js
```

## Quick start

```ts
import { render } from 'puml-canvas-js';

const svg = render(`@startuml
Alice -> Bob: hello
Bob --> Alice: hi
@enduml`);

document.body.appendChild(svg);
```

`render(source)` returns an `SVGSVGElement`. The diagram type is auto-detected
from the `@start...` wrapper and the first significant content line.

## Preprocessor

Variables, `!if`/`!while`/`!foreach`, `!procedure`, `!function`, `!define` and
the `%builtin()` functions are executed. `!include` never touches the network or
file system; pass the sources you want to make available:

```ts
render(source, {
  includes: { 'common.puml': '!$color = "red"' }, // or (path) => string | undefined
  variables: { $env: 'prod' },
});
```

Includes that were not supplied are skipped and reported in a banner on the
diagram. `preprocess(source, options)` returns the expanded source
and the list of warnings.

## Themes, icons and sprites

`!theme name` works with the names PlantUML ships (`cerulean`, `blueprint`,
`sketchy`, …). The palettes were measured from rendered diagrams, so colours
match closely while shadows and hand-drawn outlines are left out. Settings in
the source win over the theme.

`<&icon>` draws the icons of [Open Iconic](https://github.com/iconic/open-iconic),
`<$name>` and `<<$name>>` draw pictures defined with `sprite` (hexadecimal rows,
compressed `[16x16/16z]` data or inline `<svg>`).

## C4 diagrams

[C4-PlantUML](https://github.com/plantuml-stdlib/C4-PlantUML) comes along, so
`!include <C4/C4_Container>` works without setup, and so do includes of its files
by their address on GitHub. All of its files are there: context, container,
component, deployment, dynamic and sequence.

## Icon libraries (AWS, Azure, Font Awesome, …)

The other libraries of PlantUML are too large to come along. `loadIncludes`
fetches just the files a diagram includes from the
[public repository](https://github.com/plantuml/plantuml-stdlib), before it is drawn:

```ts
import { loadIncludes, render } from 'puml-canvas-js';

const source = '@startuml\n!include <awslib/AWSCommon>\n!include <awslib/Compute/Lambda>\nLambda(f, "Worker", "node")\n@enduml';
render(source, { includes: await loadIncludes(source) });
```

Nothing is fetched unless you call it, and only the names of the files are sent.
`base` takes the files from a copy of your own, `fetch` lets you keep them, and
`maxFiles` limits their number. The libraries have licences of their own.

## ArchiMate

`archimate #Technology "Server" as s <<technology-device>>` draws an element with
the colour of its layer and its symbol. [Archimate-PlantUML](https://github.com/plantuml-stdlib/Archimate-PlantUML)
comes along too: `!include <archimate/Archimate>` for its elements and relations,
`!theme archimate-saturated from <archimate/themes>` for its themes. The symbols
are also there as `<$archimate/business-process>` and `jar:archimate/…`; `listsprites` shows them.

## Links

`[[url]]`, `[[url label]]` and `[[url{tooltip} label]]` can be clicked, inside texts
as well as behind elements, class members (`[[[url]]]`), relations, participants,
states, actions and Gantt tasks. `skinparam hyperlinkColor`, `hyperlinkUnderline`,
`svgLinkTarget` and `topurl` are followed. Links open in the same window unless
`svgLinkTarget` says otherwise.

Addresses such as `javascript:` or `data:` are drawn but never become a link, so
diagrams of others are safe to show.

## Dark theme

Pass `theme: 'dark'` to render a dark-mode variant. `'light'` (the default)
leaves colors exactly as before.

```ts
const svg = render(source, { theme: 'dark' });
```

Dark mode lightness-inverts every fill, stroke, and text color while preserving
hue and saturation — so cream boxes and black text flip to a dark palette, but
intentional accents (a red arrow, a blue note) keep their color. A dark page
background (`#1e1e1e`) is painted automatically when the diagram doesn't set one.

## API

```ts
import { render, compile, parse } from 'puml-canvas-js';

// 1. Full pipeline: PlantUML text → SVG element
const svg: SVGSVGElement = render(source);

// 2. Stop after layout: useful for custom rendering
const scene: Scene = compile(source);

// 3. AST only: useful for analysis or transformation
const ast: DiagramAst = parse(source);
```

The pipeline is decomposed so each stage is independently testable and
swappable:

```
source → lexer → parser → AST → layout → scene → renderer
```

## Supported diagrams

| Diagram          | Wrapper          | Notes                                                              |
| ---------------- | ---------------- | ------------------------------------------------------------------ |
| Sequence         | `@startuml`      | alt/else, autonumber, notes, activations, divider                  |
| Class            | `@startuml`      | generics, `<<stereo>>`, inheritance / composition / aggregation /… |
| Activity (new)   | `@startuml`      | if / while / repeat / fork / partition / detach / kill             |
| Use case         | `@startuml`      | `:User:` / `(Login)` shorthand, `<<include>>`                      |
| State            | `@startuml`      | composite states, `[*]`, `<<choice>>` / `<<fork>>` / `<<history>>` |
| Component        | `@startuml`      | nested containers, `[X]` shorthand                                 |
| Deployment       | `@startuml`      | node (3D), cloud, database, folder, frame, queue, storage, artifact |
| Object           | `@startuml`      | underlined name, `Name : attr = value`                             |
| Timing           | `@startuml`      | robust, concise, clock, binary and analog lines, constraints       |
| Network          | `@startnwdiag`   | networks, groups, addresses, shapes                                |
| Mindmap          | `@startmindmap`  | both sides, multi-line nodes, `<style>`, top to bottom              |
| WBS              | `@startwbs`      | both sides, multi-line nodes, links, `<style>`                     |
| Salt             | `@startsalt`     | wireframes, also as `{{salt … }}` in labels                        |
| Gantt            | `@startgantt`    | calendars, scales, resources, notes, `<style>`, languages          |
| JSON             | `@startjson`     | nested tables, `#highlight` with classes, markup, `<style>`        |
| YAML             | `@startyaml`     | as JSON; also anchors, merges, flow and block values               |
| EBNF             | `@startebnf`     | railroad diagrams with comments, `n * x`, exceptions, `<style>`     |
| Regex            | `@startregex`    | railroad diagram; classes, counts, groups, descriptive names       |
| DOT              | `@startdot`      | Graphviz graphs: clusters, records, HTML-like tables, ports         |
| Ditaa            | `@startditaa`    | character drawings: boxes, lines, colours, tags, all documented options |
| Math             | `@startmath`, `@startlatex` | AsciiMath and LaTeX formulas, also as `<math>` and `<latex>` in labels |
| C4               | `@startuml`      | `!include <C4/C4_Context>` and the others of C4-PlantUML             |
| ArchiMate        | `@startuml`      | `archimate` elements, `!include <archimate/Archimate>`              |
| Chronology       | `@startchronology` | `[Name] happens on …`; look of our own, PlantUML dropped the kind |

## Why a native JS port

The official `plantuml.js` is the Java implementation transpiled via TeaVM:
the bundle is several megabytes, slow to boot, and ships a JVM subset to
the browser. This project is a from-scratch implementation:

- About 290 KB gzipped instead of megabytes
- Idiomatic, debuggable TypeScript
- Tree-shakable
- No Java/JVM baggage

The trade-off: feature parity is intentionally less than 100 %. We aim for
the syntax the vast majority of real diagrams use, not every PlantUML
extension or edge case.

## Styling

`skinparam` and `<style>` set colours, fonts, borders and corners of elements,
notes, arrows and the texts around a diagram. For the whole drawing there are
`defaultFontName/Size/Color`, `padding`, `roundCorner`, `shadowing` and
`monochrome true|reverse`; for the layout `nodesep`, `ranksep`,
`linetype ortho|polyline`, `minClassWidth`, `sameClassWidth`, `packageStyle`,
`componentStyle`, `actorStyle`, `conditionStyle` and `conditionEndStyle`.
`!option handwritten true` draws everything by hand, the same way every time.

## Limitations

The following are recognized but not yet implemented:

- a few `skinparam` settings — consumed silently
- themes of your own, unless `!theme … from …` finds them in `includes`
- in formulas: LaTeX macros (`\newcommand`) and packages; signs come from the
  serif fonts of the viewer, so they look a little different from PlantUML's
- in DOT: other engines than `dot` (`layout=neato`), Brewer colour schemes, images

Layout caveats: text width comes from a built-in width table, so box sizes are
approximate for other fonts. In larger diagrams, above all with packages, some
elements stand in another order than in PlantUML.

See [CHANGELOG.md](./CHANGELOG.md) for the full feature list and known
differences from upstream PlantUML.

## Development

```bash
npm install
npm run dev          # demo page with samples of every diagram type
npm run build:demo   # the same page as static files in site/
npm test             # vitest
npm run typecheck    # strict TS
npm run build        # library bundle to dist/

UPDATE_GOLDENS=1 npm test   # refresh golden SVG snapshots after intentional changes
```

The demo page (`/demo`) provides a side-by-side editor with sample buttons
for every diagram type. Every push to `main` publishes it to GitHub Pages.

## Architecture

```
src/
├── lexer/                line-based tokenizer (@startX wrapper detection)
├── parser/               per-diagram parsers
│   ├── sequence/
│   ├── class/
│   ├── activity/
│   ├── container/        shared by component/deployment/object
│   ├── grammar/          ebnf + regex
│   ├── dot/              graphviz graphs
│   ├── ditaa/            character drawings
│   ├── math/             AsciiMath and LaTeX
│   ├── chronology/       events on a time scale
│   ├── ...
│   └── detect.ts         diagram type dispatcher
├── ast/                  typed AST per diagram kind
├── layout/               AST → Scene
│   ├── common/           Sugiyama edge drawing, shared types
│   ├── class/            sugiyama (cycle removal, layering, dummies, barycenter)
│   ├── container/nested  recursive container + per-container Sugiyama
│   ├── grammar/          railroad diagrams
│   ├── dot/              graphviz graphs
│   ├── ditaa/            character drawings
│   ├── math/             formulas, after the rules of TeX
│   ├── chronology/       events on a time scale
│   └── ...
├── scene/                backend-neutral primitives (rect, ellipse, path, …)
└── render/svg/           Scene → SVGElement
```

## Contributing

Issues and pull requests welcome. Before submitting:

1. `npm test` — all tests pass
2. `npm run typecheck` — no TS errors
3. New feature → add a parser test (in `tests/parser/`) and a golden SVG
   (in `tests/golden/`)
4. Visual change → regenerate goldens with `UPDATE_GOLDENS=1 npm test`

## License

[MIT](./LICENSE).

This project is an **independent re-implementation** of PlantUML's public
syntax specification. No code, assets, fonts, or sprites are derived from
the upstream PlantUML project (GPL-3.0-licensed). The icons are Open Iconic,
© 2014 Waybury, MIT License (see `src/icons/open-iconic.ts`). C4 diagrams use C4-PlantUML, © Ricardo Niepel, kirchsth
and contributors, MIT License (see `src/stdlib/c4.ts`). ArchiMate
elements use Archimate-PlantUML, MIT License (see `src/stdlib/archimate.ts`), with symbols drawn for this project. PlantUML is a trademark
of Arnaud Roques; this project is not affiliated with or endorsed by
the PlantUML team.
