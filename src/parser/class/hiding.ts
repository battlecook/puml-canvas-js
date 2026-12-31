import type { ClassAst, ClassDecl, Visibility } from '../../ast/class.js';

/** One `hide`/`show`/`remove`/`restore` line. Later lines override earlier ones. */
export interface HideStmt {
  /** True for `show` and `restore`. */
  on: boolean;
  /** `hidden`, `removed`, or a part: `member`, `field`, `method`, `circle`, … */
  part: string;
  /** `hide empty members`: only when the compartment has no entries. */
  empty: boolean;
  target: string;
}

const SCOPES: Record<string, Visibility> = { public: 'public', private: 'private', protected: 'protected', package: 'package' };

export function applyHiding(ast: ClassAst, statements: HideStmt[]): void {
  if (statements.length === 0) return;
  const linked = new Set(ast.relationships.flatMap((r) => [r.source, r.target]));
  const matches = (c: ClassDecl, target: string): boolean => {
    const t = target.replace(/^"(.*)"$/, '$1');
    if (t === '*') return true;
    if (/^@unlinked$/i.test(t)) return !linked.has(c.id);
    if (t.startsWith('$')) return c.tags?.includes(t) ?? false;
    const stereotype = /^<<\s*(.+?)\s*>>$/.exec(t)?.[1];
    if (stereotype) return c.stereotype.split(', ').includes(stereotype);
    return t === c.id || t === c.name || t.toLowerCase() === c.classKind;
  };

  const removed = new Set<string>();
  for (const s of statements) {
    const scopes = s.target.toLowerCase().split(/\s*,\s*/).map((t) => SCOPES[t]);
    for (const c of ast.classes) {
      if (scopes.every(Boolean)) {
        // `hide private members` drops rows rather than compartments.
        if (!s.on) c.members = c.members.filter((m) => m.separator || !scopes.includes(m.visibility));
        continue;
      }
      if (!matches(c, s.target)) continue;
      if (s.part === 'removed') {
        if (s.on) removed.delete(c.id);
        else removed.add(c.id);
        continue;
      }
      if (s.part === 'hidden') {
        if (s.on) delete c.hidden;
        else c.hidden = true;
        continue;
      }
      const hide = (c.hide ??= {});
      const has = (kind: 'field' | 'method'): boolean =>
        c.members.some((m) => m.memberKind === kind) || (kind === 'field' && c.enumConstants.length > 0);
      if (s.part === 'circle' || s.part === 'circled') hide.circle = !s.on;
      else if (s.part === 'stereotype') hide.stereotype = !s.on;
      if (s.part !== 'method' && /^(?:member|field|attribute)$/.test(s.part) && !(s.empty && has('field'))) hide.fields = !s.on;
      if (/^(?:member|method)$/.test(s.part) && !(s.empty && has('method'))) hide.methods = !s.on;
    }
  }

  if (removed.size === 0) return;
  ast.classes = ast.classes.filter((c) => !removed.has(c.id));
  for (const p of ast.packages) p.classIds = p.classIds.filter((id) => !removed.has(id));
  ast.relationships = ast.relationships.filter((r) => !removed.has(r.source) && !removed.has(r.target));
}
