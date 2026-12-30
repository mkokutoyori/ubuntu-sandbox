import { tryIpToUint32, uint32ToIp } from '../../../core/ip';

export interface AddressSpan { readonly from: number; readonly to: number }

export class AddressSet {
  static readonly EVERYTHING = new AddressSet([{ from: 0, to: 0xffffffff }]);

  readonly size: number;

  constructor(readonly spans: readonly AddressSpan[]) {
    this.size = spans.reduce((total, span) => total + span.to - span.from + 1, 0);
  }

  static of(first: string, last = first): AddressSet {
    const from = tryIpToUint32(first);
    const to = tryIpToUint32(last);
    return new AddressSet(from === null || to === null || to < from ? [] : [{ from, to }]);
  }

  static subnet(network: string, mask: string): AddressSet {
    const base = tryIpToUint32(network);
    const bits = tryIpToUint32(mask);
    if (base === null || bits === null) return new AddressSet([]);
    const from = (base & bits) >>> 0;
    return new AddressSet([{ from, to: (from | ~bits) >>> 0 }]);
  }

  static sized(first: string, size: number): AddressSet {
    const from = tryIpToUint32(first);
    return new AddressSet(from === null || size === 0 ? [] : [{ from, to: from + size - 1 }]);
  }

  static union(sets: readonly AddressSet[]): AddressSet { return new AddressSet(sets.flatMap((set) => set.spans)); }

  get everything(): boolean { return this.size === 2 ** 32; }

  get lowest(): number { return Math.min(...this.spans.map((span) => span.from)); }

  indexOf(address: string): number | undefined {
    const value = tryIpToUint32(address);
    if (value === null) return undefined;
    let before = 0;
    for (const { from, to } of this.spans) {
      if (value >= from && value <= to) return before + value - from;
      before += to - from + 1;
    }
    return undefined;
  }

  has(address: string): boolean { return this.indexOf(address) !== undefined; }

  at(index: number): string | undefined {
    if (this.size === 0) return undefined;
    let left = index % this.size;
    for (const { from, to } of this.spans) {
      const length = to - from + 1;
      if (left < length) return uint32ToIp((from + left) >>> 0);
      left -= length;
    }
    return undefined;
  }

  meets(other: AddressSet): boolean {
    return this.spans.some((mine) => other.spans.some((theirs) => mine.from <= theirs.to && theirs.from <= mine.to));
  }

  counterpart(address: string, other: AddressSet): string | undefined {
    const index = this.indexOf(address);
    if (index === undefined) return undefined;
    return this.everything && other.everything ? address : other.at(index);
  }
}
