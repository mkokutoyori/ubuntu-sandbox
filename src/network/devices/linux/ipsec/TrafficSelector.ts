import { IPAddress, SubnetMask } from '../../../core/types';
import type { SATrafficSelector } from '../../../ipsec/IPSecTypes';
import { ANY_SELECTOR, type XfrmSelector } from '../xfrm/XfrmTypes';

function prefixOfWildcard(wildcard: string): number {
  if (wildcard === '') return 32;
  const mask = wildcard.split('.').map(octet => 255 - Number(octet)).join('.');
  return new SubnetMask(mask).toCIDR();
}

export class TrafficSelector {
  private constructor(readonly network: IPAddress, readonly mask: SubnetMask) {}

  static parse(text: string): TrafficSelector | null {
    const [address, bits] = text.trim().replace(/\[[^\]]*\]$/, '').split('/');
    if (!IPAddress.isValid(address)) return null;
    const prefix = bits === undefined ? 32 : Number.parseInt(bits, 10);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
    const mask = SubnetMask.fromCIDR(prefix);
    return new TrafficSelector(new IPAddress(address).networkAddress(mask), mask);
  }

  static host(address: IPAddress): TrafficSelector {
    return new TrafficSelector(address, SubnetMask.fromCIDR(32));
  }

  static ofSide(address: string, wildcard: string): TrafficSelector {
    if (address === '') return new TrafficSelector(new IPAddress('0.0.0.0'), SubnetMask.fromCIDR(0));
    const mask = SubnetMask.fromCIDR(prefixOfWildcard(wildcard));
    return new TrafficSelector(new IPAddress(address).networkAddress(mask), mask);
  }

  static localOf(selector: SATrafficSelector): TrafficSelector {
    return TrafficSelector.ofSide(selector.srcAddress, selector.srcWildcard);
  }

  static remoteOf(selector: SATrafficSelector): TrafficSelector {
    return TrafficSelector.ofSide(selector.dstAddress, selector.dstWildcard);
  }

  get prefix(): number {
    return this.mask.toCIDR();
  }

  contains(address: IPAddress): boolean {
    return address.networkAddress(this.mask).equals(this.network);
  }

  covers(other: TrafficSelector): boolean {
    return other.prefix >= this.prefix && this.contains(other.network);
  }

  narrowedTo(negotiated: TrafficSelector): TrafficSelector {
    return this.covers(negotiated) ? negotiated : this;
  }

  wildcard(): string {
    return this.mask.toString().split('.').map(octet => 255 - Number(octet)).join('.');
  }

  toString(): string {
    return `${this.network}/${this.prefix}`;
  }
}

export function xfrmSelectorOf(source: TrafficSelector, destination: TrafficSelector): XfrmSelector {
  return {
    ...ANY_SELECTOR, source: source.network, sourcePrefix: source.prefix,
    destination: destination.network, destinationPrefix: destination.prefix,
  };
}
