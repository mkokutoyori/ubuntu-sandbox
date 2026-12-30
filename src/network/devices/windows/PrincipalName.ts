export function accountNameOf(principal: string): string {
  return principal.replace(/^[^\\]*\\/, '').toLowerCase();
}

export type PrincipalKey = (principal: string) => string;

export interface PrincipalAuthorities {
  readonly machine: string;
  readonly domain: { readonly netbios: string; readonly dnsName: string } | null;
  readonly holdsDirectory: boolean;
}

const LOCAL_AUTHORITIES: ReadonlySet<string> = new Set(['', '.', 'builtin', 'nt authority']);

export function principalKeyAmong(principal: string, authorities: PrincipalAuthorities): string {
  const cut = principal.indexOf('\\');
  const account = accountNameOf(principal);
  const authority = cut < 0 ? '' : principal.slice(0, cut).toLowerCase();
  if (LOCAL_AUTHORITIES.has(authority) || authority === authorities.machine.toLowerCase()) return account;
  const { domain } = authorities;
  const ofDomain = domain !== null && [domain.netbios, domain.dnsName].some((name) => name.toLowerCase() === authority);
  if (!ofDomain) return `${authority}\\${account}`;
  return authorities.holdsDirectory ? account : `${domain.netbios.toLowerCase()}\\${account}`;
}
