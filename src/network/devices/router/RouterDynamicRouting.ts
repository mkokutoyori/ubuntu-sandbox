/**
 * RouterDynamicRouting — integration adapter binding the real
 * EIGRP/BGP engines to a Router (mirrors the RIP/OSPF integration).
 *
 * SRP: it only wires the topology seams (RoutingPeerLocator /
 * RoutingDeviceContext / EigrpWire) and reflects each engine's
 * contributed routes into the Router RIB. All protocol logic lives in
 * the engines. EIGRP converses in REAL IPv4 protocol-88 frames
 * (multicast 224.0.0.10) leaving through the router's ports; BGP still
 * resolves its peers through the locator (object-level — its
 * TCP/179 migration is a separate, documented work item).
 */
import type { Port } from '../../hardware/Port';
import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import {
  EthernetFrame, IPv4Packet, MACAddress, IPAddress, SubnetMask,
  ETHERTYPE_IPV4, IP_PROTO_EIGRP, createIPv4Packet,
} from '../../core/types';
import {
  ipv4MulticastToMac, isMulticastIpv4,
} from '../../core/ip';
import { EIGRPEngine } from '../../eigrp/EIGRPEngine';
import { eigrpWireLength } from '../../eigrp/EigrpPacketBytes';
import {
  EIGRP_MULTICAST_IP, isEigrpPacket, type EigrpPacket,
} from '../../eigrp/packets';
import { BGPEngine } from '../../bgp/BGPEngine';
import { BgpTcpAttachment } from '../../bgp/BgpTcpAttachment';
import type { TcpStack } from '../../tcp/TcpStack';
import type { RibRoute } from '../../routing/types';
import type {
  ConnectedNetwork,
} from '../../routing/RoutingPeerLocator';
import type { IRoutingProtocolEngine } from '../../routing/IRoutingProtocolEngine';
import { RipEngineAdapter } from '../../routing/adapters/RipEngineAdapter';
import { OspfEngineAdapter } from '../../routing/adapters/OspfEngineAdapter';
import type { RouterRIPEngine } from './RouterRIPEngine';
import type { RouterOSPFIntegration } from './RouterOSPFIntegration';
import type { RouteEntry } from '../Router';
import { carriedInstallTime } from '../../routing/RouteInstallTime';

export interface DynamicRoutingCtx {
  readonly id: string;
  getPorts(): Map<string, Port>;
  getRoutingTable(): RouteEntry[];
  setRoutingTable(t: RouteEntry[]): void;
  getMonotonicClockMs(): number;
  holdsRoute?(route: RouteEntry): boolean;
  bgpPreference?(source: 'ebgp' | 'ibgp'): number;
  /** Egress for protocol frames (Port → Cable → peer handleFrame). */
  sendFrame(iface: string, frame: EthernetFrame): void;
  getArpEntry(ip: string): { mac: MACAddress; iface: string } | undefined;
  /** Existing frame-driven engines, exposed through the unified contract. */
  getRipEngine(): RouterRIPEngine;
  getOspfIntegration(): RouterOSPFIntegration;
  /** The router's TCP stack — BGP peers over real TCP/179 sessions. */
  getTcpStack(): TcpStack;
  egressInterfaceTowards?(ip: string): string | null;
  bgpNextHop?(nextHop: IPAddress): { readonly iface: string; readonly nextHop: IPAddress } | null;
  /**
   * Le bus de l'équipement. `BGPEngine.setBus()` existait et n'était
   * appelé nulle part : `publishNeighborState()` était donc du code
   * mort, et l'abonnement de `LoggingConfig` à
   * `bgp.neighbor.state-changed` un abonnement sans émetteur.
   */
  getBus(): IEventBus;
}

function networkOf(ip: IPAddress, mask: SubnetMask): IPAddress {
  const o = ip.toString().split('.').map(Number);
  const m = mask.getOctets();
  return new IPAddress(o.map((v, i) => v & m[i]).join('.'));
}

export class RouterDynamicRouting {
  readonly eigrp: EIGRPEngine;
  readonly bgp: BGPEngine;
  /** RIP/OSPF exposed through the SAME contract (Adapter). */
  readonly rip: RipEngineAdapter;
  readonly ospf: OspfEngineAdapter;

  constructor(private readonly ctx: DynamicRoutingCtx) {
    this.eigrp = new EIGRPEngine(ctx.id);
    this.bgp = new BGPEngine(ctx.id);
    this.bgp.setBus(ctx.getBus());
    this.rip = new RipEngineAdapter(ctx.getRipEngine());
    this.ospf = new OspfEngineAdapter(() => ctx.getOspfIntegration());
    const deviceContext = {
      connectedNetworks: () => this.connected(),
      nextHopReachable: (nextHop: string) => this.ctx.bgpNextHop === undefined || this.ctx.bgpNextHop(new IPAddress(nextHop)) !== null,
      ribRoutes: () => this.ctx.getRoutingTable().filter((r) => this.ctx.holdsRoute?.(r) !== false).map((r) => ({
        network: r.network, mask: r.mask, type: r.type,
      })),
    };
    // Both engines now converse on the wire (EIGRP proto-88 frames, BGP
    // TCP/179): neither reads a peer engine, so no peer locator is wired.
    for (const e of [this.eigrp, this.bgp]) {
      e.setDeviceContext(deviceContext);
    }
    this.eigrp.setWire({
      send: (iface, destIp, packet) =>
        this.sendEigrpFrame(iface, destIp, packet),
    });
    // BGP converses over real TCP/179 sessions on the cable (no god-mode):
    // outbound via connect(), inbound via the listener wired lazily once
    // the TCP stack exists (see ensureBgpListener).
    this.bgpTcp = new BgpTcpAttachment(this.bgp, {
      ports: () => this.ctx.getPorts().entries(),
      tcpStack: () => this.ctx.getTcpStack(),
      egressInterfaceTowards: (ip) => this.ctx.egressInterfaceTowards?.(ip) ?? null,
    });
    // An UPDATE that lands on a peer's converge must still reach our RIB.
    this.bgp.setOnRibChange(() => this.reflectRib());
    // Same seam for EIGRP: a neighbour lost to its hold timer happens on
    // a timer, with nobody at the CLI, and must still reprogram the RIB.
    this.eigrp.setOnNeighborChange(() => this.reflectRib());
  }

  setScheduler(scheduler: IScheduler | null): void {
    this.eigrp.setScheduler(scheduler);
    this.bgp.setScheduler(scheduler);
  }

  private readonly bgpTcp: BgpTcpAttachment;

  /** Every routing protocol, uniformly (full consistency). */
  allEngines(): IRoutingProtocolEngine<unknown>[] {
    return [this.rip, this.ospf, this.eigrp, this.bgp] as
      IRoutingProtocolEngine<unknown>[];
  }

  // ── EIGRP wire transport ──────────────────────────────────────────

  /**
   * Encapsulate an EIGRP packet in IPv4 protocol 88, TTL 1 (RFC 7868
   * §4.2), and send the real frame out the port. Multicast maps to
   * its RFC 1112 MAC; unicast resolves through the ARP cache.
   */
  private sendEigrpFrame(iface: string, destIp: string,
    packet: EigrpPacket): void {
    const port = this.ctx.getPorts().get(iface);
    if (!port || !port.getIsUp()) return;
    const myIP = port.getIPAddress();
    if (!myIP) return;
    const ipPkt = createIPv4Packet(
      myIP, new IPAddress(destIp), IP_PROTO_EIGRP, 1, packet, eigrpWireLength(packet));
    const dstMAC = isMulticastIpv4(destIp)
      ? new MACAddress(ipv4MulticastToMac(destIp))
      : (this.ctx.getArpEntry(destIp)?.mac ?? MACAddress.broadcast());
    this.ctx.sendFrame(iface, {
      srcMAC: port.getMAC(), dstMAC,
      etherType: ETHERTYPE_IPV4, payload: ipPkt,
    });
  }

  /** EIGRP packets from the wire (proto 88) — the only path in. */
  receiveEigrpPacket(inPort: string, ipPkt: IPv4Packet): void {
    const payload = ipPkt.payload;
    if (!isEigrpPacket(payload)) return;
    this.eigrp.processPacket(
      inPort, ipPkt.sourceIP.toString(), payload,
      ipPkt.destinationIP.toString() === EIGRP_MULTICAST_IP);
    this.eigrpRibUpdate();
  }

  /**
   * The RIB update an EIGRP packet earns: `processPacket` stored what the
   * neighbour advertised, DUAL recomputes from it, and the result is
   * installed. Nothing goes back on the wire from this alone.
   *
   * Scoped to EIGRP on purpose. BGP has the same path of its own
   * (`setOnRibChange`, fired by every UPDATE it accepts), and an EIGRP
   * packet does not make a router redo its BGP best-path decision.
   * `reflectRib()` still reads BGP's contributed routes, but takes them
   * as BGP last computed them rather than recomputing them here.
   */
  private eigrpRibUpdate(): void {
    this.eigrp.refreshFromCache();
    this.reflectRib();
  }

  private connected(): ConnectedNetwork[] {
    const out: ConnectedNetwork[] = [];
    for (const [name, port] of this.ctx.getPorts()) {
      const ip = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (!ip || !mask || !port.getIsUp() || !port.lineProtocolHolds()) continue;
      out.push({
        network: networkOf(ip, mask), mask, iface: name, localIp: ip,
        bandwidthKbps: port.getEffectiveBandwidthKbps(),
        delayUsec: port.getDelayUs(),
      });
    }
    return out;
  }

  /** True if any dynamic engine is enabled (cheap forwarding guard). */
  hasActive(): boolean {
    return this.eigrp.isEnabled() || this.bgp.isEnabled();
  }

  /**
   * An interface went down: EIGRP declares its neighbours down at once
   * rather than waiting out their hold time, which is what IOS logs as
   * `is down: interface down`.
   */
  onInterfaceDown(iface: string): void {
    if (this.eigrp.isEnabled()) this.eigrp.onInterfaceDown(iface);
    this.fallOverExternalPeers(iface);
  }

  private fallOverExternalPeers(iface: string): void {
    const { asn, fastExternalFallover } = this.bgp.getConfig();
    const port = this.ctx.getPorts().get(iface);
    const ip = port?.getIPAddress();
    const mask = port?.getSubnetMask();
    if (!this.bgp.isEnabled() || fastExternalFallover === false || !ip || !mask) return;
    const lost = this.bgp.losePeers((peer, cfg) => cfg.remoteAs !== asn && (IPAddress.tryParse(peer)?.isInSameSubnet(ip, mask) ?? false));
    if (lost.length > 0) this.reflectRib();
  }

  /** Release protocol timers — the router is going away. */
  shutdownTimers(): void {
    this.eigrp.shutdownTimers();
    this.bgp.shutdownTimers();
  }

  /**
   * A full convergence round: pump Hellos, open sessions, recompute,
   * install. This is the control plane's *active* path, and it runs on
   * the events that genuinely change routing — a configuration command,
   * an interface going up or down. Never from the data path: a
   * convergence emits packets, and forwarding a packet must not emit
   * anything.
   *
   * Its passive counterpart is per-protocol, as on real hardware:
   * {@link eigrpRibUpdate} when an EIGRP packet lands, and BGP's own
   * `setOnRibChange` when an UPDATE does.
   */
  converge(): void {
    this.eigrp.converge();
    if (this.bgp.isEnabled()) this.bgpTcp.ensureListener();
    this.bgp.converge();
    this.reflectRib();
  }

  nextHopsMoved(): void { this.bgp.nextHopsMoved(); }

  private onLink(nextHop: IPAddress | null): boolean {
    return nextHop === null || this.ctx.bgpNextHop?.(nextHop)?.nextHop.equals(nextHop) !== false;
  }

  private reflectRib(): void {
    const table = this.ctx.getRoutingTable();
    const previous = table.filter((r) => r.type === 'eigrp' || r.type === 'bgp');
    const kept = table.filter((r) => r.type !== 'eigrp' && r.type !== 'bgp');
    const add = (rr: RibRoute): RouteEntry => {
      const route: RouteEntry = {
        network: rr.network,
        mask: rr.mask,
        nextHop: rr.nextHop,
        iface: rr.protocol !== 'bgp' ? rr.iface : this.onLink(rr.nextHop) ? this.ctx.bgpNextHop?.(rr.nextHop!)?.iface ?? rr.iface : '',
        type: rr.protocol as 'eigrp' | 'bgp',
        ad: rr.learnedBy === undefined ? rr.adminDistance : this.ctx.bgpPreference?.(rr.learnedBy) ?? rr.adminDistance,
        metric: rr.metric,
        routeType: rr.learnedBy ?? (rr.external === true ? 'external' : undefined),
      };
      return { ...route, installedAt: carriedInstallTime(previous, route) ?? this.ctx.getMonotonicClockMs() };
    };
    for (const rr of this.eigrp.getContributedRoutes()) kept.push(add(rr));
    for (const rr of this.bgp.getContributedRoutes()) kept.push(add(rr));
    this.ctx.setRoutingTable(kept);
  }
}

