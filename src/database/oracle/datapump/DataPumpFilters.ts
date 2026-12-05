export type NamePredicate = (name: string) => boolean;

export interface TableQuery {
  table: string | null;
  where: string;
}

function unquote(text: string): string {
  return text.trim().replace(/^"(.*)"$/s, '$1').trim();
}

export function parseNameFilter(spec: string | undefined, objectType: string): NamePredicate | null {
  if (spec === undefined) return null;
  const match = /^\s*([A-Za-z_]+)\s*(?::\s*(.*))?$/s.exec(spec);
  if (match === null || match[1].toUpperCase() !== objectType) return null;
  const expression = unquote(match[2] ?? '');
  if (expression === '') return () => true;
  const list = /^IN\s*\((.*)\)$/is.exec(expression);
  if (list !== null) {
    const names = [...list[1].matchAll(/'([^']*)'/g)].map(m => m[1].toUpperCase());
    return name => names.includes(name.toUpperCase());
  }
  const like = /^LIKE\s+'([^']*)'$/is.exec(expression);
  if (like !== null) {
    const pattern = new RegExp(`^${like[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`, 'i');
    return name => pattern.test(name);
  }
  const equal = /^=\s*'([^']*)'$/is.exec(expression);
  if (equal !== null) return name => name.toUpperCase() === equal[1].toUpperCase();
  const notEqual = /^(?:<>|!=)\s*'([^']*)'$/is.exec(expression);
  if (notEqual !== null) return name => name.toUpperCase() !== notEqual[1].toUpperCase();
  return null;
}

export function parseTableQuery(spec: string | undefined): TableQuery | null {
  if (spec === undefined) return null;
  const match = /^\s*(?:([A-Za-z0-9_$#.]+)\s*:\s*)?(.*)$/s.exec(spec);
  if (match === null) return null;
  const where = unquote(match[2]);
  if (!/^WHERE\b/i.test(where) && !/^ORDER\b/i.test(where)) return null;
  return { table: match[1] ? match[1].toUpperCase() : null, where };
}
