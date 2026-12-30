import type { AddressSet } from './AddressSpan';

export type SlotKind = 'address' | 'port';

export interface TranslationSlot {
  readonly key: string;
  readonly ruleId: string;
  readonly kind: SlotKind;
  readonly protocol: number;
  readonly realInterface: string;
  readonly mappedInterface: string;
  readonly realAddress: string;
  readonly realPort: number;
  readonly mappedAddress: string;
  readonly mappedPort: number;
  readonly extendedTo?: string;
  readonly idleSec: number;
  readonly createdAt: number;
  holders: number;
  lastUsedAt: number;
}

export interface PortPlan {
  readonly pool: AddressSet;
  readonly roundRobin: boolean;
  readonly lowest: number;
  readonly extendedTo?: string;
}

export interface SlotRequest {
  readonly ruleId: string;
  readonly protocol: number;
  readonly realInterface: string;
  readonly mappedInterface: string;
  readonly realAddress: string;
  readonly realPort: number;
  readonly idleSec: number;
}

const HIGHEST_PORT = 65535;

export interface SlotWatcher {
  created(slot: TranslationSlot): void;
  idle(slot: TranslationSlot): void;
  dropped(slot: TranslationSlot): void;
}

export class TranslationSlots {
  private readonly byReal = new Map<string, TranslationSlot>();
  private readonly takenPorts = new Map<string, Set<number>>();
  private readonly nextAddress = new Map<string, number>();
  private peak = 0;

  constructor(private readonly now: () => number, private readonly watcher?: SlotWatcher) {}

  get mostUsed(): number { return this.peak; }

  all(): readonly TranslationSlot[] {
    this.expire();
    return [...this.byReal.values()];
  }

  slot(key: string): TranslationSlot | undefined { return this.byReal.get(key); }

  boundTo(address: string, mappedInterface: string): TranslationSlot | undefined {
    return this.all().find((slot) => slot.kind === 'address' && slot.mappedAddress === address && slot.mappedInterface === mappedInterface);
  }

  claimAddress(request: SlotRequest, pool: AddressSet, simulated: boolean): TranslationSlot | undefined {
    this.expire();
    const key = `${request.ruleId}|${request.realAddress}`;
    const known = this.byReal.get(key);
    if (known !== undefined) return known;
    const taken = new Set([...this.byReal.values()].filter((slot) => slot.kind === 'address').map((slot) => slot.mappedAddress));
    for (let index = 0; index < pool.size; index++) {
      const mappedAddress = pool.at(index)!;
      if (!taken.has(mappedAddress)) return this.keep({ ...request, key, kind: 'address', mappedAddress, mappedPort: request.realPort, createdAt: this.now(), holders: 0, lastUsedAt: this.now() }, simulated);
    }
    return undefined;
  }

  claimPort(request: SlotRequest, plan: PortPlan, simulated: boolean): TranslationSlot | undefined {
    this.expire();
    const key = [request.ruleId, request.protocol, request.realAddress, request.realPort, plan.extendedTo ?? ''].join('|');
    const known = this.byReal.get(key);
    if (known !== undefined) return known;
    for (const mappedAddress of this.addressOrder(request, plan)) {
      const mappedPort = this.freePort(this.takenPorts.get(portScope(mappedAddress, request.protocol, plan.extendedTo)), request.realPort, plan.lowest);
      if (mappedPort === undefined) continue;
      if (!simulated && plan.roundRobin) this.nextAddress.set(request.ruleId, plan.pool.indexOf(mappedAddress)! + 1);
      return this.keep({ ...request, key, kind: 'port', mappedAddress, mappedPort, extendedTo: plan.extendedTo, createdAt: this.now(), holders: 0, lastUsedAt: this.now() }, simulated);
    }
    return undefined;
  }

  private *addressOrder(request: SlotRequest, { pool, roundRobin }: PortPlan): Iterable<string> {
    const sticky = roundRobin
      ? [...this.byReal.values()].find((slot) => slot.kind === 'port' && slot.ruleId === request.ruleId && slot.realAddress === request.realAddress) : undefined;
    if (sticky !== undefined) yield sticky.mappedAddress;
    const start = roundRobin ? this.nextAddress.get(request.ruleId) ?? 0 : 0;
    for (let step = 0; step < pool.size; step++) yield pool.at(start + step)!;
  }

  private freePort(taken: ReadonlySet<number> | undefined, wanted: number, lowest: number): number | undefined {
    if (wanted >= lowest && taken?.has(wanted) !== true) return wanted;
    for (let port = lowest; port <= HIGHEST_PORT; port++) if (taken?.has(port) !== true) return port;
    return undefined;
  }

  private keep(slot: TranslationSlot, simulated: boolean): TranslationSlot {
    if (simulated) return slot;
    this.byReal.set(slot.key, slot);
    if (slot.kind === 'port') {
      const scope = portScope(slot.mappedAddress, slot.protocol, slot.extendedTo);
      const taken = this.takenPorts.get(scope) ?? new Set<number>();
      taken.add(slot.mappedPort);
      this.takenPorts.set(scope, taken);
    }
    this.peak = Math.max(this.peak, this.byReal.size);
    this.watcher?.created(slot);
    return slot;
  }

  adopt(slot: TranslationSlot): void {
    if (!this.byReal.has(slot.key)) this.keep({ ...slot, holders: 0, lastUsedAt: this.now() }, false);
  }

  hold(key: string): void {
    const slot = this.byReal.get(key);
    if (slot === undefined) return;
    slot.holders++;
    slot.lastUsedAt = this.now();
  }

  letGo(key: string): void {
    const slot = this.byReal.get(key);
    if (slot === undefined) return;
    slot.holders = Math.max(0, slot.holders - 1);
    slot.lastUsedAt = this.now();
    if (slot.holders === 0) this.watcher?.idle(slot);
  }

  drop(slot: TranslationSlot): void {
    if (!this.byReal.delete(slot.key)) return;
    if (slot.kind === 'port') this.takenPorts.get(portScope(slot.mappedAddress, slot.protocol, slot.extendedTo))?.delete(slot.mappedPort);
    this.watcher?.dropped(slot);
  }

  private expire(): void {
    const now = this.now();
    for (const slot of [...this.byReal.values()]) if (slot.holders === 0 && now - slot.lastUsedAt >= slot.idleSec * 1000) this.drop(slot);
  }
}

function portScope(address: string, protocol: number, extendedTo: string | undefined): string {
  return `${address}|${protocol}|${extendedTo ?? ''}`;
}
