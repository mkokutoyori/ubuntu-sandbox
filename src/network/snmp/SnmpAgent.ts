import { oidInMibView, type MibViewEntry } from './mibView';
import { snmpDatagramBytes, type SnmpDatagram } from './SnmpDatagram';
import type { IEventBus } from '@/events/EventBus';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import {
  type SnmpAgentConfig, type SnmpMessage, type SnmpPacket, type SnmpVarBinding, type SnmpValue,
  type SnmpCommunityAcl, type SnmpTrapHost, type SnmpErrorStatus,
  createDefaultAgentConfig, v, vb, oidCompare, oidStartsWith,
  UDP_PORT_SNMP, UDP_PORT_SNMP_TRAP,
  OID_SYS_DESCR, OID_SYS_OBJECT_ID, OID_SYS_UPTIME,
  OID_SYS_CONTACT, OID_SYS_NAME, OID_SYS_LOCATION, OID_SYS_SERVICES,
  OID_IF_NUMBER, OID_IF_INDEX_PREFIX, OID_IF_DESCR_PREFIX,
  OID_IF_TYPE_PREFIX, OID_IF_MTU_PREFIX, OID_IF_PHYS_ADDR_PREFIX,
  OID_IF_ADMIN_STATUS_PREFIX, OID_IF_OPER_STATUS_PREFIX, OID_IF_NAME_PREFIX,
  OID_IF_IN_OCTETS_PREFIX, OID_IF_IN_UCAST_PKTS_PREFIX, OID_IF_IN_NUCAST_PKTS_PREFIX, OID_IF_IN_DISCARDS_PREFIX,
  OID_IF_IN_ERRORS_PREFIX, OID_IF_OUT_OCTETS_PREFIX, OID_IF_OUT_UCAST_PKTS_PREFIX, OID_IF_OUT_NUCAST_PKTS_PREFIX,
  OID_IF_OUT_DISCARDS_PREFIX, OID_IF_OUT_ERRORS_PREFIX, OID_IP_IN_RECEIVES, OID_IP_OUT_REQUESTS,
  type SnmpVersion, timeTicksOfMs,
} from './types';
import {
  IPAddress, IPv6Address,
  type EthernetFrame, type UDPPacket,
} from '../core/types';
import type { DialAddress } from '../tcp/dial';
import { verdictOn, type SourceVerdict } from './SnmpSource';
import { Logger } from '../core/Logger';
import type { UdpSendRequest } from '../layers/transport/UdpEgress';
import type { Port } from '../hardware/Port';
import {
  classifyIpv4Destination, connectedPrefixesOfPort, isDirectedBroadcast,
} from '../layers/internet/InternetLayer';
import { SnmpManager, type SnmpQueryPdu } from './SnmpManager';
import {
  trapV1Pdu, trapV2Pdu, type SnmpNotification, type SnmpNotificationTarget,
} from './SnmpNotification';
import { PortNumber } from '../core/ports/PortNumber';
import { levelReaches, type UsmAgentUser, type UsmEngine, type UsmUser } from './v3/UsmEngine';
import type { SnmpV3Message, UsmSecurityLevel } from './v3/SnmpV3Message';

export interface SnmpHost {
  readonly id: string;
  readonly name: string;
  getHostname(): string;
  getPort(name: string): Port | undefined;
  getPorts(): Port[];
  sendFrame(portName: string, frame: EthernetFrame): void;
  getSysDescr(): string;
  getSysObjectId(): string;
  sendUdpDatagram(request: UdpSendRequest): boolean;
  sendUdpDatagram6?(
    destination: IPv6Address, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes: number,
    options: { sourceIp?: IPv6Address; iface?: string },
  ): boolean;
  evaluateAclPermit?(aclName: string, sourceIp: string, inPort: string): boolean;
  describeInterface?(port: Port): SnmpInterfaceRow;
  sourceAddressFor?(destination: IPAddress, iface?: string): IPAddress | null;
  ipCounters?(): { readonly inReceives: number; readonly outRequests: number };
}

export interface SnmpInterfaceRow {
  readonly descr: string;
  readonly name?: string;
  readonly type?: number;
}

interface InterfaceEntry {
  readonly index: number;
  readonly port: Port;
  readonly row: SnmpInterfaceRow;
}

interface InterfaceColumn {
  readonly prefix: string;
  value(entry: InterfaceEntry): SnmpValue | null;
}

const ETHERNET_CSMACD = 6;

const INTERFACE_COLUMNS: readonly InterfaceColumn[] = [
  { prefix: OID_IF_INDEX_PREFIX, value: (entry) => v('integer', entry.index) },
  { prefix: OID_IF_DESCR_PREFIX, value: (entry) => v('octet-string', entry.row.descr) },
  { prefix: OID_IF_TYPE_PREFIX, value: (entry) => v('integer', entry.row.type ?? ETHERNET_CSMACD) },
  { prefix: OID_IF_MTU_PREFIX, value: (entry) => v('integer', entry.port.getMTU()) },
  {
    prefix: OID_IF_PHYS_ADDR_PREFIX,
    value: (entry) => v('octet-string', Uint8Array.from(entry.port.getMAC().getOctets())),
  },
  { prefix: OID_IF_ADMIN_STATUS_PREFIX, value: (entry) => v('integer', entry.port.getIsUp() ? 1 : 2) },
  {
    prefix: OID_IF_OPER_STATUS_PREFIX,
    value: (entry) => v('integer', entry.port.getIsUp() && entry.port.isConnected() ? 1 : 2),
  },
  {
    prefix: OID_IF_NAME_PREFIX,
    value: (entry) => (entry.row.name === undefined ? null : v('octet-string', entry.row.name)),
  },
  { prefix: OID_IF_IN_OCTETS_PREFIX, value: (entry) => v('counter32', entry.port.getCounters().bytesIn) },
  { prefix: OID_IF_IN_UCAST_PKTS_PREFIX, value: (entry) => v('counter32', unicastIn(entry.port)) },
  { prefix: OID_IF_IN_NUCAST_PKTS_PREFIX, value: (entry) => v('counter32', nonUnicastIn(entry.port)) },
  { prefix: OID_IF_IN_DISCARDS_PREFIX, value: (entry) => v('counter32', entry.port.getCounters().dropsIn) },
  { prefix: OID_IF_IN_ERRORS_PREFIX, value: (entry) => v('counter32', entry.port.getCounters().errorsIn) },
  { prefix: OID_IF_OUT_OCTETS_PREFIX, value: (entry) => v('counter32', entry.port.getCounters().bytesOut) },
  { prefix: OID_IF_OUT_UCAST_PKTS_PREFIX, value: (entry) => v('counter32', unicastOut(entry.port)) },
  { prefix: OID_IF_OUT_NUCAST_PKTS_PREFIX, value: (entry) => v('counter32', nonUnicastOut(entry.port)) },
  { prefix: OID_IF_OUT_DISCARDS_PREFIX, value: (entry) => v('counter32', entry.port.getCounters().dropsOut) },
  { prefix: OID_IF_OUT_ERRORS_PREFIX, value: (entry) => v('counter32', entry.port.getCounters().errorsOut) },
];

function unicastIn(port: Port): number {
  const counters = port.getCounters();
  return Math.max(0, counters.framesIn - counters.broadcastIn - counters.multicastIn);
}

function nonUnicastIn(port: Port): number {
  const counters = port.getCounters();
  return counters.broadcastIn + counters.multicastIn;
}

function unicastOut(port: Port): number {
  const counters = port.getCounters();
  return Math.max(0, counters.framesOut - counters.broadcastOut - counters.multicastOut);
}

function nonUnicastOut(port: Port): number {
  const counters = port.getCounters();
  return counters.broadcastOut + counters.multicastOut;
}

interface SnmpAnswer {
  readonly errorStatus: SnmpErrorStatus;
  readonly errorIndex: number;
  readonly varBindings: SnmpVarBinding[];
}

const QUERY_PDUS: ReadonlySet<string> = new Set(['get-request', 'get-next-request', 'get-bulk-request', 'set-request']);

function responsePdu(request: SnmpPacket, answer: SnmpAnswer): SnmpPacket {
  return {
    type: 'snmp', version: request.version, community: request.community, pduType: 'get-response', requestId: request.requestId,
    errorStatus: answer.errorStatus, errorIndex: answer.errorIndex, varBindings: answer.varBindings,
  };
}

const NMS_QUERY_TIMEOUT_MS = 5000;
const NO_IPV4_ADDRESS = new IPAddress('0.0.0.0');

export interface SnmpWritable {
  check(value: SnmpValue): SnmpErrorStatus;
  commit(value: SnmpValue): void;
}

const MAX_BULK_RESPONSES = 100;
const SNMP_V2_ONLY_ERRORS: ReadonlySet<SnmpErrorStatus> = new Set(['no-access', 'not-writable', 'no-creation', 'inconsistent-name', 'authorization-error']);

export class SnmpAgent {
  private config: SnmpAgentConfig = createDefaultAgentConfig();
  private startedAtMs = 0;
  private nextTrapRequestId = 1;
  private usm: UsmEngine | null = null;
  private usmUsers: () => readonly UsmAgentUser[] = () => [];
  private usmListensOn: (port: PortNumber) => boolean = () => false;
  private running = false;
  private customMib = new Map<string, () => SnmpValue>();
  private readonly subtrees: Array<() => ReadonlyMap<string, () => SnmpValue>> = [];
  private readonly writables = new Map<string, SnmpWritable>();
  private readonly manager: SnmpManager;

  constructor(
    private readonly host: SnmpHost,
    private readonly getBus: () => IEventBus,
    private readonly getScheduler: () => IScheduler = () => getDefaultScheduler(),
  ) {
    this.manager = new SnmpManager(
      (query, packet) => this.transmitRouted(
        query.server, null, query.port.value, 49152 + (packet.requestId & 0x3fff), packet),
      () => this.getScheduler(),
      'request-id-and-peer',
    );
    this.startedAtMs = this.getScheduler().now();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.startedAtMs = this.getScheduler().now();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.manager.abandonAll();
  }

  getConfig(): Readonly<SnmpAgentConfig> { return this.config; }

  setEnabled(enabled: boolean): void { this.config.enabled = enabled; }

  replaceCommunities(entries: readonly SnmpCommunityAcl[]): void {
    this.config.communities = entries.map((entry) => ({ ...entry }));
  }

  setContact(s: string): void { this.config.contact = s; }
  setLocation(s: string): void { this.config.location = s; }
  setSystemName(name: string | null): void { this.config.systemName = name; }
  setServices(services: number): void { this.config.services = services; }
  setTrapSourceInterface(iface: string | null): void { this.config.trapSourceInterface = iface; }

  /**
   * The source address a trap carries. Routing picks the egress
   * interface; `snmp-server trap-source` picks this, and it was read by
   * nobody — every trap went out with the egress interface's address,
   * so a collector filtering on a loopback saw none of them.
   */
  private trapSourceIp(): IPAddress | null {
    return this.config.trapSourceInterface
      ? this.host.getPort(this.config.trapSourceInterface)?.getIPAddress() ?? null
      : null;
  }

  addCommunity(
    community: string, access: 'ro' | 'rw', aclName?: string, viewName?: string,
  ): void {
    const existing = this.config.communities.find((c) => c.community === community);
    if (existing) {
      existing.access = access; existing.aclName = aclName; existing.viewName = viewName;
      return;
    }
    this.config.communities.push({ community, access, aclName, viewName });
  }

  setMibView(name: string, entries: readonly MibViewEntry[]): void {
    this.config.mibViews.set(name, [...entries]);
  }

  clearMibViews(): void { this.config.mibViews.clear(); }

  /**
   * Une communaute sans vue voit tout — c'est le defaut de VRP comme
   * d'IOS. Une communaute qui en NOMME une ne voit que ce que la vue
   * admet, et une vue qui n'existe pas n'admet rien : nommer une vue
   * absente est une restriction, pas une permission.
   */
  private communitySees(entry: SnmpCommunityAcl, oid: string): boolean {
    if (entry.interfaceNames && !this.interfaceRowVisible(entry.interfaceNames, oid)) return false;
    if (!entry.viewName) return true;
    return oidInMibView(oid, this.config.mibViews.get(entry.viewName) ?? []);
  }

  private interfaceRowVisible(visible: readonly string[], oid: string): boolean {
    const column = INTERFACE_COLUMNS.find((candidate) => oidStartsWith(oid, candidate.prefix));
    if (!column || oid === column.prefix) return true;
    const index = Number(oid.slice(column.prefix.length + 1));
    const entry = this.interfaceEntries().find((candidate) => candidate.index === index);
    return !entry || visible.includes(entry.port.getName());
  }

  private communityServes(entry: SnmpCommunityAcl, version: SnmpVersion, port: PortNumber): boolean {
    if (!entry.queryPorts) return port.value === UDP_PORT_SNMP;
    return entry.queryPorts[version]?.equals(port) ?? false;
  }

  private communityVerdict(entry: SnmpCommunityAcl, srcIp: DialAddress, inPort: string): SourceVerdict {
    const verdict = entry.sources ? verdictOn(entry.sources, srcIp) : 'admitted';
    if (verdict !== 'admitted' || !entry.aclName) return verdict;
    return this.host.evaluateAclPermit?.(entry.aclName, srcIp.toString(), inPort) ?? false ? 'admitted' : 'unmatched';
  }

  private admitting<T>(candidates: readonly T[], accessOf: (candidate: T) => SnmpCommunityAcl, srcIp: DialAddress, inPort: string): T | undefined {
    const verdicts = candidates.map((candidate) => ({ candidate, verdict: this.communityVerdict(accessOf(candidate), srcIp, inPort) }));
    const deciding = verdicts.find(({ verdict }) => verdict !== 'unmatched');
    return deciding?.verdict === 'admitted' ? deciding.candidate : undefined;
  }

  removeCommunity(community: string): void {
    this.config.communities = this.config.communities.filter((c) => c.community !== community);
  }

  addTrapHost(ip: string, community: string, port = UDP_PORT_SNMP_TRAP, securityLevel?: UsmSecurityLevel): void {
    const existing = this.config.trapHosts.find((t) => t.ip === ip);
    if (existing) { existing.community = community; existing.port = port; existing.securityLevel = securityLevel; return; }
    this.config.trapHosts.push({ ip, community, port, securityLevel });
  }

  removeTrapHost(ip: string): void {
    this.config.trapHosts = this.config.trapHosts.filter((t) => t.ip !== ip);
  }

  registerSubtree(rows: () => ReadonlyMap<string, () => SnmpValue>): void {
    this.subtrees.push(rows);
  }

  registerWritable(oid: string, writable: SnmpWritable): void {
    this.writables.set(oid, writable);
  }

  registerMib(oid: string, fn: () => SnmpValue): void {
    this.customMib.set(oid, fn);
  }

  handleUdp(inPort: string, srcIp: DialAddress, udp: UDPPacket, destinationIp: DialAddress): void {
    if (!this.running || !this.config.enabled) return;
    const payload = udp.payload as SnmpDatagram | undefined;
    if (payload?.type === 'snmp-v3') {
      this.serveSecured(inPort, srcIp, udp, destinationIp, payload);
      return;
    }
    if (!payload || payload.type !== 'snmp') return;
    const senderIp = srcIp.toString();
    this.getBus().publish({
      topic: 'snmp.packet.received',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        fromIp: senderIp, pduType: payload.pduType,
        ...(payload.pduType === 'trap-v1' ? {} : { requestId: payload.requestId }),
        community: payload.community,
      },
    });

    if (payload.pduType === 'get-response') {
      this.manager.accept(srcIp, PortNumber.of(udp.sourcePort), payload);
      return;
    }
    if (payload.pduType === 'get-request' || payload.pduType === 'get-next-request'
      || payload.pduType === 'set-request' || (payload.pduType === 'get-bulk-request' && payload.version === 'v2c')) {
      this.serveQuery(inPort, srcIp, udp.sourcePort, destinationIp, PortNumber.of(udp.destinationPort), payload);
    }
  }

  get(serverIp: string, community: string, oids: string[]): Promise<SnmpVarBinding[] | null> {
    return this.query(serverIp, community, 'get-request', oids);
  }

  getNext(serverIp: string, community: string, oids: string[]): Promise<SnmpVarBinding[] | null> {
    return this.query(serverIp, community, 'get-next-request', oids);
  }

  getLocalOidValue(oid: string): SnmpValue | null {
    return this.resolveOid(oid)?.value ?? null;
  }

  sendTrap(trapOid: string, varBindings: SnmpVarBinding[] = []): void {
    const source = this.trapSourceIp();
    for (const host of this.config.trapHosts) {
      const target = {
        destination: new IPAddress(host.ip), destinationPort: PortNumber.of(host.port), sourcePort: PortNumber.of(UDP_PORT_SNMP),
        ...(source ? { source } : {}),
      };
      const notification = { oid: trapOid, objects: varBindings };
      if (host.securityLevel === undefined) {
        this.notify({ version: 'v2c', community: host.community, ...target }, notification);
        continue;
      }
      const user = this.usmUsers().find((candidate) => candidate.name === host.community);
      if (user !== undefined) this.notifySecured(user, host.securityLevel, target, notification);
    }
  }

  notify(target: SnmpNotificationTarget, notification: SnmpNotification): boolean {
    const packet = this.notificationPdu(target, notification);
    if (!packet) return false;
    const sent = this.transmitRouted(target.destination, target.source ?? null,
      target.destinationPort.value, target.sourcePort.value, packet, target.iface);
    if (!sent) return false;
    this.announceTrap(target.destination, target.community, notification);
    return true;
  }

  private announceTrap(destination: DialAddress, community: string, notification: SnmpNotification): void {
    this.getBus().publish({
      topic: 'snmp.trap.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: destination.toString(), community,
        trapOid: notification.oid,
      },
    });
  }

  interfaceIndexOf(name: string): number | null {
    return this.interfaceEntries().find((entry) => entry.port.getName() === name)?.index ?? null;
  }

  private notificationPdu(target: SnmpNotificationTarget, notification: SnmpNotification): SnmpMessage | null {
    if (target.version === 'v2c') {
      return trapV2Pdu(target.community, this.nextTrapRequestId++ & 0x7fffffff, this.uptimeTicks(), notification);
    }
    const agentAddress = this.agentAddressTowards(target);
    return agentAddress === null ? null : trapV1Pdu(target.community, agentAddress, this.uptimeTicks(), notification);
  }

  private agentAddressTowards(target: SnmpNotificationTarget): IPAddress | null {
    if (target.source instanceof IPAddress) return target.source;
    if (target.destination instanceof IPAddress) return this.host.sourceAddressFor?.(target.destination, target.iface) ?? null;
    return this.host.getPorts().map((port) => port.getIPAddress()).find((address) => address !== null) ?? NO_IPV4_ADDRESS;
  }

  private async query(
    serverIp: string, community: string, pduType: SnmpQueryPdu, oids: string[],
  ): Promise<SnmpVarBinding[] | null> {
    if (!this.running || !this.config.enabled) return null;
    const exchange = await this.manager.exchange(
      {
        server: new IPAddress(serverIp), port: PortNumber.of(UDP_PORT_SNMP),
        community, version: 'v2c', pduType, oids,
      },
      { timeoutMs: NMS_QUERY_TIMEOUT_MS, retries: 0 },
    );
    return exchange.kind === 'response' ? exchange.packet.varBindings.slice() : null;
  }

  private serveQuery(
    inPort: string, srcIp: DialAddress, requesterPort: number, destinationIp: DialAddress,
    destinationPort: PortNumber, request: SnmpPacket,
  ): void {
    const named = this.config.communities.filter((c) => c.community === request.community);
    if (named.length === 0) {
      this.getBus().publish({
        topic: 'snmp.auth.rejected',
        payload: {
          deviceId: this.host.id, hostname: this.host.getHostname(),
          fromIp: srcIp.toString(), community: request.community,
          reason: 'unknown-community',
        },
      });
      return;
    }
    const acl = this.admitting(named.filter((c) => this.communityServes(c, request.version, destinationPort)), (c) => c, srcIp, inPort);
    if (!acl) {
      this.getBus().publish({
        topic: 'snmp.auth.rejected',
        payload: {
          deviceId: this.host.id, hostname: this.host.getHostname(),
          fromIp: srcIp.toString(), community: request.community,
          reason: 'acl-denied',
        },
      });
      return;
    }

    const answer = this.answerRequest(request, acl);
    const replySource = this.replySource(inPort, destinationIp);
    if (!replySource) return;
    if (!this.transmitRouted(srcIp, replySource, requesterPort, destinationPort.value, responsePdu(request, answer))) return;
    this.announceServed(inPort, srcIp, request, answer);
  }

  servesSecuredRequests(): boolean { return this.usm !== null; }

  setSecurity(engine: UsmEngine, users: () => readonly UsmAgentUser[], listensOn: (port: PortNumber) => boolean): void {
    this.usm = engine;
    this.usmUsers = users;
    this.usmListensOn = listensOn;
  }

  private serveSecured(inPort: string, srcIp: DialAddress, udp: UDPPacket, destinationIp: DialAddress, message: SnmpV3Message): void {
    if (this.usm === null) return;
    const port = PortNumber.of(udp.destinationPort);
    const named = this.usmUsers().filter((candidate) => candidate.name === message.security.userName && candidate.queryPort.equals(port));
    const user = this.admitting(named, ({ access }) => access, srcIp, inPort);
    if (!this.usmListensOn(port) || (user === undefined && named.length > 0)) return;
    const admission = this.usm.admit(message, user);
    const replySource = this.replySource(inPort, destinationIp);
    if (replySource === null || admission.kind === 'malformed') return;
    if (admission.kind === 'fault') {
      this.getBus().publish({
        topic: 'snmp.auth.rejected',
        payload: {
          deviceId: this.host.id, hostname: this.host.getHostname(), fromIp: srcIp.toString(),
          community: message.security.userName, reason: admission.fault,
        },
      });
      if (admission.report !== null) this.transmitRouted(srcIp, replySource, udp.sourcePort, udp.destinationPort, admission.report);
      return;
    }
    const request = admission.scoped.pdu;
    if (user === undefined || !QUERY_PDUS.has(request.pduType)) return;
    const answer: SnmpAnswer = levelReaches(admission.level, user.minimumLevel)
      ? this.answerRequest(request, user.access)
      : { errorStatus: 'authorization-error', errorIndex: 0, varBindings: request.varBindings.slice() };
    const response = responsePdu(request, answer);
    const reply = this.usm.issue(message.messageId, user, admission.level, response, admission.scoped.contextName);
    if (reply === null || !this.transmitRouted(srcIp, replySource, udp.sourcePort, udp.destinationPort, reply, undefined, response)) return;
    this.announceServed(inPort, srcIp, request, answer);
  }

  notifySecured(
    user: UsmUser, level: UsmSecurityLevel, target: Omit<SnmpNotificationTarget, 'version' | 'community'>, notification: SnmpNotification,
  ): boolean {
    if (this.usm === null) return false;
    const requestId = this.nextTrapRequestId++ & 0x7fffffff;
    const pdu = trapV2Pdu('', requestId, this.uptimeTicks(), notification);
    const message = this.usm.issue(requestId, user, level, pdu);
    if (message === null || !this.transmitRouted(target.destination, target.source ?? null,
      target.destinationPort.value, target.sourcePort.value, message, target.iface, pdu)) return false;
    this.announceTrap(target.destination, user.name, notification);
    return true;
  }

  private answerRequest(request: SnmpPacket, acl: SnmpCommunityAcl): SnmpAnswer {
    if (request.pduType === 'set-request') return this.answerSet(request, acl);
    if (request.pduType === 'get-bulk-request') return this.answerBulk(request, acl);
    return request.version === 'v1' ? this.answerV1(request, acl) : this.answerV2c(request, acl);
  }

  private announceServed(portName: string, srcIp: DialAddress, request: SnmpPacket, answer: SnmpAnswer): void {
    this.getBus().publish({
      topic: 'snmp.request.served',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(), portName,
        fromIp: srcIp.toString(), pduType: request.pduType,
        requestId: request.requestId, errorStatus: answer.errorStatus,
        oidCount: answer.varBindings.length,
      },
    });
    Logger.info(this.host.id, 'snmp:reply',
      `${this.host.name}: ${request.pduType} req ${request.requestId} from ${srcIp} → ${answer.errorStatus}`);
  }

  private answerV2c(request: SnmpPacket, acl: SnmpCommunityAcl): SnmpAnswer {
    const visible = (oid: string): boolean => this.communitySees(acl, oid);
    const varBindings = request.varBindings.map((requested) => {
      if (request.pduType === 'get-next-request') {
        return this.resolveOidNext(requested.oid, (found) => visible(found.oid))
          ?? vb(requested.oid, v('end-of-mib-view', null));
      }
      return (visible(requested.oid) ? this.resolveOid(requested.oid) : null)
        ?? vb(requested.oid, v(this.absenceOf(requested.oid, visible), null));
    });
    return { errorStatus: 'no-error', errorIndex: 0, varBindings };
  }

  private answerBulk(request: SnmpPacket, acl: SnmpCommunityAcl): SnmpAnswer {
    const visible = (oid: string): boolean => this.communitySees(acl, oid);
    const nextOf = (oid: string): SnmpVarBinding =>
      this.resolveOidNext(oid, (found) => visible(found.oid)) ?? vb(oid, v('end-of-mib-view', null));
    const requested = request.varBindings;
    const nonRepeaters = Math.min(Math.max(request.nonRepeaters ?? 0, 0), requested.length);
    const repeaters = requested.slice(nonRepeaters);
    const varBindings = requested.slice(0, nonRepeaters).map((binding) => nextOf(binding.oid));
    if (repeaters.length > 0) {
      const repetitions = Math.min(Math.max(request.maxRepetitions ?? 0, 0), Math.floor(MAX_BULK_RESPONSES / repeaters.length));
      let cursor = repeaters.map((binding) => binding.oid);
      for (let round = 0; round < repetitions; round++) {
        const row = cursor.map(nextOf);
        varBindings.push(...row);
        if (row.every((binding) => binding.value.type === 'end-of-mib-view')) break;
        cursor = row.map((binding) => binding.oid);
      }
    }
    return { errorStatus: 'no-error', errorIndex: 0, varBindings };
  }

  private answerSet(request: SnmpPacket, acl: SnmpCommunityAcl): SnmpAnswer {
    const failed = (errorStatus: SnmpErrorStatus, index: number): SnmpAnswer => ({
      errorStatus: request.version === 'v1' && SNMP_V2_ONLY_ERRORS.has(errorStatus) ? 'no-such-name' : errorStatus,
      errorIndex: index + 1, varBindings: request.varBindings.slice(),
    });
    const writes: Array<() => void> = [];
    for (let i = 0; i < request.varBindings.length; i++) {
      const binding = request.varBindings[i];
      if (acl.access !== 'rw' || !this.communitySees(acl, binding.oid)) return failed('no-access', i);
      const known = this.resolveOid(binding.oid) !== null;
      if (!known) return failed('no-creation', i);
      const writable = this.writables.get(binding.oid);
      if (writable === undefined) return failed('not-writable', i);
      const verdict = writable.check(binding.value);
      if (verdict !== 'no-error') return failed(verdict, i);
      writes.push(() => writable.commit(binding.value));
    }
    for (const commit of writes) commit();
    return { errorStatus: 'no-error', errorIndex: 0, varBindings: request.varBindings.slice() };
  }

  private answerV1(request: SnmpPacket, acl: SnmpCommunityAcl): SnmpAnswer {
    const representable = (found: SnmpVarBinding): boolean =>
      this.communitySees(acl, found.oid) && found.value.type !== 'counter64';
    const varBindings: SnmpVarBinding[] = [];
    for (let i = 0; i < request.varBindings.length; i++) {
      const requested = request.varBindings[i];
      const found = request.pduType === 'get-next-request'
        ? this.resolveOidNext(requested.oid, representable)
        : this.resolveOid(requested.oid);
      if (!found || !representable(found)) {
        return { errorStatus: 'no-such-name', errorIndex: i + 1, varBindings: request.varBindings.slice() };
      }
      varBindings.push(found);
    }
    return { errorStatus: 'no-error', errorIndex: 0, varBindings };
  }

  private absenceOf(oid: string, visible: (oid: string) => boolean): 'no-such-instance' | 'no-such-object' {
    const objectTypeExists = this.allKnownOids().some((known) =>
      visible(known) && oidStartsWith(oid, known.slice(0, known.lastIndexOf('.'))));
    return objectTypeExists ? 'no-such-instance' : 'no-such-object';
  }

  private replySource(inPort: string, destinationIp: DialAddress): DialAddress | null {
    if (destinationIp instanceof IPv6Address) return destinationIp.isMulticast() ? null : destinationIp;
    const connected = this.host.getPorts().flatMap((port) => connectedPrefixesOfPort(port));
    const unicast = classifyIpv4Destination(destinationIp) === 'unicast'
      && !isDirectedBroadcast(destinationIp, connected);
    return unicast ? destinationIp : this.host.getPort(inPort)?.getIPAddress() ?? null;
  }

  private resolveOid(oid: string): SnmpVarBinding | null {
    const builtin = this.builtins().get(oid);
    if (builtin) return vb(oid, builtin());
    const custom = this.customMib.get(oid);
    if (custom) return vb(oid, custom());
    for (const rows of this.subtrees) {
      const read = rows().get(oid);
      if (read) return vb(oid, read());
    }
    for (const entry of this.interfaceEntries()) {
      for (const column of INTERFACE_COLUMNS) {
        if (oid !== `${column.prefix}.${entry.index}`) continue;
        const value = column.value(entry);
        return value === null ? null : vb(oid, value);
      }
    }
    return null;
  }

  private interfaceEntries(): InterfaceEntry[] {
    return this.host.getPorts().map((port, position) => ({
      index: position + 1,
      port,
      row: this.host.describeInterface?.(port) ?? { descr: port.getName() },
    }));
  }

  private resolveOidNext(oid: string, admits: (found: SnmpVarBinding) => boolean): SnmpVarBinding | null {
    for (const candidate of this.allKnownOids()) {
      if (oidCompare(candidate, oid) <= 0) continue;
      const found = this.resolveOid(candidate);
      if (found && admits(found)) return found;
    }
    return null;
  }

  private allKnownOids(): string[] {
    const out = Array.from(this.builtins().keys());
    for (const k of this.customMib.keys()) out.push(k);
    for (const rows of this.subtrees) out.push(...rows().keys());
    for (const entry of this.interfaceEntries()) {
      for (const column of INTERFACE_COLUMNS) {
        if (column.value(entry) !== null) out.push(`${column.prefix}.${entry.index}`);
      }
    }
    out.sort(oidCompare);
    return out;
  }

  private builtins(): Map<string, () => SnmpValue> {
    const m = new Map<string, () => SnmpValue>();
    m.set(OID_SYS_DESCR, () => v('octet-string', this.host.getSysDescr()));
    m.set(OID_SYS_OBJECT_ID, () => v('object-id', this.host.getSysObjectId()));
    m.set(OID_SYS_UPTIME, () => v('timeticks', this.uptimeTicks()));
    m.set(OID_SYS_CONTACT, () => v('octet-string', this.config.contact));
    m.set(OID_SYS_NAME, () => v('octet-string', this.config.systemName ?? this.host.getHostname()));
    m.set(OID_SYS_LOCATION, () => v('octet-string', this.config.location));
    m.set(OID_SYS_SERVICES, () => v('integer', this.config.services));
    m.set(OID_IF_NUMBER, () => v('integer', this.host.getPorts().length));
    const ip = this.host.ipCounters;
    if (ip !== undefined) {
      m.set(OID_IP_IN_RECEIVES, () => v('counter32', ip.call(this.host).inReceives));
      m.set(OID_IP_OUT_REQUESTS, () => v('counter32', ip.call(this.host).outRequests));
    }
    return m;
  }

  uptimeTicks(): number {
    return timeTicksOfMs(this.getScheduler().now() - this.startedAtMs);
  }

  private transmitRouted(dstIp: DialAddress, srcIp: DialAddress | null, dstPort: number,
                         srcPort: number, payload: SnmpDatagram, iface?: string, announced: SnmpDatagram = payload): boolean {
    if (!this.emit(dstIp, srcIp, dstPort, srcPort, payload, iface)) return false;
    if (announced.type === 'snmp') this.annoncerEmission(dstIp, announced);
    return true;
  }

  private emit(
    destination: DialAddress, source: DialAddress | null, destinationPort: number, sourcePort: number, payload: SnmpDatagram, iface: string | undefined,
  ): boolean {
    const payloadBytes = snmpDatagramBytes(payload);
    if (destination instanceof IPv6Address) {
      return this.host.sendUdpDatagram6?.(destination, destinationPort, sourcePort, payload, payloadBytes, {
        ...(source instanceof IPv6Address ? { sourceIp: source } : {}), ...(iface ? { iface } : {}),
      }) ?? false;
    }
    return this.host.sendUdpDatagram({
      destination, destinationPort, sourcePort, payload, payloadBytes,
      ...(source instanceof IPAddress ? { source } : {}), ...(iface ? { iface } : {}),
    });
  }

  private annoncerEmission(dstIp: DialAddress, payload: SnmpMessage): void {
    this.getBus().publish({
      topic: 'snmp.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        destinationIp: dstIp.toString(), pduType: payload.pduType,
        ...(payload.pduType === 'trap-v1' ? {} : { requestId: payload.requestId }),
        community: payload.community,
      },
    });
  }

}
