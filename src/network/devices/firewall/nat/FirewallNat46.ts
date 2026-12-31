import { computeIPv4Checksum, IPv6Address, type ICMPv6Packet, type IPAddress, type IPv4Packet, type IPv6Packet } from '@/network/core/types';
import { ipv6FromBigInt, ipv6ToBigInt } from '@/network/core/Ipv6Arithmetic';
import { IPV4_FLAG_DF } from '@/network/core/Ipv4Fragmentation';
import { translatableProtocol, type Nat64NexthopMtu } from '@/network/nat/nat64/PacketTranslation';
import { ipv4FlowOf, Nat46Translator } from '@/network/nat/nat46/Nat46Translator';
import { Nat46Vip, type Nat46Target, type Nat46VipDefinition } from '@/network/nat/nat46/Nat46Vip';
import { allocatePoolEndpoint } from '@/network/nat/nat66/Nat66Table';
import { flowKeyFromIpv6Packet, icmpv6ErrorFlowKey } from '../session/FlowKey';
import type { FirewallSession, SessionTable } from '../session/SessionTable';
import { linkCrossFamily, mirrorTcpState, nafInterface } from './CrossFamilySession';

const IPV6_HEADER_GROWTH = 20;

export interface Nat46Pool {
  readonly name: string;
  readonly from: bigint;
  readonly to: bigint;
  readonly sourceFor?: (client: IPAddress) => bigint | undefined;
}

export interface Nat46Destination extends Nat46Target {
  readonly ruleId: string;
}

export interface FirewallNat46Deps {
  readonly nexthopMtu: Nat64NexthopMtu;
  vdomOf(iface: string): string;
  sessions(vdom: string): SessionTable;
  reassemble(ingress: string, packet: IPv6Packet): IPv6Packet | null;
  sharesPoolAddresses(): boolean;
  routedToNaf4(vdom: string, address: string): boolean;
  routedToNaf6(address: IPv6Address): boolean;
  egress6(address: IPv6Address): string | undefined;
  injectIpv6(packet: IPv6Packet): void;
  receiveIpv4(iface: string, packet: IPv4Packet): void;
  refuseOversized(ingress: string, packet: IPv4Packet, mtu: number): void;
  observe(iface: string, direction: 'in' | 'out', packet: IPv4Packet | IPv6Packet): void;
  log(line: string): void;
}

export function nat46PoolRouteId(pool: string): string { return `nat46:${pool}`; }

export function nat46VipRouteId(vip: string): string { return `vip46:${vip}`; }

interface ScopedVip { readonly vdom: string; readonly vip: Nat46Vip; readonly ruleId: string }
interface ScopedPool { readonly vdom: string; readonly pool: Nat46Pool }

const scoped = (vdom: string, name: string): string => `${vdom} ${name}`;

function afterReassembly(packet: IPv4Packet): IPv4Packet {
  const released: IPv4Packet = { ...packet, flags: 0, headerChecksum: 0 };
  released.headerChecksum = computeIPv4Checksum(released);
  return released;
}

export class FirewallNat46 {
  private readonly vips = new Map<string, ScopedVip>();
  private readonly pools = new Map<string, ScopedPool>();
  private readonly translators = new Map<string, Nat46Translator>();

  constructor(private readonly deps: FirewallNat46Deps) {}

  setVip(vdom: string, definition: Nat46VipDefinition, ruleId: string): void {
    this.vips.set(scoped(vdom, definition.name), { vdom, vip: new Nat46Vip(definition), ruleId });
  }

  removeVip(vdom: string, name: string): void { this.vips.delete(scoped(vdom, name)); }

  setPool(vdom: string, pool: Nat46Pool): void {
    this.removePool(vdom, pool.name);
    this.pools.set(scoped(vdom, pool.name), { vdom, pool });
  }

  removePool(vdom: string, name: string): void {
    if (!this.pools.delete(scoped(vdom, name))) return;
    this.deps.sessions(vdom).clearMatching(session => session.crossFamily?.pool === nat46PoolRouteId(name));
  }

  destinationOf(ingress: string, zone: string, packet: IPv4Packet, nat44RuleId?: string): Nat46Destination | undefined {
    if (translatableProtocol(packet.protocol) === null) return undefined;
    const vdom = this.deps.vdomOf(ingress);
    const { destination } = ipv4FlowOf(packet);
    const arrival = {
      from: [ingress, zone], source: packet.sourceIP, destination: packet.destinationIP,
      protocol: packet.protocol, destinationPort: destination.port,
    };
    const found = [...this.vips.values()].find(entry => entry.vdom === vdom
      && (entry.vip.definition.followsNat44 ? entry.ruleId === nat44RuleId : nat44RuleId === undefined)
      && entry.vip.serves(arrival));
    if (found === undefined || !this.deps.sharesPoolAddresses() && !this.deps.routedToNaf4(vdom, packet.destinationIP.toString())) return undefined;
    return { ...found.vip.target(packet.destinationIP, destination.port), ruleId: found.ruleId };
  }

  egressOf(destination: Nat46Destination): string | undefined { return this.deps.egress6(destination.address); }

  nafOf(ingress: string): string { return nafInterface(this.deps.vdomOf(ingress)); }

  reserve(ingress: string, packet: IPv4Packet, destination: Nat46Destination, poolNames: readonly string[], simulated: boolean): boolean {
    const vdom = this.deps.vdomOf(ingress);
    const protocol = translatableProtocol(packet.protocol);
    if (protocol === null) return false;
    const translator = this.translatorOf(vdom);
    if (translator.sessionOf(packet) !== undefined) return true;
    const ipv4 = ipv4FlowOf(packet);
    const server = (port: number) => ({ ip: destination.address.toString(), port: protocol === 'icmp' ? port : destination.port });
    for (const name of poolNames) {
      const pool = this.pools.get(scoped(vdom, name))?.pool;
      if (pool === undefined) continue;
      const fixed = pool.sourceFor?.(packet.sourceIP);
      if (pool.sourceFor !== undefined && fixed === undefined) continue;
      const held = allocatePoolEndpoint(fixed === undefined ? pool : { from: fixed, to: fixed }, ipv4.source.port, fixed !== undefined, (address, port) =>
        translator.isFree(protocol, { source: { ip: ipv6FromBigInt(address).toString(), port }, destination: server(port) }));
      if (held === undefined) continue;
      if (simulated) return true;
      const source = { ip: ipv6FromBigInt(held.address).toString(), port: held.port };
      translator.open({ protocol, ipv4, ipv6: { source, destination: server(held.port) }, pool: name });
      return true;
    }
    return false;
  }

  deliver(ingress: string, arrived: IPv4Packet, packet: IPv4Packet, client: FirewallSession | undefined): void {
    const vdom = this.deps.vdomOf(ingress);
    const translator = this.translatorOf(vdom);
    const oversized = this.pathMtuExceeded(translator, packet);
    if (oversized !== undefined) { this.deps.refuseOversized(ingress, arrived, oversized); return; }
    const result = translator.toIpv6(packet);
    if (result.ok === false) {
      this.deps.log(`NAT46 dropped ${packet.sourceIP} -> ${packet.destinationIP} (${result.reason})`);
      return;
    }
    const naf = nafInterface(vdom);
    this.deps.observe(naf, 'out', packet);
    if (client !== undefined) this.trackServerLeg(vdom, translator, packet, result.packet[0], client);
    for (const translated of result.packet) {
      this.deps.observe(naf, 'in', translated);
      this.deps.injectIpv6(translated);
    }
  }

  forward6(ingress: string, packet: IPv6Packet, reassembled = false): boolean {
    const vdom = this.deps.vdomOf(ingress);
    if (!this.poolServes(vdom, packet.destinationIP) || (!this.deps.sharesPoolAddresses() && !this.deps.routedToNaf6(packet.destinationIP))) return false;
    if (this.deps.sharesPoolAddresses() && ((packet.payload as ICMPv6Packet | undefined)?.icmpType === 'echo-request' || !this.translatorOf(vdom).toIpv4(packet).ok)) return false;
    const whole = this.deps.reassemble(ingress, packet);
    if (whole === null) return true;
    if (whole.hopLimit <= 1) return false;
    const result = this.translatorOf(vdom).toIpv4(whole);
    if (result.ok === false) {
      this.deps.log(`NAT46 dropped ${packet.sourceIP} -> ${packet.destinationIP} (${result.reason})`);
      return true;
    }
    const sessions = this.deps.sessions(vdom);
    const held = icmpv6ErrorFlowKey(whole) === undefined ? sessions.lookup(flowKeyFromIpv6Packet(whole)) : undefined;
    if (held !== undefined) sessions.recordTraffic(held.session, held.direction, whole.payloadLength);
    const naf = nafInterface(vdom);
    this.deps.observe(naf, 'out', whole);
    this.deps.observe(naf, 'in', result.packet);
    this.deps.receiveIpv4(naf, whole === packet && !reassembled ? result.packet : afterReassembly(result.packet));
    const client = held?.session.crossFamily?.peer;
    if (held !== undefined && client !== undefined) mirrorTcpState(sessions, client, held.session);
    return true;
  }

  private pathMtuExceeded(translator: Nat46Translator, packet: IPv4Packet): number | undefined {
    if ((packet.flags & IPV4_FLAG_DF) === 0) return undefined;
    const server = translator.sessionOf(packet)?.ipv6.destination.ip;
    const mtu = server === undefined ? undefined : this.deps.nexthopMtu.ipv6(new IPv6Address(server));
    return mtu !== undefined && packet.totalLength + IPV6_HEADER_GROWTH > mtu ? mtu - IPV6_HEADER_GROWTH : undefined;
  }

  private trackServerLeg(vdom: string, translator: Nat46Translator, packet: IPv4Packet, translated: IPv6Packet, client: FirewallSession): void {
    const sessions = this.deps.sessions(vdom);
    const held = client.crossFamily?.peer;
    if (held !== undefined) { mirrorTcpState(sessions, client, held); return; }
    const session = translator.sessionOf(packet);
    if (session === undefined) return;
    const server = sessions.install(flowKeyFromIpv6Packet(translated), {
      ingressZone: '', egressZone: '', ingressInterface: nafInterface(vdom),
      egressInterface: this.deps.egress6(translated.destinationIP) ?? '',
      timeoutSec: client.timeoutSec, policyId: client.policyId, tcpState: client.tcpState,
    });
    linkCrossFamily(client, server, nat46PoolRouteId(session.pool), () => translator.close(session.protocol, session.ipv4));
  }

  private poolServes(vdom: string, address: IPv6Address): boolean {
    const value = ipv6ToBigInt(address);
    return [...this.pools.values()].some(({ vdom: owner, pool }) => owner === vdom && value >= pool.from && value <= pool.to);
  }

  private translatorOf(vdom: string): Nat46Translator {
    const existing = this.translators.get(vdom);
    if (existing !== undefined) return existing;
    const created = new Nat46Translator(this.deps.nexthopMtu);
    this.translators.set(vdom, created);
    return created;
  }
}
