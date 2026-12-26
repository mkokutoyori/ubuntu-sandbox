import { IPAddress, IPv6Address } from '@/network/core/types';
export interface ResolvConfOptions {
  nameservers: string[];
  search: string[];
  ndots: number;
  timeout?: number;
}

export function parseResolvConf(content: string): ResolvConfOptions {
  const nameservers = [...content.matchAll(/^\s*nameserver\s+(\S+)/gm)].map(m => m[1]);

  const searchLine = /^\s*search\s+(.+)$/m.exec(content);
  const domainLine = /^\s*domain\s+(\S+)/m.exec(content);
  const search = searchLine
    ? searchLine[1].trim().split(/\s+/)
    : domainLine ? [domainLine[1]] : [];

  let ndots = 1;
  let timeout: number | undefined;
  for (const m of content.matchAll(/^\s*options\s+(.+)$/gm)) {
    const nd = /ndots:(\d+)/.exec(m[1]);
    if (nd) ndots = parseInt(nd[1], 10);
    const wait = /timeout:(\d+)/.exec(m[1]);
    if (wait) timeout = parseInt(wait[1], 10);
  }

  return timeout === undefined ? { nameservers, search, ndots } : { nameservers, search, ndots, timeout };
}

export function searchCandidates(name: string, search: readonly string[], ndots: number): string[] {
  if (name.endsWith('.')) return [name.slice(0, -1)];
  if (search.length === 0) return [name];

  const dots = (name.match(/\./g) ?? []).length;
  const suffixed = search.map((domain) => (domain === '.' ? name : `${name}.${domain}`));
  return dots >= ndots ? [name, ...suffixed] : [...suffixed, name];
}

export interface AddressFamilies {
  readonly ipv4: boolean;
  readonly ipv6: boolean;
}

export function nameserversToAsk(configured: readonly string[], families: AddressFamilies): string[] {
  const usable = configured.filter((address) => (IPv6Address.tryParse(address) !== null ? families.ipv6 : IPAddress.tryParse(address) !== null && families.ipv4));
  if (usable.length > 0) return usable;
  return [...(families.ipv6 ? ['::1'] : []), ...(families.ipv4 ? ['127.0.0.1'] : [])];
}
