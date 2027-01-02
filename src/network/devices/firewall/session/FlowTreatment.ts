import { IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP, type ICMPPacket, type IPv4Packet, type UDPPacket } from '../../../core/types';
import type { TcpSegment } from '../../../tcp/types';
import { dnsMessageFault, dnsMessageId, type DnsInspectionSettings } from '../inspection/DnsInspection';
import type { FirewallSession, SessionTable } from './SessionTable';
import { InspectedStream, type SegmentRuling, type StreamInspection } from './StreamInspection';
import type { DeadDetection } from './DeadConnectionDetection';
import { acknowledgedBySender } from './FlowProgress';
import type { FlowDirection } from './TcpStateMachine';

export interface TreatedFlow {
  readonly ingressInterface: string;
  readonly egressInterface: string;
  readonly protocol: number;
  readonly sourceIP: string;
  readonly destIP: string;
  readonly sourcePort: number;
  readonly destPort: number;
  readonly icmpType?: number;
  readonly icmpCode?: number;
  readonly tos: number;
}

export function flowOfSession({ c2s, ingressInterface, egressInterface }: FirewallSession): TreatedFlow {
  const { protocol, sourceIP, destIP, sourcePort, destPort } = c2s;
  return { ingressInterface, egressInterface, protocol, tos: 0, sourceIP, destIP, sourcePort, destPort };
}

export interface FlowCounters { packets: number; drops: number }

export interface InspectionCounters extends FlowCounters { resetDrops: number }

export interface ConnectionLimits {
  readonly owner: object;
  readonly counters: FlowCounters;
  readonly sessions: number;
  readonly sessionsPerClient: number;
  readonly embryonic: number;
  readonly embryonicPerClient: number;
  readonly interceptMss?: number;
}

export interface FlowTreatment {
  readonly inspections: ReadonlyMap<string, InspectionCounters>;
  readonly streams?: readonly StreamInspection[];
  readonly dns?: DnsInspectionSettings;
  readonly idleSec: number;
  readonly handshakeSec: number;
  readonly halfClosedSec: number;
  readonly lingerSec: number;
  readonly resetsIdle: boolean;
  readonly ignoresTcpState: boolean;
  readonly decrementsTtl: boolean;
  readonly deadDetection?: DeadDetection;
  readonly initialSequence?: (packet: IPv4Packet, segment: TcpSegment) => number;
  readonly limits?: ConnectionLimits;
  readonly admits?: (direction: FlowDirection, bytes: number) => boolean;
}

export type FlowTreatmentReader = (flow: TreatedFlow) => FlowTreatment;

export interface LimitExceeded { readonly count: number; readonly limit: number }

export type ConnectionAdmission = 'admit' | 'intercept' | LimitExceeded;

export function inspects(session: Pick<FirewallSession, 'treatment'>, engine: string): boolean {
  return session.treatment?.inspections.has(engine) === true;
}

export function needsReturnPermission(session: FirewallSession, direction: FlowDirection): boolean {
  return direction === 's2c' && session.c2s.protocol === IP_PROTO_ICMP
    && session.treatment !== undefined && !inspects(session, 'icmp');
}

function isEmbryonic(session: FirewallSession): boolean {
  return session.tcpState === 'syn-sent' || session.tcpState === 'syn-received';
}

function reached(limit: number, count: () => number): boolean { return limit > 0 && count() >= limit; }

export function admitConnection(
  sessions: SessionTable, limits: ConnectionLimits | undefined, flow: { readonly protocol: number; readonly sourceIP: string },
): ConnectionAdmission {
  if (limits === undefined) return 'admit';
  const mine = sessions.view().find((session) => session.treatment?.limits?.owner === limits.owner);
  const ofClient = (session: FirewallSession): boolean => session.c2s.sourceIP === flow.sourceIP;
  const complete = (session: FirewallSession): boolean => session.c2s.protocol !== IP_PROTO_TCP || session.tcpState === 'established';
  const exceeded = [
    { limit: limits.sessions, count: () => mine.filter(complete).length }, { limit: limits.sessionsPerClient, count: () => mine.filter(ofClient).length },
  ].find(({ limit, count }) => reached(limit, count));
  if (exceeded !== undefined) {
    limits.counters.drops++;
    return { count: exceeded.count(), limit: exceeded.limit };
  }
  if (flow.protocol !== IP_PROTO_TCP) return 'admit';
  const embryonic = mine.filter(isEmbryonic);
  return reached(limits.embryonic, () => embryonic.length) || reached(limits.embryonicPerClient, () => embryonic.filter(ofClient).length)
    ? 'intercept' : 'admit';
}

export function embryonicAndComplete(sessions: readonly FirewallSession[], owner: object): { readonly embryonic: number; readonly complete: number } {
  const mine = sessions.filter((session) => session.treatment?.limits?.owner === owner);
  const embryonic = mine.filter(isEmbryonic).length;
  return { embryonic, complete: mine.length - embryonic };
}

function echoSequence(packet: IPv4Packet): number | undefined {
  const icmp = packet.payload as ICMPPacket | null | undefined;
  return icmp?.type === 'icmp' && (icmp.icmpType === 'echo-request' || icmp.icmpType === 'echo-reply') ? icmp.sequence : undefined;
}

export function dnsBytes(packet: IPv4Packet): Uint8Array | undefined {
  const udp = packet.payload as UDPPacket | null | undefined;
  return packet.protocol === IP_PROTO_UDP && udp?.type === 'udp' && udp.payload instanceof Uint8Array ? udp.payload : undefined;
}

function exchangeId(session: FirewallSession, packet: IPv4Packet): number | undefined {
  if (inspects(session, 'icmp')) return echoSequence(packet);
  const message = session.treatment?.dns?.guard === true ? dnsBytes(packet) : undefined;
  return message === undefined ? undefined : dnsMessageId(message);
}

export type InspectionFault = 'dns-malformed' | 'dns-too-long' | 'dns-unmatched' | 'icmp-unmatched';

function inspectionFault(session: FirewallSession, direction: FlowDirection, packet: IPv4Packet): InspectionFault | undefined {
  const dns = session.treatment?.dns;
  const message = dns === undefined ? undefined : dnsBytes(packet);
  const refused = dns === undefined || message === undefined ? undefined
    : dnsMessageFault(dns, message, session.dnsAdvertised ??= { client: undefined, server: undefined }, direction);
  if (refused !== undefined) return refused;
  const id = direction === 's2c' ? exchangeId(session, packet) : undefined;
  if (id === undefined || session.pendingExchanges?.has(id) === true) return undefined;
  return session.c2s.protocol === IP_PROTO_ICMP ? 'icmp-unmatched' : 'dns-unmatched';
}

export function faultFoundByInspection(session: FirewallSession, direction: FlowDirection, packet: IPv4Packet): InspectionFault | undefined {
  const treatment = session.treatment;
  if (treatment === undefined || treatment.inspections.size === 0) return undefined;
  const fault = inspectionFault(session, direction, packet);
  for (const counters of treatment.inspections.values()) {
    counters.packets++;
    if (fault !== undefined) counters.drops++;
  }
  return fault;
}

export function examineStream(session: FirewallSession, direction: FlowDirection, packet: IPv4Packet): SegmentRuling | undefined {
  const streams = session.treatment?.streams ?? [];
  const segment = packet.payload as TcpSegment | null | undefined;
  if (streams.length === 0 || packet.protocol !== IP_PROTO_TCP || segment?.type !== 'tcp') return undefined;
  session.inspectedStream ??= new InspectedStream(streams, session);
  return session.inspectedStream.examine(direction, segment, acknowledgedBySender(segment, direction, session.streamShift));
}

export function settleExchange(sessions: SessionTable, session: FirewallSession, direction: FlowDirection, packet: IPv4Packet): void {
  const id = exchangeId(session, packet);
  if (id === undefined) return;
  const pending = session.pendingExchanges ??= new Set();
  if (direction === 'c2s') { pending.add(id); return; }
  pending.delete(id);
  if (pending.size > 0) return;
  const linger = inspects(session, 'icmp') ? session.treatment!.lingerSec : 0;
  if (linger > 0) sessions.setTimeout(session, linger);
  else sessions.close(session, 'answered');
}
