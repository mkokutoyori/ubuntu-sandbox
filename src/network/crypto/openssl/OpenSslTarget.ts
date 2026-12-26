export interface HostAndService { readonly host: string | null; readonly service: string | null }

const named = (text: string): string | null => (text === '' || text === '*' ? null : text);

export function parsedHostAndService(text: string): HostAndService | null {
  const bracketed = /^\[([^\]]*)\](?::([^:]*))?$/.exec(text);
  if (bracketed !== null) return { host: named(bracketed[1]), service: bracketed[2] === undefined ? null : named(bracketed[2]) };
  const parts = text.split(':');
  if (text.startsWith('[') || parts.length > 2) return null;
  return { host: named(parts[0]), service: parts.length === 1 ? null : named(parts[1]) };
}
