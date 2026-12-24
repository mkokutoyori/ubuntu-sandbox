export function shellQuote(token: string): string {
  return `'${token.replace(/'/g, "'\\''")}'`;
}
