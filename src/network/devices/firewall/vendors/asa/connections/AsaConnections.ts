import { IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP } from '../../../../../core/types';
import type { TcpSocket } from '../../../../../tcp/TcpStack';
import type { FirewallSession } from '../../../session/SessionTable';
import type { FlowDirection } from '../../../session/TcpStateMachine';
import type { AsaFirewall } from '../AsaFirewall';
import { asaClock, asaSpan } from '../AsaClock';
import { xlateProtocolName } from '../nat/AsaXlates';

export const IDENTITY_INTERFACE = 'NP Identity Ifc';

export interface AsaConnectionEnd {
  readonly nameif: string;
  readonly address: string;
  readonly port: number;
  readonly mapped?: string;
  readonly mappedPort?: number;
}

export interface AsaConnection {
  readonly protocol: number;
  readonly inbound: boolean;
  readonly outer: AsaConnectionEnd;
  readonly inner: AsaConnectionEnd;
  readonly initiator: AsaConnectionEnd;
  readonly responder: AsaConnectionEnd;
  readonly flags: string;
  readonly inspections: ReadonlySet<string>;
  readonly idleMs: number;
  readonly upMs: number;
  readonly timeoutSec: number;
  readonly bytes: number;
  readonly probes?: { readonly initiator: number; readonly responder: number };
  close(): void;
}

export const CONNECTION_LEGEND = [
  'Flags: A - awaiting inside ACK to SYN, a - awaiting outside ACK to SYN,',
  '       B - initial SYN from outside, b - TCP state-bypass or nailed,',
  '       C - CTIQBE media, c - cluster centralized,',
  '       D - DNS, d - dump, E - outside back connection, e - semi-distributed,',
  '       F - outside FIN, f - inside FIN,',
  '       G - group, g - MGCP, H - H.323, h - H.225.0, I - inbound data,',
  '       i - incomplete, J - GTP, j - GTP data, K - GTP t3-response',
  '       k - Skinny media, L - LISP triggered flow owner mobility',
  '       l - local director/backup stub flow',
  '       M - SMTP data, m - SIP media, n - GUP',
  '       N - inspected by Snort',
  '       O - outbound data, o - offloaded,',
  '       P - inside back connection,',
  '       Q - Diameter, q - SQL*Net data,',
  '       R - outside acknowledged FIN,',
  '       R - UDP SUNRPC, r - inside acknowledged FIN, S - awaiting inside SYN,',
  '       s - awaiting outside SYN, T - SIP, t - SIP transient, U - up, u - STUN,',
  '       V - VPN orphan, v - M3UA W - WAAS,',
  '       w - secondary domain backup,',
  '       X - inspected by service module,',
  '       x - per session, Y - director stub flow, y - backup stub flow,',
  '       Z - Scansafe redirection, z - forwarding stub flow',
];

const INSPECTION_FLAGS: readonly (readonly [string, string])[] = [['sip', 'T']];
const NO_FLAG = '-';

function tcpFlags(session: FirewallSession, fromOutside: boolean, inbound: FlowDirection): string {
  if (session.treatment?.ignoresTcpState === true) return `b${dataFlags(session, inbound)}${fromOutside ? 'B' : ''}`;
  if (session.tcpState === 'syn-sent') return fromOutside ? 'SaAB' : 'saA';
  if (session.tcpState === 'syn-received') return fromOutside ? 'aB' : 'A';
  const { progress } = session;
  const outbound = inbound === 'c2s' ? 's2c' : 'c2s';
  const applied = INSPECTION_FLAGS.filter(([engine]) => session.treatment?.inspections.has(engine)).map(([, flag]) => flag).join('');
  return [
    'U', progress.finished(outbound) ? 'f' : '', progress.finished(inbound) ? 'F' : '',
    progress.finAcknowledged(inbound) ? 'r' : '', progress.finAcknowledged(outbound) ? 'R' : '',
    applied, dataFlags(session, inbound), fromOutside ? 'B' : '',
  ].join('');
}

function dataFlags({ progress }: FirewallSession, inbound: FlowDirection): string {
  return `${progress.carried(inbound) > 0 ? 'I' : ''}${progress.carried(inbound === 'c2s' ? 's2c' : 'c2s') > 0 ? 'O' : ''}`;
}

function datagramFlags(session: FirewallSession): string {
  if (session.c2s.protocol !== IP_PROTO_UDP) return NO_FLAG;
  if (session.treatment?.dns !== undefined) return `D${NO_FLAG}`;
  return INSPECTION_FLAGS.find(([engine]) => session.treatment?.inspections.has(engine))?.[1] ?? NO_FLAG;
}

export class AsaConnections {
  constructor(private readonly fw: AsaFirewall) {}

  through(): readonly AsaConnection[] {
    return this.fw.getSessionTable().view().all().filter((session) => session.state !== 'discard').map((session) => this.of(session));
  }

  toTheBox(): readonly AsaConnection[] {
    return this.fw.managementSockets().map((socket) => this.box(socket));
  }

  of(session: FirewallSession): AsaConnection {
    const { c2s, translation } = session;
    const end = (port: string, address: string, l4: number, seen: string, seenPort: number): AsaConnectionEnd => ({
      nameif: this.fw.getZoneTable().zoneOf(port) ?? port, address, port: l4, mappedPort: seenPort, ...(seen === address ? {} : { mapped: seen }),
    });
    const initiator = end(session.ingressInterface, c2s.sourceIP, c2s.sourcePort, translation?.translatedSource ?? c2s.sourceIP, translation?.translatedSourcePort ?? c2s.sourcePort);
    const responder = end(session.egressInterface, translation?.translatedDest ?? c2s.destIP, c2s.protocol === IP_PROTO_ICMP ? 0 : translation?.translatedDestPort ?? c2s.destPort, c2s.destIP, c2s.protocol === IP_PROTO_ICMP ? 0 : c2s.destPort);
    const fromOutside = this.level(session.ingressInterface) < this.level(session.egressInterface);
    const now = this.fw.now();
    return {
      protocol: c2s.protocol, inbound: fromOutside, initiator, responder,
      outer: fromOutside ? initiator : responder, inner: fromOutside ? responder : initiator,
      flags: c2s.protocol === IP_PROTO_TCP ? tcpFlags(session, fromOutside, fromOutside ? 'c2s' : 's2c') : datagramFlags(session),
      inspections: new Set(session.treatment?.inspections.keys() ?? []),
      idleMs: now - session.lastSeenAt, upMs: now - session.createdAt, timeoutSec: session.timeoutSec, bytes: session.progress.total,
      ...(session.probesSent === undefined && session.treatment?.deadDetection === undefined ? {}
        : { probes: { initiator: session.probesSent?.c2s ?? 0, responder: session.probesSent?.s2c ?? 0 } }),
      close: () => { this.fw.getSessionTable().close(session, 'clear'); },
    };
  }

  private box(socket: TcpSocket): AsaConnection {
    const info = this.fw.managementSocketInfo(socket);
    const port = this.fw.egressInterfaceOf(socket.remoteIp);
    const outer = { nameif: port === undefined ? '' : this.fw.getZoneTable().zoneOf(port) ?? port, address: socket.remoteIp, port: socket.remotePort };
    const inner = { nameif: IDENTITY_INTERFACE, address: socket.localIp, port: socket.localPort };
    const data = `${info.bytesReceived > 0 ? 'I' : ''}${info.bytesSent > 0 ? 'O' : ''}`;
    return {
      protocol: IP_PROTO_TCP, inbound: socket.passive, outer, inner, initiator: socket.passive ? outer : inner, responder: socket.passive ? inner : outer,
      flags: `${socket.state === 'syn-sent' ? 'saA' : 'U'}${data}${socket.passive ? 'B' : ''}`, inspections: new Set(),
      idleMs: Math.min(info.lastDataSentMs, info.lastDataReceivedMs), upMs: this.fw.now() - socket.establishedAtMs,
      timeoutSec: this.fw.servicePolicies().timeouts.idle('conn'), bytes: info.bytesReceived + info.bytesSent,
      close: () => { socket.abort(); },
    };
  }

  private level(port: string): number { return this.fw.securityLevelOf(port) ?? 0; }
}

export const connectionSocket = ({ nameif, address, port }: AsaConnectionEnd): string => `${nameif}:${address}/${port}`;

function shownEnd({ nameif, address, port, mapped }: AsaConnectionEnd): string {
  return `${nameif} ${address}${mapped === undefined ? '' : `(${mapped})`}:${port}`;
}

export function connectionLine(connection: AsaConnection): string {
  const { protocol, outer, inner, idleMs, bytes, flags } = connection;
  return `${xlateProtocolName(protocol)} ${shownEnd(outer)} ${shownEnd({ ...inner, mapped: undefined })}, idle ${asaClock(idleMs / 1000)}, bytes ${bytes}, flags ${flags}`;
}

export function connectionDetail(connection: AsaConnection): string[] {
  const { protocol, outer, inner, idleMs, upMs, timeoutSec, bytes, flags, initiator, responder, probes } = connection;
  return [
    `${xlateProtocolName(protocol)} ${outer.nameif}:${outer.address}/${outer.port} ${inner.nameif}:${inner.address}/${inner.port},`,
    `    flags ${flags}, idle ${asaSpan(idleMs / 1000)}, uptime ${asaSpan(upMs / 1000)}, timeout ${Number.isFinite(timeoutSec) ? asaSpan(timeoutSec) : NO_FLAG}, bytes ${bytes}`,
    `  Initiator: ${initiator.address}, Responder: ${responder.address}`,
    ...(probes === undefined ? [] : [`  DCD probes sent: Initiator ${probes.initiator}, Responder ${probes.responder}`]),
  ];
}
