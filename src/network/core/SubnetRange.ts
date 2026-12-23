import { IPAddress, SubnetMask } from './types';

export function isSubnetRange(low: bigint, high: bigint): boolean {
  const size = high - low + 1n;
  return size > 0n && (size & (size - 1n)) === 0n && low % size === 0n;
}

export function prefixLengthSpanning(low: bigint, high: bigint, addressBits: number): number {
  return addressBits - ((high - low + 1n).toString(2).length - 1);
}

export function subnetSpanning(first: string, last: string): { network: string; mask: string } | null {
  const low = IPAddress.tryParse(first)?.toUint32();
  const high = IPAddress.tryParse(last)?.toUint32();
  if (low === undefined || high === undefined || !isSubnetRange(BigInt(low), BigInt(high))) return null;
  return { network: first, mask: SubnetMask.fromCIDR(prefixLengthSpanning(BigInt(low), BigInt(high), 32)).toString() };
}
