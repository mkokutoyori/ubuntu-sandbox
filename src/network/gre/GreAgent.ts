import type { IEventBus } from '@/events/EventBus';
import {
  type GreConfig, type GreTunnel, type GrePacket,
  createDefaultGreConfig, defaultTunnel, greHeaderBytes, matchTunnel, computeGreChecksum,
  IP_PROTO_GRE, GRE_PROTOCOL_IPV4,
} from './types';
import {
  IPAddress,
  computeIPv4Checksum,
  type EthernetFrame,
  type IPv4Packet,
} from '../core/types';
import { EcnCodepoint } from '../core/IpHeaderFields';
import { ecnForOuterHeader, ecnOnDecapsulation } from '../core/EcnTunnel';
import type { Ipv4SendRequest } from '../layers/internet/Ipv4Egress';
import { Logger } from '../core/Logger';

export interface GreHost {
  readonly id: string;
  readonly name: string;
  getHostname(): string;
  getPort(name: string): import('../hardware/Port').Port | undefined;
  getPorts(): import('../hardware/Port').Port[];
  sendFrame(portName: string, frame: EthernetFrame): void;
  sendIpv4Packet(request: Ipv4SendRequest): boolean;
  sendEncapsulated?(tunnelId: string, request: Ipv4SendRequest): boolean;
}

export interface GrePassenger {
  readonly protocolType: number;
  readonly payload: unknown;
  readonly payloadBytes: number;
  readonly tos: number;
}

export interface GreDelivery {
  readonly tunnelId: string;
  readonly protocolType: number;
  readonly payload: unknown;
}

export class GreAgent {
  private config: GreConfig = createDefaultGreConfig();
  private running = false;

  constructor(
    private readonly host: GreHost,
    private readonly getBus: () => IEventBus,
  ) {}

  start(): void { if (!this.running) this.running = true; }
  stop(): void { this.running = false; }

  getConfig(): Readonly<GreConfig> { return this.config; }
  setEnabled(on: boolean): void { this.config.enabled = on; }

  addTunnel(tunnelId: string, sourceIp: string, destinationIp: string,
            opts: {
              overlayIp?: string; overlayMask?: string; key?: number; keyInbound?: number | null;
              ttl?: number; checksumReception?: boolean; sequenceReception?: boolean;
            } = {}): GreTunnel {
    const existing = this.config.tunnels.get(tunnelId);
    if (existing) {
      existing.sourceIp = sourceIp;
      existing.destinationIp = destinationIp;
      if (opts.overlayIp !== undefined) existing.overlayIp = opts.overlayIp;
      if (opts.overlayMask !== undefined) existing.overlayMask = opts.overlayMask;
      if (opts.key !== undefined) existing.key = opts.key;
      if (opts.keyInbound !== undefined) existing.keyInbound = opts.keyInbound;
      if (opts.checksumReception !== undefined) existing.checksumReception = opts.checksumReception;
      if (opts.sequenceReception !== undefined) existing.sequenceReception = opts.sequenceReception;
      if (opts.ttl !== undefined) existing.ttl = opts.ttl;
      return existing;
    }
    const t = defaultTunnel(tunnelId, sourceIp, destinationIp);
    if (opts.overlayIp !== undefined) t.overlayIp = opts.overlayIp;
    if (opts.overlayMask !== undefined) t.overlayMask = opts.overlayMask;
    if (opts.key !== undefined) t.key = opts.key;
    if (opts.keyInbound !== undefined) t.keyInbound = opts.keyInbound;
    if (opts.checksumReception !== undefined) t.checksumReception = opts.checksumReception;
    if (opts.sequenceReception !== undefined) t.sequenceReception = opts.sequenceReception;
    if (opts.ttl !== undefined) t.ttl = opts.ttl;
    this.config.tunnels.set(tunnelId, t);
    this.getBus().publish({
      topic: 'gre.tunnel.changed',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        tunnelId, sourceIp, destinationIp, added: true,
      },
    });
    return t;
  }

  removeTunnel(tunnelId: string): void {
    const t = this.config.tunnels.get(tunnelId);
    if (!t) return;
    this.config.tunnels.delete(tunnelId);
    this.getBus().publish({
      topic: 'gre.tunnel.changed',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        tunnelId, sourceIp: t.sourceIp, destinationIp: t.destinationIp, added: false,
      },
    });
  }

  setTunnelEnabled(tunnelId: string, on: boolean): void {
    const t = this.config.tunnels.get(tunnelId);
    if (t) t.enabled = on;
  }

  setSequenceEnabled(tunnelId: string, on: boolean): void {
    const t = this.config.tunnels.get(tunnelId);
    if (!t) return;
    t.sequenceEnabled = on;
    if (!on) { t.sendSeq = 0; t.expectedRecvSeq = 0; }
  }

  setChecksumEnabled(tunnelId: string, on: boolean): void {
    const t = this.config.tunnels.get(tunnelId);
    if (t) t.checksumEnabled = on;
  }

  getTunnel(tunnelId: string): GreTunnel | undefined { return this.config.tunnels.get(tunnelId); }

  listTunnels(): GreTunnel[] {
    return Array.from(this.config.tunnels.values()).sort((a, b) => a.tunnelId.localeCompare(b.tunnelId));
  }

  encapsulateAndSend(tunnelId: string, innerPacket: IPv4Packet, protocolType = GRE_PROTOCOL_IPV4): boolean {
    const sent = this.carry(tunnelId, {
      protocolType, payload: innerPacket, payloadBytes: innerPacket.totalLength,
      tos: innerPacket.tos & EcnCodepoint.MASK,
    });
    if (sent) {
      Logger.info(this.host.id, 'gre:tx',
        `${this.host.name}: ${tunnelId} encap ${innerPacket.sourceIP}→${innerPacket.destinationIP}`);
    }
    return sent;
  }

  carry(
    tunnelId: string, passenger: GrePassenger, outer: { destination?: IPAddress; flags?: number } = {},
  ): boolean {
    if (!this.config.enabled) {
      this.dropped('0.0.0.0', '0.0.0.0', 'disabled');
      return false;
    }
    const t = this.config.tunnels.get(tunnelId);
    if (!t) { this.dropped('0.0.0.0', '0.0.0.0', 'no-tunnel'); return false; }
    if (!t.enabled) { this.dropped(t.sourceIp, t.destinationIp, 'tunnel-down'); return false; }
    if (!t.sourceIp) { this.dropped(t.sourceIp, t.destinationIp, 'no-source-ip'); return false; }
    const destination = outer.destination ?? new IPAddress(t.destinationIp);
    const sequence = t.sequenceEnabled ? t.sendSeq : null;
    if (t.sequenceEnabled) t.sendSeq = (t.sendSeq + 1) >>> 0;
    const gre: GrePacket = {
      type: 'gre',
      checksumPresent: t.checksumEnabled,
      keyPresent: t.key !== null,
      sequencePresent: t.sequenceEnabled,
      version: 0,
      protocolType: passenger.protocolType,
      checksum: 0,
      key: t.key,
      sequence,
      payload: passenger.payload,
    };
    if (t.checksumEnabled) gre.checksum = computeGreChecksum(gre);
    const outerBytes = greHeaderBytes(t) + passenger.payloadBytes;
    const outerEcn = ecnForOuterHeader(EcnCodepoint.ofField(passenger.tos)).bits;
    const request: Ipv4SendRequest = {
      destination, source: new IPAddress(t.sourceIp),
      protocol: IP_PROTO_GRE, ttl: t.ttl,
      tos: (passenger.tos & ~EcnCodepoint.MASK) | outerEcn,
      payload: gre, payloadBytes: outerBytes,
      flags: outer.flags ?? 0,
    };
    const sent = this.host.sendEncapsulated
      ? this.host.sendEncapsulated(tunnelId, request) : this.host.sendIpv4Packet(request);
    if (!sent) { this.dropped(t.sourceIp, destination.toString(), 'no-egress'); return false; }
    t.packetsOut++;
    t.bytesOut += 20 + outerBytes;
    this.getBus().publish({
      topic: 'gre.packet.encapsulated',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        tunnelId: t.tunnelId, sourceIp: t.sourceIp, destinationIp: destination.toString(),
        protocolType: passenger.protocolType, key: t.key,
      },
    });
    return true;
  }

  decapsulate(_inPort: string, srcIp: IPAddress, ipPkt: IPv4Packet): { tunnelId: string; inner: IPv4Packet } | null {
    const opened = this.open(srcIp, ipPkt);
    const inner = opened?.payload as IPv4Packet | undefined;
    return opened && inner?.type === 'ipv4' ? { tunnelId: opened.tunnelId, inner } : null;
  }

  handleIp(inPort: string, srcIp: IPAddress, ipPkt: IPv4Packet): IPv4Packet | null {
    return this.decapsulate(inPort, srcIp, ipPkt)?.inner ?? null;
  }

  tunnelFor(srcIp: IPAddress, ipPkt: IPv4Packet): GreTunnel | null {
    const gre = ipPkt.payload as GrePacket | undefined;
    if (ipPkt.protocol !== IP_PROTO_GRE || !gre || gre.type !== 'gre') return null;
    return matchTunnel(this.config.tunnels.values(), srcIp.toString(), ipPkt.destinationIP.toString(), gre.key);
  }

  open(srcIp: IPAddress, ipPkt: IPv4Packet): GreDelivery | null {
    if (!this.config.enabled) return null;
    if (ipPkt.protocol !== IP_PROTO_GRE) return null;
    const gre = ipPkt.payload as GrePacket | undefined;
    if (!gre || gre.type !== 'gre') return null;
    const tunnel = this.tunnelFor(srcIp, ipPkt);
    if (!tunnel) {
      const peer = this.tunnelByPeer(srcIp.toString(), ipPkt.destinationIP.toString());
      const reason = peer && (peer.keyInbound === undefined ? peer.key : peer.keyInbound) !== gre.key ? 'key-mismatch' : 'no-tunnel';
      this.dropped(srcIp.toString(), ipPkt.destinationIP.toString(), reason);
      return null;
    }
    const verifyChecksum = tunnel.checksumReception ?? tunnel.checksumEnabled;
    if (verifyChecksum && !gre.checksumPresent) {
      tunnel.checksumDrops++;
      this.dropped(tunnel.sourceIp, tunnel.destinationIp, 'checksum-mismatch');
      return null;
    }
    if (verifyChecksum && gre.checksumPresent) {
      const wireChecksum = gre.checksum;
      const recomputed = computeGreChecksum(gre);
      if (wireChecksum !== recomputed) {
        tunnel.checksumDrops++;
        this.dropped(tunnel.sourceIp, tunnel.destinationIp, 'checksum-mismatch');
        return null;
      }
    }
    const verifySequence = tunnel.sequenceReception ?? tunnel.sequenceEnabled;
    if (verifySequence && gre.sequencePresent && gre.sequence !== null) {
      if (((gre.sequence - tunnel.expectedRecvSeq) | 0) < 0) {
        tunnel.outOfOrderDrops++;
        this.dropped(tunnel.sourceIp, tunnel.destinationIp, 'out-of-order');
        return null;
      }
      tunnel.expectedRecvSeq = (gre.sequence + 1) >>> 0;
    }
    const carried = gre.payload as IPv4Packet | undefined;
    const inner = carried && carried.type === 'ipv4' ? this.withDecapsulatedEcn(ipPkt, carried) : carried;
    if (inner === null) {
      this.dropped(tunnel.sourceIp, tunnel.destinationIp, 'ecn-violation');
      return null;
    }
    tunnel.packetsIn++;
    tunnel.bytesIn += ipPkt.totalLength;
    const innerSrc = inner && inner.type === 'ipv4' ? inner.sourceIP.toString() : null;
    const innerDst = inner && inner.type === 'ipv4' ? inner.destinationIP.toString() : null;
    this.getBus().publish({
      topic: 'gre.packet.decapsulated',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        tunnelId: tunnel.tunnelId,
        sourceIp: tunnel.sourceIp, destinationIp: tunnel.destinationIp,
        protocolType: gre.protocolType,
        innerSourceIp: innerSrc, innerDestinationIp: innerDst,
      },
    });
    Logger.info(this.host.id, 'gre:rx',
      `${this.host.name}: ${tunnel.tunnelId} decap ${innerSrc}→${innerDst}`);
    return { tunnelId: tunnel.tunnelId, protocolType: gre.protocolType, payload: inner };
  }

  private withDecapsulatedEcn(outer: IPv4Packet, inner: IPv4Packet): IPv4Packet | null {
    const verdict = ecnOnDecapsulation(EcnCodepoint.ofField(outer.tos), EcnCodepoint.ofField(inner.tos));
    if (!verdict.forward) return null;
    const tos = (inner.tos & ~EcnCodepoint.MASK) | verdict.inner.bits;
    if (tos === inner.tos) return inner;
    const marked: IPv4Packet = { ...inner, tos };
    marked.headerChecksum = computeIPv4Checksum(marked);
    return marked;
  }

  private tunnelByPeer(srcIp: string, dstIp: string): GreTunnel | null {
    for (const t of this.config.tunnels.values()) {
      if (t.sourceIp === dstIp && t.destinationIp === srcIp) return t;
    }
    return null;
  }

  private dropped(sourceIp: string, destinationIp: string,
                  reason: 'no-tunnel' | 'key-mismatch' | 'no-source-ip' | 'no-egress' | 'disabled' | 'tunnel-down' | 'checksum-mismatch' | 'out-of-order' | 'ecn-violation'): void {
    this.getBus().publish({
      topic: 'gre.packet.dropped',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        sourceIp, destinationIp, reason,
      },
    });
  }

}
