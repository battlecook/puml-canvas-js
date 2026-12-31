/** `{{ … }}`: a diagram inside a label of another one. */

const KINDS = 'salt|uml|json|yaml|mindmap|wbs|gantt|ebnf|regex|nwdiag';
const BLOCK = new RegExp(String.raw`\{\{\s*(${KINDS})?[ \t]*(?:\\n|\n)([\s\S]*?)\}\}`, 'gi');

/**
 * Take the embedded diagrams out of a source. Each is replaced by the picture
 * `<$name>`, whose source is returned.
 */
export function extractEmbedded(source: string): { source: string; diagrams: Record<string, string> } {
  const diagrams: Record<string, string> = {};
  if (!source.includes('{{') || !/^\s*@start(?:uml|mindmap|wbs)\b/im.test(source)) return { source, diagrams };
  const out = source.replace(BLOCK, (_, kind: string | undefined, raw: string) => {
    let body = raw.replace(/\\n/g, '\n');
    // The kind may also be on a line of its own.
    const own = kind ? null : new RegExp(String.raw`^\s*(${KINDS})[ \t]*\n`, 'i').exec(body);
    if (own) body = body.slice(own[0].length);
    const type = (kind ?? own?.[1] ?? 'uml').toLowerCase();
    const name = `__embedded${Object.keys(diagrams).length}`;
    diagrams[name] = `@start${type}\n${body}\n@end${type}`;
    return `<$${name}>`;
  });
  return { source: out, diagrams };
}
