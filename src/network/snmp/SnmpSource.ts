import { IPAddress, IPv6Address } from '../core/types';
import { ipv6ToBigInt } from '../core/Ipv6Arithmetic';
import type { DialAddress } from '../tcp/dial';

export type SnmpSource =
  | { readonly family: 'ipv4'; readonly network: number; readonly mask: number }
  | { readonly family: 'ipv6'; readonly network: bigint; readonly mask: bigint };

function admits(source: SnmpSource, sender: DialAddress): boolean {
  if (source.family === 'ipv6') return sender instanceof IPv6Address && (ipv6ToBigInt(sender) & source.mask) === source.network;
  return sender instanceof IPAddress && ((sender.toUint32() & source.mask) >>> 0) === source.network;
}

export function admitsSender(sources: readonly SnmpSource[], sender: DialAddress): boolean {
  return sources.some((source) => admits(source, sender));
}
