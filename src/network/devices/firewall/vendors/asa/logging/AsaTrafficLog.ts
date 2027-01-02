import type { PacketContext } from '../../../pipeline/PacketContext';
import { IPAddress, type IPv4Packet, IP_PROTO_ICMP, IP_PROTO_ICMPV6, IP_PROTO_TCP, IP_PROTO_UDP } from '../../../../../core/types';
import type { TranslationSlot } from '../../../nat/TranslationSlots';
import type { DeadDetectionEvent } from '../../../session/DeadConnectionDetection';
import type { FirewallSession, SessionCloseReason } from '../../../session/SessionTable';
import type { TrafficLogger } from '../../../Firewall';
import { asaClock } from '../AsaClock';
import type { AsaFirewall } from '../AsaFirewall';
import { AsaConnections, connectionSocket, type AsaConnection, type AsaConnectionEnd } from '../connections/AsaConnections';
import { xlateProtocolName } from '../nat/AsaXlates';

interface MessagePair { readonly built: string; readonly torn: string }

const ICMP_MESSAGES: MessagePair = { built: '302020', torn: '302021' };
const PORTED_MESSAGES: Readonly<Record<number, MessagePair>> = Object.freeze({
  [IP_PROTO_TCP]: { built: '302013', torn: '302014' }, [IP_PROTO_UDP]: { built: '302015', torn: '302016' },
});
const HANDSHAKE = ['syn-sent', 'syn-received'];
const CLOSING = ['fin-wait-1', 'fin-wait-2', 'closing', 'close-wait', 'last-ack', 'time-wait'];

const mapped = ({ address, port, mapped: seen, mappedPort }: AsaConnectionEnd): string => `(${seen ?? address}/${mappedPort ?? port})`;

export class AsaTrafficLog implements TrafficLogger {
  private readonly connections: AsaConnections;

  constructor(private readonly fw: AsaFirewall) { this.connections = new AsaConnections(fw); }

  onSessionOpened(session: FirewallSession): void {
    this.fw.netflow().created(session);
    this.fw.trafficAccess().opened(session);
    this.measure(session);
    this.fw.threats().statistics.opened(session);
    const connection = this.connections.of(session);
    this.fw.localHosts.opened(connection);
    const way = connection.inbound ? 'inbound' : 'outbound';
    const icmp = this.icmpWords(session, connection);
    if (icmp !== undefined) { this.fw.logNumbered(ICMP_MESSAGES.built, `Built ${way} ICMP connection for ${icmp}`); return; }
    const messages = PORTED_MESSAGES[session.c2s.protocol];
    if (messages === undefined) return;
    const { outer, inner, protocol } = connection;
    this.fw.logNumbered(messages.built,
      `Built ${way} ${xlateProtocolName(protocol)} connection ${session.id} for ${connectionSocket(outer)} ${mapped(outer)} to ${connectionSocket(inner)} ${mapped(inner)}`);
  }

  private measure({ c2s, translation }: FirewallSession): void {
    const performance = this.fw.performance();
    performance.note('Connections');
    if (c2s.protocol === IP_PROTO_TCP) performance.note('TCP Conns');
    if (c2s.protocol === IP_PROTO_UDP) performance.note('UDP Conns');
    if (translation?.slotKey !== undefined) performance.note('Xlates');
  }

  onSessionClosed(session: FirewallSession, reason: SessionCloseReason): void {
    const connection = this.connections.of(session);
    this.fw.localHosts.closed(connection);
    this.fw.netflow().torn(session, reason, connection.inbound);
    this.fw.threats().closed(session, reason);
    this.fw.trafficAccess().closed(session);
    const icmp = this.icmpWords(session, connection);
    if (icmp !== undefined) { this.fw.logNumbered(ICMP_MESSAGES.torn, `Teardown ICMP connection for ${icmp}`); return; }
    const messages = PORTED_MESSAGES[session.c2s.protocol];
    if (messages === undefined) return;
    const { outer, inner, protocol, upMs, bytes } = connection;
    const why = session.c2s.protocol === IP_PROTO_TCP ? this.reason(session, reason, connection.inbound) : '';
    if (session.inspectedStream !== undefined && (reason === 'appliance-reset' || reason === 'policy-change')) this.fw.logNumbered('507003',
      `tcp flow from ${connectionSocket(connection.initiator)} to ${connectionSocket(connection.responder)} terminated by inspection engine, reason - ${reason === 'appliance-reset' ? 'inspector reset unconditionally' : 'inspector disconnected, dropped packet'}.`);
    this.fw.logNumbered(messages.torn,
      `Teardown ${xlateProtocolName(protocol)} connection ${session.id} for ${connectionSocket(outer)} to ${connectionSocket(inner)} duration ${asaClock(upMs / 1000)} bytes ${bytes}${why}`);
  }

  onDeadDetection(session: FirewallSession, event: DeadDetectionEvent): void {
    const connection = this.connections.of(session);
    const { initiator, responder, upMs, bytes } = connection;
    const ends = `TCP connection ${session.id} from ${connectionSocket(initiator)} ${mapped(initiator)} to ${connectionSocket(responder)} ${mapped(responder)}`;
    const volume = `duration ${asaClock(upMs / 1000)} data ${bytes}`;
    if (event.kind === 'probed') this.fw.logNumbered('419004', `${ends} is probed by DCD`);
    else if (event.kind === 'kept') this.fw.logNumbered('419005', `${ends} ${volume}, is kept open by DCD as valid connection`);
    else this.fw.logNumbered('419006', `Teardown ${ends} ${volume}, DCD probe was not responded from ${event.silent === 'c2s' ? `client interface ${initiator.nameif}` : `server interface ${responder.nameif}`}`);
  }

  onDenied({ packet, ingressPort, egressPort, verdict }: PacketContext): void {
    if ('sourceIP' in packet && packet.sourceIP instanceof IPAddress) this.fw.netflow().denied(packet as IPv4Packet, ingressPort, egressPort, verdict?.stage ?? '', verdict?.ruleId);
  }

  private icmpWords({ c2s }: FirewallSession, { inbound, outer, inner }: AsaConnection): string | undefined {
    if (c2s.protocol !== IP_PROTO_ICMP && c2s.protocol !== IP_PROTO_ICMPV6) return undefined;
    const [outerId, innerId] = inbound ? [c2s.sourcePort, 0] : [0, c2s.sourcePort];
    const globalId = inbound ? 0 : inner.mappedPort ?? innerId;
    return `faddr ${outer.address}/${outerId} gaddr ${inner.mapped ?? inner.address}/${globalId} laddr ${inner.address}/${innerId} type ${c2s.destPort} code 0`;
  }

  private reason({ tcpState, progress }: FirewallSession, reason: SessionCloseReason, inbound: boolean): string {
    if (reason === 'tcp-fin') return ' TCP FINs';
    if (reason === 'timeout') return ` ${HANDSHAKE.includes(tcpState ?? '') ? 'SYN Timeout' : CLOSING.includes(tcpState ?? '') ? 'FIN Timeout' : 'Conn-timeout'}`;
    if (reason === 'policy-change') return ' Flow closed by inspection';
    if (reason === 'appliance-reset') return ' TCP Reset-APPLIANCE';
    if (reason !== 'tcp-rst' || progress.resetBy === undefined) return '';
    return ` TCP Reset-${(progress.resetBy === 'c2s') === inbound ? 'O' : 'I'}`;
  }

  translationBuilt(slot: TranslationSlot): void {
    if (slot.kind === 'port') this.fw.logNumbered('305011', `Built dynamic ${this.translation(slot)}`);
  }

  translationTornDown(slot: TranslationSlot): void {
    if (slot.kind === 'port') this.fw.logNumbered('305012', `Teardown dynamic ${this.translation(slot)} duration ${asaClock((this.fw.now() - slot.createdAt) / 1000)}`);
  }

  private translation({ protocol, realInterface, realAddress, realPort, mappedInterface, mappedAddress, mappedPort }: TranslationSlot): string {
    const name = (port: string): string => this.fw.getZoneTable().zoneOf(port) ?? port;
    return `${xlateProtocolName(protocol)} translation from ${name(realInterface)}:${realAddress}/${realPort} to ${name(mappedInterface)}:${mappedAddress}/${mappedPort}`;
  }
}
