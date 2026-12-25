const TOKEN = /'(?:[^']|'')*'|"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\/|:\s*([A-Za-z][\w$#]*|\d+)/g;

export function placeholdersOf(statement: string): string[] {
  return [...statement.matchAll(TOKEN)].flatMap(match => (match[1] === undefined ? [] : [match[1].toUpperCase()]));
}

export function replacePlaceholders(statement: string, value: (name: string, index: number) => string): string {
  let index = 0;
  return statement.replace(TOKEN, (token: string, name: string | undefined) => (name === undefined ? token : value(name.toUpperCase(), index++)));
}

const VARIABLE_PREFIX = '\uE03A';

export const isPlaceholderVariable = (name: string): boolean => name.startsWith(VARIABLE_PREFIX);

export function blockWithVariables(source: string): { readonly source: string; readonly variables: ReadonlyMap<string, string> } {
  const variables = new Map(placeholdersOf(source).map(name => [name, `${VARIABLE_PREFIX}${name}`]));
  return { source: replacePlaceholders(source, name => variables.get(name) as string), variables };
}
