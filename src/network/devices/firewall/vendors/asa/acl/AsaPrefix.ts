import { cidrPrefixLength, networkAddress } from '@/network/core/ip';
import { IPv6Address, SubnetMask } from '@/network/core/types';
import type { Ospf6Prefix } from '../../../routing/DynamicRoutingTypes';

export type AsaPrefixFamily = 'ipv4' | 'ipv6';

export const PREFIX_BITS: Readonly<Record<AsaPrefixFamily, number>> = { ipv4: 32, ipv6: 128 };

export const PREFIX_LIST_WORDS: Readonly<Record<AsaPrefixFamily, string>> = { ipv4: 'prefix-list', ipv6: 'ipv6 prefix-list' };

export function networkOfLength(family: AsaPrefixFamily, address: string, length: number): string {
  return family === 'ipv6' ? new IPv6Address(address).getNetworkPrefix(length).toString() : networkAddress(address, SubnetMask.fromCIDR(length).toString());
}

export function prefixTyped(word: string, family: AsaPrefixFamily): Ospf6Prefix | undefined {
  const prefixLength = cidrPrefixLength(word, family === 'ipv6');
  return prefixLength === null ? undefined : { network: networkOfLength(family, word.slice(0, word.lastIndexOf('/')), prefixLength), prefixLength };
}
