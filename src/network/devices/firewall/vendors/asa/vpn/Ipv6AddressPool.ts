import { ipv6FromBigInt, ipv6ToBigInt } from '@/network/core/Ipv6Arithmetic';
import { IPv6Address } from '@/network/core/types';

export const IPV6_POOL_CEILING = 16384;

const PREFIXED = /^(\S+)\/(\d{1,3})$/;

export class Ipv6AddressPool {
  private constructor(readonly first: IPv6Address, readonly prefixLength: number, readonly size: number) {}

  static read(address: string, count: string): Ipv6AddressPool | undefined {
    const [, text, length] = PREFIXED.exec(address) ?? [];
    const first = text === undefined ? null : IPv6Address.tryParse(text);
    const size = /^\d{1,5}$/.test(count) ? Number(count) : 0;
    return first === null || Number(length) > 128 || size < 1 || size > IPV6_POOL_CEILING ? undefined : new Ipv6AddressPool(first, Number(length), size);
  }

  static leaseName(name: string): string { return `ipv6 ${name}`; }

  *addresses(): Iterable<string> {
    const start = ipv6ToBigInt(this.first);
    for (let at = 0; at < this.size; at++) yield ipv6FromBigInt(start + BigInt(at)).toString();
  }

  toString(): string { return `${this.first}/${this.prefixLength} ${this.size}`; }
}
