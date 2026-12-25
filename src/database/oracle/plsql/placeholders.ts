const TOKEN = /'(?:[^']|'')*'|"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\/|:\s*([A-Za-z][\w$#]*|\d+)/g;

export interface PlaceholderUse {
  readonly name: string;
  readonly offset: number;
  readonly length: number;
}

export function placeholderUses(statement: string): PlaceholderUse[] {
  return [...statement.matchAll(TOKEN)].flatMap(match => (match[1] === undefined ? [] : [{ name: match[1].toUpperCase(), offset: match.index, length: match[0].length }]));
}

export function placeholdersOf(statement: string): string[] {
  return placeholderUses(statement).map(use => use.name);
}

export function replacePlaceholders(statement: string, value: (name: string, index: number, written: string) => string): string {
  let index = 0;
  return statement.replace(TOKEN, (token: string, name: string | undefined) => (name === undefined ? token : value(name.toUpperCase(), index++, token)));
}

const VARIABLE_PREFIX = '\uE03A';

export const isPlaceholderVariable = (name: string): boolean => name.startsWith(VARIABLE_PREFIX);

export const asBinds = (sql: string): string => sql.replaceAll(VARIABLE_PREFIX, ':');

export function blockWithVariables(source: string): { readonly source: string; readonly variables: ReadonlyMap<string, string> } {
  const variables = new Map(placeholdersOf(source).map(name => [name, `${VARIABLE_PREFIX}${name}`]));
  return { source: replacePlaceholders(source, (name, _index, written) => (variables.get(name) as string).padEnd(written.length)), variables };
}

export function boundBlock<Bind>(source: string, binds: ReadonlyMap<string, Bind> | null): { readonly source: string; readonly binds?: Map<string, Bind> } {
  if (binds === null) return { source };
  const named = blockWithVariables(source);
  return { source: named.source, binds: new Map([...binds].map(([name, bind]) => [named.variables.get(name) ?? name, bind])) };
}
