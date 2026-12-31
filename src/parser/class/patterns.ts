// `$` is allowed at the start of an identifier and inside it: PlantUML accepts
// `$`-prefixed class names (e.g. `class $C1`). Note this is distinct from
// PlantUML's tag-style attribute (`$tagname` AFTER a class name) — that is
// handled separately by stripping leading tag tokens before the `class` keyword.
//
// The bare-name pattern also tolerates `::` between identifier segments so
// `class X1::X2::foo` (used with `set separator ::`) is captured whole. Other
// separator tokens (default `.`, or any single-char custom token) are split
// out of the matched name in code; the matcher just needs to keep them in
// the same capture group.
const CLASS_NAME = String.raw`(?:"([^"]+)"|([A-Za-z_$][\w$.]*(?:::[A-Za-z_$][\w$.]*)*(?:<(?!<)(?:[^<>]|<[^<>]*>)*>)?))`;

// `set separator <token>` — change the namespace separator used to split
// class names into a package chain + class name. `none` disables auto
// package creation. Captured group 1 is the raw token.
export const SET_SEPARATOR = /^set\s+separator\s+(\S+)\s*$/i;

// Optional visibility marker BEFORE the `class` keyword:
//   -class Foo  (private)
//   #class Foo  (protected)
//   ~class Foo  (package)
//   +class Foo  (public)
// Captured separately so the rest of the pattern stays unchanged.
//
// Group 7 captures an optional "tail" (between the stereotype and the optional
// opening `{`) that may include `$tags`, `extends`/`implements` clauses and a
// `#<styleBlock>`. It's parsed in code; see `parseDeclTail`.
export const CLASS_DECL = new RegExp(
  String.raw`^(?:([+\-#~])\s*)?(abstract\s+class|abstract|class|interface|enum|annotation|record|entity|exception|metaclass|protocol|stereotype|struct|dataclass|object|circle|diamond)\s+` +
    CLASS_NAME +
    String.raw`(?:\s+as\s+(\S+))?` +
    String.raw`(?:\s*<<\s*([^>]+?)\s*>>)?` +
    String.raw`(?:\s+([^{]*?))?` +
    String.raw`\s*(\{)?\s*$`,
  'i',
);

/**
 * `hide|show|remove|restore <target>`; the target is a name, `$tag`,
 * `<<stereotype>>`, `@unlinked` or `*`.
 */
export const VISIBILITY_STMT = /^(hide|show|remove|restore)\s+(<<\s*[^>]+?\s*>>|"[^"]+"|\S+)\s*$/i;
/** `hide [target] [empty] <part>`, e.g. `hide private members`, `show Foo methods`. */
export const PART_STMT =
  /^(hide|show)\s+(?:((?!empty\b)(?:<<\s*[^>]+?\s*>>|"[^"]+"|[^\s,]+)(?:\s*,\s*[^\s,]+)*)\s+)?(empty\s+)?(members?|fields?|attributes?|methods?|circles?|circled|stereotypes?)\s*$/i;

// `left to right direction` / `top to bottom direction` diagram-level flow hint.
export const DIRECTION_LR = /^left\s+to\s+right\s+direction\s*$/i;
export const DIRECTION_TB = /^top\s+to\s+bottom\s+direction\s*$/i;

// Leading PlantUML tag-style attribute token before the `class` keyword, e.g.
// `$C2 class "$C2" as dollarC2`. We tolerate this as a no-op decorator: peel
// the leading `$tag` (whitespace-bounded) and continue parsing the rest as a
// normal declaration. Note the *value* class-name regex (CLASS_NAME) is what
// allows `$`-prefixed IDs inside a normal `class $X` declaration; this prefix
// only fires when something appears BEFORE the visibility marker / `class`
// keyword.
export const LEADING_TAG = /^(\$\S+)\s+(?=(?:[+\-#~]\s*)?(?:abstract\s+|class\b|interface\b|enum\b|annotation\b|record\b|entity\b|struct\b))/i;

export const BODY_OPEN = /^\{\s*$/;
export const BODY_CLOSE = /^\}\s*$/;

export const MEMBER_VISIBILITY = /^([+\-#~])(?!\1)\s*/;
/** Modifiers may stand anywhere in the line. */
export const MEMBER_MODIFIER = /\{(static|classifier|abstract)\}\s*/gi;
export const MEMBER_METHOD = /^([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?::\s*(.+?))?\s*$/;
export const MEMBER_FIELD = /^([A-Za-z_]\w*)\s*(?::\s*(.+?))?\s*$/;
export const ENUM_CONSTANT = /^([A-Za-z_]\w*)\s*$/;

// Marker characters tolerated by the relationship arrow tokenizer.
// `<|`/`|>` (triangle), `<`/`>` (arrow), `o` (open diamond), `*` (filled diamond)
// are the semantically meaningful ones. The bracketed set (`+ # x } { ^`)
// catches less-common or non-standard markers users sometimes type — we accept
// them so the relationship parses (rendered as a plain line) instead of being
// silently dropped.
// One or more dashes is enough for a class association (PlantUML 본가 compat:
// `A - B` is a valid plain association — the dash count is purely a layout
// length hint, not a semantic difference). Similarly the dashed form accepts
// one-or-more dots (`.>` is the shorter sibling of `..>` in PlantUML); the
// dot count is a length hint, not a semantic distinction.
export const ARROW = /(?:o<|<\||<|o|\*|[+#x}{^])?(?:-+|\.+)(?:\|>|>o|>|o|\*|[+#x}{^])?/g;
export const ARROW_FULL = /^(?:o<|<\||<|o|\*|[+#x}{^])?(?:-+|\.+)(?:\|>|>o|>|o|\*|[+#x}{^])?$/;
export const REL_LEFT = /^("[^"]+"|\[[^\]]+\]|\([^)]+\)|:[^:"]+:|[^\s"]+)(?:\s+"([^"]+)"(?:\/(\S+))?)?\s*$/;
export const REL_RIGHT = /^(?:"([^"]+)"(?:\/(\S+))?\s+)?("[^"]+"|\[[^\]]+\]|\([^)]+\)|:[^:"]+:|[^\s"]+)\s*$/;

// `package "Name" as Alias <<Style>> #color {`
export const PACKAGE_OPEN =
  /^(package|namespace)\s+(?:"([^"]+)"|([^\s{#<"]+))?(?:\s+as\s+([^\s{#<]+))?\s*(?:<<\s*([^>]*?)\s*>>)?\s*(#[^\s{]+)?\s*\{\s*(\})?\s*$/i;
export const TOGETHER_OPEN = /^together\s*(?:\w+\s*)?\{\s*$/i;
/** `() Name` and `<> Name` short forms. */
export const SYMBOL_DECL = /^(\(\)|<>)\s+(?:"([^"]+)"|([\w$.]+))(?:\s+as\s+(\S+))?\s*$/;
/** `Foo : member` outside of a class body. */
export const MEMBER_LINE = /^(?:"([^"]+)"|([\w$.]+))\s*:(?!:)\s*(.+)$/;
export const JSON_OPEN = /^json\s+(?:"([^"]+)"|(\S+?))(?:\s+as\s+(\S+))?\s*\{\s*$/i;
export const MAP_OPEN = /^map\s+(?:"([^"]+)"|(\S+?))(?:\s+as\s+(\S+))?\s*(#[^\s{]+)?\s*\{\s*(\})?\s*$/i;
export const MEMBER_SEPARATOR = /^(--|\.\.|==|__)(?:(.*?)\1)?\s*$/;

export function extractName(quoted: string | undefined, bare: string | undefined): string {
  return (quoted ?? bare ?? '').trim();
}

/** Association class: `(Student, Course) .. Enrollment`, either way round. */
export const ASSOCIATION_CLASS = /^\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)\s*([-.]+)\s*(\S+)$/;
export const ASSOCIATION_CLASS_REV = /^(\S+)\s*([-.]+)\s*\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)$/;
