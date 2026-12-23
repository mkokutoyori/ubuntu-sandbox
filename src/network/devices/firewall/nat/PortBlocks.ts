import { poolAddressAt, poolAddressCount, type IpPool, type PoolAllocation, type PoolAllocationRequest } from './IpPool';

export const FIRST_POOL_PORT = 5117;
export const LAST_POOL_PORT = 65533;

export interface PortBlockView {
  readonly user: string;
  readonly address: string;
  readonly firstPort: number;
  readonly lastPort: number;
  readonly index: number;
  readonly sessions: number;
}

interface HeldBlock {
  readonly user: string;
  readonly address: string;
  readonly index: number;
  readonly ports: Map<number, number>;
  idleSince: number;
}

export function blocksPerAddress(pool: IpPool): number {
  return Math.max(0, Math.floor((pool.endPort - pool.startPort + 1) / pool.blockSize));
}

export class PortBlockTable {
  private held: HeldBlock[] = [];
  private allocations = 0;
  private reuses = 0;

  constructor(private readonly pool: IpPool, private readonly now: () => number) {}

  allocate(request: PoolAllocationRequest): PoolAllocation | null {
    this.expire();
    const owned = this.held.filter(block => block.user === request.sourceIP);
    if (this.quotaReached(owned, request.protocol)) return null;
    for (const block of owned) {
      const port = this.freePortOf(block, request.sourcePort);
      if (port === null) continue;
      if (!request.simulated) {
        if (block.ports.size === 0) this.reuses++;
        block.ports.set(port, request.protocol);
      }
      return Object.freeze({ address: block.address, port });
    }
    if (owned.length >= this.pool.blocksPerUser) return null;

    const block = this.reserve(request.sourceIP);
    const port = block === null ? null : this.freePortOf(block, request.sourcePort);
    if (block === null || port === null) return null;
    if (!request.simulated) {
      block.ports.set(port, request.protocol);
      this.held.push(block);
      this.allocations++;
    }
    return Object.freeze({ address: block.address, port });
  }

  release(allocation: PoolAllocation): void {
    const block = this.held.find(candidate =>
      candidate.address === allocation.address && candidate.ports.has(allocation.port));
    if (block === undefined) return;
    block.ports.delete(allocation.port);
    if (block.ports.size === 0) block.idleSince = this.now();
  }

  blocks(): readonly PortBlockView[] {
    this.expire();
    return this.held.map(block => {
      const firstPort = this.firstPortOf(block.index);
      return {
        user: block.user, address: block.address, index: block.index,
        firstPort, lastPort: firstPort + this.pool.blockSize - 1, sessions: block.ports.size,
      };
    });
  }

  counters(): { readonly allocations: number; readonly reuses: number } {
    return { allocations: this.allocations, reuses: this.reuses };
  }

  private expire(): void {
    const deadline = this.now() - this.pool.pbaTimeout * 1000;
    this.held = this.held.filter(block => block.ports.size > 0 || block.idleSince > deadline);
  }

  private quotaReached(owned: readonly HeldBlock[], protocol: number): boolean {
    const quota = this.pool.sessionQuotas.get(protocol) ?? 0;
    if (quota === 0) return false;
    const open = owned.reduce((total, block) => total + [...block.ports.values()].filter(used => used === protocol).length, 0);
    return open >= quota;
  }

  private firstPortOf(index: number): number { return this.pool.startPort + index * this.pool.blockSize; }

  private freePortOf(block: HeldBlock, wanted: number): number | null {
    const first = this.firstPortOf(block.index);
    for (let step = 0; step < this.pool.blockSize; step++) {
      const port = first + ((wanted + step) % this.pool.blockSize);
      if (!block.ports.has(port)) return port;
    }
    return null;
  }

  private reserve(user: string): HeldBlock | null {
    const reserved = new Set(this.held.map(block => `${block.address}:${block.index}`));
    for (let at = 0; at < poolAddressCount(this.pool); at++) {
      const address = poolAddressAt(this.pool, at);
      if (address === null) continue;
      for (let index = 0; index < blocksPerAddress(this.pool); index++) {
        if (reserved.has(`${address}:${index}`)) continue;
        return { user, address, index, ports: new Map(), idleSince: this.now() };
      }
    }
    return null;
  }
}
