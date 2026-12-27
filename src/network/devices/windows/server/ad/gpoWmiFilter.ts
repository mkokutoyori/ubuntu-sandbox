import { findWmiClass, type WmiHost } from '../../WmiClasses';
import { parseWqlSelect, selectWhere, WqlInvalidQuery } from '../../WqlWhere';

export interface GpoWmiFilter { readonly name: string; readonly queries: string }

const QUERY_ENTRY = /\d+;\d+;\d+;WQL;([^;]*);/gi;

export function wmiFilterIdOf(gPCWQLFilter: string): string | null {
  return /^\[[^;\]]*;(\{[^;\]]+\});/.exec(gPCWQLFilter)?.[1] ?? null;
}

export function wmiFilterReference(domain: string, filterId: string): string {
  return `[${domain};${filterId};0]`;
}

function queriesOf(text: string): string[] {
  const queries: string[] = [];
  let rest = text;
  for (let entry = QUERY_ENTRY.exec(rest); entry !== null; entry = QUERY_ENTRY.exec(rest)) {
    rest = rest.slice(entry.index + entry[0].length);
    QUERY_ENTRY.lastIndex = 0;
    const end = rest.search(/;(?:\d+;\d+;\d+;WQL;|\s*$)/i);
    queries.push((end < 0 ? rest : rest.slice(0, end)).trim());
    rest = end < 0 ? '' : rest.slice(end + 1);
  }
  return queries;
}

function returnsInstances(query: string, host: WmiHost): boolean {
  const parsed = parseWqlSelect(query);
  const wmiClass = parsed === null ? undefined : findWmiClass(parsed.className);
  if (parsed === null || wmiClass === undefined) return false;
  const rows = wmiClass.rows(host);
  if (parsed.where === undefined) return rows.length > 0;
  try {
    return selectWhere(rows, parsed.where, wmiClass.properties).length > 0;
  } catch (error) {
    if (error instanceof WqlInvalidQuery) return false;
    throw error;
  }
}

export function wmiFilterPasses(filter: GpoWmiFilter, host: WmiHost): boolean {
  const queries = queriesOf(filter.queries);
  return queries.length > 0 && queries.every((query) => returnsInstances(query, host));
}
