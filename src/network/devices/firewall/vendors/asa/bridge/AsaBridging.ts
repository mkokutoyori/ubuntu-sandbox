import { broadcastAddress, inSameSubnet, networkAddress } from '@/network/core/ip';
import { SubnetMask } from '@/network/core/types';
import type { ARPPacket, MACAddress } from '@/network/core/types';
import { BridgeFdb, DEFAULT_FDB_AGING_SEC } from '../../../l2/BridgeFdb';
import { BridgeGroups, bridgeInterfaceName } from '../../../l2/BridgeGroups';

export type AsaFirewallMode = 'routed' | 'transparent';
export type UnknownArp = 'flood' | 'no-flood';

export interface ReplicatedMac { readonly port: string; readonly mac: string; readonly ageMs: number }

export interface StaticBinding {
  readonly port: string;
  readonly mac: MACAddress;
}

export interface StaticNeighbour extends StaticBinding {
  readonly address: string;
}

export interface MacTableRow {
  readonly port: string;
  readonly mac: string;
  readonly kind: 'static' | 'dynamic';
  readonly secondsLeft?: number;
}

export interface LearnedMac extends MacTableRow { readonly seenAt: number }

export interface BridgeAddress {
  readonly ip: string;
  readonly mask: string;
}

export interface AsaBridgingDeps {
  now(): number;
  nameOf(port: string): string;
  addressOf(iface: string): BridgeAddress | undefined;
  staticNeighbours(): readonly StaticNeighbour[];
  log(id: string, text: string): void;
}

export const MAC_TABLE_CAPACITY = 65535;
export const TRANSPARENT_LINE = 'firewall transparent';

const GROUP_RANGES: readonly (readonly [string, string])[] = [
  ['01:00:5e:00:00:00', '01:00:5e:fe:ff:ff'], ['33:33:00:00:00:00', '33:33:ff:ff:ff:ff'],
  ['01:00:0c:cc:cc:cd', '01:00:0c:cc:cc:cd'], ['09:00:07:00:00:00', '09:00:07:ff:ff:ff'],
];

export function crossesBridge(destination: MACAddress): boolean {
  const mac = destination.toString().toLowerCase();
  return !destination.isGroup() || destination.isBroadcast() || GROUP_RANGES.some(([first, last]) => mac >= first && mac <= last);
}

export class AsaBridging {
  mode: AsaFirewallMode = 'routed';
  floodsForeignFrames = false;
  readonly groups = new BridgeGroups();
  readonly inspected = new Map<string, UnknownArp>();
  readonly unlearned = new Set<string>();
  private readonly pinned = new Map<string, StaticBinding>();
  private readonly tables = new Map<number, BridgeFdb>();
  private agingSec = DEFAULT_FDB_AGING_SEC;

  constructor(private readonly deps: AsaBridgingDeps) {}

  get agingMinutes(): number { return this.agingSec / 60; }

  get ages(): boolean { return this.agingSec !== DEFAULT_FDB_AGING_SEC; }

  age(minutes: number | undefined): void {
    this.agingSec = minutes === undefined ? DEFAULT_FDB_AGING_SEC : minutes * 60;
    for (const table of this.tables.values()) table.setAging(this.agingSec);
  }

  tableOf(group: number): BridgeFdb {
    const known = this.tables.get(group);
    if (known !== undefined) return known;
    const created = new BridgeFdb({ now: () => this.deps.now(), agingSeconds: this.agingSec });
    this.tables.set(group, created);
    return created;
  }

  pin(binding: StaticBinding): void { this.pinned.set(binding.mac.toString().toLowerCase(), binding); }

  unpin(mac: MACAddress): boolean { return this.pinned.delete(mac.toString().toLowerCase()); }

  pins(): readonly StaticBinding[] { return [...this.pinned.values()]; }

  private bindings(): readonly StaticBinding[] {
    const pinned = this.pins();
    const neighbours = this.deps.staticNeighbours().filter(({ port, mac }) => this.groups.groupOf(port) !== undefined && !pinned.some((known) => known.mac.equals(mac)));
    return [...pinned, ...neighbours];
  }

  portOf(group: number, mac: MACAddress): string | undefined {
    const bound = this.bindings().find((known) => known.mac.equals(mac));
    return bound === undefined ? this.tableOf(group).lookup(mac.toString()) : this.groups.groupOf(bound.port) === group ? bound.port : undefined;
  }

  learns(port: string, mac: MACAddress): boolean {
    const group = this.groups.groupOf(port);
    if (group === undefined) return true;
    const bound = this.bindings().find((known) => known.mac.equals(mac));
    if (bound !== undefined && bound.port !== port) {
      this.deps.log('322001', `Deny MAC address ${mac.toCiscoString()}, possible spoof attempt on interface ${this.deps.nameOf(port)}`);
      return false;
    }
    if (bound !== undefined || this.unlearned.has(port)) return true;
    const table = this.tableOf(group);
    const before = table.lookup(mac.toString());
    if (table.learn(mac.toString(), port) === 'moved' && before !== undefined) {
      this.deps.log('412001', `MAC ${mac.toCiscoString()} moved from ${this.deps.nameOf(before)} to ${this.deps.nameOf(port)}`);
    }
    return true;
  }

  refusesArp(port: string, packet: ARPPacket): boolean {
    const group = this.groups.groupOf(port);
    if (group === undefined) return false;
    return this.namesReservedAddress(group, packet) || this.failsInspection(port, packet);
  }

  private namesReservedAddress(group: number, packet: ARPPacket): boolean {
    const held = this.deps.addressOf(bridgeInterfaceName(group));
    if (held === undefined) return false;
    const reserved = [networkAddress(held.ip, held.mask), broadcastAddress(held.ip, new SubnetMask(held.mask).toCIDR())];
    return [packet.senderIP.toString(), packet.targetIP.toString()].some((address) => inSameSubnet(address, held.ip, held.mask) && reserved.includes(address));
  }

  private failsInspection(port: string, packet: ARPPacket): boolean {
    const unknown = this.inspected.get(port);
    if (unknown === undefined) return false;
    const address = packet.senderIP.toString();
    const known = this.deps.staticNeighbours();
    const bound = known.find((entry) => entry.address === address);
    if (bound !== undefined && bound.port === port && bound.mac.equals(packet.senderMAC)) return false;
    const claimed = bound !== undefined || known.some(({ mac }) => mac.equals(packet.senderMAC));
    if (!claimed && unknown === 'flood') return false;
    const sender = packet.senderMAC.toCiscoString();
    const text = `ARP inspection check failed for arp ${packet.operation === 'reply' ? 'response' : 'request'} received from host ${sender}`
      + ` on interface ${this.deps.nameOf(port)}. This host is advertising MAC Address ${sender} for IP Address ${address}, which is `;
    if (bound === undefined) this.deps.log('322003', `${text}not bound to any MAC Address`);
    else this.deps.log('322002', `${text}statically bound to MAC Address ${bound.mac.toCiscoString()}`);
    return true;
  }

  learned(): readonly LearnedMac[] {
    return this.groups.inUse().flatMap((group) => this.tableOf(group).entries())
      .map(({ port, mac, ttlSeconds, seenAt }) => ({ port, mac, kind: 'dynamic', secondsLeft: ttlSeconds, seenAt }));
  }

  adopt(learned: readonly ReplicatedMac[], gone: readonly ReplicatedMac[]): void {
    for (const { port, mac } of gone) {
      const group = this.groups.groupOf(port);
      if (group !== undefined && this.tableOf(group).lookup(mac) === port) this.tableOf(group).forget(mac);
    }
    for (const { port, mac, ageMs } of learned) {
      const group = this.groups.groupOf(port);
      if (group !== undefined) this.tableOf(group).learn(mac, port, this.deps.now() - ageMs);
    }
  }

  rows(port?: string): readonly MacTableRow[] {
    const wanted = (held: string): boolean => this.groups.groupOf(held) !== undefined && (port === undefined || held === port);
    const fixed = this.bindings().filter((binding) => wanted(binding.port));
    const learned = this.learned()
      .filter((entry) => wanted(entry.port) && !this.bindings().some(({ mac }) => mac.toString().toLowerCase() === entry.mac));
    return [
      ...fixed.map((binding): MacTableRow => ({ port: binding.port, mac: binding.mac.toString(), kind: 'static' })),
      ...learned,
    ];
  }

  forgetLearned(port?: string): void {
    for (const table of this.tables.values()) {
      if (port === undefined) table.clear();
      else table.forgetPort(port);
    }
  }

  release(port: string): void {
    this.forgetLearned(port);
    this.groups.leave(port);
  }

  forgetPort(port: string): void {
    this.inspected.delete(port);
    this.unlearned.delete(port);
    for (const [key, binding] of this.pinned) if (binding.port === port) this.pinned.delete(key);
  }

  clear(): void {
    this.groups.clear();
    this.tables.clear();
    this.pinned.clear();
    this.inspected.clear();
    this.unlearned.clear();
    this.floodsForeignFrames = false;
    this.age(undefined);
  }
}
