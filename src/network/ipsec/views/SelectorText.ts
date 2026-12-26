import type { SATrafficSelector } from '../IPSecTypes';

export interface SelectorEnd {
  readonly address: string;
  readonly mask: string;
  readonly port: number;
}

function endOf(address: string, wildcard: string, port: number): SelectorEnd {
  if (!address || address === 'any') return { address: '0.0.0.0', mask: '0.0.0.0', port };
  const mask = wildcard
    ? wildcard.split('.').map((octet) => 255 - Number(octet)).join('.')
    : '255.255.255.255';
  return { address, mask, port };
}

export function localEnd(selector: SATrafficSelector): SelectorEnd {
  return endOf(selector.srcAddress, selector.srcWildcard, selector.srcPort);
}

export function remoteEnd(selector: SATrafficSelector): SelectorEnd {
  return endOf(selector.dstAddress, selector.dstWildcard, selector.dstPort);
}

export function lastAddressOf(end: SelectorEnd): string {
  const mask = end.mask.split('.').map(Number);
  return end.address.split('.').map((octet, i) => (Number(octet) & mask[i]) | (255 - mask[i])).join('.');
}
