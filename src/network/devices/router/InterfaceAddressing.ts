import { isMulticastIpv4, isValidSubnetMask } from '../../core/ip';
import type { IPAddress, SubnetMask } from '../../core/types';

const HOST_ROLE_PREFIX_LIMIT = 30;

export interface AddressedInterface {
  readonly name: string;
  readonly address: IPAddress;
  readonly mask: SubnetMask;
}

export interface AddressOverlap {
  readonly network: IPAddress;
  readonly interfaceName: string;
}

export function hostAddressProblem(address: IPAddress, mask: SubnetMask): string | null {
  if (isMulticastIpv4(address.toString())) return `Not a valid host address - ${address}`;
  if (!isValidSubnetMask(mask.toString())) {
    return `Bad mask 0x${mask.toUint32().toString(16).toUpperCase().padStart(8, '0')} for address ${address}`;
  }
  const length = mask.toCIDR();
  const namesTheNetwork = address.equals(address.networkAddress(mask)) || address.equals(address.broadcastAddress(mask));
  return length <= HOST_ROLE_PREFIX_LIMIT && namesTheNetwork ? `Bad mask /${length} for address ${address}` : null;
}

export function findAddressOverlap(
  address: IPAddress, mask: SubnetMask, others: readonly AddressedInterface[],
): AddressOverlap | null {
  const lowest = others
    .filter((other) => address.isInSameSubnet(other.address, mask.toCIDR() < other.mask.toCIDR() ? mask : other.mask))
    .sort((a, b) => a.address.networkAddress(a.mask).toUint32() - b.address.networkAddress(b.mask).toUint32())[0];
  return lowest === undefined ? null : { network: address.networkAddress(mask), interfaceName: lowest.name };
}

export const overlapText = ({ network, interfaceName }: AddressOverlap): string => `% ${network} overlaps with ${interfaceName}`;
