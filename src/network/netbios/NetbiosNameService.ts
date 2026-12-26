import { IPAddress, MACAddress } from '@/network/core/types';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import type { UDPPacket } from '@/network/core/types';
import { decodeNetbiosPacket, encodeNetbiosPacket, netbiosNameOf, type NetbiosName, type NetbiosPacket } from './NetbiosNamePacket';

export const NETBIOS_NAME_PORT = 137;
export const NETBIOS_DATAGRAM_PORT = 138;
export const SUFFIX_WORKSTATION = 0x00;
export const SUFFIX_DOMAIN_CONTROLLERS = 0x1c;
export const SUFFIX_FILE_SERVER = 0x20;

export interface NetbiosInterface {
  readonly address: IPAddress;
  readonly broadcast: IPAddress;
  readonly mac: MACAddress;
}

interface Delivery {
  readonly sourceIP: { toString(): string };
  readonly udp: UDPPacket;
}

export interface NetbiosHost {
  names(): readonly NetbiosName[];
  interfaces(): readonly NetbiosInterface[];
  bind(address: IPAddress, port: number, listener: (delivery: Delivery) => void, identity: ListenerIdentity): void;
  unbind(address: IPAddress, port: number): void;
  send(from: IPAddress, to: IPAddress, port: number, payload: Uint8Array): void;
}

export interface NetbiosNodeStatus {
  readonly names: readonly NetbiosName[];
  readonly mac: MACAddress;
}

type NetbiosQuery = Extract<NetbiosPacket, { kind: 'name-query' | 'status-query' }>;

export class NetbiosNameService {
  private bound: readonly IPAddress[] = [];
  private transaction = 0;
  private readonly waiting = new Map<number, (answer: NetbiosPacket) => void>();

  constructor(private readonly host: NetbiosHost) {}

  open(identity: ListenerIdentity): void {
    const wanted = this.host.interfaces().map(({ address }) => address);
    const holds = (list: readonly IPAddress[], one: IPAddress): boolean => list.some((address) => address.equals(one));
    this.release(this.bound.filter((address) => !holds(wanted, address)));
    for (const address of wanted) {
      if (holds(this.bound, address)) continue;
      this.host.bind(address, NETBIOS_NAME_PORT, (delivery) => this.receive(address, delivery), identity);
      this.host.bind(address, NETBIOS_DATAGRAM_PORT, () => undefined, identity);
      this.bound = [...this.bound, address];
    }
  }

  close(): void {
    this.release(this.bound);
  }

  status(from: IPAddress, target: IPAddress): NetbiosNodeStatus | null {
    const answer = this.ask(from, target, { kind: 'status-query', id: this.nextTransaction() });
    return answer?.kind === 'status-answer' ? answer : null;
  }

  resolve(from: NetbiosInterface, name: string, suffix: number = SUFFIX_WORKSTATION): IPAddress | null {
    const answer = this.ask(from.address, from.broadcast, { kind: 'name-query', id: this.nextTransaction(), name, suffix });
    return answer?.kind === 'name-answer' ? answer.address : null;
  }

  private release(addresses: readonly IPAddress[]): void {
    for (const address of addresses) {
      this.host.unbind(address, NETBIOS_NAME_PORT);
      this.host.unbind(address, NETBIOS_DATAGRAM_PORT);
    }
    this.bound = this.bound.filter((address) => !addresses.includes(address));
  }

  private nextTransaction(): number {
    this.transaction = (this.transaction + 1) & 0xffff;
    return this.transaction;
  }

  private ask(from: IPAddress, target: IPAddress, query: NetbiosQuery): NetbiosPacket | null {
    if (!this.bound.some((address) => address.equals(from))) return null;
    let received: NetbiosPacket | null = null;
    this.waiting.set(query.id, (answer) => { received ??= answer; });
    this.host.send(from, target, NETBIOS_NAME_PORT, encodeNetbiosPacket(query));
    this.waiting.delete(query.id);
    return received;
  }

  private receive(address: IPAddress, { sourceIP, udp }: Delivery): void {
    if (!(udp.payload instanceof Uint8Array)) return;
    const packet = decodeNetbiosPacket(udp.payload);
    if (packet === null) return;
    if (packet.kind === 'name-answer' || packet.kind === 'status-answer') {
      this.waiting.get(packet.id)?.(packet);
      return;
    }
    const answer = this.answerTo(packet, address);
    if (answer !== null) this.host.send(address, new IPAddress(sourceIP.toString()), udp.sourcePort, encodeNetbiosPacket(answer));
  }

  private answerTo(query: NetbiosQuery, address: IPAddress): NetbiosPacket | null {
    if (query.kind === 'status-query') {
      const mac = this.host.interfaces().find((one) => one.address.equals(address))?.mac;
      return mac === undefined ? null : { kind: 'status-answer', id: query.id, names: this.host.names(), mac };
    }
    const owned = this.host.names().some(({ name, suffix, group }) => !group && netbiosNameOf(name) === query.name && suffix === query.suffix);
    return owned ? { kind: 'name-answer', id: query.id, name: query.name, suffix: query.suffix, address } : null;
  }
}
