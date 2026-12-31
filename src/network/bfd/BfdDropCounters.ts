export type BfdDropReason =
  | 'invalid-ttl' | 'not-configured' | 'no-adjacency' | 'invalid-header' | 'invalid-discriminator' | 'admin-down'
  | 'auth-version' | 'auth-length' | 'auth-sequence' | 'auth-failed';

export type BfdPacketFamily = 'ipv4' | 'ipv6' | 'ipv4-multihop' | 'ipv6-multihop';

export interface BfdDropOrigin {
  readonly family: BfdPacketFamily;
  readonly iface: string;
  readonly neighborIp: string;
  readonly localDiscriminator?: number;
}

export type BfdCounterScope = Partial<Omit<BfdDropOrigin, 'family'>>;

interface DropEntry extends BfdDropOrigin {
  readonly reason: BfdDropReason;
  count: number;
}

export function concernedBy(scope: BfdCounterScope, origin: Omit<BfdDropOrigin, 'family'>): boolean {
  return (scope.iface === undefined || scope.iface === origin.iface)
    && (scope.neighborIp === undefined || scope.neighborIp === origin.neighborIp)
    && (scope.localDiscriminator === undefined || scope.localDiscriminator === origin.localDiscriminator);
}

export class BfdDropCounters {
  private readonly entries = new Map<string, DropEntry>();

  note(reason: BfdDropReason, origin: BfdDropOrigin): void {
    const key = [reason, origin.family, origin.iface, origin.neighborIp, origin.localDiscriminator ?? ''].join('|');
    const entry = this.entries.get(key);
    if (entry === undefined) this.entries.set(key, { ...origin, reason, count: 1 });
    else entry.count++;
  }

  count(reason: BfdDropReason, family: BfdPacketFamily): number {
    let total = 0;
    for (const entry of this.entries.values()) if (entry.reason === reason && entry.family === family) total += entry.count;
    return total;
  }

  clear(scope: BfdCounterScope): void {
    for (const [key, entry] of [...this.entries]) if (concernedBy(scope, entry)) this.entries.delete(key);
  }
}
