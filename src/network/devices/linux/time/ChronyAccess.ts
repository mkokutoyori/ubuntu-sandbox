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

export class ChronyAccessTable {
  private entries: AccessEntry[] = [];

  clear(): void { this.entries = []; }

  apply(allowed: boolean, subnet: ChronySubnet, includingChildren: boolean): void {
    this.entries = this.entries.filter((entry) => {
      const same = entry.subnet.prefix === subnet.prefix && entry.subnet.network === subnet.network;
      if (same) return false;
      if (!includingChildren) return true;
      return !(entry.subnet.prefix > subnet.prefix
        && ((entry.subnet.network & prefixMask(subnet.prefix)) >>> 0) === subnet.network);
    });
    this.entries.push({ subnet, allowed });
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

