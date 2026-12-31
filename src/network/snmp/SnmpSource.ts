import { IPAddress, IPv6Address } from '../core/types';
import { ipv6ToBigInt } from '../core/Ipv6Arithmetic';
import type { DialAddress } from '../tcp/dial';

export type SnmpSource =
  | { readonly family: 'ipv4'; readonly network: number; readonly mask: number; readonly negated?: boolean }
  | { readonly family: 'ipv6'; readonly network: bigint; readonly mask: bigint; readonly negated?: boolean };

export type SourceVerdict = 'admitted' | 'refused' | 'unmatched';

function covers(source: SnmpSource, sender: DialAddress): boolean {
  if (source.family === 'ipv6') return sender instanceof IPv6Address && (ipv6ToBigInt(sender) & source.mask) === source.network;
  return sender instanceof IPAddress && ((sender.toUint32() & source.mask) >>> 0) === source.network;
}

export function verdictOn(sources: readonly SnmpSource[], sender: DialAddress): SourceVerdict {
  const deciding = sources.find((source) => covers(source, sender));
  if (deciding === undefined) return 'unmatched';
  return deciding.negated === true ? 'refused' : 'admitted';
}
