import {
  ETHERTYPE_IPV4, ETHERTYPE_IPV6, IPAddress, MACAddress, createIPv4Packet,
  type EthernetFrame, type IPv4Packet, type IPv6Packet,
} from '../../../core/types';
import { isMplsPacket } from '../../../mpls/MplsPacket';
import { ETHERTYPE_MPLS_UNICAST } from '../../../mpls/MplsLabel';
import { ANY_GRE_PEER, GRE_PROTOCOL_NHRP, IP_PROTO_GRE, greHeaderBytes, type GrePacket } from '../../../gre/types';
import type { GreAgent, GreDelivery } from '../../../gre/GreAgent';
import type { Port, PortMedium } from '../../../hardware/Port';
import { linkDestinationFor, type Ipv4SendRequest } from '../../../layers/internet/Ipv4Egress';

export const IP_PROTO_IPIP = 4;
export const IP_PROTO_IPV6_IN_IPV4 = 41;

const IPV4_HEADER_BYTES = 20;
const IPV6_HEADER_BYTES = 40;
const MPLS_SHIM_BYTES = 4;
const TUNNEL_TTL = 255;
const KEEPALIVE_PROTOCOL_TYPE = 0;
const DONT_FRAGMENT = 0b010;
const TOS_WITHOUT_ECN = 0xfc;
const MAX_NESTED_TUNNELS = 4;

export type TunnelEncapsulation = 'gre' | 'gre-multipoint' | 'ipip' | 'ipv6ip' | 'ipsec' | 'mpls' | 'none';

export interface TunnelSettings {
  readonly encapsulation: TunnelEncapsulation;
  readonly source?: string;
  readonly destination?: string;
  readonly key: number | null;
  readonly checksum: boolean;
  readonly sequence: boolean;
  readonly ttl?: number;
  readonly tos?: number;
  readonly pathMtuDiscovery: boolean;
  readonly vrf: string | null;
  readonly keepalive: TunnelKeepalive | null;
}

export interface TunnelKeepalive {
  readonly periodSeconds: number;
  readonly retries: number;
}

export type TunnelDownReason =
  | 'keepalive-timeout' | 'no-encapsulation' | 'no-source' | 'no-destination' | 'no-output-interface' | 'recursive-routing';

export interface TunnelState {
  readonly up: boolean;
  readonly reason?: TunnelDownReason;
  readonly source: IPAddress | null;
  readonly sourceInterface: string | null;
  readonly destination: IPAddress | null;
}

export interface TunnelHost {
  settingsOf(iface: string): TunnelSettings;
  ports(): ReadonlyMap<string, Port>;
  isInterfaceUsable(iface: string): boolean;
  isAdministrativelyUp(iface: string): boolean;
  underlayInterfaceTowards(destination: IPAddress, vrf: string | null): string | null;
  gre(): GreAgent;
  isProtected(iface: string): boolean;
  seal(iface: string, packet: IPv4Packet): readonly IPv4Packet[];
  isSealed(packet: IPv4Packet): boolean;
  sendUnderlay(packet: IPv4Packet, vrf: string | null): boolean;
  nbmaAddressFor(iface: string, nextHop: IPAddress): IPAddress | null;
  multicastNbmaAddresses(iface: string): readonly IPAddress[];
  stateChanged(iface: string, state: TunnelState): void;
  receiveNhrp(iface: string, sender: IPAddress, payload: unknown): void;
  every(milliseconds: number, work: () => void): symbol;
  cancel(timer: symbol): void;
}

interface KeepaliveWatch {
  readonly periodSeconds: number;
  readonly timer: symbol;
  unanswered: number;
}

export function isTunnelInterface(name: string): boolean {
  return /^Tunnel\d/i.test(name);
}

const NEXT_HOP_MAC_PREFIX = '02:00';

export function macCarryingNextHop(nextHop: IPAddress): MACAddress {
  const octets = nextHop.getOctets().map(octet => octet.toString(16).padStart(2, '0'));
  return new MACAddress([NEXT_HOP_MAC_PREFIX, ...octets].join(':'));
}

function nextHopCarriedBy(mac: MACAddress): IPAddress | null {
  const text = mac.toString().toLowerCase();
  if (!text.startsWith(`${NEXT_HOP_MAC_PREFIX}:`)) return null;
  return new IPAddress(text.split(':').slice(2).map(part => parseInt(part, 16)).join('.'));
}

function passengerBytes(frame: EthernetFrame): number {
  if (frame.etherType === ETHERTYPE_IPV4) return (frame.payload as IPv4Packet).totalLength;
  if (frame.etherType === ETHERTYPE_IPV6) return IPV6_HEADER_BYTES + (frame.payload as IPv6Packet).payloadLength;
  if (!isMplsPacket(frame.payload)) return 0;
  const inner = frame.payload.payload as { totalLength?: number; payloadLength?: number };
  return frame.payload.stack.length * MPLS_SHIM_BYTES
    + (inner.totalLength ?? IPV6_HEADER_BYTES + (inner.payloadLength ?? 0));
}

function tosOf(frame: EthernetFrame): number {
  if (frame.etherType === ETHERTYPE_IPV4) return (frame.payload as IPv4Packet).tos;
  if (frame.etherType === ETHERTYPE_IPV6) return (frame.payload as IPv6Packet).trafficClass;
  return 0;
}

export class TunnelInterfaces {
  private readonly evaluating = new Set<string>();
  private readonly announced = new Map<string, boolean>();
  private readonly learnedPathMtu = new Map<string, number>();
  private readonly keepalives = new Map<string, KeepaliveWatch>();
  private refreshing = false;
  private refreshAgain = false;
  private nesting = 0;

  constructor(private readonly host: TunnelHost) {}

  adopt(port: Port): void {
    const iface = port.getName();
    const medium: PortMedium = {
      carriesTraffic: () => this.evaluating.has(iface) || this.state(iface).up,
      transmit: frame => this.transmit(iface, frame),
    };
    port.attachMedium(medium);
    this.announced.set(iface, false);
  }

  forget(iface: string): void {
    this.stopKeepalive(iface);
    this.announced.delete(iface);
    this.learnedPathMtu.delete(iface);
    this.host.gre().removeTunnel(iface);
  }

  names(): readonly string[] { return [...this.announced.keys()]; }

  state(iface: string): TunnelState {
    const outermost = !this.evaluating.has(iface);
    this.evaluating.add(iface);
    try {
      return this.evaluate(iface, this.host.settingsOf(iface));
    } finally {
      if (outermost) this.evaluating.delete(iface);
    }
  }

  private evaluate(iface: string, settings: TunnelSettings): TunnelState {
    const { source, sourceInterface, sourceUsable } = this.sourceOf(settings);
    const destination = settings.destination === undefined || !IPAddress.isValid(settings.destination)
      ? null : new IPAddress(settings.destination);
    const facts = { source, sourceInterface, destination };
    const down = (reason: TunnelDownReason): TunnelState => ({ up: false, reason, ...facts });
    if (settings.encapsulation === 'none') return down('no-encapsulation');
    if (source === null || !sourceUsable) return down('no-source');
    if (settings.encapsulation === 'gre-multipoint') return { up: true, ...facts };
    if (destination === null) return down('no-destination');
    const egress = this.host.underlayInterfaceTowards(destination, settings.vrf);
    if (egress === null) return down('no-output-interface');
    if (egress === iface) return down('recursive-routing');
    return this.isUnanswered(iface, settings) ? down('keepalive-timeout') : { up: true, ...facts };
  }

  settings(iface: string): TunnelSettings { return this.host.settingsOf(iface); }

  keepaliveOf(iface: string): TunnelKeepalive | null {
    const { keepalive, encapsulation } = this.host.settingsOf(iface);
    return encapsulation === 'gre' ? keepalive : null;
  }

  private isUnanswered(iface: string, settings: TunnelSettings): boolean {
    const watch = this.keepalives.get(iface);
    return watch !== undefined && settings.keepalive !== null && watch.unanswered >= settings.keepalive.retries;
  }

  private watchKeepalive(iface: string): void {
    const wanted = this.keepaliveOf(iface);
    if (this.keepalives.get(iface)?.periodSeconds === wanted?.periodSeconds) return;
    this.stopKeepalive(iface);
    if (wanted === null) return;
    this.keepalives.set(iface, {
      periodSeconds: wanted.periodSeconds, unanswered: 0,
      timer: this.host.every(wanted.periodSeconds * 1000, () => this.sendKeepalive(iface)),
    });
  }

  private stopKeepalive(iface: string): void {
    const watch = this.keepalives.get(iface);
    if (watch) this.host.cancel(watch.timer);
    this.keepalives.delete(iface);
  }

  private sendKeepalive(iface: string): void {
    const watch = this.keepalives.get(iface);
    const { source, destination } = this.state(iface);
    if (!watch || !this.host.isAdministrativelyUp(iface) || source === null || destination === null) return;
    const { key } = this.host.settingsOf(iface);
    const returned: GrePacket = {
      type: 'gre', version: 0, protocolType: KEEPALIVE_PROTOCOL_TYPE,
      checksumPresent: false, keyPresent: key !== null, sequencePresent: false,
      checksum: 0, key, sequence: null, payload: null,
    };
    const answer = createIPv4Packet(destination, source, IP_PROTO_GRE, TUNNEL_TTL, returned,
      greHeaderBytes({ checksumEnabled: false, key, sequenceEnabled: false }));
    watch.unanswered++;
    this.host.gre().carry(iface, {
      protocolType: ETHERTYPE_IPV4, payload: answer, payloadBytes: answer.totalLength, tos: 0,
    });
    this.refresh();
  }

  private keepaliveReturned(iface: string): void {
    const watch = this.keepalives.get(iface);
    if (!watch) return;
    watch.unanswered = 0;
    this.refresh();
  }

  private sourceOf(settings: TunnelSettings): {
    source: IPAddress | null; sourceInterface: string | null; sourceUsable: boolean;
  } {
    const nothing = { source: null, sourceInterface: null, sourceUsable: false };
    if (settings.source === undefined) return nothing;
    const ports = this.host.ports();
    if (!IPAddress.isValid(settings.source)) {
      return {
        source: ports.get(settings.source)?.getIPAddress() ?? null,
        sourceInterface: settings.source,
        sourceUsable: this.host.isInterfaceUsable(settings.source),
      };
    }
    const source = new IPAddress(settings.source);
    for (const [name, port] of ports) {
      if (port.ownsIPv4(source)) return { source, sourceInterface: null, sourceUsable: this.host.isInterfaceUsable(name) };
    }
    return { ...nothing, source };
  }

  refresh(): void {
    if (this.announced.size === 0) return;
    if (this.refreshing) { this.refreshAgain = true; return; }
    this.refreshing = true;
    try {
      for (let round = 0; round < MAX_NESTED_TUNNELS; round++) {
        this.refreshAgain = false;
        for (const [iface, before] of [...this.announced]) this.announce(iface, before);
        if (!this.refreshAgain) return;
      }
    } finally {
      this.refreshing = false;
    }
  }

  private announce(iface: string, before: boolean): void {
    this.watchKeepalive(iface);
    const state = this.state(iface);
    this.bindEngine(iface, state);
    if (!this.host.isAdministrativelyUp(iface)) {
      this.announced.set(iface, false);
      return;
    }
    if (state.up === before) return;
    this.announced.set(iface, state.up);
    this.host.stateChanged(iface, state);
  }

  private bindEngine(iface: string, state: TunnelState): void {
    const settings = this.host.settingsOf(iface);
    const engine = this.host.gre();
    const carriesGre = settings.encapsulation === 'gre' || settings.encapsulation === 'gre-multipoint'
      || settings.encapsulation === 'mpls';
    if (!carriesGre || state.source === null || (state.destination === null && settings.encapsulation !== 'gre-multipoint')) {
      if (engine.getTunnel(iface) !== undefined) engine.removeTunnel(iface);
      return;
    }
    const peer = settings.encapsulation === 'gre-multipoint' ? ANY_GRE_PEER : state.destination!.toString();
    const tunnel = engine.addTunnel(iface, state.source.toString(), peer, { ttl: settings.ttl ?? TUNNEL_TTL });
    tunnel.key = settings.key;
    engine.setChecksumEnabled(iface, settings.checksum);
    if (tunnel.sequenceEnabled !== settings.sequence) engine.setSequenceEnabled(iface, settings.sequence);
  }

  overheadBytes(iface: string): number {
    const settings = this.host.settingsOf(iface);
    switch (settings.encapsulation) {
      case 'gre': case 'gre-multipoint': case 'mpls':
        return IPV4_HEADER_BYTES + greHeaderBytes({
          checksumEnabled: settings.checksum, key: settings.key, sequenceEnabled: settings.sequence,
        });
      case 'ipip': case 'ipv6ip':
        return IPV4_HEADER_BYTES;
      default:
        return 0;
    }
  }

  pathMtu(iface: string): number | null {
    if (!this.host.settingsOf(iface).pathMtuDiscovery) return null;
    const { destination } = this.state(iface);
    if (destination === null) return null;
    const egress = this.host.underlayInterfaceTowards(destination, this.host.settingsOf(iface).vrf);
    const egressMtu = egress === null ? undefined : this.host.ports().get(egress)?.getMTU();
    const smallest = Math.min(egressMtu ?? Infinity, this.learnedPathMtu.get(iface) ?? Infinity);
    return Number.isFinite(smallest) ? smallest - this.overheadBytes(iface) : null;
  }

  learnPathMtu(rejected: IPv4Packet, mtu: number): void {
    for (const iface of this.names()) {
      const state = this.state(iface);
      if (!this.host.settingsOf(iface).pathMtuDiscovery || state.destination === null) continue;
      if (state.source?.equals(rejected.sourceIP) && state.destination.equals(rejected.destinationIP)) {
        this.learnedPathMtu.set(iface, mtu);
      }
    }
  }

  linkAddressFor(iface: string, nextHop: IPAddress): MACAddress | null {
    const port = this.host.ports().get(iface);
    if (!port) return null;
    return this.host.settingsOf(iface).encapsulation === 'gre-multipoint'
      ? macCarryingNextHop(nextHop) : port.getMAC();
  }

  private transmit(iface: string, frame: EthernetFrame): boolean {
    if (this.nesting >= MAX_NESTED_TUNNELS) return false;
    const state = this.state(iface);
    if (!state.up || state.source === null) return false;
    this.bindEngine(iface, state);
    this.nesting++;
    try {
      return this.encapsulate(iface, frame, state.source, state.destination);
    } finally {
      this.nesting--;
    }
  }

  private encapsulate(iface: string, frame: EthernetFrame, source: IPAddress, destination: IPAddress | null): boolean {
    const settings = this.host.settingsOf(iface);
    switch (settings.encapsulation) {
      case 'gre':
        return this.carryOverGre(iface, frame, settings);
      case 'mpls':
        return frame.etherType === ETHERTYPE_MPLS_UNICAST && this.carryOverGre(iface, frame, settings);
      case 'gre-multipoint':
        return this.multipointPeers(iface, frame)
          .map(peer => this.carryOverGre(iface, frame, settings, peer)).some(Boolean);
      case 'ipip':
        return frame.etherType === ETHERTYPE_IPV4
          && this.carryInIp(iface, frame, settings, IP_PROTO_IPIP, source, destination!);
      case 'ipv6ip':
        return frame.etherType === ETHERTYPE_IPV6
          && this.carryInIp(iface, frame, settings, IP_PROTO_IPV6_IN_IPV4, source, destination!);
      case 'ipsec':
        return frame.etherType === ETHERTYPE_IPV4
          && this.sendProtected(iface, frame.payload as IPv4Packet, settings.vrf);
      case 'none':
        return false;
    }
  }

  private multipointPeers(iface: string, frame: EthernetFrame): readonly IPAddress[] {
    const nextHop = nextHopCarriedBy(frame.dstMAC) ?? this.unicastDestinationOf(frame);
    if (nextHop === null) return this.host.multicastNbmaAddresses(iface);
    const peer = this.host.nbmaAddressFor(iface, nextHop);
    return peer === null ? [] : [peer];
  }

  private unicastDestinationOf(frame: EthernetFrame): IPAddress | null {
    if (frame.etherType !== ETHERTYPE_IPV4) return null;
    const { destinationIP } = frame.payload as IPv4Packet;
    return linkDestinationFor(destinationIP) === null ? destinationIP : null;
  }

  private outerTos(frame: EthernetFrame, settings: TunnelSettings): number {
    const inner = tosOf(frame);
    return settings.tos === undefined ? inner : (settings.tos & TOS_WITHOUT_ECN) | (inner & ~TOS_WITHOUT_ECN);
  }

  private outerFlags(frame: EthernetFrame, settings: TunnelSettings): number {
    if (!settings.pathMtuDiscovery || frame.etherType !== ETHERTYPE_IPV4) return 0;
    return (frame.payload as IPv4Packet).flags & DONT_FRAGMENT;
  }

  private carryOverGre(
    iface: string, frame: EthernetFrame, settings: TunnelSettings, destination?: IPAddress,
  ): boolean {
    if (![ETHERTYPE_IPV4, ETHERTYPE_IPV6, ETHERTYPE_MPLS_UNICAST].includes(frame.etherType)) return false;
    return this.host.gre().carry(iface, {
      protocolType: frame.etherType, payload: frame.payload,
      payloadBytes: passengerBytes(frame), tos: this.outerTos(frame, settings),
    }, { flags: this.outerFlags(frame, settings), ...(destination ? { destination } : {}) });
  }

  private carryInIp(
    iface: string, frame: EthernetFrame, settings: TunnelSettings,
    protocol: number, source: IPAddress, destination: IPAddress,
  ): boolean {
    return this.sendEncapsulated(iface, {
      source, destination, protocol, ttl: settings.ttl ?? TUNNEL_TTL,
      tos: this.outerTos(frame, settings), flags: this.outerFlags(frame, settings),
      payload: frame.payload, payloadBytes: passengerBytes(frame),
    });
  }

  sendNhrp(iface: string, destination: IPAddress, payload: unknown, payloadBytes: number): boolean {
    const state = this.state(iface);
    if (!state.up) return false;
    this.bindEngine(iface, state);
    return this.host.gre().carry(iface,
      { protocolType: GRE_PROTOCOL_NHRP, payload, payloadBytes, tos: 0 }, { destination });
  }

  sendEncapsulated(iface: string, request: Ipv4SendRequest): boolean {
    const outer = createIPv4Packet(
      request.source!, request.destination, request.protocol, request.ttl ?? TUNNEL_TTL,
      request.payload, request.payloadBytes, { tos: request.tos ?? 0, flags: request.flags ?? 0 });
    const vrf = this.isManaged(iface) ? this.host.settingsOf(iface).vrf : null;
    return this.host.isProtected(iface) ? this.sendProtected(iface, outer, vrf) : this.host.sendUnderlay(outer, vrf);
  }

  private sendProtected(iface: string, packet: IPv4Packet, vrf: string | null): boolean {
    if (!this.host.isProtected(iface)) return false;
    const sealed = this.host.isSealed(packet) ? [packet] : this.host.seal(iface, packet);
    return sealed.map(outer => this.host.sendUnderlay(outer, vrf)).some(Boolean);
  }

  farEndpoints(): readonly string[] {
    return this.names().flatMap((iface) => {
      const state = this.state(iface);
      if (!state.up) return [];
      return state.destination ? [state.destination.toString()]
        : this.host.multicastNbmaAddresses(iface).map(String);
    });
  }

  isManaged(iface: string): boolean { return this.announced.has(iface); }

  receive(outer: IPv4Packet, wasSealed: boolean): boolean {
    if (outer.protocol === IP_PROTO_GRE) return this.receiveGre(outer, wasSealed);
    const encapsulation: TunnelEncapsulation | null = outer.protocol === IP_PROTO_IPIP ? 'ipip'
      : outer.protocol === IP_PROTO_IPV6_IN_IPV4 ? 'ipv6ip' : null;
    if (encapsulation === null) return false;
    const iface = this.tunnelBetween(encapsulation, outer);
    if (iface === null || (this.host.isProtected(iface) && !wasSealed)) return false;
    const etherType = encapsulation === 'ipip' ? ETHERTYPE_IPV4 : ETHERTYPE_IPV6;
    this.deliver(iface, etherType, outer.payload);
    return true;
  }

  receiveOpened(outer: IPv4Packet, inner: IPv4Packet): boolean {
    const iface = this.tunnelBetween('ipsec', outer);
    if (iface === null) return false;
    this.deliver(iface, ETHERTYPE_IPV4, inner);
    return true;
  }

  private receiveGre(outer: IPv4Packet, wasSealed: boolean): boolean {
    const engine = this.host.gre();
    for (const iface of this.names()) this.bindEngine(iface, this.state(iface));
    const tunnel = engine.tunnelFor(outer.sourceIP, outer);
    if (tunnel === null || !this.isManaged(tunnel.tunnelId)) return false;
    if (this.host.isProtected(tunnel.tunnelId) && !wasSealed) return true;
    if ((outer.payload as GrePacket).protocolType === KEEPALIVE_PROTOCOL_TYPE) {
      this.keepaliveReturned(tunnel.tunnelId);
      return true;
    }
    const delivery: GreDelivery | null = engine.open(outer.sourceIP, outer);
    if (delivery === null) return true;
    if (delivery.protocolType === GRE_PROTOCOL_NHRP) {
      this.host.receiveNhrp(delivery.tunnelId, outer.sourceIP, delivery.payload);
      return true;
    }
    this.deliver(delivery.tunnelId, delivery.protocolType, delivery.payload);
    return true;
  }

  private tunnelBetween(encapsulation: TunnelEncapsulation, outer: IPv4Packet): string | null {
    for (const iface of this.names()) {
      if (this.host.settingsOf(iface).encapsulation !== encapsulation) continue;
      const state = this.state(iface);
      if (state.source?.equals(outer.destinationIP) && state.destination?.equals(outer.sourceIP)) return iface;
    }
    return null;
  }

  private deliver(iface: string, etherType: number, payload: unknown): void {
    const port = this.host.ports().get(iface);
    if (!port) return;
    port.receiveFrame({
      srcMAC: port.getMAC(), dstMAC: this.linkDestinationOf(port, etherType, payload), etherType, payload,
    } as EthernetFrame);
  }

  private linkDestinationOf(port: Port, etherType: number, payload: unknown): MACAddress {
    if (etherType === ETHERTYPE_IPV4) {
      return linkDestinationFor((payload as IPv4Packet).destinationIP) ?? port.getMAC();
    }
    return port.getMAC();
  }
}
