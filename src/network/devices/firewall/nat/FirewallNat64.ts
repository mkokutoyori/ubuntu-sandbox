import {
  computeIPv4Checksum, IP_PROTO_ICMP, type IPv4Packet, type IPv6Address, type IPv6Packet,
} from '@/network/core/types';
import { decrementForForwarding } from '@/network/layers/internet/InternetLayer';
import { Nat64Translator, type Nat64SourcePool } from '@/network/nat/nat64/Nat64Translator';
import type { Nat64NexthopMtu, Nat64Protocol } from '@/network/nat/nat64/PacketTranslation';
import { Nat64Vip, type Nat64VipDefinition } from '@/network/nat/nat64/Nat64Vip';
import type { AdmittedFlow } from '../l3/FirewallIpv6';
import type { SecurityRule } from '../model/SecurityRule';
import { flowKeyFromIpv6Packet, flowKeyFromPacket, icmpv6ErrorFlowKey, protocolOfIpv6 } from '../session/FlowKey';
import type { SessionTable } from '../session/SessionTable';
import { linkCrossFamily, mirrorTcpState, nafInterface } from './CrossFamilySession';
import { poolContains, type IpPool, type IpPoolAllocator } from './IpPool';

export interface TranslatedLeg {
  readonly policyEgress: string;
  readonly sessionEgress: string;
  readonly natRuleId: string;
  readonly policyDestination?: string;
}

export interface FirewallNat64Deps {
  readonly nexthopMtu: Nat64NexthopMtu;
  vdomOf(iface: string): string;
  vdoms(): readonly string[];
  allocator(vdom: string): IpPoolAllocator;
  sessions(vdom: string): SessionTable;
  reassemble(ingress: string, packet: IPv6Packet): IPv6Packet | null;
  admit(ingress: string, packet: IPv6Packet, leg: TranslatedLeg): AdmittedFlow | null;
  servedByNaf(destination: IPv6Address, ingress: string): boolean;
  sharesPoolAddresses(): boolean;
  poolsFor(vdom: string, ingress: string, packet: IPv6Packet, rule: SecurityRule): readonly string[];
  routeOf(vdom: string, target: string): { iface: string; nextHop?: string } | undefined;
  forward(iface: string, packet: IPv4Packet, nextHop?: string): void;
  injectIpv6(packet: IPv6Packet): void;
  observe(iface: string, direction: 'in' | 'out', packet: IPv4Packet | IPv6Packet): void;
  now(): number;
  log(line: string): void;
}

const PROTOCOLS: Readonly<Record<number, Nat64Protocol>> = Object.freeze({ 1: 'icmp', 6: 'tcp', 17: 'udp' });

const PROTOCOL_NUMBERS: Readonly<Record<Nat64Protocol, number>> = Object.freeze({ icmp: 1, tcp: 6, udp: 17 });

function poolKey(vdom: string, pool: string): string { return `${vdom} ${pool}`; }

interface TranslatedPacket {
  readonly packet: IPv4Packet;
  readonly pool: string;
}

function carried(translator: Nat64Translator, vip: Nat64Vip, packet: IPv6Packet, pool: string): TranslatedPacket | null {
  const result = translator.translate6to4({ ...packet, hopLimit: packet.hopLimit - 1 }, vip);
  return result.ok ? { packet: result.packet, pool } : null;
}

function fragmentable(packet: IPv4Packet): IPv4Packet {
  const released: IPv4Packet = { ...packet, flags: 0, headerChecksum: 0 };
  released.headerChecksum = computeIPv4Checksum(released);
  return released;
}

export function nat64RuleId(vip: string): string { return `vip64:${vip}`; }

export function nat64RouteId(pool: string): string { return `nat64:${pool}`; }

export class FirewallNat64 {
  private readonly vips = new Map<string, Nat64Vip>();
  private readonly ruleIds = new Map<string, string>();
  private readonly translators = new Map<string, Nat64Translator>();

  constructor(private readonly deps: FirewallNat64Deps) {}

  setVip(definition: Nat64VipDefinition, ruleId: string): void {
    this.vips.set(definition.name, new Nat64Vip(definition));
    this.ruleIds.set(definition.name, ruleId);
  }

  removeVip(name: string): void { this.vips.delete(name); }

  forgetPool(vdom: string, pool: string): void {
    this.translators.delete(poolKey(vdom, pool));
    this.deps.sessions(vdom).clearMatching(session => session.crossFamily?.pool === pool);
  }

  forward6(ingress: string, packet: IPv6Packet, reassembled = false): boolean {
    if (this.vipServing(packet, true) === undefined || !this.deps.servedByNaf(packet.destinationIP, ingress)) return false;
    const whole = this.deps.reassemble(ingress, packet);
    if (whole === null) return true;
    if (whole.hopLimit <= 1) return false;
    const vdom = this.deps.vdomOf(ingress);
    if (icmpv6ErrorFlowKey(whole) !== undefined) return this.relayError6(vdom, whole);

    const vip = this.vipServing(whole, false);
    if (vip === undefined) return false;
    const target = vip.extract(whole.destinationIP);
    if (target === null) return this.drop(whole, 'outside-the-virtual-ip');
    const egress = this.deps.routeOf(vdom, target.toString());
    if (egress === undefined) return this.drop(whole, 'no-route');
    const naf = nafInterface(vdom);
    const settled = this.translateSettled(vdom, vip, whole);
    const admitted = this.deps.admit(ingress, whole, {
      policyEgress: egress.iface, sessionEgress: naf, natRuleId: this.ruleIds.get(vip.name) ?? nat64RuleId(vip.name), ...(this.deps.sharesPoolAddresses() ? { policyDestination: target.toString() } : {}),
    });
    if (admitted === null) return this.drop(whole, 'policy');

    const { rule } = admitted;
    const translated = settled ?? (rule === undefined ? null
      : this.translateNew(vdom, vip, whole, rule, this.deps.poolsFor(vdom, ingress, whole, rule)));
    if (translated === null) {
      this.deps.sessions(vdom).close(admitted.session, 'policy-change');
      return this.drop(whole, 'no-nat64-pool');
    }
    this.deps.observe(naf, 'out', whole);
    this.deps.observe(naf, 'in', translated.packet);
    this.trackIpv4Leg(vdom, translated.packet, egress.iface, translated.pool, admitted);
    this.deps.forward(egress.iface, whole === packet && !reassembled ? translated.packet : fragmentable(translated.packet), egress.nextHop);
    return true;
  }

  forward4(packet: IPv4Packet): boolean {
    const target = packet.destinationIP.toString();
    const owner = this.poolOwning(target);
    if (owner === undefined) return false;
    const hop = decrementForForwarding(packet);
    if (hop.kind !== 'forward') return !this.deps.sharesPoolAddresses();
    const naf = nafInterface(owner.vdom);
    const result = this.translators.get(poolKey(owner.vdom, owner.pool.name))?.translate4to6Fitted(hop.packet);
    if (this.deps.sharesPoolAddresses() && result?.ok !== true) return false;
    if (result === undefined || result.ok === false) {
      const reason = result !== undefined && result.ok === false ? result.reason : 'no-binding';
      this.deps.log(`NAT64 dropped ${packet.sourceIP} -> ${packet.destinationIP} (${reason})`);
      return true;
    }
    const sessions = this.deps.sessions(owner.vdom);
    const held = sessions.lookup(flowKeyFromPacket(packet));
    if (held !== undefined) sessions.recordTraffic(held.session, held.direction, packet.totalLength);
    this.deps.observe(naf, 'out', hop.packet);
    for (const translated of result.packet) {
      this.deps.observe(naf, 'in', translated);
      this.deps.injectIpv6(translated);
    }
    const client = held?.session.crossFamily?.peer;
    if (held !== undefined && client !== undefined) mirrorTcpState(sessions, client, held.session);
    return true;
  }

  private vipServing(packet: IPv6Packet, anyPort: boolean): Nat64Vip | undefined {
    if (anyPort) return [...this.vips.values()].find(vip => vip.contains(packet.destinationIP));
    const flow = flowKeyFromIpv6Packet(packet);
    return [...this.vips.values()].find(vip =>
      vip.admits(packet.sourceIP, packet.destinationIP, protocolOfIpv6(packet), flow.destPort));
  }

  private relayError6(vdom: string, packet: IPv6Packet): boolean {
    for (const [key, translator] of this.translators) {
      if (!key.startsWith(`${vdom} `)) continue;
      const vip = this.vipServing(packet, true);
      const result = vip === undefined ? undefined : translator.translate6to4({ ...packet, hopLimit: packet.hopLimit - 1 }, vip);
      if (result === undefined || result.ok === false) continue;
      const egress = this.deps.routeOf(vdom, result.packet.destinationIP.toString());
      if (egress === undefined) return this.drop(packet, 'no-route');
      this.deps.forward(egress.iface, result.packet, egress.nextHop);
      return true;
    }
    return this.drop(packet, 'no-binding');
  }

  private translateSettled(vdom: string, vip: Nat64Vip, packet: IPv6Packet): TranslatedPacket | null {
    const pool = this.deps.sessions(vdom).lookup(flowKeyFromIpv6Packet(packet))?.session.crossFamily?.pool;
    const translator = pool === undefined ? undefined : this.translators.get(poolKey(vdom, pool));
    return pool === undefined || translator === undefined ? null : carried(translator, vip, packet, pool);
  }

  private translateNew(vdom: string, vip: Nat64Vip, packet: IPv6Packet, rule: SecurityRule, pools: readonly string[]): TranslatedPacket | null {
    for (const name of pools) {
      const pool = this.deps.allocator(vdom).get(name);
      if (pool === undefined || !pool.nat64) continue;
      const translated = carried(this.translatorFor(vdom, pool, rule.fixedPort === true), vip, packet, name);
      if (translated !== null) return translated;
    }
    return null;
  }

  private trackIpv4Leg(
    vdom: string, packet: IPv4Packet, egress: string, pool: string, admitted: AdmittedFlow,
  ): void {
    const sessions = this.deps.sessions(vdom);
    const ipv6Leg = admitted.session;
    const key = flowKeyFromPacket(packet);
    const held = sessions.lookup(key);
    if (held !== undefined) {
      sessions.recordTraffic(held.session, held.direction, packet.totalLength);
      mirrorTcpState(sessions, ipv6Leg, held.session);
      return;
    }
    if (admitted.rule === undefined) return;
    const leg = sessions.install(key, {
      ingressZone: '', egressZone: '', ingressInterface: nafInterface(vdom), egressInterface: egress,
      timeoutSec: ipv6Leg.timeoutSec, policyId: ipv6Leg.policyId, tcpState: ipv6Leg.tcpState,
    });
    const local = { ip: key.sourceIP, port: key.sourcePort };
    const remote = { ip: key.destIP, port: key.protocol === IP_PROTO_ICMP ? local.port : key.destPort };
    linkCrossFamily(ipv6Leg, leg, pool, () => {
      this.translators.get(poolKey(vdom, pool))?.releaseSession(PROTOCOLS[key.protocol], local, remote);
    });
    sessions.recordTraffic(leg, 'c2s', packet.totalLength);
  }

  private poolOwning(address: string): { vdom: string; pool: IpPool } | undefined {
    for (const vdom of this.deps.vdoms()) {
      const pool = this.deps.allocator(vdom).all().find(candidate => candidate.nat64 && poolContains(candidate, address));
      if (pool !== undefined && (this.deps.sharesPoolAddresses() || this.deps.routeOf(vdom, address)?.iface === nafInterface(vdom))) return { vdom, pool };
    }
    return undefined;
  }

  private translatorFor(vdom: string, pool: IpPool, fixedPort: boolean): Nat64Translator {
    const key = poolKey(vdom, pool.name);
    const existing = this.translators.get(key);
    if (existing !== undefined) return existing;
    const created = new Nat64Translator({
      nexthopMtu: this.deps.nexthopMtu, pool: [], source: this.sourcePool(vdom, pool, fixedPort), clock: () => this.deps.now(),
      timeouts: SESSION_TABLE_DECIDES,
    });
    this.translators.set(key, created);
    return created;
  }

  private sourcePool(vdom: string, pool: IpPool, fixedPort: boolean): Nat64SourcePool {
    const allocator = this.deps.allocator(vdom);
    return {
      allocate: (protocol, source) => {
        const held = allocator.allocate(pool.name, { sourceIP: source.ip, sourcePort: source.port, protocol: PROTOCOL_NUMBERS[protocol], fixedPort, simulated: false });
        return held === null ? null : { ip: held.address, port: held.port };
      },
      release: (_protocol, source, allocated) => {
        allocator.release(pool.name, { address: allocated.ip, port: allocated.port }, source.ip);
      },
    };
  }

  private drop(packet: IPv6Packet, reason: string): boolean {
    this.deps.log(`NAT64 dropped ${packet.sourceIP} -> ${packet.destinationIP} (${reason})`);
    return true;
  }
}

const SESSION_TABLE_DECIDES = Object.freeze({
  udpMs: Infinity, icmpMs: Infinity, tcpEstablishedMs: Infinity, tcpTransitoryMs: Infinity, tcpInitialMs: Infinity,
});
