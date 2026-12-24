const TOKEN = /'(?:[^']|'')*'|"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\/|:\s*([A-Za-z][\w$#]*|\d+)/g;

export function placeholdersOf(statement: string): string[] {
  return [...statement.matchAll(TOKEN)].flatMap(match => (match[1] === undefined ? [] : [match[1].toUpperCase()]));
}

export function replacePlaceholders(statement: string, value: (name: string, index: number) => string): string {
  let index = 0;
  return statement.replace(TOKEN, (token: string, name: string | undefined) => (name === undefined ? token : value(name.toUpperCase(), index++)));
}

const VARIABLE_PREFIX = 'PLSQL_BIND_';

export function blockWithVariables(source: string): { readonly source: string; readonly variables: ReadonlyMap<string, string> } {
  const words = new Set(source.toUpperCase().replace(TOKEN, token => (token.startsWith(':') ? ' ' : token)).match(/[A-Z][\w$#]*/g) ?? []);
  const variables = new Map(placeholdersOf(source).map(name => [name, /^\d/.test(name) || words.has(name) ? `${VARIABLE_PREFIX}${name}` : name]));
  return { source: replacePlaceholders(source, name => ` ${variables.get(name)}`), variables };
}
