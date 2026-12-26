/**
 * LinuxNetKernel - Narrow façade over the L2/L3 stack of an `EndHost`.
 *
 * Commands (`LinuxCommand` implementations) only see the network through
 * this interface. They never import `EndHost`, `LinuxPC`, `LinuxServer` or
 * `LinuxMachine` — which is what makes them unit-testable with a fake
 * kernel and no `Equipment` at all.
 *
 * The concrete implementation is built inside `LinuxMachine` via
 * `createLinuxNetKernel(host)`. Because that factory lives as a method on
 * `LinuxMachine` (which extends `EndHost`), it can close over protected
 * members like `arpTable`, `dhcpClient`, `ipForwardEnabled`,
 * `executePingSequence`, `executeTraceroute` and
 * `extractPorts`.
 *
 * See `linux_gap.md` §7.3.
 */

import type { NeighborCacheEntry } from '../host/NeighborCache';
import type { DestinationPolicy, DestinationSelectionPort } from '../../layers/internet/DestinationSelection';
import type { Port } from '../../hardware/Port';
import type { TcpWireOutcome } from '../../tcp/types';
import type { TcpOpenAttempt, TcpSocket } from '../../tcp/TcpStack';
import type { PortNumber } from '../../core/ports/PortNumber';
import type { IPAddress, IPv6Address, SubnetMask, MACAddress, IPv4Packet } from '../../core/types';
import type { ARPEntry, HostRouteEntry, HostIPv6RouteEntry, HostPolicyRule, HostPolicyRuleSpec, PingResult, TraceProbeMethod, TraceSocketOptions, EchoOptions, Echo6Options, EchoRoute, ConnectedUdpSocket, RouteException, UdpErrorReport, TcpExchangeSocketOptions, UdpConnectOptions } from '../EndHost';
import type { Errno } from '../../core/Errno';
import type { DHCPClient } from '../../dhcp/DHCPClient';
import type { DnsQueryFn } from '../../dns/compat/DnsWireCompat';
import type { TcpStack } from '../../tcp/TcpStack';
import type { TcpdumpDeps } from './network/tcpdump/TcpdumpRunner';
import type { TcpreplayDeps } from './network/tcpreplay/TcpreplayRunner';
import type { IScheduler } from '@/events/Scheduler';
import type { SnmpClientSession } from '@/network/snmp/SnmpClientSession';

export interface TracerouteProbe {
  /** True if this probe got a response (Time Exceeded, echo-reply, Port Unreachable, …). */
  responded: boolean;
  rttMs?: number;
  ip?: string;
  unreachable?: boolean;
  /** ICMP Destination Unreachable code (0=!N, 1=!H, 2=!P, 3=!X, 13=!A). */
  icmpCode?: number;
  icmpType?: number;
}

export interface TracerouteHop {
  hop: number;
  /** IP of the first responding probe. */
  ip?: string;
  /** RTT of the first responding probe (backward compat). */
  rttMs?: number;
  timeout: boolean;
  /** True when any probe got ICMP Destination Unreachable. */
  unreachable?: boolean;
  /** ICMP code from the first unreachable probe (0=!N, 1=!H, 2=!P, 13=!A). */
  icmpCode?: number;
  /** Per-probe detail — length equals probesPerHop. */
  probes: TracerouteProbe[];
}

export interface RawIpOptions {
  sourceIp?: IPAddress;
  ttl?: number;
  dataSize?: number;
  identification?: number;
  flags?: number;
  fragmentOffset?: number;
  icmpEcho?: { id: number; sequence: number };
}

export interface LinuxNetKernel {
  // ─── Interfaces ──────────────────────────────────────────────────
  /** Ordered map of port name → Port, as seen by `ip`, `ifconfig`, `arp`. */
  getPorts(): ReadonlyMap<string, Port>;

  /**
   * Stable ifindex for an interface, assigned once when the name is first
   * seen and never recomputed from list position. `lo` is always 1.
   */
  getIfIndex(name: string): number;

  buildTcpdumpDeps(): TcpdumpDeps;

  buildTcpreplayDeps(stdin?: string): TcpreplayDeps;

  /** Configure IPv4 address + mask on an interface. */
  configureInterface(name: string, ip: IPAddress, mask: SubnetMask): boolean;

  /** Remove IPv4 address from an interface (`ip addr del`). */
  clearInterfaceIP(name: string): void;

  addSecondaryInterfaceIP(name: string, ip: IPAddress, mask: SubnetMask): void;

  removeSecondaryInterfaceIP(name: string, ip: IPAddress): void;

  /** Set admin state up/down (`ip link set dev X up/down`). */
  setInterfaceAdmin(name: string, enabled: boolean): void;

  announceInterfaceAddresses(name: string): void;

  /** True if this interface was configured via DHCP (dynamic). */
  isDHCPConfigured(name: string): boolean;
  dhcpLeaseRemainingSec(name: string): number | null;

  /** Configure an IPv6 address on an interface, inserting its connected route. */
  configureIPv6Interface(name: string, address: IPv6Address, prefixLength: number): boolean;
  removeIPv6Interface(name: string, address: IPv6Address): boolean;

  // ─── Routing ─────────────────────────────────────────────────────
  getRoutingTable(): HostRouteEntry[];
  getIPv6RoutingTable(): HostIPv6RouteEntry[];
  setDefaultGateway6(gateway: IPv6Address): void;
  addIPv6StaticRoute(
    prefix: IPv6Address, prefixLength: number,
    nextHop: IPv6Address | null, iface: string, metric?: number,
  ): void;
  removeIPv6StaticRoute(
    prefix: IPv6Address, prefixLength: number, nextHop?: IPv6Address | null,
  ): boolean;
  addStaticRoute(network: IPAddress, mask: SubnetMask, gw: IPAddress, metric?: number): boolean;
  addDeviceRoute(network: IPAddress, mask: SubnetMask, iface: string, metric?: number): boolean;
  removeRoute(
    network: IPAddress,
    mask: SubnetMask,
    filter?: { nextHop?: IPAddress | null; metric?: number },
  ): boolean;
  setDefaultGateway(gw: IPAddress): void;
  gatewayReachable(gw: IPAddress): boolean;
  getDefaultGateway(): IPAddress | null;
  clearDefaultGateway(): void;
  addDefaultRouteEntry(gw: IPAddress, metric: number, mode: 'add' | 'append' | 'replace'): boolean;
  removeDefaultRouteEntry(filter: { nextHop?: IPAddress; metric?: number }): boolean;

  // ─── Policy routing (`ip rule` + `ip route ... table <ID>`) ──────
  getRoutingTableFor(tableId: number): HostRouteEntry[];
  addStaticRouteToTable(tableId: number, network: IPAddress, mask: SubnetMask, gw: IPAddress, metric?: number): boolean;
  addDeviceRouteToTable(tableId: number, network: IPAddress, mask: SubnetMask, iface: string, metric?: number): boolean;
  stampRouteProtocol(tableId: number, network: IPAddress, mask: SubnetMask, protocol: string): void;
  removeRouteFromTable(
    tableId: number,
    network: IPAddress,
    mask: SubnetMask,
    filter?: { nextHop?: IPAddress | null; metric?: number },
  ): boolean;
  addPolicyRule(rule: HostPolicyRuleSpec): void;
  removePolicyRule(priority: number): boolean;
  getPolicyRules(): HostPolicyRule[];
  resolveRouteFromTable(
    targetIP: IPAddress,
    fromIP: IPAddress | null,
  ): { iface: string; nextHopIP: IPAddress; table: number; source?: IPAddress } | null;

  // ─── ARP ─────────────────────────────────────────────────────────
  getArpTable(): ReadonlyMap<string, ARPEntry>;
  getNeighborCache(): ReadonlyMap<string, NeighborCacheEntry>;
  addStaticARP(ip: IPAddress, mac: MACAddress, iface: string): void;
  deleteARP(ip: IPAddress): boolean;
  clearARPTable(): void;
  /** RFC 5227 gratuitous ARP broadcast (`arping -A`/`-U`). False if the interface has no cable. */
  sendGratuitousArp(iface: string, ip: IPAddress, mode: 'request' | 'reply', target?: IPAddress): boolean;
  probeArp(iface: string, target: IPAddress, timeoutMs: number): Promise<MACAddress | null>;

  // ─── L3 probes ───────────────────────────────────────────────────
  /** True if the kernel has a route (default or specific) to reach `target`. */
  hasRoute(target: IPAddress): boolean;

  getScheduler(): IScheduler;

  pingSequence(
    target: IPAddress,
    count: number,
    timeoutMs?: number,
    ttl?: number,
    opts?: EchoOptions,
  ): Promise<PingResult[]>;

  echoRouteFor(target: IPAddress, socket: TraceSocketOptions): EchoRoute | null;

  allocateEchoIdent(): number;

  isBroadcastDestination(target: IPAddress): boolean;

  canReach6(target: IPv6Address): boolean;

  destinationSelectionPort(): DestinationSelectionPort;

  destinationPolicy(): DestinationPolicy;

  /** ICMPv6 echo through the real NDP/route resolution path (`ping6`). */
  ping6Sequence(
    target: IPv6Address,
    count: number,
    timeoutMs?: number,
    opts?: Echo6Options,
  ): Promise<PingResult[]>;

  traceroute(
    target: IPAddress, maxHops?: number, probesPerHop?: number, firstTtl?: number,
    timeoutMs?: number, method?: TraceProbeMethod, socket?: TraceSocketOptions,
    hooks?: { onHop?: (hop: TracerouteHop) => void; shouldStop?: () => boolean; compressedWaitMs?: number },
  ): Promise<TracerouteHop[]>;

  traceroute6(
    target: IPv6Address, maxHops?: number, probesPerHop?: number, firstTtl?: number,
    timeoutMs?: number, method?: TraceProbeMethod, socket?: TraceSocketOptions,
    hooks?: { onHop?: (hop: TracerouteHop) => void; shouldStop?: () => boolean; compressedWaitMs?: number },
  ): Promise<TracerouteHop[]>;

  canTraceTo(target: IPAddress, socket: TraceSocketOptions): boolean;

  canTraceTo6(target: IPv6Address, socket: TraceSocketOptions): boolean;

  isLocalAddress(ip: IPAddress): boolean;

  isLocalAddress6(ip: IPv6Address): boolean;

  /** Emit a single locally-originated UDP probe (for UDP-mode traceroute and the like). */
  sendUdpProbe(
    target: IPAddress, destinationPort: number, sourcePort: number,
    options?: {
      ttl?: number; badChecksum?: boolean; sourceIp?: IPAddress; payload?: Uint8Array;
    },
  ): boolean;

  /**
   * `hping3 -0`/`--rawip` : un datagramme IPv4 BRUT, dont le protocole
   * est celui que l'operateur a demande (`--ipproto`). Aucune couche 4
   * n'est posee au-dessus : c'est tout l'objet du mode.
   */
  sendRawIpPacket(
    target: IPAddress, protocol: number,
    options?: RawIpOptions,
  ): boolean;

  /** A single crafted ICMP echo (optionally source-forged), for `hping3 -1`. */
  sendCraftedIcmpEcho(
    target: IPAddress,
    options?: { sourceIp?: IPAddress; ttl?: number; dataSize?: number },
  ): boolean;

  /** A single ICMP timestamp request (type 13), for `nmap -PP`. */
  sendCraftedIcmpTimestamp(
    target: IPAddress,
    options?: { sourceIp?: IPAddress; ttl?: number },
  ): boolean;

  openSnmpSession(processName: string): SnmpClientSession | null;

  /**
   * Synchronous TCP handshake probe used by nc / nmap-style service
   * discovery. Accepts an IPv4 dotted string OR an IPv6 literal.
   */
  tcpProbe(target: string, port: number): boolean;

  tcpConnectOutcome(target: string, port: number, sourcePort?: PortNumber, sourceIP?: IPAddress): TcpWireOutcome;

  tcpExchange(
    target: IPAddress | IPv6Address, port: number, payload: string,
    options?: TcpExchangeSocketOptions,
  ): { outcome: TcpWireOutcome; received: string };

  tcpOpen(
    target: IPAddress | IPv6Address, port: number,
    options?: TcpExchangeSocketOptions,
  ): TcpOpenAttempt;

  udpConnect(
    target: IPAddress | IPv6Address, port: number,
    options?: UdpConnectOptions,
  ): ConnectedUdpSocket | Errno;

  udpListen(
    port: number, processName: string, owner: { pid?: number; uid?: number; reusePort?: boolean },
    onDatagram?: (payload: Uint8Array, from: { address: string; port: number }) => void, address?: string,
  ): Errno | null;

  routeException(target: IPAddress): RouteException | null;

  udpErrorProbe(
    target: IPAddress,
    options: { destinationPort: number; sourcePort: number; ttl: number; payloadBytes: number; timeoutMs: number },
  ): Promise<UdpErrorReport>;

  udpErrorProbe6(
    target: IPv6Address,
    options: { destinationPort: number; sourcePort: number; ttl: number; payloadBytes: number; timeoutMs: number },
  ): Promise<UdpErrorReport>;

  flushRouteExceptions(): void;

  /**
   * Opens a real connection and reads what the service volunteers, then
   * closes it — nmap's `Probe TCP NULL q||`. Null when the connection
   * never came up.
   */
  grabServiceBanner(target: string, port: number): string | null;

  /** Une sonde de version : la charge est ecrite, puis ce qui revient est lu. */
  probeService(target: string, port: number, payload: string): string | null;

  /** Le service systemd-resolved de l'hôte (stub, cache, config par lien). */
  getResolvedService(): import('./net/ResolvedService').ResolvedService;
  /** Réécrit `/run/systemd/resolve/` après un changement de configuration. */
  publishResolvedState(): void;
  /** Ce que networkd (fichiers `.network`, netplan) pose sur un lien : serveurs, domaines, `UseDNS=`. */
  revertResolverLink(iface: string): void;
  declareResolverLink(iface: string, declaration: import('./net/ResolvedService').ResolverLinkDeclaration): void;
  /** Ouvre ou ferme les ports LLMNR/mDNS selon la configuration courante. */
  syncLinkLocalResponders(): void;
  /** L'agent mDNS de l'hôte — parcours et résolution DNS-SD. */
  getMdnsAgent(): import('@/network/mdns/MdnsAgent').MdnsAgent;

  networkdLinks(): import('./net/LinkState').LinkState[];
  publishNetworkdState(): void;
  netdevOf(name: string): import('./net/Netdev').Netdev | null;
  masterOf(name: string): string | null;

  /** Voisins LLDP découverts sur le câble, tous ports ou un seul. */
  getLldpNeighbors(iface?: string): import('../../lldp/LldpAgent').LldpNeighbor[];

  /** L'agent LLDP de cette machine — ce que `lldpd` pilote et `lldpcli` lit. */
  getLldpAgent(): import('../../lldp/LldpAgent').LldpAgent;

  // ─── DHCP client ─────────────────────────────────────────────────
  getDhcpClient(): DHCPClient;
  autoDiscoverDHCPServers(): void;
  /** Real DHCPv6 SOLICIT->ADVERTISE->REQUEST->REPLY exchange (RFC 8415). */
  requestDhcpv6Lease(iface: string, verbose?: boolean): string;

  /** DHCPv6 sans etat : INFORMATION-REQUEST, configuration sans adresse. */
  requestDhcpv6Information(iface: string, verbose?: boolean): string;

  // ─── Forwarding / NAT (router-layer) ─────────────────────────────
  setIpForward(enabled: boolean): void;
  isIpForwardEnabled(): boolean;

  /** Parsed TCP/UDP port numbers from an IPv4 packet, for NAT/firewall. */
  extractPorts(pkt: IPv4Packet): { srcPort?: number; dstPort?: number };

  // ─── Name resolution ────────────────────────────────────────────
  /**
   * Resolve a hostname to an IPv4 address.
   *
   * Resolution order (mirrors Linux NSS `files dns`):
   *   1. If `name` is already a valid IPv4 address, return it directly.
   *   2. Look up `name` in `/etc/hosts` (VFS).
   *   3. Query the DNS server from `/etc/resolv.conf` over UDP/53 through
   *      the simulated network (asynchronous: unreachable servers time out).
   *   4. Return `null` if unresolvable.
   */
  resolveHostname(name: string): Promise<IPAddress | null>;

  /** IPv6 counterpart of `resolveHostname` — same NSS `hosts` lookup,
   *  filtered to AF_INET6 records, for `ping6`/`ping -6`. */
  resolveHostname6(name: string): Promise<IPv6Address | null>;

  lookupFailure(name: string): string;

  /**
   * Synchronous variant of the same NSS `hosts: files dns` lookup —
   * `curl`/`wget` (PRD-Windows-Server.md §5 P11) need a real hostname
   * resolution step before dialing, but their own TCP round trip is
   * synchronous in this simulator, so a Promise-returning API would just
   * add an artificial microtask hop for no benefit.
   */
  resolveHostnameSync(name: string): IPAddress | null;

  resolveHostname6Sync(name: string): IPv6Address | null;

  queryDns: DnsQueryFn;

  /** Read a file from the virtual filesystem (returns null if not found). */
  readFile(path: string): string | null;

  /** Raw TCP stack access for client protocols hosted at this layer (HTTP dial for curl/wget). */
  getTcpStack(): TcpStack;
}
