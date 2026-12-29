type Contents = { restore(): void };

function contentsOf(held: object): { memento: Contents; children: unknown[] } | null {
  if (held instanceof Map) {
    const entries = [...held.entries()];
    return { memento: { restore: () => { held.clear(); for (const [key, value] of entries) held.set(key, value); } }, children: entries.map(entry => entry[1]) };
  }
  if (held instanceof Set) {
    const values = [...held];
    return { memento: { restore: () => { held.clear(); for (const value of values) held.add(value); } }, children: values };
  }
  if (Array.isArray(held)) {
    const items = held.slice();
    return { memento: { restore: () => { held.length = 0; for (const item of items) held.push(item); } }, children: items };
  }
  if (Object.getPrototypeOf(held) !== Object.prototype) return null;
  const target = held as Record<string, unknown>;
  const fields = { ...target };
  return {
    memento: { restore: () => { for (const key of Object.keys(target)) if (!(key in fields)) delete target[key]; Object.assign(target, fields); } },
    children: Object.values(fields),
  };
}

const NONE: ReadonlySet<object> = new Set();

export function captureInPlace(roots: readonly object[], listsOfConstants: ReadonlySet<object> = NONE): () => void {
  const seen = new Set<object>();
  const pending: unknown[] = [...roots];
  const mementos: Contents[] = [];
  while (pending.length > 0) {
    const next = pending.pop();
    if (typeof next !== 'object' || next === null || seen.has(next)) continue;
    seen.add(next);
    const held = contentsOf(next);
    if (held === null) continue;
    mementos.push(held.memento);
    if (!listsOfConstants.has(next)) for (const child of held.children) if (typeof child === 'object' && child !== null) pending.push(child);
  }
  return () => { for (const memento of mementos) memento.restore(); };
}

export function captureFields(host: object, names: readonly string[], listsOfConstants: ReadonlySet<object> = NONE): () => void {
  const fields = host as Record<string, unknown>;
  const references = names.map(name => [name, fields[name]] as const);
  const restoreContents = captureInPlace(references.map(([, value]) => value).filter((value): value is object => typeof value === 'object' && value !== null), listsOfConstants);
  return () => {
    for (const [name, value] of references) fields[name] = value;
    restoreContents();
  };
}
