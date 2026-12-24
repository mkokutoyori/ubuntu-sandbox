import type { TcpSegment } from '../../tcp/types';
import {
  IPAddress, IPv6Address, IP_PROTO_IPV6_FRAGMENT, computeIPv4Checksum, createIPv4Packet, createIPv6Packet,
  type ICMPPacket, type ICMPv6Packet, type IPv4Packet, type IPv6Packet, type UDPPacket,
} from '@/network/core/types';
import { IPV4_FLAG_MF, isIPv4Fragment } from '@/network/core/Ipv4Fragmentation';
import { IPV6_FRAGMENT_HEADER_BYTES, ipv6FirstFragmentView, ipv6FragmentOf, type IPv6FragmentHeader } from '@/network/layers/internet/Ipv6Fragmentation';
import {
  fitToIpv6Path, icmpErrorToIpv4, icmpErrorToIpv6, rewriteToIpv4, rewriteToIpv6, translatableProtocol, wrapIpv4Error, wrapIpv6Error,
  type Nat64Endpoint, type Nat64NexthopMtu, type Nat64Protocol,
} from './PacketTranslation';

const LOW_PORT_CEILING = 1024;
const WELL_KNOWN_CEILING = 512;

export type Nat64TcpState =
  | 'v4-init' | 'v6-init' | 'established' | 'v4-fin-rcv' | 'v6-fin-rcv' | 'v6-fin-v4-fin-rcv' | 'trans';

export interface Nat64Timeouts {
  readonly udpMs: number;
  readonly icmpMs: number;
  readonly tcpEstablishedMs: number;
  readonly tcpTransitoryMs: number;
  readonly tcpInitialMs: number;
}

export const NAT64_DEFAULT_TIMEOUTS: Nat64Timeouts = {
  udpMs: 5 * 60_000,
  icmpMs: 60_000,
  tcpEstablishedMs: 2 * 3_600_000 + 4 * 60_000,
  tcpTransitoryMs: 4 * 60_000,
  tcpInitialMs: 6_000,
};

export interface Nat64DestinationMap {
  contains(address: IPv6Address): boolean;
  extract(address: IPv6Address): IPAddress | null;
  synthesize(address: IPAddress): IPv6Address | null;
  mappedPort?(port: number): number;
}

export interface Nat64SourcePool {
  allocate(protocol: Nat64Protocol, source: Nat64Endpoint): Nat64Endpoint | null;
  release(protocol: Nat64Protocol, source: Nat64Endpoint, allocated: Nat64Endpoint): void;
}

export interface Nat64Config {
  readonly nexthopMtu?: Nat64NexthopMtu;
  readonly prefix?: Nat64DestinationMap;
  readonly pool: readonly IPAddress[];
  readonly source?: Nat64SourcePool;
  readonly clock: () => number;
  readonly timeouts?: Partial<Nat64Timeouts>;
}

export interface Nat64Binding {
  readonly protocol: Nat64Protocol;
  readonly v6Address: string;
  readonly v6Port: number;
  readonly v4Address: string;
  readonly v4Port: number;
}

export interface Nat64Session {
  readonly protocol: Nat64Protocol;
  readonly v6Source: string;
  readonly v6SourcePort: number;
  readonly v6Destination: string;
  readonly v6DestinationPort: number;
  readonly v4Source: string;
  readonly v4SourcePort: number;
  readonly v4Destination: string;
  readonly v4DestinationPort: number;
  readonly via: Nat64DestinationMap;
  readonly createdAt: number;
  lastUsedAt: number;
  tcpState?: Nat64TcpState;
}

export type Nat64DropReason =
  | 'not-in-prefix' | 'non-global-destination' | 'unsupported-protocol' | 'pool-exhausted'
  | 'no-binding' | 'filtered' | 'unsupported-icmp' | 'fragment-without-head';

const FRAGMENT_STATE_MS = 60_000;

interface Fragments6 { readonly source: IPAddress; readonly protocol: number; readonly identification: number; readonly createdAt: number }
interface Fragments4 { readonly source: IPv6Address; readonly destination: IPv6Address; readonly nextHeader: number; readonly createdAt: number }

export type Nat64Result<T> = { readonly ok: true; readonly packet: T } | { readonly ok: false; readonly reason: Nat64DropReason };

type Endpoint = Nat64Endpoint;

const bindingKey6 = (protocol: Nat64Protocol, endpoint: Endpoint) => `${protocol}|${endpoint.ip}|${endpoint.port}`;
const bindingKey4 = bindingKey6;
const sessionKey = (protocol: Nat64Protocol, a: Endpoint, b: Endpoint) => `${protocol}|${a.ip}|${a.port}|${b.ip}|${b.port}`;

export class Nat64Translator {
  private readonly bindings6 = new Map<string, Nat64Binding>();
  private readonly bindings4 = new Map<string, Nat64Binding>();
  private readonly sessionsFrom6 = new Map<string, Nat64Session>();
  private readonly sessionsFrom4 = new Map<string, Nat64Session>();
  private readonly pairedAddress = new Map<string, string>();
  private readonly fragments6 = new Map<string, Fragments6>();
  private readonly fragments4 = new Map<string, Fragments4>();
  private readonly timeouts: Nat64Timeouts;

  constructor(private readonly config: Nat64Config) {
    this.timeouts = { ...NAT64_DEFAULT_TIMEOUTS, ...config.timeouts };
  }

  ownsPoolAddress(address: IPAddress): boolean {
    return this.config.pool.some((candidate) => candidate.equals(address));
  }

  getBindings(): readonly Nat64Binding[] { return [...this.bindings6.values()]; }

  getSessions(): readonly Nat64Session[] { return [...this.sessionsFrom6.values()]; }

  translate6to4(packet: IPv6Packet, via: Nat64DestinationMap | undefined = this.config.prefix): Nat64Result<IPv4Packet> {
    if (via === undefined || !via.contains(packet.destinationIP)) return { ok: false, reason: 'not-in-prefix' };
    const remote = via.extract(packet.destinationIP);
    if (remote === null) return { ok: false, reason: 'non-global-destination' };
    const fragment = ipv6FragmentOf(packet);
    if (fragment !== null) return this.translateFragment6to4(packet, fragment, remote, via);
    const protocol = translatableProtocol(packet.nextHeader);
    if (protocol === null) return { ok: false, reason: 'unsupported-protocol' };
    const payload = packet.payload as TcpSegment | UDPPacket | ICMPv6Packet;
    if (payload.type === 'icmpv6' && payload.icmpType !== 'echo-request' && payload.icmpType !== 'echo-reply') {
      return this.translateError6to4(packet, remote, payload);
    }
    const source = this.sourceEndpoint6(packet, payload);
    if (source === null) return { ok: false, reason: 'unsupported-icmp' };

    this.purge();
    const binding = this.bindingFor6(protocol, source);
    if (binding === null) return { ok: false, reason: 'pool-exhausted' };
    const dialled = this.destinationPort6(payload);
    const destination = { ip: remote.toString(), port: protocol === 'icmp' ? binding.v4Port : via.mappedPort?.(dialled) ?? dialled };
    const session = this.sessionFor6(protocol, source, { ip: packet.destinationIP.toString(), port: dialled }, destination, binding, via);
    this.advanceTcp(session, payload, 'v6');

    return {
      ok: true,
      packet: rewriteToIpv4(packet, { source: { ip: binding.v4Address, port: binding.v4Port }, destination }),
    };
  }

  translate4to6(packet: IPv4Packet): Nat64Result<IPv6Packet> {
    if (isIPv4Fragment(packet)) return this.translateFragment4to6(packet);
    const protocol = translatableProtocol(packet.protocol);
    if (protocol === null) return { ok: false, reason: 'unsupported-protocol' };
    const payload = packet.payload as TcpSegment | UDPPacket | ICMPPacket;
    if (payload.type === 'icmp' && payload.icmpType !== 'echo-request' && payload.icmpType !== 'echo-reply') {
      return this.translateError4to6(packet, payload);
    }
    const remote: Endpoint | null = this.remoteEndpoint4(packet, payload);
    if (remote === null) return { ok: false, reason: 'unsupported-icmp' };
    const local: Endpoint = { ip: packet.destinationIP.toString(), port: this.localPort4(payload) };

    this.purge();
    const binding = this.bindings4.get(bindingKey4(protocol, local));
    if (binding === undefined) return { ok: false, reason: 'no-binding' };
    const session = this.sessionFor4(protocol, binding, remote, payload);
    if (session === null) return { ok: false, reason: 'filtered' };
    this.advanceTcp(session, payload, 'v4');

    return {
      ok: true,
      packet: rewriteToIpv6(packet, {
        source: { ip: session.v6Destination, port: session.v6DestinationPort },
        destination: { ip: binding.v6Address, port: binding.v6Port },
      }),
    };
  }

  translate4to6Fitted(packet: IPv4Packet): Nat64Result<IPv6Packet[]> {
    const result = this.translate4to6(packet);
    if (result.ok === false) return result;
    const mtu = this.config.nexthopMtu?.ipv6(result.packet.destinationIP);
    return { ok: true, packet: fitToIpv6Path(packet, result.packet, mtu) };
  }

  private translateFragment6to4(packet: IPv6Packet, fragment: IPv6FragmentHeader, remote: IPAddress, via: Nat64DestinationMap): Nat64Result<IPv4Packet> {
    const key = `${packet.sourceIP}|${packet.destinationIP}|${fragment.identification}`;
    const identification = fragment.identification & 0xffff;
    const flags = fragment.moreFragments ? IPV4_FLAG_MF : 0;
    if (fragment.fragmentOffset === 0) {
      const head = this.translate6to4(ipv6FirstFragmentView(packet)!, via);
      if (head.ok === false) return head;
      const out: IPv4Packet = { ...head.packet, flags, identification, headerChecksum: 0 };
      out.headerChecksum = computeIPv4Checksum(out);
      if (fragment.moreFragments) {
        this.fragments6.set(key, { source: out.sourceIP, protocol: out.protocol, identification, createdAt: this.config.clock() });
      }
      return { ok: true, packet: out };
    }
    const held = this.fragments6.get(key);
    if (held === undefined) return { ok: false, reason: 'fragment-without-head' };
    if (!fragment.moreFragments) this.fragments6.delete(key);
    const out = createIPv4Packet(held.source, remote, held.protocol, packet.hopLimit,
      { type: 'ipv4-fragment-data', length: fragment.length }, fragment.length,
      { tos: packet.trafficClass, flags, identification: held.identification });
    out.fragmentOffset = fragment.fragmentOffset;
    out.headerChecksum = 0;
    out.headerChecksum = computeIPv4Checksum(out);
    return { ok: true, packet: out };
  }

  private translateFragment4to6(packet: IPv4Packet): Nat64Result<IPv6Packet> {
    const key = `${packet.sourceIP}|${packet.destinationIP}|${packet.protocol}|${packet.identification}`;
    const moreFragments = (packet.flags & IPV4_FLAG_MF) !== 0;
    const length = packet.totalLength - packet.ihl * 4;
    if (packet.fragmentOffset === 0) {
      const head = this.translate4to6({ ...packet, flags: packet.flags & ~IPV4_FLAG_MF });
      if (head.ok === false) return head;
      const inner = head.packet;
      const header: IPv6FragmentHeader = {
        type: 'ipv6-fragment', nextHeader: inner.nextHeader, fragmentOffset: 0, moreFragments,
        identification: packet.identification, length: inner.payloadLength, payload: inner.payload,
      };
      if (moreFragments) {
        this.fragments4.set(key, { source: inner.sourceIP, destination: inner.destinationIP, nextHeader: inner.nextHeader, createdAt: this.config.clock() });
      }
      return { ok: true, packet: { ...inner, nextHeader: IP_PROTO_IPV6_FRAGMENT, payloadLength: IPV6_FRAGMENT_HEADER_BYTES + inner.payloadLength, payload: header } };
    }
    const held = this.fragments4.get(key);
    if (held === undefined) return { ok: false, reason: 'fragment-without-head' };
    if (!moreFragments) this.fragments4.delete(key);
    const header: IPv6FragmentHeader = {
      type: 'ipv6-fragment', nextHeader: held.nextHeader, fragmentOffset: packet.fragmentOffset, moreFragments,
      identification: packet.identification, length, payload: { type: 'ipv6-fragment-data', length },
    };
    return {
      ok: true,
      packet: createIPv6Packet(held.source, held.destination, IP_PROTO_IPV6_FRAGMENT, packet.ttl, header,
        IPV6_FRAGMENT_HEADER_BYTES + length, { trafficClass: packet.tos }),
    };
  }

  purge(): void {
    const now = this.config.clock();
    for (const [key, held] of this.fragments6) if (now - held.createdAt >= FRAGMENT_STATE_MS) this.fragments6.delete(key);
    for (const [key, held] of this.fragments4) if (now - held.createdAt >= FRAGMENT_STATE_MS) this.fragments4.delete(key);
    for (const session of this.sessionsFrom6.values()) {
      if (now - session.lastUsedAt >= this.timeoutOf(session)) this.dropSession(session);
    }
    this.dropIdleBindings();
  }

  releaseSession(protocol: Nat64Protocol, local: Nat64Endpoint, remote: Nat64Endpoint): void {
    const session = this.sessionsFrom4.get(sessionKey(protocol, local, remote));
    if (session === undefined) return;
    this.dropSession(session);
    this.dropIdleBindings();
  }

  private dropSession(session: Nat64Session): void {
    this.sessionsFrom6.delete(sessionKey(session.protocol,
      { ip: session.v6Source, port: session.v6SourcePort }, { ip: session.v6Destination, port: session.v6DestinationPort }));
    this.sessionsFrom4.delete(sessionKey(session.protocol,
      { ip: session.v4Source, port: session.v4SourcePort }, { ip: session.v4Destination, port: session.v4DestinationPort }));
  }

  private dropIdleBindings(): void {
    for (const [key, binding] of this.bindings6) {
      const held = [...this.sessionsFrom6.values()].some((s) => s.protocol === binding.protocol
        && s.v4Source === binding.v4Address && s.v4SourcePort === binding.v4Port);
      if (held) continue;
      const allocated = { ip: binding.v4Address, port: binding.v4Port };
      this.bindings6.delete(key);
      this.bindings4.delete(bindingKey4(binding.protocol, allocated));
      this.config.source?.release(binding.protocol, { ip: binding.v6Address, port: binding.v6Port }, allocated);
    }
  }

  private timeoutOf(session: Nat64Session): number {
    if (session.protocol === 'udp') return this.timeouts.udpMs;
    if (session.protocol === 'icmp') return this.timeouts.icmpMs;
    if (session.tcpState === 'established' || session.tcpState === 'v4-fin-rcv' || session.tcpState === 'v6-fin-rcv') {
      return this.timeouts.tcpEstablishedMs;
    }
    if (session.tcpState === 'v4-init' || session.tcpState === 'v6-init') return this.timeouts.tcpInitialMs;
    return this.timeouts.tcpTransitoryMs;
  }

  private sourceEndpoint6(packet: IPv6Packet, payload: TcpSegment | UDPPacket | ICMPv6Packet): Endpoint | null {
    const ip = packet.sourceIP.toString();
    if (payload.type === 'icmpv6') {
      return payload.icmpType === 'echo-request' ? { ip, port: payload.id ?? 0 } : null;
    }
    return { ip, port: payload.sourcePort };
  }

  private destinationPort6(payload: TcpSegment | UDPPacket | ICMPv6Packet): number {
    return payload.type === 'icmpv6' ? (payload.id ?? 0) : payload.destinationPort;
  }

  private remoteEndpoint4(packet: IPv4Packet, payload: TcpSegment | UDPPacket | ICMPPacket): Endpoint | null {
    const ip = packet.sourceIP.toString();
    if (payload.type === 'icmp') return payload.icmpType === 'echo-reply' ? { ip, port: payload.id } : null;
    return { ip, port: payload.sourcePort };
  }

  private localPort4(payload: TcpSegment | UDPPacket | ICMPPacket): number {
    return payload.type === 'icmp' ? payload.id : payload.destinationPort;
  }

  private bindingFor6(protocol: Nat64Protocol, source: Endpoint): Nat64Binding | null {
    const key = bindingKey6(protocol, source);
    const existing = this.bindings6.get(key);
    if (existing !== undefined) return existing;
    const allocated = this.config.source === undefined ? this.allocateFromPool(protocol, source) : this.config.source.allocate(protocol, source);
    if (allocated === null) return null;
    const binding: Nat64Binding = { protocol, v6Address: source.ip, v6Port: source.port, v4Address: allocated.ip, v4Port: allocated.port };
    this.bindings6.set(key, binding);
    this.bindings4.set(bindingKey4(protocol, allocated), binding);
    this.pairedAddress.set(source.ip, allocated.ip);
    return binding;
  }

  private allocateFromPool(protocol: Nat64Protocol, source: Endpoint): Endpoint | null {
    const ip = this.addressFor(source.ip, protocol, source.port);
    const port = ip === null ? null : this.portFor(protocol, ip, source.port);
    return ip === null || port === null ? null : { ip, port };
  }

  private addressFor(v6: string, protocol: Nat64Protocol, preferredPort: number): string | null {
    const paired = this.pairedAddress.get(v6);
    const holdsBinding = paired !== undefined && [...this.bindings6.values()].some((b) => b.v6Address === v6);
    if (holdsBinding && this.portFor(protocol, paired, preferredPort) !== null) return paired;
    for (const address of this.config.pool) {
      const text = address.toString();
      if (this.portFor(protocol, text, preferredPort) !== null) return text;
    }
    return null;
  }

  private portFor(protocol: Nat64Protocol, address: string, preferred: number): number | null {
    const free = (port: number) => !this.bindings4.has(bindingKey4(protocol, { ip: address, port }));
    if (preferred >= 1 && preferred <= 65535 && free(preferred)) return preferred;
    const [low, high] = preferred < WELL_KNOWN_CEILING ? [1, WELL_KNOWN_CEILING - 1]
      : preferred < LOW_PORT_CEILING ? [WELL_KNOWN_CEILING, LOW_PORT_CEILING - 1] : [LOW_PORT_CEILING, 65535];
    for (let port = low; port <= high; port++) if (free(port)) return port;
    return null;
  }

  private sessionFor6(
    protocol: Nat64Protocol, source: Endpoint, dialled: Endpoint, v4Destination: Endpoint, binding: Nat64Binding, via: Nat64DestinationMap,
  ): Nat64Session {
    const v4Source = { ip: binding.v4Address, port: binding.v4Port };
    const key = sessionKey(protocol, source, dialled);
    const existing = this.sessionsFrom6.get(key);
    if (existing !== undefined) return existing;
    const now = this.config.clock();
    const session: Nat64Session = {
      protocol,
      v6Source: source.ip, v6SourcePort: source.port,
      v6Destination: dialled.ip, v6DestinationPort: dialled.port,
      v4Source: v4Source.ip, v4SourcePort: v4Source.port,
      v4Destination: v4Destination.ip, v4DestinationPort: v4Destination.port,
      via, createdAt: now, lastUsedAt: now,
      ...(protocol === 'tcp' ? { tcpState: 'v6-init' as const } : {}),
    };
    this.sessionsFrom6.set(key, session);
    this.sessionsFrom4.set(sessionKey(protocol, v4Source, v4Destination), session);
    return session;
  }

  private sessionFor4(
    protocol: Nat64Protocol, binding: Nat64Binding, remote: Endpoint, payload: TcpSegment | UDPPacket | ICMPPacket,
  ): Nat64Session | null {
    const local = { ip: binding.v4Address, port: binding.v4Port };
    const existing = this.sessionsFrom4.get(sessionKey(protocol, local, remote));
    if (existing !== undefined) return existing;
    const knowsRemote = [...this.sessionsFrom6.values()].find((s) => s.protocol === protocol
      && s.v4Source === binding.v4Address && s.v4SourcePort === binding.v4Port && s.v4Destination === remote.ip);
    if (knowsRemote === undefined) return null;
    if (protocol === 'tcp' && !(payload as TcpSegment).flags.syn) return null;
    const now = this.config.clock();
    const v6Destination = knowsRemote.v6Destination;
    const session: Nat64Session = {
      protocol,
      v6Source: binding.v6Address, v6SourcePort: binding.v6Port,
      v6Destination, v6DestinationPort: remote.port,
      v4Source: local.ip, v4SourcePort: local.port,
      v4Destination: remote.ip, v4DestinationPort: remote.port,
      via: knowsRemote.via, createdAt: now, lastUsedAt: now,
      ...(protocol === 'tcp' ? { tcpState: 'v4-init' as const } : {}),
    };
    this.sessionsFrom6.set(sessionKey(protocol, { ip: binding.v6Address, port: binding.v6Port }, { ip: v6Destination, port: remote.port }), session);
    this.sessionsFrom4.set(sessionKey(protocol, local, remote), session);
    return session;
  }

  private advanceTcp(session: Nat64Session, payload: unknown, side: 'v4' | 'v6'): void {
    session.lastUsedAt = this.config.clock();
    if (session.protocol !== 'tcp') return;
    const flags = (payload as TcpSegment).flags;
    if (flags.rst) { session.tcpState = 'trans'; return; }
    const state = session.tcpState;
    if (flags.syn && ((state === 'v6-init' && side === 'v4') || (state === 'v4-init' && side === 'v6'))) {
      session.tcpState = 'established';
    } else if (flags.fin) {
      if (state === 'established') session.tcpState = side === 'v4' ? 'v4-fin-rcv' : 'v6-fin-rcv';
      else if ((state === 'v4-fin-rcv' && side === 'v6') || (state === 'v6-fin-rcv' && side === 'v4')) {
        session.tcpState = 'v6-fin-v4-fin-rcv';
      }
    } else if (state === 'v6-fin-v4-fin-rcv') {
      session.tcpState = 'trans';
    }
  }

  private translateError6to4(packet: IPv6Packet, remote: IPAddress, icmp: ICMPv6Packet): Nat64Result<IPv4Packet> {
    const invoking = icmp.invokingPacket;
    const mapped = icmpErrorToIpv4(this.config.nexthopMtu, icmp, invoking?.destinationIP, remote);
    if (mapped === null || invoking === undefined) return { ok: false, reason: 'unsupported-icmp' };
    const original = this.embedded6to4(invoking);
    if (original === null) return { ok: false, reason: 'no-binding' };
    return { ok: true, packet: wrapIpv4Error(packet, mapped, original.packet, { from: new IPAddress(original.binding.v4Address), to: remote }) };
  }

  private translateError4to6(packet: IPv4Packet, icmp: ICMPPacket): Nat64Result<IPv6Packet> {
    const original = icmp.originalPacket;
    if (original === undefined) return { ok: false, reason: 'unsupported-icmp' };
    const embedded = this.embedded4to6(original, packet.sourceIP);
    if (embedded === null) return { ok: false, reason: 'no-binding' };
    const host = new IPv6Address(embedded.binding.v6Address);
    const mapped = icmpErrorToIpv6(this.config.nexthopMtu, icmp, original.destinationIP, host);
    if (mapped === null) return { ok: false, reason: 'unsupported-icmp' };
    return { ok: true, packet: wrapIpv6Error(packet, mapped, embedded.packet, { from: embedded.reporter, to: host }) };
  }

  private sessionOfOriginal(original: IPv4Packet): { session: Nat64Session; binding: Nat64Binding } | null {
    const protocol = translatableProtocol(original.protocol);
    if (protocol === null) return null;
    const inner = original.payload as TcpSegment | UDPPacket | ICMPPacket;
    const local = { ip: original.sourceIP.toString(), port: inner.type === 'icmp' ? inner.id : inner.sourcePort };
    const remote = { ip: original.destinationIP.toString(), port: inner.type === 'icmp' ? inner.id : inner.destinationPort };
    const binding = this.bindings4.get(bindingKey4(protocol, local));
    const session = this.sessionsFrom4.get(sessionKey(protocol, local, remote));
    return binding === undefined || session === undefined ? null : { session, binding };
  }

  private embedded4to6(original: IPv4Packet, sender: IPAddress): { packet: IPv6Packet; binding: Nat64Binding; reporter: IPv6Address } | null {
    const held = this.sessionOfOriginal(original);
    if (held === null) return null;
    const { session, binding } = held;
    const packet = rewriteToIpv6(original, {
      source: { ip: binding.v6Address, port: binding.v6Port },
      destination: { ip: session.v6Destination, port: session.v6DestinationPort },
    });
    return { packet, binding, reporter: session.via.synthesize(sender) ?? new IPv6Address(session.v6Destination) };
  }

  private embedded6to4(invoking: IPv6Packet): { packet: IPv4Packet; binding: Nat64Binding } | null {
    const protocol = translatableProtocol(invoking.nextHeader);
    if (protocol === null) return null;
    const inner = invoking.payload as TcpSegment | UDPPacket | ICMPv6Packet;
    const local = { ip: invoking.destinationIP.toString(), port: inner.type === 'icmpv6' ? (inner.id ?? 0) : inner.destinationPort };
    const remote = { ip: invoking.sourceIP.toString(), port: inner.type === 'icmpv6' ? (inner.id ?? 0) : inner.sourcePort };
    const binding = this.bindings6.get(bindingKey6(protocol, local));
    const session = this.sessionsFrom6.get(sessionKey(protocol, local, remote));
    if (binding === undefined || session === undefined) return null;
    const packet = rewriteToIpv4(invoking, {
      source: { ip: session.v4Destination, port: session.v4DestinationPort },
      destination: { ip: binding.v4Address, port: binding.v4Port },
    });
    return { packet, binding };
  }
}
