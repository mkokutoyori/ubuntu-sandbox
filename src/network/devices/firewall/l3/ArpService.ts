import { simulationNowMs } from '@/network/core/SystemClock';

import type { INeighborEntry, INeighborResolver } from '../../../core/interfaces';
import { IPAddress, MACAddress, type ARPEntry, type ARPPacket } from '../../../core/types';
import type { InterfaceTable } from './InterfaceTable';

export type DuplicateAddressReport = {
  readonly address: string;
  readonly claimedBy: MACAddress;
  readonly iface: string;
  readonly operation: ARPPacket['operation'];
  readonly gratuitous: boolean;
};

export interface ArpServiceDeps {
  interfaces: InterfaceTable;
  macOf: (iface: string) => MACAddress;
  scopeOf?: (iface: string) => string;
  now?: () => number;
  agingSec?: number;
  resolveTimeoutMs?: number;
  onRequestNeeded?: (request: ARPPacket, iface: string) => void;
  onDuplicateAddress?: (report: DuplicateAddressReport) => void;
  proxyOwns?: (address: string, iface: string) => boolean;
  onCacheChanged?: () => void;
}

const DEFAULT_AGING_SEC = 14400;
const ZERO_MAC = '00:00:00:00:00:00';

const SCOPE_SEPARATOR = ' ';

export interface ScopedArpEntry {
  readonly scope: string;
  readonly address: string;
  readonly entry: ARPEntry;
}

interface PendingResolution {
  resolve: (mac: MACAddress) => void;
  reject: (error: Error) => void;
}

export class ArpService implements INeighborResolver<string> {
  private readonly cache = new Map<string, ARPEntry>();
  private readonly pending = new Map<string, PendingResolution[]>();
  private readonly deps: ArpServiceDeps;
  private readonly now: () => number;
  private agingMs: number;
  private ages = false;

  constructor(deps: ArpServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => simulationNowMs());
    this.agingMs = (deps.agingSec ?? DEFAULT_AGING_SEC) * 1000;
  }

  setAging(seconds: number): void {
    this.agingMs = seconds * 1000;
    this.ages = true;
  }

  private keyOf(address: string, iface: string): string {
    return `${this.deps.scopeOf?.(iface) ?? ''}${SCOPE_SEPARATOR}${address}`;
  }

  private held(address: string, iface?: string): ARPEntry | undefined {
    if (this.ages) this.sweep();
    if (iface !== undefined) return this.cache.get(this.keyOf(address, iface));
    return this.entries().find(candidate => candidate.address === address)?.entry;
  }

  private ownerIn(address: string, iface: string): string | undefined {
    const scope = this.deps.scopeOf?.(iface);
    return this.deps.interfaces.owningInterface(address, candidate => this.deps.scopeOf?.(candidate) === scope);
  }

  entries(scope?: string): readonly ScopedArpEntry[] {
    if (this.ages) this.sweep();
    return [...this.cache].map(([key, entry]) => {
      const cut = key.indexOf(SCOPE_SEPARATOR);
      return { scope: key.slice(0, cut), address: key.slice(cut + 1), entry };
    }).filter(candidate => scope === undefined || candidate.scope === scope);
  }

  learn(address: string, mac: MACAddress, iface: string): void {
    const existing = this.cache.get(this.keyOf(address, iface));
    if (existing?.type === 'static') return;

    this.cache.set(this.keyOf(address, iface), { mac, iface, timestamp: this.now(), type: 'dynamic' });
    this.deps.onCacheChanged?.();
    this.settle(this.keyOf(address, iface), mac);
  }

  adopt(address: string, mac: MACAddress, iface: string, ageMs: number): void {
    const key = this.keyOf(address, iface);
    if (this.cache.get(key)?.type === 'static' || this.ownerIn(address, iface) !== undefined) return;
    this.cache.set(key, { mac, iface, timestamp: this.now() - ageMs, type: 'dynamic' });
    this.deps.onCacheChanged?.();
  }

  setStatic(address: string, mac: MACAddress, iface: string): void {
    this.cache.set(this.keyOf(address, iface), { mac, iface, timestamp: this.now(), type: 'static' });
    this.deps.onCacheChanged?.();
    this.settle(this.keyOf(address, iface), mac);
  }

  removeStatic(address: string, iface: string): void {
    if (this.cache.get(this.keyOf(address, iface))?.type !== 'static') return;
    this.cache.delete(this.keyOf(address, iface));
    this.deps.onCacheChanged?.();
  }

  forget(address: string, iface: string): void {
    if (this.cache.get(this.keyOf(address, iface))?.type === 'static') return;
    if (this.cache.delete(this.keyOf(address, iface))) this.deps.onCacheChanged?.();
  }

  markFailed(address: string, iface: string): void {
    const existing = this.cache.get(this.keyOf(address, iface));
    if (existing?.type === 'static') return;

    this.cache.set(this.keyOf(address, iface), {
      mac: new MACAddress(ZERO_MAC), iface, timestamp: this.now(), type: 'failed',
    });
  }

  lookup(address: string, iface?: string): ARPEntry | undefined {
    return this.held(address, iface);
  }

  resolved(address: string, iface?: string): MACAddress | undefined {
    const entry = this.held(address, iface);
    return entry && entry.type !== 'failed' ? entry.mac : undefined;
  }

  getCache(): Map<string, INeighborEntry> {
    return new Map(this.entries().map(({ address, entry }) => [address, entry]));
  }

  clear(): void {
    this.cache.clear();
  }

  forgetLearned(): void {
    for (const [key, entry] of [...this.cache]) if (entry.type !== 'static') this.cache.delete(key);
  }

  clearInterface(iface: string): number {
    let removed = 0;
    for (const [key, entry] of [...this.cache]) {
      if (entry.iface === iface) { this.cache.delete(key); removed++; }
    }
    return removed;
  }

  sweep(): number {
    const deadline = this.now() - this.agingMs;
    let removed = 0;
    for (const [key, entry] of [...this.cache]) {
      if (entry.type !== 'static' && entry.timestamp <= deadline) {
        this.cache.delete(key);
        removed++;
      }
    }
    return removed;
  }

  handleRequest(packet: ARPPacket, iface: string): ARPPacket | undefined {
    if (this.reportsDuplicate(packet, iface)) return undefined;
    this.learn(packet.senderIP.toString(), packet.senderMAC, iface);

    const target = packet.targetIP.toString();
    if (!this.answersFor(target, iface)) return undefined;

    return {
      type: 'arp',
      operation: 'reply',
      senderMAC: this.deps.macOf(iface),
      senderIP: new IPAddress(target),
      targetMAC: packet.senderMAC,
      targetIP: packet.senderIP,
    };
  }

  answersFor(address: string, iface: string): boolean {
    if (this.ownerIn(address, iface) === this.deps.interfaces.addressHolderOf(iface)) return true;
    return this.deps.proxyOwns?.(address, iface) === true;
  }

  handleReply(packet: ARPPacket, iface: string): void {
    if (this.reportsDuplicate(packet, iface)) return;
    this.learn(packet.senderIP.toString(), packet.senderMAC, iface);
  }

  private reportsDuplicate(packet: ARPPacket, iface: string): boolean {
    const sender = packet.senderIP.toString();
    if (this.ownerIn(sender, iface) === undefined) return false;
    if (packet.senderMAC.equals(this.deps.macOf(iface))) return false;

    this.deps.onDuplicateAddress?.({
      address: sender, claimedBy: packet.senderMAC, iface,
      operation: packet.operation, gratuitous: packet.targetIP.equals(packet.senderIP),
    });
    return true;
  }

  buildRequest(targetAddress: string, iface: string): ARPPacket | undefined {
    const source = this.deps.interfaces.get(iface)?.ip;
    if (source === undefined) return undefined;

    return {
      type: 'arp',
      operation: 'request',
      senderMAC: this.deps.macOf(iface),
      senderIP: new IPAddress(source),
      targetMAC: new MACAddress(ZERO_MAC),
      targetIP: new IPAddress(targetAddress),
    };
  }

  buildGratuitous(iface: string): ARPPacket | undefined {
    const source = this.deps.interfaces.get(iface)?.ip;
    if (source === undefined) return undefined;

    return {
      type: 'arp',
      operation: 'request',
      senderMAC: this.deps.macOf(iface),
      senderIP: new IPAddress(source),
      targetMAC: new MACAddress(ZERO_MAC),
      targetIP: new IPAddress(source),
    };
  }

  resolve(address: string, iface: string): Promise<MACAddress> {
    const key = this.keyOf(address, iface);
    const cached = this.cache.get(key);
    if (cached && cached.type !== 'failed') return Promise.resolve(cached.mac);

    const request = this.buildRequest(address, iface);
    if (!request) return Promise.reject(new Error(`no source address on ${iface}`));

    return new Promise<MACAddress>((resolve, reject) => {
      const waiters = this.pending.get(key) ?? [];
      waiters.push({ resolve, reject });
      this.pending.set(key, waiters);

      this.deps.onRequestNeeded?.(request, iface);
      queueMicrotask(() => this.failIfStillPending(key, address));
    });
  }

  private failIfStillPending(key: string, address: string): void {
    const entry = this.cache.get(key);
    if (entry && entry.type !== 'failed') return;

    const waiters = this.pending.get(key);
    if (!waiters) return;

    this.pending.delete(key);
    for (const waiter of waiters) {
      waiter.reject(new Error(`ARP resolution failed for ${address}`));
    }
  }

  private settle(key: string, mac: MACAddress): void {
    const waiters = this.pending.get(key);
    if (!waiters) return;

    this.pending.delete(key);
    for (const waiter of waiters) waiter.resolve(mac);
  }
}
