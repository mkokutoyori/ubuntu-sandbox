export type BitToken = readonly [number, string];

export function bitTokens(tokens: readonly BitToken[], value: number, none = 'none'): string {
  const found = tokens.filter(([bit]) => bit !== 0 && (value & bit) === bit).map(([, name]) => name);
  return found.length === 0 ? none : found.join(', ');
}
