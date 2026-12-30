import { IPAddress, SubnetMask } from '../../../core/types';
import type { SATrafficSelector } from '../../../ipsec/IPSecTypes';
import { selectorPairs } from '../../../ipsec/SelectorPairs';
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

  wildcard(): string {
    return this.mask.toString().split('.').map(octet => 255 - Number(octet)).join('.');
  }

  toString(): string {
    return `${this.network}/${this.prefix}`;
  }
}

export class SelectorList {
  private constructor(readonly selectors: readonly TrafficSelector[]) {}

  static of(selectors: readonly TrafficSelector[]): SelectorList {
    return new SelectorList(selectors.filter((selector, index) => !selectors.some((other, position) =>
      other.covers(selector) && (!selector.covers(other) || position < index))));
  }

  static parse(text: string): SelectorList | null {
    const selectors = text.split(',').map(part => TrafficSelector.parse(part));
    return selectors.some(selector => selector === null) ? null : SelectorList.of(selectors.filter(selector => selector !== null));
  }

  static host(address: IPAddress): SelectorList {
    return new SelectorList([TrafficSelector.host(address)]);
  }

  static localOf(selector: SATrafficSelector): SelectorList {
    return SelectorList.of(selectorPairs(selector).map(pair => TrafficSelector.localOf(pair)));
  }

  static remoteOf(selector: SATrafficSelector): SelectorList {
    return SelectorList.of(selectorPairs(selector).map(pair => TrafficSelector.remoteOf(pair)));
  }

  get first(): TrafficSelector {
    return this.selectors[0];
  }

  contains(address: IPAddress): boolean {
    return this.selectors.some(selector => selector.contains(address));
  }

  narrowedTo(negotiated: SelectorList): SelectorList {
    const common = this.selectors.flatMap(own => negotiated.selectors.flatMap(other =>
      (own.covers(other) ? [other] : other.covers(own) ? [own] : [])));
    return common.length === 0 ? this : SelectorList.of(common);
  }

  meets(negotiated: SelectorList): boolean {
    return negotiated.selectors.every(other => this.selectors.some(own => own.covers(other)));
  }

  toString(): string {
    return this.selectors.join(' ');
  }
}

export function pairsBetween(local: SelectorList, remote: SelectorList): { readonly local: TrafficSelector; readonly remote: TrafficSelector }[] {
  return local.selectors.flatMap(own => remote.selectors.map(other => ({ local: own, remote: other })));
}

export function xfrmSelectorOf(source: TrafficSelector, destination: TrafficSelector): XfrmSelector {
  return {
    ...ANY_SELECTOR, source: source.network, sourcePrefix: source.prefix,
    destination: destination.network, destinationPrefix: destination.prefix,
  };
}
