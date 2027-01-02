import { inSameSubnet, isValidIPv4 } from '@/network/core/ip';
import { DHCP_CLIENT_PORT, DHCP_SERVER_PORT } from '@/network/core/WellKnownPorts';
import { buildEchoRequest } from '@/network/icmp/IcmpEcho';
import { Port } from '@/network/hardware/Port';
import type { NeighborParameters } from '@/network/devices/host/NeighborCache';
import { AsaUrlLists } from './webvpn/portal/AsaUrlLists';
import { AsaUrlTransfer } from './files/AsaUrlTransfer';
import type { Ipv6ClientTunnel } from '@/network/devices/router/IPv6DataPlane';
import type { FirewallSession } from '../../session/SessionTable';
import { AsaConnections, connectionSocket, type AsaConnectionEnd } from './connections/AsaConnections';
import type { InspectedEnd, InspectedEnds } from './mpf/inspection/InspectorContext';
import type { FlowDirection } from '../../session/TcpStateMachine';
import type { DeadDetection } from '../../session/DeadConnectionDetection';
import { flowOfSession, type TreatedFlow } from '../../session/FlowTreatment';
import type { IScheduler } from '@/events/Scheduler';
import { logFactsOf } from '../../logging/logFacts';
import type { PacketContext } from '../../pipeline/PacketContext';
import { AsaDropCounters } from './asp/AsaDropCounters';
import { AsaCaptures } from './capture/AsaCaptures';
import { sessionDuration } from './commands/AsaSessionText';
import { AsaSslHeadend } from './webvpn/AsaSslHeadend';
import type { AsaSslSession } from './webvpn/AsaSslSession';
import { selfSignedServiceCertificate } from '@/network/pki/SelfSignedCertificate';
import { AsaDebugTracer } from './debug/AsaDebugTracer';
import { AsaStackCounters } from './utilities/AsaStackCounters';
import { flowKeyFromPacket, reverseFlowKey } from '../../session/FlowKey';
import type { FrameDirection } from '@/network/hardware/PortTap';
import { type ARPPacket, ETHERTYPE_IPV4, ETHERTYPE_LOOPBACK, IPAddress, IPv6Address, IP_PROTO_ICMP, IP_PROTO_UDP, MACAddress, type DeviceType, type EthernetFrame, type ICMPPacket, type ICMPv6Packet, type IPv4Packet, type IPv6Packet, type NDPRouterAdvertisement, type UDPPacket } from '../../../../core/types';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { certificateMapPermits } from '@/network/devices/router/pki/CertificateMap';
import type { SshHostKey, SshKeyAlgorithm } from '../../../../protocols/ssh/SshHostKey';
import { Firewall, type ClientTunnel, type FirewallOptions, type ReplayRejection } from '../../Firewall';
import type { FirewallNatEngine, FirewallNatEngineDeps } from '../../nat/FirewallNatEngine';
import type { TranslationSlot } from '../../nat/TranslationSlots';
import { TwiceNatEngine } from '../../nat/TwiceNatEngine';
import { AsaNatCompiler, namesUsedBy, type AsaNatRule } from './nat/AsaNatRules';
import type { InterfaceConfig } from '../../l3/InterfaceTable';
import { AsaAccessPolicy } from './acl/AsaAccessPolicy';
import { AsaServicePolicies } from './mpf/AsaServicePolicies';
import { AsaFarInterface } from './AsaFarInterface';
import { transportPorts } from '../../policy/probeFields';
import { AsaVpn } from './vpn/AsaVpn';
import { peerAddress } from '@/network/ipsec/IPSecEngine';
import { AsaVpnSessions } from './vpn/AsaVpnSessions';
import { buildSimulatedPacket } from '../../pipeline/SimulatedPacket';
import type { TunnelArrival } from '../../vpn/IpsecDataPlane';
import { ASA_PROFILE } from './AsaProfile';
import { matchesAsaPassword } from './accounts/AsaSecrets';
import type { ManagementDialect } from '../../mgmt/FirewallCliServer';
import type { PolicyRouteTable } from '../../l3/PolicyRouteTable';
import { AsaPolicyRoutes } from './routing/AsaPolicyRoutes';
import { fileTextByteLength } from '@/crypto/encoding';
import type { FirewallFile } from '../../Firewall';
import { AsaFlash, DIRECTORY_BYTES } from './files/AsaFlash';
import { authenticateOverLdap } from '../../identity/LdapAuthentication';
import type { HttpMessage } from '@/network/http/semantics/types';
import { TrafficAccess } from './aaa/TrafficAccess';
import type { Nat66Rules } from '../../nat/FirewallNat66';
import { AsaNat64 } from './nat/AsaNat64';
import { AsaNat6 } from './nat/AsaNat6';
import { IMPLEMENTED_CIPHERS, IMPLEMENTED_MACS } from '../../../../protocols/ssh/transport/SshAlgorithms';
import { SSH_CIPHER_LEVELS, type SshCipherFamily } from './AsaRunningState';
import { AsaLoginHistory } from './utilities/AsaLoginHistory';
import { AsaPerformance } from './utilities/AsaPerformance';
import { AsaPki } from './pki/AsaPki';
import { AsaMulticast, type AsaRegisterFilter } from './multicast/AsaMulticast';
import { isDenyAction, type SecurityRule } from '../../model/SecurityRule';
import type { Ipv4SendRequest } from '@/network/layers/internet/Ipv4Egress';
import { AsaThreatDetection } from './threat/AsaThreatDetection';
import { ASA_DENIED, ASA_L2_LOOKUP_FAILED, ASA_L2_RULE, ASA_SAME_LAN_PORT, ASA_SHUNNED, ASA_SPOOFED } from './asp/AsaDropReasons';
import { AsaNetflow, type AsaFlowEvent } from './netflow/AsaNetflow';
import { AsaEventManager } from './commands/AsaEventCommands';
import { AsaIpv6 } from './ipv6/AsaIpv6';
import { AsaReachability } from './reachability/AsaReachability';
import { AsaShell } from './AsaShell';
import type { FirewallLogEvent, FirewallLogFacts } from '../../logging/SyslogCatalog';
import { TlsClientSession } from '../../../../tls/TlsClientSession';
import { tlsClientStream } from '../../../../tls/TlsClientStream';
import type { SyslogStream, SyslogStreamOptions } from '../../../../syslog/SyslogAgent';
import { AsaRemoteFiles } from './files/AsaRemoteFiles';
import { AsaLogDelivery } from './logging/AsaLogDelivery';
import { AsaLogging, SYSLOG_FACILITIES } from './logging/AsaLogging';
import type { AsaLogHost } from './logging/AsaLoggingSettings';
import { AsaTrafficLog } from './logging/AsaTrafficLog';
import { defaultLevelOf } from './logging/AsaSyslogMessages';
import { LOGGING_SEVERITIES, type Severity } from '../../../inspection/config/LoggingConfig';
import type { SyslogFacilityName } from '../../../../syslog/types';
import { syslogSeverityOf } from '../../../../syslog/loggingProjection';
import type { AdminAccessKind, AdminLoginFacts } from '../../mgmt/FirewallCliServer';
import { AdministratorAccess } from './aaa/AdministratorAccess';
import { AsaAaaServers, type AccountedSession } from './aaa/AsaAaaServers';
import type { NtpAgent } from '../../../../ntp/NtpAgent';
import { NTP_DEFAULTS } from '../../mgmt/FirewallNtp';
import type { LocalInTraffic, LocalInVerdict } from '../../policy/LocalInPolicy';
import type { AsaBannerKind } from './AsaBanners';
import { AsaDeviceClock } from './time/AsaDeviceClock';
import type { FirewallSnmpIdentity } from '../../mgmt/FirewallSnmp';
import { AsaSnmp } from './snmp/AsaSnmp';
import { asaSnmpIdentity } from './snmp/AsaSnmpObjects';
import { AsaBfd } from './bfd/AsaBfd';
import { AsaLocalHosts } from './connections/AsaLocalHosts';
import { AsaEstablished } from './connections/AsaEstablished';
import { AsaArpGuard } from './arp/AsaArpGuard';
import type { PolicyEndpoint, PolicyGateways } from '../../policy/PolicyProbe';
import { isPriorityTagged } from '../../../../layers/link/vlan/VlanTag';
import { AsaBridging, crossesBridge, TRANSPARENT_LINE, type BridgeAddress } from './bridge/AsaBridging';
import { isBridgeProtocolFrame } from './acl/AsaEtherType';
import { bridgeGroupOfInterface, bridgeInterfaceName, isBridgeGroupNumber } from '../../l2/BridgeGroups';
import type { BridgeDecision } from '../../pipeline/stages/coreStages';
import { AsaTrafficWindow } from './connections/AsaTrafficWindow';
import type { TimerHandle } from '@/events/Scheduler';
import { asaProtocolName } from './acl/AsaLiterals';
import { AsaPacketGuards, isTcp, TIMEWAIT_HOLD_SEC } from './guards/AsaPacketGuards';
import { INGRESS_INTERFACE_DEFAULTS } from '../../l3/IngressInterfaceOptions';
import type { BfdAgent } from '@/network/bfd/BfdAgent';
import type { BgpConfiguration } from '../../routing/DynamicRoutingTypes';
import { AsaDhcp } from './dhcp/AsaDhcp';
import type { IpsecTunnelReplica } from '../../../../ipsec/IPSecEngine';
import { AsaDynamicDns } from './ddns/AsaDynamicDns';
import { AsaDhcp6 } from './dhcp/AsaDhcp6';
import type { Dhcpv6RelayBindings, Dhcpv6RelayDestination } from '@/network/dhcpv6/Dhcpv6RelayBindings';
import { AsaFailover } from './failover/AsaFailover';
import type { ReplicatedNeighbour } from './failover/FailoverMessages';
import { serialNumberOf } from '../../ha/FirewallHa';
import { AsaRouting } from './routing/AsaRouting';
import { AsaRunningState, ASA_KEY_EXCHANGE_GROUPS, ASA_DEFAULT_DNS_GROUP, DNS_DEFAULT_RETRIES, DNS_DEFAULT_TIMEOUT } from './AsaRunningState';
import { ciscoSshIdentification } from '../../../../protocols/ssh/serverIdentification';

const portsLeftUp = (lines: readonly string[]): readonly string[] => lines.flatMap((line, at) => {
  const name = /^interface (\S+)$/.exec(line)?.[1];
  const end = lines.indexOf('!', at);
  return name === undefined || lines.slice(at, end).includes(' shutdown') ? [] : [name];
});

const asaVirtualSerial = (name: string): string => `9A${serialNumberOf(name).slice(-9)}`;

const SSL_CLIENT_ROUTES = 'vpn-ssl';
const RELEARNING_GROUP = new MACAddress('01:00:0c:cd:cd:cd');
const PORT_UNREACHABLE = 3;
const DEFAULT_MESSAGE_LEVEL = 6;
const BY_ACCESS_RULES: ReadonlySet<string> = new Set(['policy-deny', 'implicit-deny', 'security-level']);
const RESET_REASONS: ReadonlySet<string> = new Set([...BY_ACCESS_RULES, 'no-session-non-syn', 'tcp-state-violation']);
const UNPROTECTED_SERVICES = ['ping'];
const TUNNEL = /^tu(?:n(?:n(?:e(?:l)?)?)?)?\s*(\d{1,5})$/i;
const LAST_TUNNEL = 1024;
const ASA_HOST_KEY_ALGORITHMS = ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa'];

export class AsaFirewall extends Firewall {
  private shellInstance?: AsaShell;
  private readonly state = new AsaRunningState(() => this.now());
  private readonly routing = new AsaRouting(this);
  private replayShell?: AsaShell;
  private readonly factoryName: string;
  private readonly accessRules = new AsaAccessPolicy({
    localNow: () => this.localNow(),
    objects: () => this.getObjectStore(),
    schedules: () => this.getScheduleStore(),
    stores: () => ({ in: this.getPolicyStore(), out: this.getVdom().egressPolicy, 'control-plane': this.getLocalInPolicy() }),
    portOf: (nameif) => this.portNamed(nameif),
    interfaceAddress: (nameif) => {
      const port = this.portNamed(nameif);
      return port === undefined ? undefined : this.getInterfaceTable().get(port)?.ip;
    },
    classLists: () => [
      ...(this.policies?.accessListsUsed() ?? []), ...(this.packetCaptures?.accessListsUsed() ?? []), ...(this.vpn?.configuration.accessListsUsed() ?? []), ...(this.routing?.accessListsUsed() ?? []), ...(this.multicastState?.accessListsUsed() ?? []), ...(this.traffic?.accessListsUsed() ?? []),
    ],
    firstMatch: (rules, flow) => this.getVdom().evaluator.evaluateExplicit(rules, { ingressZone: '', egressZone: '', ...flow })?.rule,
    applyBindings: ({ ingress, egress, everywhere }) => {
      this.setPolicyBindings(everywhere ? this.getInterfaceTable().names() : ingress, egress);
      this.nat64Rules?.refresh();
    },
  });

  private readonly natRulesCompiler = new AsaNatCompiler(this);

  private readonly policies = new AsaServicePolicies(
    (acl, flow, addressesOnly) => this.accessRules.classifies(acl, flow, addressesOnly),
    (port) => this.getZoneTable().zoneOf(port),
    () => this.now(),
    { endsOf: (session) => this.inspectedEndsOf(session), log: (id, text) => this.logNumbered(id, text) },
  );

  private inspectedEndsOf(session: FirewallSession): InspectedEnds {
    const { initiator, responder, outer, inner } = new AsaConnections(this).of(session);
    const seen = (end: AsaConnectionEnd): InspectedEnd => ({ address: end.address, socket: connectionSocket(end) });
    return { client: seen(initiator), server: seen(responder), outer: outer.address, inner: inner.address };
  }


  private readonly vpn = new AsaVpn({
    engine: () => this.getIpsecEngine(),
    tunnelTable: () => this.getVdom().tunnels,
    accessPolicy: () => this.accessRules,
    portNamed: (nameif) => this.portNamed(nameif),
    nameOf: (port) => this.getZoneTable().zoneOf(port) ?? '',
    resolvePeer: (name, retry) => this.resolvedPeer(name, retry),
    announcedName: () => this.announcedName(),
    certificateFrom: (trustpoint, withChain) => this.pki().authenticationWith(trustpoint, withChain),
    certificateRulePermits: (map, index, certificate) => this.certificateRulePermits(map, index, certificate),
    peerVerifier: () => this.pki().peerVerifier(),
    pools: () => this.getModeCfgPool(),
    endSslSessions: (peers) => { for (const session of [...this.headend.sessions(), ...this.headend.clientless()]) if (peers.includes(session.client.peer)) this.headend.close(session, 'Maximum number of concurrent sessions exceeded'); },
    sslActivityMs: (peer) => [...this.headend.sessions(), ...this.headend.clientless()].find(({ client }) => client.peer === peer)?.lastActivityMs,
    nameifTowards: (peer) => this.getZoneTable().zoneOf(this.egressInterfaceOf(peerAddress(peer)) ?? '') ?? '',
    proves: (method, user, password, from) => this.administrators().provesUser(method, user, password, from),
    eapConversation: ({ group }) => { const servers = this.aaaServers().groups.get(group ?? ''); return servers?.protocol === 'radius' ? this.aaaServers().eapConversation(servers) : null; },
    flowOf: (packet) => {
      const { sourcePort = 0, destPort = 0, icmpType, icmpCode } = transportPorts(packet);
      return {
        ingressInterface: '', egressInterface: '', protocol: packet.protocol, tos: packet.tos, sourceIP: packet.sourceIP.toString(), destIP: packet.destinationIP.toString(),
        sourcePort, destPort, icmpType, icmpCode,
      };
    },
    mayInitiate: () => this.failover().isActive(),
    localNow: () => this.localNow(),
    setTunnelState: (name, up) => { this.getInterfaceTable().setUp(name, up); },
    every: (milliseconds, run) => this.every(milliseconds, run),
    transmit: (legs) => { for (const { iface, packet } of legs) this.forward(iface, packet); },
  });

  private bootIdentity?: ReturnType<typeof selfSignedServiceCertificate>;

  private readonly headend: AsaSslHeadend = new AsaSslHeadend({
    tcp: () => this.getTcpStack(), udp: () => this.getUdpEndpoint(), now: () => this.now(), every: (milliseconds, run) => this.every(milliseconds, run), after: (milliseconds, run) => this.after(milliseconds, run),
    settings: () => this.vpn.webvpn, configuration: () => this.vpn.configuration, remoteAccess: () => this.vpn.remoteAccess,
    nameifOwning: (address) => { const port = this.getInterfaceTable().owningInterface(address); return port === undefined ? undefined : this.getZoneTable().zoneOf(port); },
    identityOn: (nameif) => {
      const chosen = this.pki().authenticationWith(this.vpn.webvpn.trustpointOn(nameif), true);
      if (chosen?.localCert !== undefined && chosen.localKey !== undefined) return { serverCert: chosen.localCert, serverPrivateKey: chosen.localKey, serverChain: chosen.localChain };
      this.bootIdentity ??= selfSignedServiceCertificate(`CN=ASA Temporary Self Signed Certificate`);
      return { serverCert: this.bootIdentity.cert, serverPrivateKey: this.bootIdentity.keyPair.privateKey };
    },
    clientVerifier: () => this.pki().sslClientVerifier(),
    groupOfCertificate: (certificate) => {
      const { certificateRules } = this.vpn.webvpn;
      if (certificateRules.length === 0) return undefined;
      const named = `serial number: ${certificate.serialNumber}, subject name: ${certificate.subject}`;
      const found = certificateRules.find(({ map, index }) => this.certificateRulePermits(map, index, certificate))?.group;
      if (found === undefined) this.logNumbered('717037', `Tunnel group search using certificate maps failed for peer certificate: ${named}.`);
      else this.logNumbered('717038', `Tunnel group match found. Tunnel Group: ${found}, Peer certificate: ${named}.`);
      return found;
    },
    certificateSeen: (certificate, refusal) => {
      if (refusal !== undefined) { this.logNumbered('717009', `Certificate validation failed. ${refusal}.`); return; }
      this.logNumbered('717022', `Certificate was successfully validated. serial number: ${certificate.serialNumber}, subject name: ${certificate.subject}.`);
    },
    nextIndex: () => this.tunnelSessions.nextIndex(), networksOf: (list) => this.vpn.splitNetworks(list), ipv6NetworksOf: (list) => this.vpn.ipv6SplitNetworks(list),
    opened: (session) => {
      this.tunnelSessions.noteSsl(this.headend.sessions().length);
      this.snmpServer.sessionsChanged();
      const who = this.sslSubject(session);
      this.logNumbered('113039', `${who} AnyConnect parent session started.`);
      this.logNumbered('716001', `${who} WebVPN session started.`);
      this.logNumbered('716038', `${who} Authentication: successful, Session Type: WebVPN.`);
      this.logNumbered('722055', `${who} Client Type: ${session.agent}`);
    },
    connected: (session, first) => {
      const who = this.sslSubject(session);
      if (first) this.logNumbered('722051', `${who} IPv4 Address <${session.client.address ?? '0.0.0.0'}> IPv6 address <${session.client.ipv6?.address ?? '::'}> assigned to session`);
      this.logNumbered(first ? '722033' : '722032', first ? `${who} First TCP SVC connection established for SVC session.` : `${who} New TCP SVC connection replacing old connection.`);
      this.logNumbered('722022', `${who} TCP SVC connection established without compression`);
    },
    portal: () => ({
      lists: () => this.urlLists, browse: (request) => new AsaUrlTransfer(this).browse(request),
      addressOf: async (name) => (isValidIPv4(name) ? name : (await this.addressBehind(name))?.toString() ?? null), admitsWeb: (list, url, address, port) => this.accessRules.admitsWeb(list, url, address, port),
    }),
    browserOpened: (session) => {
      this.tunnelSessions.noteClientless(this.headend.clientless().length);
      this.snmpServer.sessionsChanged();
      this.logNumbered('716001', `${this.sslSubject(session)} WebVPN session started.`);
      this.logNumbered('716038', `${this.sslSubject(session)} Authentication: successful, Session Type: WebVPN.`);
    },
    notEntitled: (group, user, from) => { this.logNumbered('716006', `Group <${group}> User <${user}> IP <${from}> WebVPN session not allowed. WebVPN protocol is disabled for this user.`); },
    webAccess: (session, url, granted) => { this.logNumbered(granted ? '716003' : '716004', `${this.sslSubject(session)} WebVPN access ${granted ? 'GRANTED' : 'DENIED to specified location'}: ${url}`); },
    datagramsUp: (session, first) => {
      this.tunnelSessions.noteDtls(this.headend.sessions().filter(({ hasDatagrams }) => hasDatagrams).length);
      const who = this.sslSubject(session);
      this.logNumbered(first ? '722033' : '722032', first ? `${who} First UDP SVC connection established for SVC session.` : `${who} New UDP SVC connection replacing old connection.`);
      this.logNumbered('722022', `${who} UDP SVC connection established without compression`);
    },
    datagramsDown: (session) => { this.logNumbered('722023', `${this.sslSubject(session)} UDP SVC connection terminated without compression`); },
    datagramsRefused: (session) => { this.logNumbered('722043', `${this.sslSubject(session)} DTLS disabled: unable to negotiate cipher`); },
    disconnected: (session) => { this.logNumbered('722023', `${this.sslSubject(session)} TCP SVC connection terminated without compression`); },
    closed: (session, reason) => {
      this.snmpServer.sessionsChanged();
      const { client, publicAddress, bytesSent, bytesReceived, startedMs } = session;
      this.logNumbered('716002', `${this.sslSubject(session)} WebVPN session terminated: ${reason}.`);
      this.logNumbered('113019', `Group = ${client.group}, Username = ${client.user}, IP = ${publicAddress}, Session disconnected. Session Type: SSL, Duration: ${sessionDuration(this.now() - startedMs)}, Bytes xmt: ${bytesSent}, Bytes rcv: ${bytesReceived}, Reason: ${reason}`);
    },
    refused: (group, user, from) => { this.logNumbered('716039', `Group <${group}> User <${user}> IP <${from}> Authentication: rejected, Session Type: WebVPN.`); },
    received: ({ client }, packet) => {
      const port = this.portNamed(client.nameif ?? '');
      if (port === undefined) return;
      const arrival = { peer: client.peer, byCryptoMap: true };
      if (packet.type === 'ipv6') { this.reinject6(port, packet, arrival); return; }
      this.packetDecapsulated(port, packet);
      this.reinject(port, packet, arrival);
    },
    routesChanged: () => { this.routeSslClients(); },
  });

  private certificateRulePermits(map: string, index: number, certificate: X509Certificate): boolean {
    return certificateMapPermits(this.pki().certificateMaps.filter(({ sequence }) => sequence === index), map, certificate);
  }

  private sslSubject({ client, publicAddress }: Pick<AsaSslSession, 'client' | 'publicAddress'>): string { return `Group <${client.policyName}> User <${client.user}> IP <${publicAddress}>`; }

  readonly urlLists = new AsaUrlLists({
    read: (path) => this.flash().files.read(path), write: (path, content) => {
      const folders = path.split('/').slice(0, -1);
      folders.forEach((_, at) => { this.flash().files.makeDirectory(folders.slice(0, at + 1).join('/')); });
      return this.storeFile(path, content);
    }, remove: (path) => { this.flash().files.remove(path); }, names: () => this.flash().files.list().map(({ name }) => name),
  });

  sslSessions(): AsaSslHeadend { return this.headend; }

  private routeSslClients(): void {
    this.getIpv6().dataPlane().replaceClientRoutes(this.headend.sessions().flatMap(({ client, isConnected }) => {
      const iface = this.portNamed(client.nameif ?? '');
      return !isConnected || iface === undefined || client.ipv6 === undefined ? [] : [{ address: new IPv6Address(client.ipv6.address), iface }];
    }));
    this.getVdom().routes.replaceSourceRoutes(SSL_CLIENT_ROUTES, this.headend.sessions().flatMap(({ client, isConnected, publicAddress }) => {
      const iface = this.portNamed(client.nameif ?? '');
      return !isConnected || iface === undefined || client.address === undefined ? [] : [{ network: client.address, mask: '255.255.255.255', nextHop: publicAddress, options: { iface, distance: 1 } }];
    }));
  }

  protected override clientTunnelTowards6(packet: IPv6Packet): Ipv6ClientTunnel | undefined {
    const session = this.sslClientAt(packet.destinationIP.toString());
    return session === undefined ? undefined : { mtu: session.mtu, transmit: (piece) => { session.transmit(piece); } };
  }

  protected override clientPeerTowards6(packet: IPv6Packet): string | undefined { return this.sslClientAt(packet.destinationIP.toString())?.client.peer; }

  private sslClientAt(address: string): AsaSslSession | undefined { return this.headend.sessionHolding(address); }

  protected override clientTunnelTowards(_egressPort: string, packet: IPv4Packet): ClientTunnel | undefined {
    const session = this.sslClientAt(packet.destinationIP.toString());
    return session === undefined ? undefined : { mtu: session.mtu, transmit: (piece) => { session.transmit(piece); } };
  }

  protected override clientPeerTowards(packet: IPv4Packet): string | undefined { return this.sslClientAt(packet.destinationIP.toString())?.client.peer; }

  protected override deadDetectionOf(session: FirewallSession): DeadDetection | undefined {
    return this.failover().isActive() ? (session.treatment ?? this.policies.treat(flowOfSession(session))).deadDetection : undefined;
  }

  protected override admitsIcmpError(): boolean { return this.state.icmp.admitsError(); }

  protected override publishesService(iface: string, port: number | undefined): boolean { return port !== undefined && this.headend.serves(this.getZoneTable().zoneOf(iface) ?? '', port); }

  private readonly tunnelSessions: AsaVpnSessions = new AsaVpnSessions({
    engine: () => this.getIpsecEngine(), now: () => this.now(), groupOf: (peer) => this.vpn.groupOf(peer), clientOf: (peer) => this.vpn.remoteAccess.clientOf(peer),
  });

  constructor(
    deviceType: DeviceType = 'firewall-cisco', name = 'ASA', x = 0, y = 0,
    options: Omit<FirewallOptions, 'profile'> = {},
  ) {
    super(deviceType, name, x, y, { ...options, profile: ASA_PROFILE });
    this.getLoggingConfig().attachTo({
      utcMs: () => this.getSystemClockMs(), localMs: () => this.localNow(), zoneName: () => this.clock.zoneName(this.now()), trap: (level, id, text) => { this.snmpServer.messageLogged(level, id, text); }, hostname: () => this.getName(),
      addressOf: (nameif) => { const port = this.portNamed(nameif); return port === undefined ? undefined : this.getInterfaceTable().get(port)?.ip; },
      isStandby: () => !this.failover().isActive(),
      saveBuffer: () => { this.logBufferFull(); },
      mail: (recipients, line) => { this.logDelivery.mail(recipients, line); },
      send: (host, severity, line) => this.sendSyslog(host, severity, line),
    });
    this.setTrafficLogger(this.trafficLog);
    this.applySshAlgorithms();
    this.guardPackets();
    this.setAdminSecretMatcher(matchesAsaPassword);
    this.setAdminLockout(0, 0);
    this.getNtp().apply({ ...NTP_DEFAULTS, servers: [], serverMode: false });
    this.getNtpAgent().setReglagesDiscipline({ seuilPaniqueMs: 0 });
    for (const port of this.getPorts()) this.closeManagement(port.getName());
    this.factoryName = name;
    this.treatFlowsWith((flow) => this.policies.treat(flow));
    this.applyArpTimeout();
    this.protectTrafficWith(this.vpn);
    this.getIpsecEngine().setConfigMethod((peer, request, negotiated) => this.vpn.remoteAccess.answer(peer, request, negotiated));
    this.dhcpConfiguration.watch();
    this.dynamicNames.watch();
    this.snmpServer.watch();
    const mine = (event: { payload: { deviceId: string } }): boolean => event.payload.deviceId === this.id;
    this.getBus().subscribe('ipsec.ike.sa-installed', (event) => {
      if (!mine(event)) return;
      this.tunnelSessions.opened(event.payload.peerIp, event.payload.version);
      this.snmpServer.sessionsChanged();
    });
    this.getBus().subscribe('ipsec.ike.sa-deleted', (event) => {
      if (!mine(event)) return;
      this.tunnelSessions.closed(event.payload.peerIp, event.payload.reason);
      if (event.payload.reason !== 'replaced') this.vpn.remoteAccess.release(event.payload.peerIp);
      this.snmpServer.sessionsChanged();
    });
    this.getBus().subscribe('ipsec.sa.installed', (event) => {
      if (!mine(event)) return;
      this.tunnelSessions.protects(event.payload.peerIp);
      this.snmpServer.sessionsChanged();
      this.vpn.followSecurityAssociations();
    });
    this.debugTracer.watch();
    this.attachCapture((tapped) => { this.stackCounters.count(tapped, (packet) => this.isForItself(tapped.direction, packet)); });
    this.getBus().subscribe('ipsec.sa.deleted', (event) => { if (mine(event)) this.vpn.followSecurityAssociations(); });
  }

  private readonly aaaGroups = new AsaAaaServers({
    now: () => this.now(), radius: () => this.radius, accounting: () => this.radiusAccounting, tacacs: () => this.tacacs,
    ldap: (address, host, profile, user, password) => authenticateOverLdap({ tcp: this.getTcpStack(), authority: () => undefined }, address, host, profile, user, password),
    addressOf: (host) => this.addressOfHost(host), reaches: (address, nameif) => this.reachesThrough(address, nameif),
    sourceToward: (address) => this.localAddressToward(address) ?? '', fallsBackToLocal: ({ tag }) => this.administrators().fallsBackToLocal(tag),
    marked: ({ tag, protocol }, server, state) => {
      this.logNumbered(state === 'FAILED' ? '113022' : '113023', `AAA Marking ${protocol.toUpperCase()} server ${server} in aaa-server group ${tag} as ${state}`);
    },
  });
  private readonly administratorAccess = new AdministratorAccess(this);
  private readonly accountedSessions = new Map<string, AccountedSession>();

  aaaServers(): AsaAaaServers { return this.aaaGroups; }

  administrators(): AdministratorAccess { return this.administratorAccess; }

  protected override knowsAdministrator(user: string): boolean {
    return super.knowsAdministrator(user) || this.state.authentication.get('ssh')?.group !== undefined;
  }

  protected override reportsClosedPort(packet: IPv4Packet): boolean {
    const error = packet.payload as ICMPPacket | undefined;
    if (packet.protocol !== IP_PROTO_ICMP || error?.icmpType !== 'destination-unreachable' || error.code !== PORT_UNREACHABLE) return false;
    const refused = error.originalPacket;
    if (refused?.protocol !== IP_PROTO_UDP || (refused.payload as { payload?: { type?: string } }).payload?.type !== 'radius') return false;
    this.aaaGroups.portUnreachable(refused.destinationIP.toString());
    return true;
  }

  protected override logAdminAccess(kind: AdminAccessKind, { username, transport, local, remote }: AdminLoginFacts): void {
    if (transport !== 'ssh' && transport !== 'telnet') return;
    const key = `${transport}|${username}|${remote.ip}|${remote.port}`;
    if (kind === 'logout') {
      this.administrators().closed(transport, this.accountedSessions.get(key));
      this.accountedSessions.delete(key);
      return;
    }
    const port = this.getInterfaceTable().names().find((name) => this.getInterfaceTable().get(name)?.ip === local.ip);
    const where = `from ${remote.ip}/${remote.port} to ${(port === undefined ? undefined : this.getZoneTable().zoneOf(port)) ?? ''}:${local.ip}/${transport}`;
    if (kind === 'login-failed') {
      const shown = this.administrators().shown(username);
      this.logNumbered('611102', `User authentication failed: IP = ${remote.ip}, Uname: ${shown}`);
      this.logNumbered('605004', `Login denied ${where} for user "${shown}"`);
      return;
    }
    this.logNumbered('611101', `User authentication succeeded: IP, ${remote.ip}: Uname: ${username}`);
    this.logNumbered('605005', `Login permitted ${where} for user "${username}"`);
    const session = this.administrators().opened(transport, username, remote.ip);
    if (session !== undefined) this.accountedSessions.set(key, session);
  }

  private readonly dhcpConfiguration = new AsaDhcp(this);
  private failoverUnit?: AsaFailover;

  dhcpService(): AsaDhcp { return this.dhcpConfiguration; }

  private readonly dynamicNames = new AsaDynamicDns(this);

  dynamicDns(): AsaDynamicDns { return this.dynamicNames; }

  private dhcp6State?: AsaDhcp6;
  dhcp6Service(): AsaDhcp6 { return (this.dhcp6State ??= new AsaDhcp6(this)); }

  protected override claimsDhcpv6(iface: string, packet: IPv6Packet, udp: UDPPacket): boolean { return this.dhcp6Service().claims(iface, packet, udp); }

  protected override dhcpv6RelayTo(iface: string): readonly Dhcpv6RelayDestination[] { return this.dhcp6Service().relayDestinations(iface); }

  protected override dhcpv6RelayBindings(): Dhcpv6RelayBindings { return this.dhcp6Service().relay; }

  private bfdState?: AsaBfd;
  bfdSettings(): AsaBfd { return (this.bfdState ??= new AsaBfd(this)); }

  protected override countsUnexpectedBfd(): boolean { return true; }

  override applyBgpWithBfd(config: BgpConfiguration): string | undefined {
    const settings = this.bfdSettings();
    const failure = super.applyBgpWithBfd(settings.withMultihopPeers(config));
    if (settings.runs()) settings.prune();
    return failure;
  }

  protected override watchBgpPeer(agent: BfdAgent, ip: string): void { this.bfdSettings().watch(agent, ip); }

  failover(): AsaFailover { return (this.failoverUnit ??= new AsaFailover(this)); }

  override forwardsTransit(): boolean { return this.failover().carriesTraffic(); }

  carries(name: string): boolean {
    if (this.isBridgeInterface(name)) return this.membersOfBridge(name).some((member) => this.carries(member));
    const port = this.getPort(name);
    return port !== undefined && port.getIsUp() && port.isConnected() && this.getInterfaceTable().isUp(name) && this.getZoneTable().zoneOf(name) !== undefined;
  }

  duplicateAddress(name: string, address: IPv6Address, holder: MACAddress): void {
    this.logNumbered('325002', `Duplicate address ${address}/${holder.toCiscoString()} on ${this.nameOf(name)}`);
  }

  conflictingRouter(name: string, router: IPv6Address): void {
    this.logNumbered('325001', `Router ${router} on ${this.nameOf(name)} has conflicting ND (Neighbor Discovery) settings`);
  }

  protected override addPort(port: Port): void {
    super.addPort(port);
    port.onLinkChange((state) => { if (state === 'up') this.ipv6State?.linkRestored(port.getName()); });
  }

  protected override neighborParameters(iface: string): NeighborParameters | undefined { return this.ipv6State?.neighborParameters(iface); }

  protected override testsAddress6(iface: string, address: IPv6Address): boolean { return this.ipv6State?.uniqueness.tests(iface, address) === true; }

  protected override addressContested6(iface: string, address: IPv6Address, holder: MACAddress): void { this.ipv6State?.uniqueness.contested(iface, address, holder); }

  waitsForMate(): boolean { return this.bridge.groups.inUse().length > 0 || this.ipv6Settings().detectsDuplicates(); }

  protected override runsRoutingDaemons(): boolean { return this.failover().isActive(); }

  protected override subordinateIsSilentOn(): boolean { return false; }

  protected override claimedByPeering(portName: string, frame: EthernetFrame): boolean {
    return this.failover().takes(portName, frame) || this.multicastState?.takes(portName, frame) === true;
  }

  override proxyArpAnswers(address: string, iface: string): boolean { return this.failover().isActive() && !this.guards().withoutProxyArp.has(this.nameOf(iface)) && super.proxyArpAnswers(address, iface); }

  override factorySerialOf(name: string): string { return asaVirtualSerial(name); }

  private reachabilityService?: AsaReachability;
  private flashStore?: AsaFlash;

  scheduler(): IScheduler { return this.getScheduler(); }

  private events?: AsaEventManager;

  flash(): AsaFlash { return (this.flashStore ??= new AsaFlash(() => this.now(), () => this.clock.offsetMin(this.now()))); }

  storeFile(path: string, content: string): boolean {
    const { files } = this.flash();
    if (!this.flash().holds(path) || fileTextByteLength(content) > files.freeBytes()) return false;
    files.write(path, content);
    return true;
  }

  private remoteFileClient?: AsaRemoteFiles;

  remoteFiles(): AsaRemoteFiles { return (this.remoteFileClient ??= new AsaRemoteFiles(this)); }

  private readonly logDelivery = new AsaLogDelivery(this);

  logDeliveries(): Promise<void> { return this.logDelivery.settled(); }

  private logBufferFull(): void {
    const logging = this.getLoggingConfig();
    const text = this.savedLogText();
    if (logging.settings.wrapsToFlash) this.saveLogBuffer(undefined);
    if (!logging.settings.wrapsToFtp) return;
    this.logDelivery.upload(this.savedLogName(), text);
    logging.markSaved();
  }

  private savedLogName(): string { return `LOG-${new Date(this.localNow()).toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '')}.TXT`; }

  private savedLogText(): string { return `${this.getLoggingConfig().bufferedLines().join('\n')}\n`; }

  saveLogBuffer(typed: string | undefined): boolean {
    const logging = this.getLoggingConfig();
    const { files } = this.flash();
    const { flashAllocationKb, flashReserveKb } = logging.settings;
    const name = typed ?? this.savedLogName();
    const text = this.savedLogText();
    const size = fileTextByteLength(text);
    const saved = (): readonly { readonly name: string; readonly size: number }[] => files.list().filter((file) => this.savedLogs.has(file.name)).sort((a, b) => a.modified.getTime() - b.modified.getTime());
    const fits = (): boolean => files.freeBytes() - size >= flashReserveKb * 1024 && saved().reduce((sum, file) => sum + file.size, 0) + size <= flashAllocationKb * 1024;
    while (!fits() && saved().length > 0) files.remove(saved()[0].name);
    if (!fits() || !this.storeFile(name, text)) return false;
    this.savedLogs.add(name);
    logging.markSaved();
    return true;
  }

  private readonly savedLogs = new Set<string>();

  private netflowExport?: AsaNetflow;

  netflow(): AsaNetflow { return (this.netflowExport ??= new AsaNetflow(this)); }

  flowExportsFor(flow: TreatedFlow, event: AsaFlowEvent): readonly string[] { return this.policies.flowExportsFor(flow, event); }

  eventManager(): AsaEventManager { return (this.events ??= new AsaEventManager(this)); }

  async runUnattended(command: string): Promise<string> {
    const shell = new AsaShell(this);
    shell.openAtConfiguration();
    const output = shell.execute(command);
    return (await shell.takePendingAsync()) ?? output;
  }

  override flashFiles(): readonly FirewallFile[] {
    return (this.flashStore?.files.list() ?? []).flatMap(({ name, content, modified, directory }) => (content === undefined && directory !== true ? [] : [{ name, content, modifiedMs: modified.getTime(), ...(directory === true ? { directory: true } : {}) }]));
  }

  override restoreFlashFiles(files: readonly FirewallFile[]): void {
    this.flash().files.restore(files.map(({ name, content, modifiedMs, directory }) => ({ name, content, directory, size: directory === true ? DIRECTORY_BYTES : fileTextByteLength(content ?? ''), modified: new Date(modifiedMs) })));
  }


  after(milliseconds: number, run: () => void): () => void {
    const scheduler = this.getScheduler();
    const timer = scheduler.setTimeout(run, milliseconds);
    return () => { scheduler.clear(timer); };
  }

  every(milliseconds: number, run: () => void): () => void {
    const scheduler = this.getScheduler();
    const timer = scheduler.setInterval(run, milliseconds);
    return () => { scheduler.clear(timer); };
  }

  roleChanged(active: boolean): void {
    if (active) {
      this.getIpsecEngine().takeOver();
      this.headend.becomeActive();
      this.resumeRouting();
    } else {
      this.suspendRouting();
      this.getIpsecEngine().standBy();
      this.headend.standBy();
      this.tunnelSessions.forget();
      this.snmpServer.forgetTunnels();
    }
    this.vpn.followSecurityAssociations();
    this.dhcpConfiguration.apply();
    this.dynamicNames.settle();
  }

  learnedNeighbours(family: 4 | 6): readonly (ReplicatedNeighbour & { readonly learnedAt: number })[] {
    if (family === 4) {
      return this.getArpService().entries().filter(({ entry }) => entry.type === 'dynamic')
        .map(({ address, entry }) => ({ port: entry.iface, address, mac: entry.mac.toString(), learnedAt: entry.timestamp, ageMs: 0, isRouter: false }));
    }
    return [...this.getIpv6().dataPlane().getNeighborCache()].filter(([, { state }]) => state !== 'permanent' && state !== 'incomplete')
      .map(([address, entry]) => ({ port: entry.iface, address, mac: entry.mac.toString(), learnedAt: 0, ageMs: 0, isRouter: entry.isRouter }));
  }

  adoptNeighbours(family: 4 | 6, learned: readonly ReplicatedNeighbour[], gone: readonly string[]): void {
    const engine = this.getIpv6().dataPlane();
    for (const key of gone) {
      const [port, address] = key.split('|');
      if (family === 4) this.getArpService().forget(address, port);
      else engine.forgetNeighbor(address);
    }
    for (const { port, address, mac, ageMs, isRouter } of learned) {
      if (family === 4) this.getArpService().adopt(address, new MACAddress(mac), port, ageMs);
      else if (this.getPort(port)?.hasIPv6Address(new IPv6Address(address)) !== true) engine.adoptNeighbor(address, new MACAddress(mac), port, isRouter);
    }
  }

  adoptTunnel(replica: IpsecTunnelReplica): void {
    this.getIpsecEngine().adoptReplica(replica);
    this.tunnelSessions.opened(replica.peer, replica.context?.version ?? 1);
    this.vpn.followSecurityAssociations();
  }

  loseTunnel(peer: string): void {
    this.getIpsecEngine().withdrawReplica(peer);
    this.tunnelSessions.closed(peer, 'lost');
    this.vpn.followSecurityAssociations();
  }

  logFailover(id: string, text: string): void {
    const { unit } = this.failover().settings;
    this.logNumbered(id, `(${unit === 'primary' ? 'Primary' : 'Secondary'}) ${text}`);
  }

  private replicaShell(): AsaShell {
    const shell = new AsaShell(this);
    shell.openAtConfiguration();
    return shell;
  }

  replicatedConfiguration(): readonly string[] {
    return this.replicaShell().replicatedLines();
  }

  replaceConfiguration(lines: readonly string[]): void {
    this.replayShell = this.replicaShell();
    try {
      this.replayShell.clearForReplication();
      for (const name of portsLeftUp(lines)) this.setInterfaceUp(name, true);
      this.yieldDefaultPolicies(lines.join('\n'));
      for (const line of this.configurationLines(lines.join('\n'))) this.replayShell.execute(line);
    } finally {
      this.replayShell = undefined;
    }
  }

  repeatCommands(lines: readonly string[]): void {
    const shell = this.replicaShell();
    for (const line of lines) shell.execute(line);
  }

  private mateShell?: AsaShell;

  shellForMate(): AsaShell { return (this.mateShell ??= this.replicaShell()); }

  adoptSlots(slots: readonly TranslationSlot[]): void { for (const slot of slots) this.translator().slots.adopt(slot); }

  holdSlot(key: string): void { this.translator().slots.hold(key); }

  siteToSite(): AsaVpn { return this.vpn; }

  vpnSessions(): AsaVpnSessions { return this.tunnelSessions; }

  remoteUsers(): readonly string[] {
    const overIpsec = this.tunnelSessions.all().flatMap(({ client }) => (client === undefined ? [] : [client.user]));
    return [...overIpsec, ...[...this.headend.sessions(), ...this.headend.clientless()].map(({ client }) => client.user)];
  }

  private resolvedPeer(name: string, retry: () => void): string | null {
    const address = this.state.names.get(name) ?? this.resolvedAddressOf(name);
    if (address === null && this.settlesLater(name)) void this.awaitHostName(name).then(() => { if (this.resolvedAddressOf(name) !== null) retry(); });
    return address;
  }

  private readonly drops = new AsaDropCounters();
  private readonly packetCaptures = new AsaCaptures(this);

  servicePolicies(): AsaServicePolicies { return this.policies; }

  readonly trafficLog = new AsaTrafficLog(this);

  protected override createLogging(): AsaLogging { return new AsaLogging(); }

  override getLoggingConfig(): AsaLogging { return super.getLoggingConfig() as AsaLogging; }

  logNumbered(id: string, text: string): void {
    this.logMessage(id, LOGGING_SEVERITIES[defaultLevelOf(id) ?? DEFAULT_MESSAGE_LEVEL], text);
    if (this.getLoggingConfig().enabled) this.events?.engine.noteMessage(Number(id));
  }

  override syncSyslogAgent(): void {
    const { enabled, settings } = this.getLoggingConfig();
    const agent = this.getSyslogAgent();
    agent.setEnabled(enabled);
    const facility = `local${settings.facility - SYSLOG_FACILITIES.lowest}` as SyslogFacilityName;
    for (const { ip } of agent.listServers()) if (!settings.hosts.some(({ address }) => address === ip)) agent.removeServer(ip);
    for (const { address, port, transport, secure } of settings.hosts) agent.addServer(address, { port, transport, secure, facility, severityThreshold: 'debugging', delimiter: true });
    this.syslogOverTcp().forEach((address) => { agent.openConnection(address); });
  }

  override openTcpStream(ip: string, port: number, options: SyslogStreamOptions): SyslogStream | null {
    const socket = this.getTcpStack().connect(ip, port, { onOpen: options.onOpen, onClose: options.onClose, localIp: this.syslogSourceToward(ip)?.toString() });
    if (socket === null || options.secure !== true) return socket;
    const peers = this.pki().peerVerifier();
    const session = new TlsClientSession({ verifier: peers.verifier, allowUntrustedPeer: true });
    const stream = socket.state === 'established' ? tlsClientStream(socket, session) : null;
    if (stream === null || session.peerCertificate === null || peers.verifyPeer?.(session.peerCertificate, undefined, session.peerCertificateChain.slice(1)).ok !== true) {
      socket.close();
      return null;
    }
    return { send: (data) => { stream.write(String(data)); }, close: () => { stream.close(); }, get state() { return socket.state; } };
  }

  private syslogOverTcp(): readonly string[] {
    const { enabled, settings } = this.getLoggingConfig();
    if (!enabled || !settings.destinations.has('trap') || !this.failover().isActive()) return [];
    return settings.hosts.filter(({ transport }) => transport === 'tcp').map(({ address }) => address);
  }

  blockedBySyslog(): boolean {
    if (this.getLoggingConfig().settings.permitHostdown) return false;
    return this.syslogOverTcp().some((address) => {
      this.getSyslogAgent().openConnection(address);
      return !this.getSyslogAgent().isConnected(address);
    });
  }

  protected override refusesNewConnections(): boolean {
    if (super.refusesNewConnections()) return true;
    if (!this.blockedBySyslog()) return false;
    this.logNumbered('201008', 'Disallowing new connections.');
    return true;
  }

  private sendSyslog(host: AsaLogHost, severity: Severity, line: string): boolean {
    if (!this.reachesThrough(host.address, host.nameif) && this.syslogSourceToward(host.address) === undefined) return false;
    if (host.transport === 'tcp' && !this.failover().isActive()) return false;
    const agent = this.getSyslogAgent();
    const sent = (): number => agent.listServers().find(({ ip }) => ip === host.address)?.count ?? 0;
    const before = sent();
    agent.sendVerbatim(host.address, syslogSeverityOf(severity), line);
    return sent() > before && !agent.isCut(host.address);
  }

  override logFirewallEvent(event: FirewallLogEvent, facts: FirewallLogFacts): void {
    if (!this.failover().isActive()) return;
    if (event !== 'policy-deny') { super.logFirewallEvent(event, facts); return; }
    if (facts.reason === 'no-route') {
      this.logNumbered('110002', `Failed to locate egress interface for ${facts.protocol.toLowerCase()} from ${facts.ingressZone}:${facts.sourceIP}/${facts.sourcePort} to ${facts.destinationIP}/${facts.destinationPort}`);
    } else if (facts.reason === 'no-session-non-syn') {
      this.logNumbered('106015', `Deny TCP (no connection) from ${facts.sourceIP}/${facts.sourcePort} to ${facts.destinationIP}/${facts.destinationPort} flags ${facts.tcpFlags ?? ''}  on interface ${facts.ingressZone}`);
    } else if (BY_ACCESS_RULES.has(facts.reason ?? '')) super.logFirewallEvent(this.refusedByLevels(facts) ? 'inbound-connection-denied' : event, facts);
  }

  private limitReached(context: PacketContext): void {
    if (context.limitExceeded === undefined) return;
    const { count, limit } = context.limitExceeded;
    const { sourceIP, sourcePort, destinationIP, destinationPort, ingressZone } = logFactsOf(context, this.getZoneTable());
    const { from, to } = this.levelsAcross(context.ingressPort, context.egressPort ?? '');
    this.logNumbered('201011', `Connection limit exceeded ${count}/${limit} for ${from < to ? 'inbound' : 'outbound'} packet from ${sourceIP}/${sourcePort} to ${destinationIP}/${destinationPort} on interface ${ingressZone}`);
  }

  private refusedByLevels({ protocol, reason, ingressZone }: FirewallLogFacts): boolean {
    const gateway = this.gatewayOf(this.portNamed(ingressZone) ?? '')?.zone;
    return protocol === 'TCP' && reason === 'implicit-deny'
      && !this.accessRules.lists.packetBindings().some(({ direction, nameif }) => direction === 'global' || (direction === 'in' && (nameif === ingressZone || (nameif !== undefined && nameif === gateway))));
  }

  dropCounters(): AsaDropCounters { return this.drops; }

  captures(): AsaCaptures { return this.packetCaptures; }

  protected override packetRefused(context: PacketContext, frame: EthernetFrame | undefined): void {
    this.limitReached(context);
    const reason = this.drops.count(context);
    const spoofed = context.originalPacket;
    if (context.verdict?.reason === 'reverse-path-failed' && spoofed.type === 'ipv4') this.reversePathFailed(context.ingressPort, asaProtocolName(spoofed.protocol), spoofed.sourceIP.toString(), spoofed.destinationIP.toString());
    if (context.verdict?.reason === 'nat-port-exhausted') this.snmpServer.translationExhausted(context.egressPort);
    this.threats().refused(context, reason?.code);
    if (reason !== undefined && frame !== undefined) this.packetCaptures.dropped(context.ingressPort, frame, reason);
  }

  private certificates?: AsaPki;

  pki(): AsaPki { return (this.certificates ??= new AsaPki(this)); }

  protected override addressOfHost(name: string): Promise<string | null> { return super.addressOfHost(this.state.addressNamed(name)); }

  async addressBehind(name: string): Promise<IPAddress | null> {
    const address = await this.addressOfHost(name);
    return address === null ? null : IPAddress.tryParse(address);
  }

  override certificateStore(): AsaPki { return this.pki(); }

  announcedName(): string { return [this.getName(), this.state.dnsGroups.get(ASA_DEFAULT_DNS_GROUP)?.domain ?? ''].filter(Boolean).join('.'); }

  private multicastState?: AsaMulticast;

  multicast(): AsaMulticast { return (this.multicastState ??= new AsaMulticast(this)); }

  sendRouted(request: Ipv4SendRequest): boolean { return this.sendLocalIpv4(request); }

  nextHopTowards(address: string): { readonly iface: string; readonly nextHop: string; readonly distance: number; readonly metric: number } | undefined {
    const found = this.getVdom().routes.resolveNextHop(address);
    return found === undefined ? undefined : { iface: found.iface, nextHop: found.nextHop, distance: found.route.distance, metric: found.route.metric ?? 0 };
  }

  admitsMulticast(ingress: string, egress: string, packet: IPv4Packet): boolean {
    const { sourcePort = 0, destPort = 0, icmpType, icmpCode } = transportPorts(packet);
    return !isDenyAction(this.policyDecision({
      ingressInterface: ingress, egressInterface: egress, ingressZone: '', egressZone: '', protocol: packet.protocol, tos: packet.tos,
      sourceIP: packet.sourceIP.toString(), destIP: packet.destinationIP.toString(), sourcePort, destPort, icmpType, icmpCode,
    }).action);
  }

  releaseMulticast(ingress: string, egress: string, packet: IPv4Packet): void {
    if (this.getInterfaceTable().isUp(egress) && this.admitsMulticast(ingress, egress, packet)) this.emitMulticast(egress, packet);
  }

  admitsRegister({ kind, name }: AsaRegisterFilter, source: string, group: string): boolean {
    const flow = { ingressInterface: '', egressInterface: '', protocol: 0, tos: 0, sourcePort: 0, destPort: 0, sourceIP: source, destIP: group };
    const listed = (acl: string): boolean => this.accessPolicy().lists.get(acl) !== undefined && this.accessPolicy().classifies(acl, flow, true);
    if (kind === 'list') return listed(name);
    const clause = this.dynamicRouting().routeMaps.clauses(name)?.find(({ match }) => match.accessLists.length === 0 || match.accessLists.some(listed));
    return clause?.action === 'permit';
  }

  protected override forwardMulticast(portName: string, packet: IPv4Packet): void {
    if (this.multicastState === undefined || !this.failover().isActive()) return;
    this.multicastState.forward(portName, packet);
  }

  private threatDetection?: AsaThreatDetection;

  threats(): AsaThreatDetection { return (this.threatDetection ??= new AsaThreatDetection(this)); }

  private traffic?: TrafficAccess;

  trafficAccess(): TrafficAccess { return (this.traffic ??= new TrafficAccess(this)); }

  protected override sessionCarried(session: FirewallSession, direction: FlowDirection, bytes: number): void { this.threatDetection?.statistics.carried(session, direction, bytes); }

  readonly nat6 = new AsaNat6(this);

  readonly nat64Rules = new AsaNat64(this);

  protected override nat66Rules(): Nat66Rules { return this.nat6; }

  protected override connectionIntercepted(context: PacketContext, arrived: IPv4Packet): void { this.performance().note('TCP Intercept'); this.threatDetection?.intercepted(context, arrived); }

  protected override routerAdvertised(iface: string, router: IPv6Address, advertisement: NDPRouterAdvertisement): void { this.ipv6Settings().advertised(iface, router, advertisement); }

  applyArpTimeout(): void { this.ageArpAfter(this.state.housekeeping.arpTimeoutSec); }

  private readonly burnedInMacs = new Map<string, string>();

  applyMacAddress(name: string): void {
    const port = this.getPort(name);
    if (port === undefined) return;
    if (!this.burnedInMacs.has(name)) this.burnedInMacs.set(name, port.getMAC().toString());
    const chosen = this.state.housekeeping.macAddresses.get(name);
    port.setMAC(new MACAddress(chosen === undefined ? this.burnedInMacs.get(name)! : chosen.replace(/\./g, '').match(/../g)!.join(':')));
    this.announceAddresses();
  }

  private measures?: AsaPerformance;

  performance(): AsaPerformance { return (this.measures ??= new AsaPerformance(() => this.now(), () => this.now() - this.getUptimeMs())); }

  private stopPerformance?: () => void;

  watchPerformance(): void {
    this.stopPerformance?.();
    const performance = this.performance();
    this.stopPerformance = performance.verbose ? this.every(performance.intervalSec * 1000, () => { for (const line of performance.lines()) this.consolePrinter?.(line); }) : undefined;
  }

  private consolePrinter?: (line: string) => void;

  printOnConsole(sink: ((line: string) => void) | undefined): void { this.consolePrinter = sink; }

  protected override policyMatched(rule: SecurityRule): void {
    const line = this.accessPolicy().compiler.lineOf(rule.id);
    if (line !== undefined) this.threats().statistics.matched(line);
  }

  protected override capturedAnswer(client: { ip: string; port: number }, request: HttpMessage): Promise<HttpMessage> | null { return this.traffic?.answers(client, request) ?? null; }

  private readonly debugTracer = new AsaDebugTracer(this);

  protected override packetDecapsulated(iface: string, packet: IPv4Packet): void { this.debugTracer.decapsulated(iface, packet); }

  debugging(): AsaDebugTracer { return this.debugTracer; }

  private readonly stackCounters = new AsaStackCounters();

  protocolCounters(): AsaStackCounters { return this.stackCounters; }

  private flowIsCarried(packet: IPv4Packet): boolean {
    const key = flowKeyFromPacket(packet);
    const sessions = this.getSessionTable();
    return sessions.lookup(key) !== undefined || sessions.lookup(reverseFlowKey(key)) !== undefined;
  }

  isForItself(direction: FrameDirection, packet: IPv4Packet): boolean {
    const own = direction === 'in' ? packet.destinationIP : packet.sourceIP;
    return this.getInterfaceTable().owningInterface(own.toString()) !== undefined && !this.flowIsCarried(packet);
  }

  crosses(port: string, direction: FrameDirection, packet: IPv4Packet): 'Inbound' | 'Outbound' | undefined {
    if (this.isForItself(direction, packet)) return undefined;
    const { from, to } = this.levelsAcross(port, this.egressInterfaceOf(packet.destinationIP.toString()) ?? '');
    return from > to ? 'Outbound' : 'Inbound';
  }

  tunnelGroupOf(peer: string): string { return this.vpn.groupOf(peer); }

  private packetGuards?: AsaPacketGuards;

  guards(): AsaPacketGuards { return (this.packetGuards ??= new AsaPacketGuards()); }

  private nameOf(port: string): string { return this.getZoneTable().zoneOf(port) ?? port; }

  private guardPackets(): void {
    this.setStrictSourceCheck(true);
    this.bindIngressInterfaceOptions((port) => ({ ...INGRESS_INTERFACE_DEFAULTS, srcCheck: this.verifiesSourcesOn(port) }));
    this.answerClosedPortsWhen((port) => this.guards().resetsOutside || !this.isLeastSecure(port));
    this.boundMssWith(() => this.guards().mss);
    this.getFragmentReassembly().watchWith({
      limitsOf: (port) => { const nameif = this.getZoneTable().zoneOf(port); return nameif === undefined ? undefined : this.guards().fragmentLimits(nameif); },
      assembled: (port) => { this.guards().tally(this.nameOf(port)).assembled++; },
      discarded: (cause, packet, port, { size, chain }) => {
        this.guards().tally(this.nameOf(port)).discards[cause]++;
        const where = `src = ${packet.sourceIP}, dest = ${packet.destinationIP}, proto = ${asaProtocolName(packet.protocol)}, id = ${packet.identification}`;
        if (cause === 'chain') this.logNumbered('209005', `Discard IP fragment set with more than ${chain} elements: ${where}`);
        if (cause === 'size') this.logNumbered('209003', `Fragment database limit of ${size} exceeded: ${where}`);
      },
    });
  }

  fragmentsQueued(nameif: string): number { const port = this.portNamed(nameif); return port === undefined ? 0 : this.getFragmentReassembly().queuedOn(port, this.now()); }

  forgetFragments(nameif: string): void { const port = this.portNamed(nameif); if (port !== undefined) this.getFragmentReassembly().forgetQueue(port); }

  holdClosedConnections(on: boolean): void {
    this.guards().holdsClosed = on;
    this.setSessionTimers({ tcpTimeWait: on ? TIMEWAIT_HOLD_SEC : ASA_PROFILE.timeouts.tcpTimeWait, tcpResetLingers: on });
  }

  protected override fragmentCeiling(packet: IPv4Packet): number | undefined { return packet.largestFragmentBytes; }

  protected override preparedIpv6(packet: IPv6Packet): IPv6Packet {
    return this.ownsIpv6(packet.destinationIP) ? packet : this.guards().bounded6(packet);
  }

  private ownsIpv6(address: IPv6Address): boolean {
    return this.interfaceNames().some((name) => this.getPort(name)?.getIPv6Addresses().some((held) => held.address.equals(address)) === true);
  }

  protected override refusesLocally(iface: string, packet: IPv4Packet): boolean {
    if (!this.verifiesSourcesOn(iface) || packet.sourceIP.toUint32() === 0) return false;
    if (this.getVdom().routes.resolveNextHop(packet.sourceIP.toString())?.iface === this.getInterfaceTable().addressHolderOf(iface)) return false;
    this.drops.add(ASA_SPOOFED);
    this.reversePathFailed(iface, asaProtocolName(packet.protocol), packet.sourceIP.toString(), packet.destinationIP.toString());
    return true;
  }

  private verifiesSourcesOn(port: string): boolean { return this.verifiedNameOf(port) !== undefined; }

  private verifiedNameOf(port: string): string | undefined {
    return [this.nameOf(port), this.gatewayOf(port)?.zone].find((nameif) => nameif !== undefined && this.guards().reversePath.has(nameif));
  }

  private reversePathFailed(iface: string, protocol: string, source: string, destination: string): void {
    const nameif = this.verifiedNameOf(iface) ?? this.nameOf(iface);
    this.guards().countReversePath(nameif);
    this.logNumbered('106021', `Deny ${protocol.toUpperCase()} reverse path check from ${source} to ${destination} on interface ${nameif}`);
  }

  protected override answersRefusal(context: PacketContext): boolean {
    const { originalPacket: packet, ingressPort, verdict } = context;
    if (!isTcp(packet) || !RESET_REASONS.has(verdict?.reason ?? '') || !this.failover().isActive()) return false;
    const egress = context.egressPort ?? this.egressInterfaceOf(packet.destinationIP.toString());
    const { from, to } = this.levelsAcross(ingressPort, egress ?? '');
    return egress !== undefined && this.guards().answersDenied(this.nameOf(ingressPort), from, to);
  }

  protected override localRefused(iface: string, packet: IPv4Packet): void {
    if (isTcp(packet) && this.guards().resetsOutside && this.isLeastSecure(iface)) this.sendDenyReply(iface, packet);
  }

  private isLeastSecure(iface: string): boolean {
    const level = (port: string): number => this.securityLevelOf(port) ?? 0;
    return this.interfaceNames().filter((port) => this.getZoneTable().zoneOf(port) !== undefined).every((port) => level(iface) <= level(port));
  }

  protected override refusesSource(iface: string, packet: IPv4Packet): boolean {
    if (this.threatDetection?.refuses(iface, packet) !== true) return this.traffic?.refuses(iface, packet) === true;
    this.drops.add(ASA_SHUNNED);
    this.logNumbered('401004', `Shunned packet: ${packet.sourceIP} ==> ${packet.destinationIP} on interface ${this.getZoneTable().zoneOf(iface) ?? iface}`);
    return true;
  }

  hostShunned(host: string, added: boolean): void {
    this.logNumbered(added ? '733102' : '733103', `Threat-detection ${added ? 'adds' : 'removes'} host ${host} ${added ? 'to' : 'from'} shun list`);
  }

  dropConnections(matches: (flow: FirewallSession['c2s']) => boolean): void {
    const sessions = this.getSessionTable();
    for (const session of sessions.view().all().filter(({ c2s }) => matches(c2s))) sessions.close(session, 'clear');
  }

  protected override createPolicyRoutes(): PolicyRouteTable { return new AsaPolicyRoutes(this); }

  policyRoutes(): AsaPolicyRoutes { return this.getPolicyRoutes() as AsaPolicyRoutes; }

  protected override createNatEngine(deps: FirewallNatEngineDeps): FirewallNatEngine {
    return new TwiceNatEngine({
      ...deps, now: () => this.now(), portOf: (nameif) => this.portNamed(nameif), escapesAny: (nameif) => this.bridgesNamed(nameif),
      watcher: {
        created: (slot) => { this.trafficLog.translationBuilt(slot); },
        dropped: (slot) => { this.trafficLog.translationTornDown(slot); },
        idle: ({ idleSec }) => { if (this.getLoggingConfig().enabled && Number.isFinite(idleSec)) this.getScheduler().setTimeout(() => { this.translationSlots(); }, idleSec * 1000); },
      },
      timers: { addressIdleSec: () => this.policies.timeouts.get('xlate'), portIdleSec: () => this.policies.timeouts.get('pat-xlate') },
    });
  }

  private translator(): TwiceNatEngine { return this.getNatEngine() as TwiceNatEngine; }

  natCompiler(): AsaNatCompiler { return this.natRulesCompiler; }

  natRules(): ReadonlyMap<string, AsaNatRule> { return this.state.natRules; }

  natInstalledAt(id: string): number { return this.state.natInstalledAt.get(id) ?? this.now(); }

  installNat(rule: AsaNatRule, line?: number): void {
    this.forgetSlotsOf(rule.id);
    this.state.natRules.set(rule.id, rule);
    this.state.natInstalledAt.set(rule.id, this.now());
    this.natRulesCompiler.install(rule, line);
    this.nat64Rules.refresh();
  }

  removeNat(id: string): void {
    this.forgetSlotsOf(id);
    this.state.natRules.delete(id);
    this.state.natInstalledAt.delete(id);
    this.getNatPolicy().remove(id);
    this.nat64Rules.refresh();
  }

  private forgetSlotsOf(id: string): void { this.dropSlots((slot) => slot.ruleId === id); }

  translationSlots(): readonly TranslationSlot[] { return this.translator().slots.all(); }

  dropSlots(chosen: (slot: TranslationSlot) => boolean): void {
    for (const slot of this.translationSlots().filter(chosen)) this.translator().slots.drop(slot);
  }

  mostXlates(current: number): number {
    const fixed = current - this.translationSlots().length;
    this.state.mostXlates = Math.max(this.state.mostXlates, current, fixed + this.translator().slots.mostUsed);
    return this.state.mostXlates;
  }

  accessPolicy(): AsaAccessPolicy { return this.accessRules; }

  portNamed(nameif: string): string | undefined { return this.getZoneTable().interfacesOf(nameif)[0]; }

  nameifHolder(name: string): string | undefined {
    const zone = this.getZoneTable().list().map((each) => each.name).find((each) => each.toLowerCase() === name.toLowerCase());
    return zone === undefined ? undefined : this.portNamed(zone);
  }

  interfaceTyped(text: string): string | undefined {
    const bridge = /^bvi\s*(\d{1,3})$/i.exec(text.trim());
    if (bridge !== null) return isBridgeGroupNumber(Number(bridge[1])) ? bridgeInterfaceName(Number(bridge[1])) : undefined;
    const tunnel = TUNNEL.exec(text.trim());
    if (tunnel !== null && Number(tunnel[1]) <= LAST_TUNNEL) return `Tunnel${Number(tunnel[1])}`;
    const typed = /^([a-z-]+?)\s*(\d+(?:\/\d+)*)(\.\d+)?$/i.exec(text.trim());
    if (typed === null) return undefined;
    const [, family, position, sub = ''] = typed;
    const parents = this.getPorts().map((port) => port.getName())
      .filter((name) => !name.includes('.') && name.toLowerCase().startsWith(family.toLowerCase()) && name.endsWith(position)
        && /^[A-Za-z-]+/.exec(name)![0].length + position.length === name.length);
    return parents.length === 1 ? `${parents[0]}${sub}` : undefined;
  }

  tunnelInterface(name: string): boolean { return TUNNEL.test(name); }

  interfaceNames(): readonly string[] {
    const subs = this.vlanInterfaceNames();
    const position = (name: string): number => Number(name.slice(name.lastIndexOf('.') + 1));
    return this.getInterfaceTable().names().filter((name) => !subs.includes(name))
      .flatMap((name) => [name, ...subs.filter((sub) => this.getVlanInterface(sub)?.parent === name).sort((a, b) => position(a) - position(b))]);
  }

  override interfaceForwards(name: string): boolean { return this.getPort(name)?.isOperationallyUp() ?? this.vpn.tunnelIsUp(name); }

  dynamicRouting(): AsaRouting { return this.routing; }

  protected override routesInterface(name: string): boolean { return this.getZoneTable().zoneOf(name) !== undefined; }

  protected override speaksRoutingOn(name: string): boolean { return super.speaksRoutingOn(name) && !this.inBridgeGroup(name); }

  isReplaying(): boolean { return this.replayShell !== undefined; }

  poweredSince(): number { return this.now() - this.getUptimeMs(); }

  natNames(object: string): boolean {
    return [...this.state.natRules.values()].some((rule) => namesUsedBy(rule).includes(object));
  }

  override configureInterface(name: string, config: InterfaceConfig): void {
    super.configureInterface(name, config);
    if (this.managementClosed) this.closeManagement(name);
    this.accessRules?.refresh();
    this.routing?.refresh();
    this.multicastState?.apply();
    this.vpn?.addressChanged();
    this.dhcpConfiguration?.apply();
    this.dynamicNames?.settle();
  }

  private readonly managementClosed = true;

  private closeManagement(name: string): void {
    if (this.allowedAccessOn(name).length === 0) this.setAllowedAccess(name, UNPROTECTED_SERVICES);
  }

  protected override configurationLines(text: string): readonly string[] {
    return super.configurationLines(text).filter((line) => !/^(!|:|ASA Version |Cryptochecksum:)/.test(line));
  }

  override async replayConfig(text: string): Promise<ReplayRejection[]> {
    this.replayShell = new AsaShell(this);
    this.replayShell.openAtConfiguration();
    this.bootInModeOf(text);
    for (const name of this.interfaceNames()) this.setInterfaceUp(name, true);
    this.yieldDefaultPolicies(text);
    this.failover().hold();
    this.snmpServer.boots();
    try {
      return await super.replayConfig(text);
    } finally {
      this.replayShell = undefined;
      this.failover().release();
      this.snmpServer.started();
    }
  }

  protected override replayLine(line: string): Promise<string> {
    const shell = this.replayShell;
    if (shell === undefined) return super.replayLine(line);
    const output = shell.execute(line);
    return shell.takePendingAsync() ?? Promise.resolve(output);
  }

  private yieldDefaultPolicies(text: string): void {
    if (/^(class-map|policy-map) /m.test(text)) this.policies.forgetEverything();
  }

  mergeConfiguration(text: string): void {
    this.replayShell = new AsaShell(this);
    this.replayShell.openAtConfiguration();
    try {
      for (const line of this.configurationLines(text)) this.replayShell.execute(line);
    } finally {
      this.replayShell = undefined;
    }
  }

  override powerOn(): void {
    const booting = !this.getIsPoweredOn();
    super.powerOn();
    if (!booting) return;
    this.failover().hold();
    this.failover().settings.reset();
    this.snmpServer.boots();
    this.restoreStartup();
    this.failover().release();
    this.snmpServer.started();
  }

  override powerOff(): void {
    this.stopPerformance?.();
    this.snmpServer.stopped();
    this.measures = undefined;
    this.logins.clear();
    super.powerOff();
    this.cancelReload();
    this.headend.forget();
    this.localHosts.clear();
    this.arpGuard.clearStatistics();
    this.stackCounters.clear();
    this.trafficSince.clear();
    this.failover().powerLost();
  }

  private bootInModeOf(configuration: string): void {
    this.bridge.mode = configuration.split('\n').some((line) => line.trim() === TRANSPARENT_LINE) ? 'transparent' : 'routed';
  }

  private restoreStartup(): void {
    const shell = new AsaShell(this);
    shell.openAtConfiguration();
    shell.execute('clear configure all');
    this.bootInModeOf(this.state.startupConfiguration ?? '');
    this.setName(this.factoryName);
    this.shellInstance = undefined;
    const saved = this.state.startupConfiguration;
    if (saved === null) return;
    for (const name of this.interfaceNames()) this.setInterfaceUp(name, true);
    this.yieldDefaultPolicies(saved);
    this.mergeConfiguration(saved);
  }

  override savedConfiguration(): string | null { return this.state.startupConfiguration; }

  override keepSavedConfiguration(text: string): void { this.state.startupConfiguration = text; }

  protected override managementDialect(): ManagementDialect {
    const { state } = this;
    return {
      telnetPrompt: state.authentication.has('telnet') ? 'username-password' : 'password',
      telnetCredentialPrompts: { username: 'Username: ', password: 'Password: ' },
      telnetAttempts: Number.POSITIVE_INFINITY,
      passwordAdmitted: (transport) => (transport === 'ssh' || transport === 'telnet') && state.authentication.has(transport),
      signIn: (transport, user, password, source) => (this.quotaReached(transport, user) ? Promise.resolve(false)
        : this.administrators().authenticate(transport, user, password, source).then((admission) => admission?.enters === true)),
      linePasswordMatches: (typed) => state.loginPassword !== null && matchesAsaPassword(state.loginPassword, typed),
      preLogin: () => this.bannerLines('motd', 'login'),
      greeting: (user, transport) => [
        ...(transport === 'ssh' ? this.bannerLines('motd') : []), ...(user === '' ? [] : [`User ${user} logged in to ${this.getName()}`, ...this.pastLogins(user)]),
        'Type help or \'?\' for a list of available commands.', ...this.bannerLines('exec'),
      ].join('\n'),
    };
  }

  runningState(): AsaRunningState { return this.state; }

  private readonly logins = new AsaLoginHistory(() => this.getSystemClockMs(), () => this.state.housekeeping.loginHistoryDays);

  loginHistory(): AsaLoginHistory { return this.logins; }

  private pastLogins(user: string): readonly string[] {
    const days = this.state.housekeeping.loginHistoryDays;
    if (days === null || !this.logins.users().includes(user)) return [];
    return [`Successful logins over the last ${days} days: ${this.logins.summary(user).logins}`, `Authentication failures since the last login: ${this.logins.failuresBefore(user)}`];
  }

  private quotaReached(transport: string, user: string): boolean {
    if (transport !== 'ssh' && transport !== 'telnet') return false;
    const { housekeeping } = this.state;
    const open = [...this.administrativeSessions('ssh'), ...this.administrativeSessions('telnet')];
    return open.length >= housekeeping.quota('aggregate') || open.filter((each) => each.transport === transport).length >= housekeeping.quota(transport)
      || open.filter((each) => each.username === user).length >= housekeeping.quota('user');
  }

  private readonly bridge = new AsaBridging({
    now: () => this.now(),
    nameOf: (port) => this.nameOf(port),
    addressOf: (iface) => this.bridgeAddressOf(iface),
    staticNeighbours: () => [...this.state.staticArps].flatMap(([where, mac]) => {
      const [nameif, address] = where.split(' ');
      const port = this.portNamed(nameif);
      return port === undefined ? [] : [{ port, address, mac: new MACAddress(mac) }];
    }),
    log: (id, text) => this.logNumbered(id, text),
  });

  bridging(): AsaBridging { return this.bridge; }

  private bridgeAddressOf(iface: string): BridgeAddress | undefined {
    const { ip, mask } = this.getInterfaceTable().get(iface) ?? {};
    return ip === undefined || mask === undefined ? undefined : { ip, mask };
  }

  private get transparent(): boolean { return this.bridge?.mode === 'transparent'; }

  private managesOnly(port: string): boolean { return /^Management/.test(port) || this.isManagementOnly(port); }

  mayJoinBridge(port: string): boolean { return bridgeGroupOfInterface(port) === undefined && !this.managesOnly(port) && !this.tunnelInterface(port) && this.failover().addressOf(port) === undefined && this.ipv6State?.holdsNetwork(port) !== true; }

  mayBeNamed(port: string): boolean { return !this.transparent || bridgeGroupOfInterface(port) === undefined; }

  mayHoldAddress(port: string): boolean { return !this.bridgesOn(port) && (!this.transparent || bridgeGroupOfInterface(port) !== undefined || this.managesOnly(port)); }

  isBridgeInterface(name: string): boolean { return bridgeGroupOfInterface(name) !== undefined; }

  bridgeOver(port: string): string | undefined { const group = this.bridge?.groups.groupOf(port); return group === undefined ? undefined : bridgeInterfaceName(group); }

  membersOfBridge(name: string): readonly string[] { const group = bridgeGroupOfInterface(name); return group === undefined ? [] : this.bridge.groups.membersOf(group); }

  advertisesOn(name: string): boolean { return !this.transparent && !this.isBridgeInterface(name) && this.routesInterface(this.bridgeOver(name) ?? name); }

  inBridgeGroup(port: string): boolean { return this.bridgesOn(port) || bridgeGroupOfInterface(port) !== undefined; }

  leadsOut(nameif: string): boolean { const port = this.portNamed(nameif); return port !== undefined && (this.transparent || !this.bridgesOn(port)); }

  joinBridgeGroup(port: string, group: number): boolean {
    if (this.bridge.groups.groupOf(port) === group) return true;
    if (!this.bridge.groups.hasRoomIn(group)) return false;
    this.leaveBridgeGroup(port);
    this.bridge.groups.join(port, group);
    this.getInterfaceTable().borrowAddress(port, bridgeInterfaceName(group));
    this.ipv6State?.settle(port);
    return true;
  }

  leaveBridgeGroup(port: string): void {
    this.bridge.release(port);
    this.getInterfaceTable().borrowAddress(port, undefined);
    this.ipv6State?.settle(port);
  }

  openBridgeInterface(name: string): void {
    if (this.getPort(name) !== undefined) return;
    const group = bridgeGroupOfInterface(name)!;
    const nic = new Port(name, 'ethernet', undefined, { socketless: true });
    nic.attachMedium({
      transmit: (frame) => this.emitOnBridge(group, frame),
      carriesTraffic: () => this.bridge.groups.membersOf(group).some((member) => this.getPort(member)?.isOperationallyUp() === true),
    });
    this.addPort(nic);
    this.configureInterface(name, { up: true });
  }

  closeBridgeInterface(name: string): void {
    this.ipv6State?.forget(name);
    this.withdrawPort(name);
  }

  clearBridging(): void {
    for (const group of this.bridge.groups.inUse()) for (const member of this.bridge.groups.membersOf(group)) this.leaveBridgeGroup(member);
    this.bridge.clear();
  }

  private carriesBridge(port: string): boolean { return this.getZoneTable().zoneOf(port) !== undefined; }

  private emitOnBridge(group: number, frame: EthernetFrame): boolean {
    const members = this.bridge.groups.membersOf(group).filter((member) => this.carriesBridge(member));
    const learned = this.bridge.portOf(group, frame.dstMAC);
    const towards = learned !== undefined && members.includes(learned) ? [learned] : members;
    return towards.map((member) => this.sendFrame(member, { ...frame })).some(Boolean);
  }

  announceBridgedMacs(): void {
    for (const { port, mac } of this.bridge.learned()) {
      if (!this.carriesBridge(port)) continue;
      for (const peer of this.bridge.groups.peersOf(port).filter((each) => this.carriesBridge(each))) {
        this.sendFrame(peer, { srcMAC: new MACAddress(mac), dstMAC: RELEARNING_GROUP, etherType: ETHERTYPE_LOOPBACK, payload: { type: 'raw' } });
      }
    }
  }

  protected override bridgesOn(port: string): boolean { return this.bridge?.groups.groupOf(port) !== undefined; }

  protected override bridgePeersOf(port: string): readonly string[] {
    return this.forwardsTransit() && this.carriesBridge(port) ? this.bridge.groups.peersOf(port).filter((peer) => this.carriesBridge(peer)) : [];
  }

  protected override portHoldingMac(ingress: string, mac: MACAddress): string | undefined {
    const group = this.bridge.groups.groupOf(ingress);
    return group === undefined ? undefined : this.bridge.portOf(group, mac);
  }

  private readonly undecoded = new Map<string, number>();

  decodeDrops(port: string): number { return this.undecoded.get(port) ?? 0; }

  private decodes(port: string, frame: EthernetFrame): boolean {
    const named = this.getZoneTable().zoneOf(port) !== undefined || this.failover().settings.reserves(port);
    if (named && (frame.dot1q === undefined || isPriorityTagged(frame.dot1q))) return true;
    this.undecoded.set(port, this.decodeDrops(port) + 1);
    return false;
  }

  protected override holdsConnectedRoute(iface: string): boolean {
    return this.routesInterface(iface) || bridgeGroupOfInterface(iface) !== undefined || this.failover().settings.reserves(iface);
  }

  protected override admitsArrival(port: string, frame: EthernetFrame): boolean {
    if (!this.decodes(port, frame)) return false;
    if (!this.bridgesOn(port)) return true;
    if (!this.bridge.learns(port, frame.srcMAC)) return false;
    if ((crossesBridge(frame.dstMAC) || isBridgeProtocolFrame(frame.etherType)) && this.admitsFrame(port, 'in', frame.etherType)) return true;
    this.drops.add(ASA_L2_RULE);
    return false;
  }

  bridgesNamed(nameif: string): boolean {
    const port = this.portNamed(nameif);
    return port !== undefined && this.bridgesOn(port);
  }

  private admitsFrame(port: string, direction: 'in' | 'out', etherType: number): boolean {
    return this.accessRules.lists.admitsFrame(this.nameOf(port), direction, etherType);
  }

  protected override bridgesForeignFrame(port: string, frame: EthernetFrame): boolean {
    if (!this.bridgesOn(port)) return false;
    if (frame.dstMAC.isGroup() || this.bridge.floodsForeignFrames || this.portHoldingMac(port, frame.dstMAC) !== undefined) return true;
    this.drops.add(ASA_L2_LOOKUP_FAILED);
    return false;
  }

  protected override leaveBridge(egress: string, frame: EthernetFrame): void {
    if (this.admitsFrame(egress, 'out', frame.etherType)) super.leaveBridge(egress, frame);
    else this.drops.add(ASA_L2_RULE);
  }

  protected override bridgeRefusesArp(port: string, packet: ARPPacket): boolean { return this.bridge.refusesArp(port, packet); }

  protected override bridgesGroupPacket(port: string, frame: EthernetFrame): boolean {
    return this.bridgesOn(port) && frame.dstMAC.isGroup() && !this.servesDhcpTo(frame.payload as IPv4Packet);
  }

  private servesDhcpTo(packet: IPv4Packet): boolean {
    const { destPort } = transportPorts(packet);
    return packet.protocol === IP_PROTO_UDP && (destPort === DHCP_SERVER_PORT || destPort === DHCP_CLIENT_PORT) && this.dhcpService().servesSomewhere();
  }

  protected override staysOnBridge({ ingressPort, egressPort }: PacketContext): boolean {
    return egressPort !== undefined && this.bridge.groups.peersOf(ingressPort).includes(egressPort);
  }

  protected override keepsFrame(context: PacketContext): boolean {
    return this.staysOnBridge(context) && !this.isBridgeMac(context.ingressPort, context.ingressFrameDestination);
  }

  private isBridgeMac(member: string, mac: MACAddress | undefined): boolean {
    const own = this.getPort(this.getInterfaceTable().addressHolderOf(member))?.getMAC();
    return own !== undefined && mac?.equals(own) === true;
  }

  protected override bridgeDecision(context: PacketContext): BridgeDecision {
    const { ingressPort, ingressFrameDestination: target, packet } = context;
    const group = this.bridge.groups.groupOf(ingressPort);
    if (group === undefined) return this.transparent ? { kind: 'refused', reason: 'management-only-interface' } : { kind: 'routed' };
    if (target === undefined || packet.type !== 'ipv4') return { kind: 'routed' };
    if (this.isBridgeMac(ingressPort, target)) return context.destinationTranslated === true || this.gatewayOf(ingressPort) !== undefined ? { kind: 'routed' } : { kind: 'refused', reason: 'mac-unknown' };
    const egress = this.bridge.portOf(group, target);
    if (egress === ingressPort) return { kind: 'refused', reason: 'bridge-same-port' };
    if (egress === undefined) { this.discoverBehindBridge(ingressPort, target, packet.destinationIP.toString()); return { kind: 'refused', reason: 'mac-unknown' }; }
    if (this.bridgeAddressOf(ingressPort) !== undefined) return this.admitsFrame(egress, 'out', ETHERTYPE_IPV4) ? { kind: 'bridged', egress } : { kind: 'refused', reason: 'frame-type-denied', egress };
    this.refuseWithoutAddress(ingressPort, egress, packet);
    return { kind: 'refused', reason: 'bridge-without-address', egress };
  }

  private discoverBehindBridge(ingress: string, target: MACAddress, destination: string): void {
    const held = this.bridgeAddressOf(ingress);
    if (held === undefined) return;
    if (inSameSubnet(destination, held.ip, held.mask)) { this.probeAddressOnLink(this.getInterfaceTable().addressHolderOf(ingress), destination); return; }
    const probe = buildEchoRequest(held.ip, destination, 0, 0);
    for (const peer of this.bridgePeersOf(ingress)) this.sendFrame(peer, { srcMAC: this.getPort(this.getInterfaceTable().addressHolderOf(ingress))!.getMAC(), dstMAC: target, etherType: ETHERTYPE_IPV4, payload: probe });
  }

  protected override handleIpv6Frame(port: string, frame: EthernetFrame): void {
    const group = this.bridge.groups.groupOf(port);
    const packet = frame.payload as IPv6Packet;
    if (group === undefined) {
      if (this.transparent && !packet.destinationIP.isMulticast() && !this.ownsIpv6(packet.destinationIP)) { this.drops.add(ASA_DENIED); return; }
      super.handleIpv6Frame(port, frame);
      return;
    }
    const bridge = bridgeInterfaceName(group);
    if (frame.dstMAC.isGroup()) {
      for (const peer of this.bridgePeersOf(port)) this.carryIpv6(port, peer, frame);
      super.handleIpv6Frame(this.holderOfDiscovery(port, bridge, packet), frame);
      return;
    }
    if ([bridge, port].some((own) => this.getPort(own)?.getMAC().equals(frame.dstMAC) === true)) { this.receiveIpv6(port, bridge, frame); return; }
    const egress = this.bridge.portOf(group, frame.dstMAC);
    if (egress === port) { this.drops.add(ASA_SAME_LAN_PORT); return; }
    if (egress === undefined) { this.drops.add(ASA_L2_LOOKUP_FAILED); this.discoverIpv6Behind(port, bridge, frame); return; }
    if (this.bridgePeersOf(port).includes(egress)) this.carryIpv6(port, egress, frame);
  }

  private holderOfDiscovery(member: string, bridge: string, { payload }: IPv6Packet): string {
    const discovery = (payload as ICMPv6Packet | undefined)?.ndp;
    if (discovery === undefined || discovery.ndpType === 'router-solicitation') return member;
    if (!('targetAddress' in discovery)) return bridge;
    return this.getPort(member)?.hasIPv6Address(discovery.targetAddress) === true || this.testsAddress6(member, discovery.targetAddress) ? member : bridge;
  }

  private receiveIpv6(member: string, bridge: string, frame: EthernetFrame): void {
    const packet = frame.payload as IPv6Packet;
    if (this.gatewayOf(member) === undefined && !this.ownsIpv6(packet.destinationIP)) { this.drops.add(ASA_L2_LOOKUP_FAILED); return; }
    super.handleIpv6Frame(this.holderOfDiscovery(member, bridge, packet), frame);
  }

  private carryIpv6(ingress: string, egress: string, frame: EthernetFrame): void {
    const packet = this.preparedIpv6(frame.payload as IPv6Packet);
    if ([ingress, egress].some((member) => this.getPort(member)?.isIPv6Enabled() !== true)) { this.refuseWithoutAddress(ingress, egress, packet); return; }
    if (this.getIpv6().admitBridged(ingress, egress, packet)) this.leaveBridge(egress, { ...frame, payload: packet });
  }

  private discoverIpv6Behind(ingress: string, bridge: string, frame: EthernetFrame): void {
    const target = (frame.payload as IPv6Packet).destinationIP;
    const port = this.getPort(bridge)!;
    const held = port.getIPv6Addresses().find(({ origin }) => origin !== 'link-local');
    const plane = this.getIpv6().dataPlane();
    if (held === undefined || target.isLinkLocal()) return;
    if (target.isInSameSubnet(held.address, held.prefixLength)) { plane.probeNeighbor(bridge, target); return; }
    for (const peer of this.bridgePeersOf(ingress)) plane.sendEchoRequest({ iface: peer, port, sourceIP: held.address, nextHopMAC: frame.dstMAC }, target, 0, 0, 0);
  }

  protected override egressBehind6(iface: string, { destinationIP }: IPv6Packet): string {
    const group = bridgeGroupOfInterface(iface);
    if (group === undefined) return iface;
    const plane = this.getIpv6().dataPlane();
    const mac = plane.resolveNeighborSync(iface, plane.lookupRoute(destinationIP)?.nextHop ?? destinationIP);
    return (mac === null ? undefined : this.bridge.portOf(group, mac)) ?? iface;
  }

  private refuseWithoutAddress(ingress: string, egress: string, packet: IPv4Packet | IPv6Packet): void {
    const { sourcePort = 0, destPort = 0 } = transportPorts(packet);
    const [protocol, source] = packet.type === 'ipv4' ? [packet.protocol, packet.sourceIP] : [packet.nextHeader, packet.sourceIP.withScopeId(null)];
    this.logNumbered('322004', `No management IP address configured for transparent firewall. Dropping protocol ${asaProtocolName(protocol)} packet`
      + ` from ${this.nameOf(ingress)}:${source}/${sourcePort} to ${this.nameOf(egress)}:${packet.destinationIP}/${destPort}`);
  }

  private gatewayOf(port: string): PolicyEndpoint | undefined {
    const iface = bridgeGroupOfInterface(port) === undefined ? this.getInterfaceTable().addressHolderOf(port) : port;
    const zone = bridgeGroupOfInterface(iface) === undefined ? undefined : this.getZoneTable().zoneOf(iface);
    return zone === undefined ? undefined : { iface, zone };
  }

  protected override gatewaysBetween(ingress: string, egress: string): PolicyGateways {
    return this.bridge.groups.peersOf(ingress).includes(egress) ? {} : { ingressGateway: this.gatewayOf(ingress), egressGateway: this.gatewayOf(egress) };
  }

  protected override gatewaysOf(context: PacketContext): PolicyGateways {
    return this.turnsBack(context) ? { ingressGateway: this.gatewayOf(context.ingressPort), egressGateway: this.gatewayOf(context.ingressPort) } : super.gatewaysOf(context);
  }

  protected override turnsBack(context: PacketContext): boolean {
    return super.turnsBack(context) || (this.staysOnBridge(context) && this.gatewayOf(context.ingressPort) !== undefined && this.isBridgeMac(context.ingressPort, context.ingressFrameDestination));
  }

  protected override servicePortOf(ingress: string): string { return this.gatewayOf(ingress)?.iface ?? ingress; }

  levelsAcross(ingress: string, egress: string): { readonly from: number; readonly to: number } {
    const { ingressGateway, egressGateway } = this.gatewaysBetween(ingress, egress);
    return { from: this.securityLevelOf(ingressGateway?.iface ?? ingress) ?? 0, to: this.securityLevelOf(egressGateway?.iface ?? egress) ?? 0 };
  }

  reachesThrough(address: string, nameif: string): boolean {
    const egress = this.egressInterfaceOf(address);
    return egress !== undefined && [egress, this.gatewayOf(egress)?.iface].includes(this.portNamed(nameif));
  }

  protected override portBehind(iface: string, nextHop: string): string {
    return this.transparent || this.getZoneTable().zoneOf(iface) !== undefined ? this.memberBehind(iface, nextHop) : iface;
  }

  private memberBehind(iface: string, nextHop: string): string {
    const group = bridgeGroupOfInterface(iface);
    if (group === undefined) return iface;
    const mac = this.getArpService().resolved(nextHop, iface) ?? (this.probeAddressOnLink(iface, nextHop) ? this.getArpService().resolved(nextHop, iface) : undefined);
    return (mac === undefined ? undefined : this.bridge.portOf(group, mac)) ?? iface;
  }

  override egressInterfaceOf(address: string): string | undefined {
    const iface = super.egressInterfaceOf(address);
    if (iface === undefined || !isValidIPv4(address)) return iface;
    return this.memberBehind(iface, this.getVdom().routes.resolveNextHop(address)?.nextHop ?? address);
  }

  readonly localHosts = new AsaLocalHosts();
  readonly arpGuard = new AsaArpGuard();
  readonly established = new AsaEstablished();

  protected override refusesArp(iface: string, packet: ARPPacket): boolean { return this.arpGuard?.refuses(packet, this.getInterfaceTable().get(iface), this.now()) === true; }

  protected override neighbourAwaited(resolved: boolean): void { this.arpGuard.awaited(resolved); }

  protected override addressContested(iface: string): void { this.arpGuard.collided(iface, this.now(), () => { this.announceAddress(iface); }); }

  protected override admitsReturn({ ingressPort, egressPort }: PacketContext, packet: IPv4Packet): boolean {
    return !this.established.isEmpty && egressPort !== undefined && this.established.admits(packet, this.nameOf(ingressPort), this.nameOf(egressPort), new AsaConnections(this).through());
  }

  readonly trafficSince = new AsaTrafficWindow();
  private plannedReload?: { readonly timer: TimerHandle; readonly at: number };

  reloadIn(delayMs: number): void {
    this.cancelReload();
    this.plannedReload = { at: this.now() + delayMs, timer: this.getScheduler().setTimeout(() => { this.plannedReload = undefined; this.rebootNow(); }, delayMs) };
  }

  cancelReload(): boolean {
    const { plannedReload } = this;
    if (plannedReload === undefined) return false;
    this.getScheduler().clear(plannedReload.timer);
    this.plannedReload = undefined;
    return true;
  }

  reloadPlannedAt(): number | undefined { return this.plannedReload?.at; }

  localClockMs(): number { return this.localNow(); }

  bannerLines(...kinds: AsaBannerKind[]): string[] {
    return this.state.banners.shown(kinds, this.getName(), this.state.dnsGroups.get(ASA_DEFAULT_DNS_GROUP)?.domain ?? '');
  }

  private readonly clock = new AsaDeviceClock();

  deviceClock(): AsaDeviceClock { return this.clock; }

  override localTimeOf(at: number): number { return this.clock?.localMs(at) ?? super.localTimeOf(at); }

  override localClock(): { localMs: number; offsetMin: number } {
    const at = this.now();
    return { localMs: this.clock.localMs(at), offsetMin: this.clock.offsetMin(at) };
  }

  override setLocalClock(localMs: number): void { this._setSystemClock(this.clock.utcMs(localMs)); }

  override localInVerdict(iface: string, packet: IPv4Packet): LocalInVerdict {
    const nameif = this.getZoneTable().zoneOf(iface);
    if (this.state.icmp.admits(nameif, packet)) return super.localInVerdict(iface, packet);
    const { icmpType, icmpCode } = transportPorts(packet);
    this.logNumbered('313001', `Denied ICMP type=${icmpType ?? 0}, code=${icmpCode ?? 0} from ${packet.sourceIP} on interface ${nameif ?? iface}`);
    return 'deny';
  }

  private readonly farInterface = new AsaFarInterface({
    addressHolderOf: (iface) => this.getInterfaceTable().addressHolderOf(iface),
    ownerOf: (address) => (isValidIPv4(address) ? this.getInterfaceTable().owningInterface(address) : this.portHolding6(address)),
    managementAccessPort: () => (this.state.managementAccess === null ? undefined : this.portNamed(this.state.managementAccess)),
    holdsConnection: ({ sourceIP, sourcePort, destIP, destPort }) => this.getTcpStack().holdsConnection(destIP, destPort ?? 0, sourceIP, sourcePort ?? 0),
    snmpPort: () => this.snmpServer.listenPort,
  });

  private portHolding6(address: string): string | undefined {
    const held = new IPv6Address(address);
    return held.isLinkLocal() ? undefined : this.getPortNames().find((name) => this.getPort(name)?.hasIPv6Address(held) === true);
  }

  protected override reachesTheBox(iface: string, traffic: LocalInTraffic, arrival?: TunnelArrival): boolean {
    return this.farInterface.admits(iface, traffic, arrival);
  }

  syslogSourceToward(server: string): IPAddress | undefined {
    const host = this.getLoggingConfig().settings.hosts.find(({ address }) => address === server);
    const egress = this.egressInterfaceOf(server);
    const port = host === undefined ? undefined : this.portNamed(host.nameif);
    if (host === undefined || port === undefined || egress === undefined || host.nameif !== this.state.managementAccess) return undefined;
    const source = this.getInterfaceTable().get(port)?.ip;
    if (source === undefined) return undefined;
    const line = buildSimulatedPacket({ sourceIP: source, destinationIP: server, protocol: host.transport, sourcePort: 0, destinationPort: host.port });
    return this.tunnelPeerTowards(egress, line) === undefined ? undefined : new IPAddress(source);
  }

  override localInVerdict6(iface: string, traffic: LocalInTraffic): LocalInVerdict {
    if (!this.reachesTheBox(iface, traffic, this.arriving6)) return 'deny';
    return this.ipv6State?.admits(this.getZoneTable().zoneOf(iface), traffic) === false ? 'deny' : super.localInVerdict6(iface, traffic);
  }

  private ipv6State?: AsaIpv6;

  ipv6Settings(): AsaIpv6 { return (this.ipv6State ??= new AsaIpv6(this)); }

  private configured?: { readonly user: string; readonly at: number };

  noteConfigured(user: string): void { this.configured = { user, at: this.getSystemClockMs() }; }

  lastConfigured(): { readonly user: string; readonly at: number } | undefined { return this.configured; }

  administrativeSessions(transport: 'ssh' | 'telnet') {
    return this.getAdminSessions().list().filter((session) => session.transport === transport).map((session, id) => ({ ...session, id }));
  }

  endAdministrativeSession(transport: 'ssh' | 'telnet', id: number): boolean {
    const session = this.administrativeSessions(transport).find((each) => each.id === id);
    const socket = this.managementSockets().find(({ remoteIp, remotePort }) => remoteIp === session?.remote.ip && remotePort === session?.remote.port);
    if (session === undefined || socket === undefined) return false;
    socket.close();
    this.logAdminAccess('logout', session);
    this.getAdminSessions().close(session.index);
    return true;
  }

  private readonly snmpServer = new AsaSnmp(this);

  snmpSettings(): AsaSnmp { return this.snmpServer; }

  protected override snmpIdentity(): FirewallSnmpIdentity {
    return asaSnmpIdentity({
      engineId: () => this.snmpServer.engineId(), cpuPercent: () => this.getSystemLoad().cpuUsagePercent(), memory: () => this.getSystemLoad().memory(),
      connections: () => ({ now: this.getSessionTable().view().all().length, most: this.getSessionTable().mostUsed }),
      sends: (trap) => this.snmpServer.basicTraps.has(trap) || this.snmpServer.otherTraps.has(trap),
    });
  }

  protected override interfaceDescription(name: string): string {
    const nameif = this.getZoneTable().zoneOf(name);
    return nameif === undefined ? name : `Adaptive Security Appliance '${nameif}' interface`;
  }

  protected override servesSnmpTo(iface: string, packet: IPv4Packet): boolean {
    return this.snmpServer.serves(iface, packet.sourceIP);
  }

  protected override servesSnmp6To(iface: string, packet: IPv6Packet): boolean {
    return this.snmpServer.serves(iface, packet.sourceIP);
  }

  refreshSnmpAccess(nameifs: ReadonlySet<string>): void {
    for (const name of this.getInterfaceTable().names()) {
      const others = this.allowedAccessOn(name).filter((service) => service !== 'snmp');
      this.setAllowedAccess(name, nameifs.has(this.getZoneTable().zoneOf(name) ?? '') ? [...others, 'snmp'] : others);
    }
  }

  getNtpAgent(): NtpAgent { return this.getNtp().getAgent(); }

  private sshNames(family: SshCipherFamily, known: readonly string[], custom: readonly string[]): readonly string[] {
    const level = this.state.sshLevels.get(family);
    return level === undefined ? custom : SSH_CIPHER_LEVELS[family][level].filter((name) => known.includes(name));
  }

  applySshAlgorithms(): void {
    const kex = this.state.sshKeyExchangeGroup === null ? null : ASA_KEY_EXCHANGE_GROUPS[this.state.sshKeyExchangeGroup];
    const declared = this.managementSshHostKeys();
    const rsa = declared.length === 0 || declared.some(({ algorithm }) => algorithm === 'ssh-rsa');
    this.setSshAlgorithms({
      hostKey: [...declared.map(({ algorithm }) => algorithm).filter((algorithm) => algorithm !== 'ssh-rsa'), ...(rsa ? ASA_HOST_KEY_ALGORITHMS : [])],
      ...(kex === null ? {} : { kex: [kex] }),
      ...(this.sshNames('encryption', IMPLEMENTED_CIPHERS, this.state.sshEncryptionCustom).length > 0 ? { ciphers: this.sshNames('encryption', IMPLEMENTED_CIPHERS, this.state.sshEncryptionCustom) } : {}),
      ...(this.sshNames('integrity', IMPLEMENTED_MACS, this.state.sshIntegrityCustom).length > 0 ? { macs: this.sshNames('integrity', IMPLEMENTED_MACS, this.state.sshIntegrityCustom) } : {}),
    });
  }

  protected override managementSshHostKeys(): readonly SshHostKey[] { return this.certificates?.sshHostKeys(this.state.sshHostKeyType) ?? []; }

  protected override managementSshHostKeyAlgorithm(): SshKeyAlgorithm { return 'ssh-rsa'; }

  protected override managementSshIdentification(): string {
    const version = this.state.sshVersion;
    if (version === 1) return 'SSH-1.5-Cisco-1.25';
    return ciscoSshIdentification(version ?? 0);
  }


  getShell(): AsaShell {
    if (!this.shellInstance) this.shellInstance = new AsaShell(this);
    return this.shellInstance;
  }

  protected override createManagementCli(user: string, origin: string): AsaShell {
    void origin;
    const shell = new AsaShell(this);
    shell.openAs(user);
    return shell;
  }

  protected override managementRunningConfig(): string {
    const shell = new AsaShell(this);
    shell.openUnrecordedAtPrivilegedExec();
    return shell.execute('more system:running-config');
  }

  executeCommand(command: string): Promise<string> {
    const shell = this.getShell();
    const output = shell.execute(command);
    return shell.takePendingAsync() ?? Promise.resolve(output);
  }

  getPrompt(): string {
    return this.getShell().getPrompt();
  }

  getBootSequence(): string {
    return [
      'Booting system, please wait...',
      '',
      `Cisco Adaptive Security Appliance Software Version ${ASA_PROFILE.defaultVersion}`,
      '',
      'Type help or \'?\' for a list of available commands.',
    ].join('\n');
  }

  getBanner(_type: string): string {
    return '';
  }

  cliHelp(inputBeforeQuestion: string): string {
    return this.getShell().help(inputBeforeQuestion).join('\n');
  }

  cliTabCandidates(input: string): string[] {
    return [...this.getShell().completions(input)];
  }

  cliTabComplete(input: string): string | null {
    return this.getShell().tabComplete(input);
  }

  dnsDomain(): string { return this.state.dnsGroups.get(ASA_DEFAULT_DNS_GROUP)?.domain ?? ''; }

  reachableDnsServers(): readonly string[] {
    return (this.state.dnsGroups.get(ASA_DEFAULT_DNS_GROUP)?.servers ?? []).filter((server) => {
      const port = this.egressInterfaceOf(server);
      const nameif = port === undefined ? undefined : this.getZoneTable().zoneOf(port);
      return nameif !== undefined && this.state.dnsLookupInterfaces.has(nameif);
    });
  }

  applyDnsConfiguration(): void {
    const [primary = '', secondary = '', ...further] = this.reachableDnsServers();
    const { retries = DNS_DEFAULT_RETRIES, timeout = DNS_DEFAULT_TIMEOUT } = this.state.dnsGroups.get(ASA_DEFAULT_DNS_GROUP) ?? {};
    this.getDnsClient().applySettings({ primary, secondary, further, domain: this.dnsDomain(), retries, timeoutMs: timeout * 1000 });
  }

  trackChanged(track: number, up: boolean): void {
    for (const line of this.state.routeLines.filter((each) => each.track === track)) {
      this.getVdom().routes.removeStatic(line.network, line.mask, line.gateway);
      if (up) this.addRoute(line.nameif, line.network, line.mask, line.gateway, line.metric);
    }
    this.routing.refresh();
  }

  protected override answeredByPlatform(packet: IPv4Packet): boolean { return this.reachabilityService?.observe(packet) ?? false; }

  reachability(): AsaReachability {
    if (this.reachabilityService === undefined) {
      this.reachabilityService = new AsaReachability(this);
      this.reachabilityService.watch();
    }
    return this.reachabilityService;
  }

  addRoute(nameif: string, network: string, mask: string, gateway: string, metric: number): void {
    const port = this.getZoneTable().interfacesOf(nameif)[0];
    this.getVdom().routes.addStatic(network, mask, gateway, { iface: port, distance: metric });
    this.routing.refresh();
  }

  removeRoute(network: string, mask: string, gateway: string): void {
    this.getVdom().routes.removeStatic(network, mask, gateway);
    this.routing.refresh();
  }

  nameif(iface: string, zoneName: string, securityLevel: number): void {
    const zones = this.getZoneTable();
    const previous = zones.zoneOf(iface);
    if (previous !== undefined) zones.removeInterface(iface);

    if (!zones.has(zoneName)) zones.createZone(zoneName, { securityLevel });
    zones.assignInterface(zoneName, iface);
    this.ipv6State?.apply(iface);
    this.vpn.apply();
    this.settleRouting();
  }

  withdrawNameif(iface: string): void {
    const zones = this.getZoneTable();
    const zone = zones.zoneOf(iface);
    zones.removeInterface(iface);
    if (zone !== undefined) zones.deleteZone(zone);
    this.ipv6State?.apply(iface);
    this.vpn.apply();
    this.settleRouting();
  }

  private settleRouting(): void {
    this.getRouting().refreshInterfaces();
    this.routing.refresh();
  }

  setSecurityLevel(iface: string, level: number): boolean {
    const zone = this.getZoneTable().zoneOf(iface);
    if (zone === undefined) return false;
    return this.getZoneTable().setSecurityLevel(zone, level).ok;
  }

  securityLevelOf(iface: string): number | undefined {
    const zone = this.getZoneTable().zoneOf(iface);
    return zone === undefined ? undefined : this.getZoneTable().getZone(zone)?.securityLevel;
  }

  getOSType(): string {
    return 'asa';
  }
}
