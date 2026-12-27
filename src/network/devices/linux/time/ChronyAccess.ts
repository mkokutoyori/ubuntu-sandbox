import type { IPAddress } from '../../../core/types';
import type { ChronyAccessTarget } from './ChronyCmdParse';

export interface ChronySubnet {
  readonly network: number;
  readonly prefix: number;
}

interface AccessEntry {
  readonly subnet: ChronySubnet;
  readonly allowed: boolean;
}

function prefixMask(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

export function chronyBadSubnet(target: ChronyAccessTarget): string | null {
  if (target.family === 'inet4' && target.bits > 32) return `Bad subnet in ${target.address}/${target.bits}`;
  if (target.family === 'inet6' && target.bits > 128) return `Bad subnet in ${target.address}/${target.bits}`;
  return null;
}

export function chronyIpv4Subnet(target: ChronyAccessTarget): ChronySubnet | null {
  if (target.family === 'unspec') return { network: 0, prefix: 0 };
  if (target.family !== 'inet4' || target.bits > 32) return null;
  return { network: (target.address.toUint32() & prefixMask(target.bits)) >>> 0, prefix: target.bits };
}

const isWithin = (inner: ChronySubnet, outer: ChronySubnet): boolean => ((inner.network & prefixMask(outer.prefix)) >>> 0) === outer.network;

export class ChronyAccessTable {
  private entries: AccessEntry[] = [];

  clear(): void { this.entries = []; }

  apply(allowed: boolean, subnet: ChronySubnet, includingChildren: boolean): void {
    this.entries = this.entries.filter((entry) => {
      const same = entry.subnet.prefix === subnet.prefix && entry.subnet.network === subnet.network;
      if (same) return false;
      if (!includingChildren) return true;
      return !(entry.subnet.prefix > subnet.prefix
        && isWithin(entry.subnet, subnet));
    });
    this.entries.push({ subnet, allowed });
  }

  isAnyAllowed(): boolean {
    return this.entries.some(({ subnet, allowed }) => {
      if (!allowed) return false;
      const within = this.entries.filter((other) => other.subnet.prefix > subnet.prefix && isWithin(other.subnet, subnet));
      const widest = within.filter((entry) => !within.some((other) => other.subnet.prefix < entry.subnet.prefix && isWithin(entry.subnet, other.subnet)));
      return widest.reduce((total, entry) => total + 2 ** (32 - entry.subnet.prefix), 0) < 2 ** (32 - subnet.prefix);
    });
  }

  isAllowed(address: IPAddress): boolean {
    const value = address.toUint32();
    let best: AccessEntry | null = null;
    for (const entry of this.entries) {
      if (((value & prefixMask(entry.subnet.prefix)) >>> 0) !== entry.subnet.network) continue;
      if (best === null || entry.subnet.prefix >= best.subnet.prefix) best = entry;
    }
    return best?.allowed ?? false;
  }
}

