import { hasWildcard, wildcardMatches } from '@/powershell/runtime/PSWildcard';

export function cimNotFoundByProperty(
  cimClass: string, property: string, wanted: string,
): string {
  return `No ${cimClass} objects found with property '${property}' equal to '${wanted}'.`
    + '  Verify the value of the property and retry.';
}

function cimNotFoundByQuery(cimClass: string, query: string): string {
  return `No matching ${cimClass} objects found by ${query}. Verify query parameters and retry.`;
}

function cimQueryDescription(criteria: Array<[string, readonly string[] | undefined]>): string {
  const parts = criteria
    .filter((entry): entry is [string, readonly string[]] => entry[1] !== undefined)
    .map(([property, values]) => `${property} = '${values.join(', ')}'`);
  return parts.length > 0 ? parts.join(', ') : 'the specified criteria';
}

export function cimNotFound(
  cimClass: string, criteria: Array<[string, readonly string[] | undefined]>,
): string | null {
  const wanted = criteria.flatMap(([, values]) => values ?? []);
  if (wanted.length > 0 && wanted.every(hasWildcard)) return null;
  const granular = criteria.find(([, values]) => values?.length === 1 && !hasWildcard(values[0]));
  if (granular !== undefined) {
    return cimNotFoundByProperty(cimClass, granular[0], granular[1]![0]);
  }
  return cimNotFoundByQuery(cimClass, cimQueryDescription(criteria));
}

export type CimCriteria<T> = Array<[readonly string[] | undefined, (row: T) => string]>;

export function applyCimCriteria<T>(rows: readonly T[], criteria: CimCriteria<T>): T[] {
  let kept = [...rows];
  for (const [values, of] of criteria) {
    if (values === undefined) continue;
    const wanted = values.map(v => v.trim());
    kept = kept.filter(r => wanted.some(value => value.toLowerCase() === of(r).trim().toLowerCase() || wildcardMatches(value, of(r))));
  }
  return kept;
}
