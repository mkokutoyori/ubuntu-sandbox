import {
  EthernetFrame, MACAddress, IPAddress, SubnetMask,
  ARPPacket, ICMPPacket, IPv4Packet, type IPv4Option, UDPPacket,
  ETHERTYPE_ARP, ETHERTYPE_IPV4, IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP,
  createIPv4Packet,
} from '../core/types';
import { yieldWhenSliceIsSpent } from '@/events/CooperativeYield';
import {
  decrementForForwarding, isDirectedBroadcast, ipv4HeaderProblem,
  type ConnectedIpv4Prefix,
} from '../layers/internet/InternetLayer';
import {
  advanceSourceRoute, recordRoute, recordTimestamp, sourceRouteState,
} from '../layers/internet/Ipv4Options';
import { buildEchoReply } from '../icmp/IcmpEcho';
import {
  buildICMPError, mayGenerateICMPError, ICMP_UNREACH_PORT, type ICMPErrorType,
} from '../core/IcmpErrors';
import { Logger } from '../core/Logger';
import type { IEventBus } from '../../events/EventBus';
import type { IScheduler } from '../../events/Scheduler';
import type { CiscoPingRow } from './shells/cisco/ciscoPing';
import type { TracerouteHop, TracerouteProbe } from './Router';
import {
  echoDataBytesForDatagram, CISCO_ECHO_DATAGRAM_BYTES,
} from '../icmp/IcmpEcho';
import { IPV4_FLAG_DF } from '../core/Ipv4Fragmentation';

export interface EchoHooks {
  onResult?: (row: CiscoPingRow) => void;
  df?: boolean;
  tos?: number;
  sizeBytes?: number;
  ipOptions?: readonly IPv4Option[];
  shouldStop?: () => boolean;
}
import { DHCPPacket, DHCP_WIRE_BYTES } from '../dhcp/DHCPPacket';
import type { DHCPServer } from '../dhcp/DHCPServer';
import { buildDhcpServerReply, dhcpReplyRoute } from '../dhcp/DhcpServerExchange';
import { relayDhcpReply, relayDhcpRequest, type DhcpRelayHost } from '../dhcp/DhcpRelay';
import { dhcpLinkDestination, dhcpServerReplyFrame } from '../dhcp/DhcpServerReplyFrame';
import { NETWORK_OS_DHCP_EMISSION } from '../dhcp/DhcpIpEmission';
import { DHCP_SERVER_PORT } from '../core/WellKnownPorts';
import { buildUdpOverIpv4, type UdpSendRequest } from '../layers/transport/UdpEgress';

/** A Switched Virtual Interface. Exists (IP-less) once `interface Vlan N` is
 *  entered; gains an address on `ip address`. */
export interface SviInterface {
  vlan: number;
  ip?: IPAddress;
  mask?: SubnetMask;
  /** `no shutdown` state. SVIs are administratively down until brought up. */
  adminUp: boolean;
  /**
   * Configured DHCP relay targets (IOS `ip helper-address X` /
   * VRP `dhcp relay server-ip X`). Empty when the SVI is not relaying.
   * DHCP clients on this VLAN reach upstream DHCP servers through them.
   */
  helperAddresses: string[];
  dhcpClient?: boolean;
  arpTimeoutSec?: number | null;
  routedPort?: string;
  vrf?: string;
}

export function sviLabel(svi: SviInterface): string {
  return svi.routedPort ?? `Vlanif${svi.vlan}`;
}

/** The minimal surface the SVI plane needs from its hosting switch. */
export interface SviHost {
  readonly deviceId: string;
  getHostname(): string;
  msOfDay(): number;
  bus(): IEventBus;
  scheduler(): IScheduler;
  overlayForward?(vrf: string, packet: IPv4Packet): boolean;
  /** Bridge base MAC — every SVI shares it, like real IOS. */
  getBridgeMac(): MACAddress;
  /** Inject a frame into L2 forwarding on `vlan` (flood/unicast decision). */
  egressOnVlan(vlan: number, frame: EthernetFrame): void;
  /** True when the VLAN has at least one up, connected member port. */
  vlanHasActivePort(vlan: number): boolean;
  defaultGateway(): IPAddress | null;
  dhcpClientDeliver?(vlan: number, pkt: DHCPPacket): boolean;
  /** Read the switch's shared management ARP cache. */
  lookupArp(ip: string): MACAddress | null;
  /** Populate the switch's shared management ARP cache. */
  learnArp(ip: string, mac: MACAddress, iface: string, vlan: number): void;
  /** Forget an ARP entry. */
  forgetArp?(ip: string): void;
  /**
   * FHRP (VRRP/HSRP) VIP resolver — when configured, an ARP request
   * for a virtual IP the switch owns as Master returns the virtual
   * MAC that hosts must learn as their default-gateway MAC. Called
   * with the Vlanif name (e.g. `Vlanif10`) and the requester's IP.
   */
  fhrpVipArpOwner?(vlanIf: string, targetIp: string, requesterIp: string): string | null;
  fhrpOwnsVirtualMac?(vlanIf: string, mac: string): boolean;
  fhrpOwnsVip?(vlanIf: string, ip: string): boolean;
  /**
   * `no ip unreachables` sur la SVI d'entree. Le meme reglage que le
   * routeur applique par `isIcmpUnreachablesEnabled`, lu par la meme
   * commande et le meme magasin : sans ce port, la commande serait
   * acceptee, rendue par `show ip interface`, et n'empecherait aucun
   * message — un critere range et jamais evalue.
   */
  icmpUnreachablesEnabled?(vlan: number): boolean;
  acceptsSourceRouting?(): boolean;
  /**
   * `ip access-group <liste> in|out` sur la Vlanif. Le pendant de
   * `Router.deniedByInboundACL` et de son controle en sortie, lisant le
   * MEME moteur que la PACL d'un port physique — un Catalyst n'a qu'un
   * jeu de listes, quel que soit l'endroit ou on les accroche.
   */
  aclDeniesRouted?(vlan: number, direction: 'in' | 'out', pkt: IPv4Packet): boolean;
  /** RFC 3046 Option 82 insertion on relay, shared with the box's DHCP server config. */
  isDhcpRelayInfoEnabled?(): boolean;
  /** Un datagramme UDP adresse a CETTE machine, remis au port ouvert par son plan de controle. */
  deliverLocalUdp?(sourceIP: IPAddress, destinationPort: number, sourcePort: number, payload: unknown, destinationIP: IPAddress): boolean;
  deliverLocalTcp?(inVlan: number, sourceIP: IPAddress, pkt: IPv4Packet): boolean;
  /**
   * The box's own DHCP server, when it is serving its VLANs rather than
   * relaying them. Absent on a pure L2 switch.
   */
  getDhcpServer?(): DHCPServer | undefined;
  recordArp?(dir: 'rx' | 'tx', op: 'request' | 'reply'): void;
  /** NAT PREROUTING (DNAT), mirrors `Router.processIPv4`'s `translateInbound()` call. Absent on a switch with no `NATEngine`. */
  natTranslateInbound?(pkt: IPv4Packet, inIface: string): IPv4Packet | null;
  /** NAT POSTROUTING (SNAT/PAT), mirrors `Router.forwardPacket`'s `translateOutbound()` call. */
  natTranslateOutbound?(
    pkt: IPv4Packet, outIface: string, inIface: string,
    opts?: { isHairpin?: boolean; aclMatchPkt?: IPv4Packet },
  ): IPv4Packet | null;
  natIsOutsideInterface?(iface: string): boolean;
  /**
   * Les adresses locales de la boîte qui ne sont PAS portées par un
   * Vlanif — aujourd'hui les LoopBack. Sans ce crochet, une loopback ne
   * serait qu'un affichage : un ping vers elle arriverait sur un SVI,
   * ne correspondrait à aucune adresse locale, et serait routé au lieu
   * d'être répondu. C'est ce qui distingue une interface réelle d'une
   * décoration.
   */
  getNonSviLocalIps?(): readonly IPAddress[];
}

export interface SwitchStaticRoute {
  network: IPAddress;
  mask: SubnetMask;
  nextHop: IPAddress;
  preference: number;
}

/** La preference VRP par defaut d'une route statique. */
export const VRP_STATIC_PREFERENCE = 60;

function sameDestination(
  route: SwitchStaticRoute, network: IPAddress, mask: SubnetMask,
): boolean {
  return route.network.equals(network) && route.mask.toCIDR() === mask.toCIDR();
}

export class SwitchSvi {
  private readonly svis = new Map<number, SviInterface>();
  private readonly staticRoutes: SwitchStaticRoute[] = [];
  private pingId = 0;
  /** Inbound echo-replies observed during the current in-flight probe. */
  private pendingReply: { id: number; seq: number; fromIp: string; ttl: number } | null = null;
  private pendingError: { id: number; fromIp: string; unreachable: boolean } | null = null;

  constructor(private readonly host: SviHost) {}

  /**
   * Vrai quand l'adresse est une des nôtres — SVI actif ou LoopBack.
   * Une loopback est toujours joignable : c'est sa raison d'être, et
   * c'est pourquoi elle ne passe pas par un test `adminUp`.
   */
  isOwnAddress(ip: IPAddress): boolean {
    if ([...this.svis.values()].some((s) => s.adminUp && s.ip?.equals(ip))) return true;
    return (this.host.getNonSviLocalIps?.() ?? []).some((l) => l.equals(ip));
  }

  // ─── Configuration ────────────────────────────────────────────────

  /** `interface Vlan N` — materialise the SVI (admin-down, no IP) if new. */
  ensure(vlan: number): SviInterface {
    let svi = this.svis.get(vlan);
    if (!svi) { svi = { vlan, adminUp: false, helperAddresses: [] }; this.svis.set(vlan, svi); }
    return svi;
  }

  ensureRouted(vlan: number, portName: string): SviInterface {
    const svi: SviInterface = { vlan, adminUp: true, helperAddresses: [], routedPort: portName };
    this.svis.set(vlan, svi);
    return svi;
  }

  remove(vlan: number): void {
    this.svis.delete(vlan);
  }

  /** Append a DHCP relay target on `vlan`'s SVI (idempotent). */
  addHelperAddress(vlan: number, ip: string): void {
    const svi = this.ensure(vlan);
    if (!svi.helperAddresses.includes(ip)) svi.helperAddresses.push(ip);
  }

  /** Remove one DHCP relay target on `vlan`'s SVI. */
  removeHelperAddress(vlan: number, ip: string): boolean {
    const svi = this.svis.get(vlan);
    if (!svi) return false;
    const i = svi.helperAddresses.indexOf(ip);
    if (i < 0) return false;
    svi.helperAddresses.splice(i, 1);
    return true;
  }

  /** Create/replace the IP on `interface Vlan <vlan>`; preserves admin state. */
  configure(vlan: number, ip: IPAddress, mask: SubnetMask): void {
    const svi = this.ensure(vlan);
    svi.ip = ip;
    svi.mask = mask;
  }

  /** `no ip address` — drop the L3 address but keep the SVI itself. */
  clearIp(vlan: number): void {
    const svi = this.svis.get(vlan);
    if (svi) { svi.ip = undefined; svi.mask = undefined; }
  }

  /** `shutdown` / `no shutdown` on the SVI. */
  setAdminUp(vlan: number, up: boolean): void {
    this.ensure(vlan).adminUp = up;
  }

  setArpTimeout(vlan: number, seconds: number | null): void {
    this.ensure(vlan).arpTimeoutSec = seconds;
  }

  hasSvi(vlan: number): boolean { return this.svis.has(vlan); }
  getSvi(vlan: number): SviInterface | undefined { return this.svis.get(vlan); }
  list(): SviInterface[] {
    return [...this.svis.values()].sort((a, b) => a.vlan - b.vlan);
  }

  addStaticRoute(
    network: IPAddress, mask: SubnetMask, nextHop: IPAddress,
    preference: number | undefined = VRP_STATIC_PREFERENCE,
  ): void {
    const existing = this.staticRoutes.findIndex(r => sameDestination(r, network, mask)
      && r.nextHop.equals(nextHop));
    const pref = preference ?? VRP_STATIC_PREFERENCE;
    if (existing >= 0) this.staticRoutes[existing] = { network, mask, nextHop, preference: pref };
    else this.staticRoutes.push({ network, mask, nextHop, preference: pref });
  }

  removeStaticRoute(
    network: IPAddress, mask: SubnetMask,
    nextHop?: IPAddress, preference?: number,
  ): boolean {
    const idx = this.staticRoutes.findIndex(r => sameDestination(r, network, mask)
      && (nextHop === undefined || r.nextHop.equals(nextHop))
      && (preference === undefined || r.preference === preference));
    if (idx >= 0) { this.staticRoutes.splice(idx, 1); return true; }
    return false;
  }

  getStaticRoutes(): readonly SwitchStaticRoute[] { return this.staticRoutes; }

  getRoutingTable(vrf?: string): Array<{ network: IPAddress; mask: SubnetMask; nextHop?: IPAddress; preference?: number; address?: IPAddress; iface: string; proto: 'connected' | 'static' }> {
    const rows: Array<{ network: IPAddress; mask: SubnetMask; nextHop?: IPAddress; preference?: number; address?: IPAddress; iface: string; proto: 'connected' | 'static' }> = [];
    for (const svi of this.svis.values()) {
      if (!svi.adminUp || !svi.ip || !svi.mask || svi.vrf !== vrf) continue;
      rows.push({
        network: svi.ip.networkAddress(svi.mask),
        mask: svi.mask,
        address: svi.ip,
        iface: sviLabel(svi),
        proto: 'connected',
      });
    }
    for (const r of vrf === undefined ? this.staticRoutes : []) {
      const egress = this.svisFor(r.nextHop);
      rows.push({
        network: r.network,
        mask: r.mask,
        nextHop: r.nextHop,
        preference: r.preference,
        iface: egress ? sviLabel(egress) : '-',
        proto: 'static',
      });
    }
    return rows;
  }

  private svisFor(addr: IPAddress, vrf?: string): SviInterface | null {
    for (const svi of this.svis.values()) {
      if (!this.isLineUp(svi) || !svi.ip || !svi.mask || svi.vrf !== vrf) continue;
      if (svi.ip.isInSameSubnet(addr, svi.mask)) return svi;
    }
    return null;
  }

  lookupRoute(dst: IPAddress, vrf?: string): { nextHop: IPAddress; egress: SviInterface } | null {
    const direct = this.svisFor(dst, vrf);
    if (direct) return { nextHop: dst, egress: direct };
    if (vrf !== undefined) return null;
    const candidates = this.staticRoutes
      .filter(r => dst.isInSameSubnet(r.network, r.mask))
      .sort((a, b) => (b.mask.toCIDR() - a.mask.toCIDR()) || (a.preference - b.preference));
    for (const route of candidates) {
      const egress = this.svisFor(route.nextHop);
      if (egress) return { nextHop: route.nextHop, egress };
    }
    const gateway = this.host.defaultGateway();
    const egress = gateway === null ? null : this.svisFor(gateway);
    return gateway !== null && egress !== null ? { nextHop: gateway, egress } : null;
  }

  /** Line protocol is up when admin-up and the VLAN has a live member port. */
  isLineUp(svi: SviInterface): boolean {
    return svi.adminUp && this.host.vlanHasActivePort(svi.vlan);
  }

  /** Pick the SVI whose subnet contains `target` (source-interface selection). */
  private egressSviFor(target: IPAddress): SviInterface | null {
    for (const svi of this.svis.values()) {
      if (!svi.adminUp || !svi.ip || !svi.mask) continue;
      if (svi.ip.isInSameSubnet(target, svi.mask)) return svi;
    }
    // No connected subnet match: fall back to the first addressed, up SVI
    // (management default-gateway forwarding is a separate, later concern).
    for (const svi of this.svis.values()) if (svi.adminUp && svi.ip) return svi;
    return null;
  }

  // ─── Data-plane intercept ─────────────────────────────────────────

  /**
   * Inspect a frame the switch received on `ingressVlan`. Returns `true` when
   * the frame was consumed by the management plane and must not be forwarded
   * further (unicast addressed to us); `false` lets normal L2 forwarding run
   * (e.g. a broadcast ARP request, which still floods the VLAN).
   */
  intercept(ingressVlan: number, ingressPort: string, frame: EthernetFrame): boolean {
    const svi = this.svis.get(ingressVlan);
    if (svi?.dhcpClient && svi.adminUp && frame.etherType === ETHERTYPE_IPV4) {
      const ip = frame.payload as IPv4Packet | undefined;
      const udp = ip?.type === 'ipv4' ? ip.payload as UDPPacket | undefined : undefined;
      const reply = udp?.type === 'udp' ? udp.payload : undefined;
      if (udp?.destinationPort === 68 && reply instanceof DHCPPacket && reply.op === 2
        && this.host.dhcpClientDeliver?.(ingressVlan, reply)) {
        return true;
      }
    }
    if (!svi || !svi.adminUp || !svi.ip) return false;
    const selfIp = svi.ip;

    const myMac = this.host.getBridgeMac();
    let forUs = frame.dstMAC.equals(myMac)
      || this.host.fhrpOwnsVirtualMac?.(`Vlanif${ingressVlan}`, frame.dstMAC.toString()) === true;

    if (frame.etherType === ETHERTYPE_ARP) {
      const arp = frame.payload as ARPPacket;
      if (!arp || arp.type !== 'arp') return false;
      this.host.recordArp?.('rx', arp.operation);
      // Learn the sender either way, into the switch's shared mgmt cache.
      this.host.learnArp(arp.senderIP.toString(), arp.senderMAC, ingressPort, ingressVlan);

      if (arp.operation === 'request' && arp.targetIP.equals(selfIp)) {
        this.sendArpReply(ingressVlan, selfIp, arp);
        return false; // broadcast request still floods the VLAN
      }
      // VRRP: any group Master on this SVI answers ARP for the VIP
      // with the group's virtual MAC. Hosts thus learn the shared
      // gateway MAC rather than any physical bridge address.
      if (arp.operation === 'request' && this.host.fhrpVipArpOwner) {
        const vmac = this.host.fhrpVipArpOwner(
          `Vlanif${ingressVlan}`,
          arp.targetIP.toString(),
          arp.senderIP.toString(),
        );
        if (vmac) {
          this.sendVirtualArpReply(ingressVlan, arp, arp.targetIP, new MACAddress(vmac));
          return false;
        }
      }
      if (arp.operation === 'reply' && (forUs || arp.targetIP.equals(selfIp))) {
        return true; // unicast reply addressed to us — consume
      }
      return false;
    }

    if (frame.etherType === ETHERTYPE_IPV4) {
      const ip = frame.payload as IPv4Packet;
      if (!ip || ip.type !== 'ipv4') return forUs;
      const headerProblem = ipv4HeaderProblem(ip);
      if (headerProblem) {
        Logger.warn(this.host.deviceId, `svi:${headerProblem}-fail`,
          `invalid IPv4 header (${headerProblem}), dropping`);
        return true;
      }

      // A relay hop may reply with a broadcast dstMAC but an IP destination
      // that's genuinely one of our own SVIs (mirrors Router's own local-
      // delivery check, which is IP- not MAC-driven) — still "for us".
      if (!forUs && frame.dstMAC.isBroadcast()) {
        forUs = this.isOwnAddress(ip.destinationIP);
      }

      // DHCP relay: a client's DISCOVER/REQUEST is broadcast (dstMAC is not
      // ours), so this runs ahead of the forUs gate below — same treatment
      // as a broadcast ARP request, answered/relayed but still flooded.
      if (!forUs && ip.protocol === IP_PROTO_UDP) {
        const udp = ip.payload as UDPPacket | undefined;
        const dhcp = udp?.type === 'udp' ? udp.payload : undefined;
        if (udp?.destinationPort === 67 && dhcp instanceof DHCPPacket && dhcp.op === 1) {
          if (svi.helperAddresses.length > 0) {
            relayDhcpRequest(this.dhcpRelayHost(), `Vlanif${svi.vlan}`, dhcp, svi.helperAddresses);
          }
          else this.serveDhcpOnVlan(svi, dhcp);
        }
      }

      if (!forUs) return false;

      const routedBySource = sourceRouteState(ip, a => this.isOwnAddress(a));
      if (routedBySource.kind !== 'absent'
        && this.host.acceptsSourceRouting?.() === false) {
        Logger.info(this.host.deviceId, 'svi:source-route-denied',
          `source-routed packet from ${ip.sourceIP} dropped (no ip source-route)`);
        return true;
      }
      if (routedBySource.kind === 'malformed') {
        Logger.warn(this.host.deviceId, 'svi:source-route-malformed',
          `malformed source route from ${ip.sourceIP}, dropping`);
        return true;
      }

      /*
       * La liste ENTRANTE est consultee avant la traduction, comme sur
       * le routeur : une liste ecrite sur l'adresse publique doit voir
       * l'adresse que le client a composee, pas celle d'apres NAT.
       */
      if (this.host.aclDeniesRouted?.(ingressVlan, 'in', ip) === true) {
        this.sendIcmpError(ip, 'destination-unreachable', 13, ingressVlan);
        return true;
      }

      const originalPkt = ip;
      const natIn = this.host.natTranslateInbound?.(ip, `Vlanif${ingressVlan}`) ?? null;
      const workingIp = natIn ?? ip;

      if ((this.isOwnAddress(workingIp.destinationIP)
        || this.host.fhrpOwnsVip?.(`Vlanif${ingressVlan}`, workingIp.destinationIP.toString()) === true)
        && routedBySource.kind !== 'pending') {
        if (workingIp.protocol === IP_PROTO_ICMP) {
          const icmp = workingIp.payload as ICMPPacket;
          if (icmp?.icmpType === 'echo-request') {
            this.sendEchoReply(ingressVlan, workingIp.destinationIP, workingIp, icmp);
          } else if (icmp?.icmpType === 'echo-reply') {
            this.pendingReply = {
              id: icmp.id, seq: icmp.sequence,
              fromIp: workingIp.sourceIP.toString(), ttl: workingIp.ttl,
            };
          } else if (icmp?.icmpType === 'time-exceeded' || icmp?.icmpType === 'destination-unreachable') {
            const quoted = icmp.originalPacket?.payload as ICMPPacket | undefined;
            if (quoted?.type === 'icmp') {
              this.pendingError = {
                id: quoted.id, fromIp: workingIp.sourceIP.toString(),
                unreachable: icmp.icmpType === 'destination-unreachable',
              };
            }
          }
        } else if (workingIp.protocol === IP_PROTO_TCP) {
          const claimed = this.host.deliverLocalTcp?.(
            ingressVlan, workingIp.sourceIP, workingIp,
          ) ?? false;
          if (!claimed) {
            this.sendIcmpError(workingIp, 'destination-unreachable', ICMP_UNREACH_PORT, ingressVlan);
          }
        } else if (workingIp.protocol === IP_PROTO_UDP) {
          const udp = workingIp.payload as UDPPacket | undefined;
          const dhcp = udp?.type === 'udp' ? udp.payload : undefined;
          if (dhcp instanceof DHCPPacket && dhcp.op === 2) {
            relayDhcpReply(this.dhcpRelayHost(), dhcp);
          } else if (udp?.type === 'udp') {
            // Tout ce qui n'est pas DHCP tombait ici en silence, donc un
            // Catalyst ne pouvait etre le client d'aucun protocole UDP :
            // il emettait la question et n'entendait jamais la reponse.
            const claimed = this.host.deliverLocalUdp?.(
              workingIp.sourceIP, udp.destinationPort, udp.sourcePort, udp.payload, workingIp.destinationIP,
            ) ?? false;
            if (!claimed) {
              this.sendIcmpError(workingIp, 'destination-unreachable', ICMP_UNREACH_PORT, ingressVlan);
            }
          }
        }
        return true;
      }

      this.forwardIpPacket(ingressVlan, workingIp, originalPkt);
      return true;
    }

    return false;
  }

  private dhcpRelayHost(): DhcpRelayHost {
    const sviNamed = (iface: string): SviInterface | undefined =>
      [...this.svis.values()].find(svi => `Vlanif${svi.vlan}` === iface);
    const server = (): DHCPServer | undefined => this.host.getDhcpServer?.();
    return {
      deviceId: this.host.deviceId,
      hostname: () => this.host.getHostname(),
      bus: () => this.host.bus(),
      interfaceAddress: (iface) => {
        const svi = sviNamed(iface);
        return svi?.adminUp === true ? svi.ip ?? null : null;
      },
      interfaceOwning: (address) => {
        const owner = [...this.svis.values()]
          .find(svi => svi.adminUp && svi.ip?.toString() === address);
        return owner === undefined ? null : `Vlanif${owner.vlan}`;
      },
      sendToServer: (address, packet) => this.sendIpv4FrameArpAware(packet, address),
      deliverReply: (iface, reply, route) => {
        const svi = sviNamed(iface);
        if (svi?.ip === undefined) return;
        this.host.egressOnVlan(svi.vlan, dhcpServerReplyFrame(
          reply, svi.ip, this.host.getBridgeMac(), dhcpLinkDestination(route, reply.chaddr), NETWORK_OS_DHCP_EMISSION));
      },
      relayInformationOption: () => this.host.isDhcpRelayInfoEnabled?.() ?? false,
      countForward: () => server()?.countRelayForward(),
      countReply: () => server()?.countRelayReply(),
      countDrop: () => server()?.countRelayDrop(),
    };
  }

  /**
   * The switch is the DHCP server for this VLAN (no `ip helper-address`):
   * answer the client's broadcast on the VLAN it came in on, running the
   * same RFC 2131 server path a router does.
   */
  private serveDhcpOnVlan(svi: SviInterface, pkt: DHCPPacket): void {
    const server = this.host.getDhcpServer?.();
    if (!server || !server.isEnabled() || !svi.ip) return;
    server.setServerOwnedAddresses([...this.svis.values()].flatMap(({ ip }) => (ip ? [ip.toString()] : [])));
    server.setServerIdentifier(svi.ip.toString());
    const reply = buildDhcpServerReply(pkt, {
      server,
      localGatewayIP: svi.ip.toString(),
    });
    if (!reply) return;
    const route = dhcpReplyRoute(pkt, reply);
    if (route.kind === 'relay') {
      this.sendUdpDatagram({
        destination: new IPAddress(route.relay),
        destinationPort: DHCP_SERVER_PORT, sourcePort: DHCP_SERVER_PORT,
        payload: reply, payloadBytes: DHCP_WIRE_BYTES,
      });
      return;
    }
    this.host.egressOnVlan(svi.vlan, dhcpServerReplyFrame(
      reply, svi.ip, this.host.getBridgeMac(), dhcpLinkDestination(route, pkt.chaddr), NETWORK_OS_DHCP_EMISSION));
  }

  /**
   * Un datagramme UDP emis PAR le switch, route comme n'importe quel
   * paquet que la SVI origine — c'est le meme chemin que le relais DHCP
   * emprunte deja, extrait pour que le plan de controle puisse s'en
   * servir sans redecouvrir la route et l'ARP.
   */
  sendIpv4FrameArpAware(packet: IPv4Packet, nextHop: IPAddress): boolean {
    const route = this.lookupRoute(nextHop);
    if (!route || !route.egress.ip) return false;
    const nextHopMac = this.resolveArp(route.egress.vlan, route.egress.ip, route.nextHop);
    if (!nextHopMac) return false;

    this.host.egressOnVlan(route.egress.vlan, {
      srcMAC: this.host.getBridgeMac(), dstMAC: nextHopMac,
      etherType: ETHERTYPE_IPV4, payload: packet,
    });
    return true;
  }

  sourceAddressFor(destination: IPAddress): IPAddress | null {
    return this.lookupRoute(destination)?.egress.ip ?? null;
  }

  sendUdpDatagram(request: UdpSendRequest): boolean {
    const route = this.lookupRoute(request.destination);
    if (!route || !route.egress.ip) return false;
    const nextHopMac = this.resolveArp(route.egress.vlan, route.egress.ip, route.nextHop);
    if (!nextHopMac) return false;

    this.host.egressOnVlan(route.egress.vlan, {
      srcMAC: this.host.getBridgeMac(), dstMAC: nextHopMac,
      etherType: ETHERTYPE_IPV4,
      payload: buildUdpOverIpv4(request.source ?? route.egress.ip, request),
    });
    return true;
  }

  sendUdpBytes(
    destination: IPAddress, destinationPort: number,
    sourcePort: number, payload: Uint8Array, source?: IPAddress,
  ): boolean {
    return this.sendUdpDatagram({
      destination, destinationPort, sourcePort,
      payload, payloadBytes: payload.length, source,
    });
  }

  routeFromOverlay(vrf: string, ip: IPv4Packet): void {
    this.forwardIpPacket(0, ip, ip, vrf);
  }

  hasVrfSvi(vrf: string): boolean {
    return [...this.svis.values()].some((svi) => svi.vrf === vrf);
  }

  private forwardIpPacket(ingressVlan: number, ip: IPv4Packet, originalPkt: IPv4Packet = ip, ingressVrf?: string): void {
    const sourceRoute = sourceRouteState(ip, a => this.isOwnAddress(a));
    const decision = decrementForForwarding(ip);
    if (decision.kind === 'expired') {
      const ingressSvi = this.svis.get(ingressVlan);
      if (ingressSvi?.ip) this.sendIcmpError(ip, 'time-exceeded', 0);
      return;
    }
    const lookupTarget = sourceRoute.kind === 'pending'
      ? sourceRoute.nextHop : ip.destinationIP;
    const routedVrf = ingressVrf ?? this.svis.get(ingressVlan)?.vrf;
    const route = this.lookupRoute(lookupTarget, routedVrf);
    if (!route && routedVrf !== undefined && this.host.overlayForward?.(routedVrf, decision.packet) === true) return;
    if (!route) {
      const ingressSvi = this.svis.get(ingressVlan);
      if (ingressSvi?.ip) this.sendIcmpError(ip, 'destination-unreachable', 0, ingressVlan);
      return;
    }
    const nextHopMac = this.resolveArpFresh(route.egress.vlan, route.egress.ip!, route.nextHop);
    if (!nextHopMac) {
      const ingressSvi = this.svis.get(ingressVlan);
      if (ingressSvi?.ip) this.sendIcmpError(ip, 'destination-unreachable', 1, ingressVlan);
      return;
    }
    let fwd: IPv4Packet = decision.packet;

    const egressAddress = route.egress.ip;
    if (sourceRoute.kind === 'pending') {
      if (sourceRoute.strict && !route.nextHop.equals(sourceRoute.nextHop)) {
        this.sendIcmpError(ip, 'destination-unreachable', 5, ingressVlan);
        return;
      }
      if (egressAddress) fwd = advanceSourceRoute(fwd, sourceRoute, egressAddress);
    }
    if (egressAddress) {
      const recorded = recordRoute(fwd, egressAddress);
      if (recorded.kind === 'error') {
        Logger.warn(this.host.deviceId, 'svi:record-route-malformed',
          `record route from ${ip.sourceIP} has no room for an address, dropping`);
        return;
      }
      fwd = recorded.packet;
      const stamped = recordTimestamp(fwd, {
        address: egressAddress,
        msOfDay: this.host.msOfDay(),
        owns: named => this.isOwnAddress(named),
      });
      if (stamped.kind === 'error') {
        Logger.warn(this.host.deviceId, 'svi:timestamp-malformed',
          `timestamp option from ${ip.sourceIP} is malformed, dropping`);
        return;
      }
      fwd = stamped.packet;
    }

    if (this.host.natTranslateOutbound) {
      const outIface = `Vlanif${route.egress.vlan}`;
      const inIface = `Vlanif${ingressVlan}`;
      const isHairpin = !(this.host.natIsOutsideInterface?.(outIface) ?? false)
        && originalPkt.destinationIP.toString() !== fwd.destinationIP.toString();
      const natOut = this.host.natTranslateOutbound(fwd, outIface, inIface,
        isHairpin ? { isHairpin: true, aclMatchPkt: originalPkt } : undefined);
      if (natOut) fwd = natOut;
    }

    /*
     * La liste SORTANTE est consultee apres la traduction, comme sur le
     * routeur : elle voit l'adresse sous laquelle le paquet paraitra
     * vraiment sur le fil.
     */
    if (this.host.aclDeniesRouted?.(route.egress.vlan, 'out', fwd) === true) {
      this.sendIcmpError(ip, 'destination-unreachable', 13, ingressVlan);
      return;
    }

    this.host.egressOnVlan(route.egress.vlan, {
      srcMAC: this.host.getBridgeMac(), dstMAC: nextHopMac,
      etherType: ETHERTYPE_IPV4, payload: fwd,
    });
  }

  private connectedPrefixes(): ConnectedIpv4Prefix[] {
    const out: ConnectedIpv4Prefix[] = [];
    for (const svi of this.svis.values()) {
      if (svi.ip && svi.mask) out.push({ address: svi.ip, mask: svi.mask });
    }
    return out;
  }

  private sendIcmpError(
    orig: IPv4Packet, icmpType: ICMPErrorType, code: number, ingressVlan?: number,
  ): void {
    if (icmpType === 'destination-unreachable' && ingressVlan !== undefined
      && this.host.icmpUnreachablesEnabled?.(ingressVlan) === false) return;
    if (!mayGenerateICMPError(orig)) return;
    if (isDirectedBroadcast(orig.destinationIP, this.connectedPrefixes())) return;
    const replyRoute = this.lookupRoute(orig.sourceIP);
    if (!replyRoute || !replyRoute.egress.ip) return;
    const replyMac = this.resolveArp(replyRoute.egress.vlan, replyRoute.egress.ip, replyRoute.nextHop);
    if (!replyMac) return;
    this.host.egressOnVlan(replyRoute.egress.vlan, {
      srcMAC: this.host.getBridgeMac(), dstMAC: replyMac,
      etherType: ETHERTYPE_IPV4,
      payload: buildICMPError(replyRoute.egress.ip, orig, icmpType, code, 64),
    });
  }

  // ─── Ping driver ──────────────────────────────────────────────────

  /**
   * Drive `count` ICMP echoes from the management SVI to `target`. Mirrors
   * `Router.executePingSequence` so the shared {@link formatCiscoPing} renders
   * both. Returns `[]` when the box has no usable source interface or the
   * peer never answers ARP (rendered as "Success rate is 0 percent").
   */
  async executePingSequence(
    target: IPAddress, count = 5, timeoutMs = 2000, sourceIPStr?: string,
    hooks?: EchoHooks,
  ): Promise<CiscoPingRow[]> {
    let svi: SviInterface | null = null;
    if (sourceIPStr) {
      for (const s of this.svis.values()) {
        if (s.adminUp && s.ip?.toString() === sourceIPStr) { svi = s; break; }
      }
    }
    const route = this.lookupRoute(target);
    svi ??= route?.egress ?? this.egressSviFor(target);
    if (!svi || !svi.ip) return [];
    const selfIp = svi.ip;
    const nextHop = route !== null && route.egress === svi ? route.nextHop : target;

    // Self-ping: every SVI address answers immediately.
    for (const s of this.svis.values()) {
      if (s.ip?.equals(target)) {
        const propres: CiscoPingRow[] = [];
        for (let k = 1; k <= count; k++) {
          const row: CiscoPingRow = {
            success: true, rttMs: 0.01, ttl: 255, seq: k, fromIP: target.toString(),
          };
          propres.push(row);
          hooks?.onResult?.(row);
          if (hooks?.shouldStop?.()) break;
        }
        return propres;
      }
    }

    const results: CiscoPingRow[] = [];
    for (let seq = 1; seq <= count; seq++) {
      const targetMac = this.resolveArp(svi.vlan, selfIp, nextHop);
      const row = targetMac === null
        ? { success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: 'timeout' }
        : this.sendEcho(svi.vlan, selfIp, target, targetMac, seq, hooks);
      if (!row.success) await this.host.scheduler().delay(timeoutMs);
      results.push(row);
      hooks?.onResult?.(row);
      if (hooks?.shouldStop?.()) break;
      await yieldWhenSliceIsSpent();
    }
    return results;
  }

  // ─── Outbound frame builders ──────────────────────────────────────

  private resolveArpFresh(vlan: number, selfIp: IPAddress, target: IPAddress): MACAddress | null {
    this.host.forgetArp?.(target.toString());
    const req: ARPPacket = {
      type: 'arp', operation: 'request',
      senderMAC: this.host.getBridgeMac(), senderIP: selfIp,
      targetMAC: MACAddress.broadcast(), targetIP: target,
    };
    this.host.recordArp?.('tx', 'request');
    this.host.egressOnVlan(vlan, {
      srcMAC: this.host.getBridgeMac(), dstMAC: MACAddress.broadcast(),
      etherType: ETHERTYPE_ARP, payload: req,
    });
    return this.host.lookupArp(target.toString());
  }

  private resolveArp(vlan: number, selfIp: IPAddress, target: IPAddress): MACAddress | null {
    const cached = this.host.lookupArp(target.toString());
    if (cached) return cached;

    const req: ARPPacket = {
      type: 'arp', operation: 'request',
      senderMAC: this.host.getBridgeMac(), senderIP: selfIp,
      targetMAC: MACAddress.broadcast(), targetIP: target,
    };
    this.host.recordArp?.('tx', 'request');
    this.host.egressOnVlan(vlan, {
      srcMAC: this.host.getBridgeMac(), dstMAC: MACAddress.broadcast(),
      etherType: ETHERTYPE_ARP, payload: req,
    });
    // Synchronous cable delivery: the reply (if any) was processed by
    // intercept() before egressOnVlan returned.
    return this.host.lookupArp(target.toString());
  }

  private emitEcho(
    vlan: number, selfIp: IPAddress, target: IPAddress, nextHopMac: MACAddress, seq: number,
    ttl: number, hooks?: EchoHooks,
  ): number {
    const id = (this.pingId = (this.pingId + 1) & 0xffff);
    const dataSize = echoDataBytesForDatagram(
      hooks?.sizeBytes ?? CISCO_ECHO_DATAGRAM_BYTES);
    const icmp: ICMPPacket = {
      type: 'icmp', icmpType: 'echo-request', code: 0, id, sequence: seq, dataSize,
    };
    const ipPkt = createIPv4Packet(
      selfIp, target, IP_PROTO_ICMP, ttl, icmp, 8 + dataSize,
      hooks?.ipOptions === undefined ? {} : { ipOptions: [...hooks.ipOptions] });
    if (hooks?.tos) ipPkt.tos = hooks.tos;
    if (hooks?.df) ipPkt.flags |= IPV4_FLAG_DF;
    this.pendingReply = null;
    this.pendingError = null;

    this.host.egressOnVlan(vlan, {
      srcMAC: this.host.getBridgeMac(), dstMAC: nextHopMac,
      etherType: ETHERTYPE_IPV4, payload: ipPkt,
    });
    return id;
  }

  private sendEcho(
    vlan: number, selfIp: IPAddress, target: IPAddress, targetMac: MACAddress, seq: number,
    hooks?: EchoHooks,
  ): CiscoPingRow {
    const id = this.emitEcho(vlan, selfIp, target, targetMac, seq, 255, hooks);
    const reply = this.pendingReply;
    this.pendingReply = null;
    if (reply && reply.id === id && reply.seq === seq) {
      return { success: true, rttMs: 1, ttl: reply.ttl, seq, fromIP: reply.fromIp };
    }
    return { success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: 'timeout' };
  }

  /**
   * Trace the path to `target` from the management SVIs: one echo per probe with a TTL that grows by one per hop,
   * answered by a time-exceeded from each router on the way and by an echo reply from the destination.
   */
  async executeTraceroute(
    target: IPAddress, maxHops = 30, timeoutMs = 2000, probesPerHop = 3, firstTtl = 1,
  ): Promise<TracerouteHop[]> {
    const route = this.lookupRoute(target);
    if (!route || !route.egress.ip) return [];
    const selfIp = route.egress.ip;
    const nextHopMac = this.resolveArp(route.egress.vlan, selfIp, route.nextHop);
    if (!nextHopMac) {
      await this.host.scheduler().delay(timeoutMs);
      return [{ hop: 1, timeout: true, probes: [{ responded: false }] }];
    }

    const hops: TracerouteHop[] = [];
    for (let ttl = firstTtl; ttl <= maxHops; ttl++) {
      const probes: TracerouteProbe[] = [];
      let reached = false;
      for (let p = 0; p < probesPerHop; p++) {
        const id = this.emitEcho(route.egress.vlan, selfIp, target, nextHopMac, p + 1, ttl);
        const reply = this.pendingReply;
        const error = this.pendingError;
        this.pendingReply = null;
        this.pendingError = null;
        if (reply && reply.id === id) {
          probes.push({ responded: true, rttMs: 1, ip: reply.fromIp });
          reached = true;
        } else if (error && error.id === id) {
          probes.push({ responded: true, rttMs: 1, ip: error.fromIp, unreachable: error.unreachable });
        } else {
          probes.push({ responded: false });
          await this.host.scheduler().delay(timeoutMs);
        }
      }
      const firstResponded = probes.find((probe) => probe.responded);
      const firstUnreachable = probes.find((probe) => probe.unreachable);
      hops.push({
        hop: ttl, ip: firstResponded?.ip, rttMs: firstResponded?.rttMs,
        timeout: firstResponded === undefined, unreachable: firstUnreachable !== undefined, probes,
      });
      if (reached || firstUnreachable !== undefined) break;
      await yieldWhenSliceIsSpent();
    }
    return hops;
  }

  private sendArpReply(vlan: number, selfIp: IPAddress, req: ARPPacket): void {
    Logger.info(this.host.deviceId, 'svi:arp-reply',
      `${this.host.getHostname()}: ARP reply for ${selfIp} (Vlan${vlan})`);
    const reply: ARPPacket = {
      type: 'arp', operation: 'reply',
      senderMAC: this.host.getBridgeMac(), senderIP: selfIp,
      targetMAC: req.senderMAC, targetIP: req.senderIP,
    };
    this.host.recordArp?.('tx', 'reply');
    this.host.egressOnVlan(vlan, {
      srcMAC: this.host.getBridgeMac(), dstMAC: req.senderMAC,
      etherType: ETHERTYPE_ARP, payload: reply,
    });
  }

  /**
   * VRRP-flavoured ARP reply — sender MAC is the group's virtual MAC
   * (RFC 5798 §7.3), not the bridge MAC. Hosts thus learn the shared
   * gateway MAC and keep sending to it across a Master/Backup swap.
   */
  private sendVirtualArpReply(
    vlan: number, req: ARPPacket, vip: IPAddress, virtualMac: MACAddress,
  ): void {
    Logger.info(this.host.deviceId, 'svi:vrrp-arp-reply',
      `${this.host.getHostname()}: VRRP ARP reply for ${vip} → ${virtualMac} (Vlan${vlan})`);
    const reply: ARPPacket = {
      type: 'arp', operation: 'reply',
      senderMAC: virtualMac, senderIP: vip,
      targetMAC: req.senderMAC, targetIP: req.senderIP,
    };
    this.host.recordArp?.('tx', 'reply');
    this.host.egressOnVlan(vlan, {
      srcMAC: virtualMac, dstMAC: req.senderMAC,
      etherType: ETHERTYPE_ARP, payload: reply,
    });
  }

  private sendEchoReply(
    vlan: number, selfIp: IPAddress, reqIp: IPv4Packet, reqIcmp: ICMPPacket,
  ): void {
    const ipPkt = buildEchoReply(reqIp, reqIcmp, selfIp, 255, reqIp.flags, 0, this.host.msOfDay());
    const route = this.lookupRoute(ipPkt.destinationIP, this.svis.get(vlan)?.vrf);
    const egressVlan = route?.egress.vlan ?? vlan;
    const nextHopMac = route !== null && route.egress.ip !== undefined
      ? this.resolveArp(route.egress.vlan, route.egress.ip, route.nextHop)
      : this.host.lookupArp(ipPkt.destinationIP.toString());
    this.host.egressOnVlan(egressVlan, {
      srcMAC: this.host.getBridgeMac(),
      dstMAC: nextHopMac ?? MACAddress.broadcast(),
      etherType: ETHERTYPE_IPV4, payload: ipPkt,
    });
  }
}
