import { likeRegExp } from '../functions/likePattern';

export type NamePredicate = (name: string) => boolean;

export interface ObjectFilter {
  readonly path: string;
  readonly admits: NamePredicate;
}

export interface TableQuery {
  table: string | null;
  where: string;
}

function unquote(text: string): string {
  return text.trim().replace(/^"(.*)"$/s, '$1').trim();
}

export function splitOutsideQuotes(spec: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = '';
  for (const char of spec) {
    if (quote !== null) quote = char === quote ? null : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (char === ',' && depth === 0) { parts.push(current); current = ''; continue; }
    current += char;
  }
  return [...parts, current].map(part => part.trim()).filter(part => part !== '');
}

function namePredicate(expression: string): NamePredicate | null {
  if (expression === '') return () => true;
  const list = /^(NOT\s+)?IN\s*\((.*)\)$/is.exec(expression);
  if (list !== null) {
    const names = [...list[2].matchAll(/'([^']*)'/g)].map(m => m[1]);
    return name => names.includes(name) === (list[1] === undefined);
  }
  const like = /^(NOT\s+)?LIKE\s+'([^']*)'$/is.exec(expression);
  if (like !== null) {
    const pattern = likeRegExp(like[2], null, '');
    return name => pattern.test(name) === (like[1] === undefined);
  }
  const equal = /^(=|<>|!=)\s*'([^']*)'$/is.exec(expression);
  return equal === null ? null : name => (name === equal[2]) === (equal[1] === '=');
}

export type ObjectFilters = { readonly ok: true; readonly filters: readonly ObjectFilter[] } | { readonly ok: false };

export function parseObjectFilters(spec: string | undefined): ObjectFilters {
  const filters: ObjectFilter[] = [];
  for (const part of splitOutsideQuotes(spec ?? '')) {
    const match = /^([A-Za-z_/]+)\s*(?::\s*(.*))?$/s.exec(part);
    const admits = match === null ? null : namePredicate(unquote(match[2] ?? ''));
    if (match === null || admits === null) return { ok: false };
    filters.push({ path: match[1].toUpperCase(), admits });
  }
  return { ok: true, filters };
}

export function filterMatches(filter: ObjectFilter, path: string, name: string, baseName: string): boolean {
  const components = path.split('/');
  const wanted = filter.path.replace(/^(?:DATABASE_EXPORT\/SCHEMA|SCHEMA_EXPORT|TABLE_EXPORT)\//, '').split('/');
  const at = components.findIndex((_component, index) => wanted.every((word, offset) => components[index + offset] === word));
  if (at === -1) return false;
  return filter.admits(at === 0 && wanted.length < components.length ? baseName : name);
}

export function parseTableQuery(spec: string | undefined): TableQuery | null {
  if (spec === undefined) return null;
  const match = /^\s*(?:([A-Za-z0-9_$#.]+)\s*:\s*)?(.*)$/s.exec(spec);
  if (match === null) return null;
  const where = unquote(match[2]);
  if (!/^WHERE\b/i.test(where) && !/^ORDER\b/i.test(where)) return null;
  return { table: match[1] ? match[1].toUpperCase() : null, where };
}
