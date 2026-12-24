import { compileNginxRegex } from './NginxRegex';

export type NginxLocationModifier = 'prefix' | 'exact' | 'no-regex' | 'regex' | 'regex-caseless' | 'named';

export interface NginxLocationRule {
  readonly path: string;
  readonly modifier: NginxLocationModifier;
  readonly locations: readonly NginxLocationRule[];
}

const MODIFIERS: Readonly<Record<string, NginxLocationModifier | undefined>> = {
  '=': 'exact', '^~': 'no-regex', '~': 'regex', '~*': 'regex-caseless',
};

export function locationRule(args: readonly string[]): { readonly path: string; readonly modifier: NginxLocationModifier } {
  if (args.length >= 2) return { path: args[1], modifier: MODIFIERS[args[0]] ?? 'prefix' };
  const text = args[0] ?? '/';
  if (text.startsWith('@')) return { path: text, modifier: 'named' };
  const written = /^(=|\^~|~\*|~)(.+)$/s.exec(text);
  return written === null ? { path: text, modifier: 'prefix' } : { path: written[2], modifier: MODIFIERS[written[1]]! };
}

const usesRegex = (modifier: NginxLocationModifier): boolean => modifier === 'regex' || modifier === 'regex-caseless';

export function checkLocationBlock(args: readonly string[], siblings: readonly (readonly string[])[], outer: readonly string[] | null): string | null {
  if (args.length === 0 || args.length > 2) return 'invalid number of arguments in "location" directive';
  if (args.length === 2 && MODIFIERS[args[0]] === undefined) return `invalid location modifier "${args[0]}"`;
  const rule = locationRule(args);
  if (usesRegex(rule.modifier)) {
    const compiled = compileNginxRegex(rule.path, rule.modifier === 'regex-caseless');
    if (typeof compiled === 'string') return compiled;
  }
  if (outer !== null) {
    const parent = locationRule(outer);
    if (parent.modifier === 'exact') return `location "${rule.path}" cannot be inside the exact location "${parent.path}"`;
    if (parent.modifier === 'named') return `location "${rule.path}" cannot be inside the named location "${parent.path}"`;
    if (rule.modifier === 'named') return `named location "${rule.path}" can be on the server level only`;
    if (!usesRegex(rule.modifier) && !usesRegex(parent.modifier) && !rule.path.startsWith(parent.path)) {
      return `location "${rule.path}" is outside location "${parent.path}"`;
    }
  }
  const twin = siblings.map(locationRule).find((other) => other.path === rule.path && !usesRegex(other.modifier) && !usesRegex(rule.modifier)
    && (other.modifier === 'exact') === (rule.modifier === 'exact'));
  return twin === undefined ? null : `duplicate location "${rule.path}"`;
}

export interface LocationMatch<L> { readonly location: L; readonly captures: RegExpExecArray | null }

export function findLocation<L extends NginxLocationRule>(locations: readonly L[], uri: string): LocationMatch<L> | null {
  const exact = locations.find((candidate) => candidate.modifier === 'exact' && candidate.path === uri);
  if (exact !== undefined) return { location: exact, captures: null };
  let prefix: L | null = null;
  for (const candidate of locations) {
    if ((candidate.modifier === 'prefix' || candidate.modifier === 'no-regex') && uri.startsWith(candidate.path)
      && (prefix === null || candidate.path.length > prefix.path.length)) prefix = candidate;
  }
  let inside: LocationMatch<L> | null = null;
  if (prefix !== null) {
    inside = findLocation(prefix.locations as readonly L[], uri);
    if (inside !== null && (inside.captures !== null || inside.location.modifier === 'exact')) return inside;
    inside ??= { location: prefix, captures: null };
    if (inside.location.modifier === 'no-regex' || prefix.modifier === 'no-regex') return inside;
  }
  for (const candidate of locations) {
    if (!usesRegex(candidate.modifier)) continue;
    const pattern = compileNginxRegex(candidate.path, candidate.modifier === 'regex-caseless');
    const captures = typeof pattern === 'string' ? null : pattern.exec(uri);
    if (captures !== null) return findLocation(candidate.locations as readonly L[], uri) ?? { location: candidate, captures };
  }
  return inside;
}
