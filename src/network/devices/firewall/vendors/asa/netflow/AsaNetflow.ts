import { IP_PROTO_ICMP, IPAddress, type IPv4Packet } from '@/network/core/types';
import { netflowV9Bytes } from '@/network/netflow/NetFlowWire';
import { NETFLOW_V9_VERSION, type NetFlowV9Packet } from '@/network/netflow/types';
import { transportPorts } from '../../../policy/probeFields';
import type { FirewallSession, SessionCloseReason } from '../../../session/SessionTable';
import type { AsaFirewall } from '../AsaFirewall';
import { aclHash } from '../acl/AsaAccessLists';
import { renderEntry } from '../acl/AsaAccessEntry';
import { NSEL_TEMPLATES, encodeRecord, templateDefinition, type NselRecord, type NselTemplate } from './nselTemplates';

export const FLOW_EVENTS = ['flow-create', 'flow-denied', 'flow-teardown', 'flow-update'] as const;
export type AsaFlowEvent = typeof FLOW_EVENTS[number];
export const DEFAULT_TEMPLATE_MINUTES = 30;
export const DEFAULT_REFRESH_MINUTES = 1;

const EVENT_CODES: Readonly<Record<AsaFlowEvent, number>> = { 'flow-create': 1, 'flow-teardown': 2, 'flow-denied': 3, 'flow-update': 5 };
const INGRESS_ACL = 1001;
const EGRESS_ACL = 1002;
const NOT_A_SYN = 1004;
const TIMED_OUT = 2032;
const TCP_FINS = 2034;
const SYN_TIMEOUT = 2035;
const FIN_TIMEOUT = 2036;
const RESET_IN = 2037;
const RESET_OUT = 2038;
const REMOVED = 2030;
const HANDSHAKE = ['syn-sent', 'syn-received'];
const ESTABLISHED = 'established';
const NO_ACL = [0, 0, 0];
const FIRST_SOURCE_PORT = 49152;
const MINUTE_MS = 60_000;

export interface AsaFlowCollector {
  readonly nameif: string;
  readonly typed: string;
  readonly port: number;
  sent: number;
  templatesAtMs?: number;
  invalidInterface: number;
  unroutable: number;
}

interface FollowedFlow { announced: boolean; timer?: () => void; forward: number; reverse: number }

export class AsaNetflow {
  readonly collectors: AsaFlowCollector[] = [];
  templateMinutes = DEFAULT_TEMPLATE_MINUTES;
  refreshMinutes = DEFAULT_REFRESH_MINUTES;
  delaySeconds?: number;
  private readonly flows = new Map<number, FollowedFlow>();
  private sequence = 0;
  private readonly startedAtMs: number;
  private stopTimers: Array<() => void> = [];

  constructor(private readonly fw: AsaFirewall) { this.startedAtMs = fw.now(); }

  settle(): void {
    for (const stop of this.stopTimers.splice(0)) stop();
    if (this.collectors.length === 0) { this.flows.clear(); return; }
    this.stopTimers.push(
      this.fw.every(this.refreshMinutes * MINUTE_MS, () => { this.update(); }),
      this.fw.every(MINUTE_MS, () => { for (const collector of this.collectors) this.sendTemplates(collector); }),
    );
  }

  add(nameif: string, typed: string, port: number): void {
    const collector: AsaFlowCollector = { nameif, typed, port, sent: 0, invalidInterface: 0, unroutable: 0 };
    this.collectors.push(collector);
    this.settle();
    this.sendTemplates(collector);
  }

  remove(collector: AsaFlowCollector): void {
    this.collectors.splice(this.collectors.indexOf(collector), 1);
    this.settle();
  }

  created(session: FirewallSession): void {
    if (this.collectors.length === 0 || session.c2s.sourceIP.includes(':')) return;
    const flow: FollowedFlow = { announced: false, forward: 0, reverse: 0 };
    this.flows.set(session.id, flow);
    const announce = (): void => {
      flow.announced = true;
      this.export(session, 'flow-create', NSEL_TEMPLATES.created, { extendedEvent: 0 });
    };
    if (this.delaySeconds === undefined) announce();
    else {
      const timer = this.fw.scheduler().setTimeout(announce, this.delaySeconds * 1000);
      flow.timer = () => { this.fw.scheduler().clear(timer); };
    }
  }

  torn(session: FirewallSession, reason: SessionCloseReason, inbound: boolean): void {
    const flow = this.flows.get(session.id);
    if (flow === undefined) return;
    flow.timer?.();
    this.flows.delete(session.id);
    this.export(session, 'flow-teardown', flow.announced ? NSEL_TEMPLATES.torn : NSEL_TEMPLATES.tornBeforeCreation, {
      extendedEvent: teardownCode(session, reason, inbound), ...this.octets(session, flow),
    });
  }

  denied(packet: IPv4Packet, ingress: string, egress: string | undefined, stage: string, ruleId: string | undefined): void {
    if (this.collectors.length === 0) return;
    const { sourcePort = 0, destPort = 0, icmpType, icmpCode } = transportPorts(packet);
    const flow = { ingressInterface: ingress, egressInterface: egress ?? '', protocol: packet.protocol, tos: packet.tos, sourceIP: packet.sourceIP.toString(), destIP: packet.destinationIP.toString(), sourcePort, destPort, icmpType, icmpCode };
    const isIcmp = packet.protocol === IP_PROTO_ICMP;
    this.send(this.fw.flowExportsFor(flow, 'flow-denied'), NSEL_TEMPLATES.denied, {
      ...EMPTY, sourceAddress: flow.sourceIP, destinationAddress: flow.destIP, protocol: packet.protocol,
      sourcePort: isIcmp ? 0 : sourcePort, destinationPort: isIcmp ? 0 : destPort, icmpType: icmpType ?? 0, icmpCode: icmpCode ?? 0,
      ingressInterface: this.indexOf(ingress), egressInterface: this.indexOf(egress), mappedSource: flow.sourceIP, mappedDestination: flow.destIP,
      mappedSourcePort: isIcmp ? 0 : sourcePort, mappedDestinationPort: isIcmp ? 0 : destPort,
      event: EVENT_CODES['flow-denied'], extendedEvent: stage === 'tcp-state-check' ? NOT_A_SYN : stage === 'egress-policy' ? EGRESS_ACL : INGRESS_ACL, eventTime: this.fw.getSystemClockMs(),
      ...(stage === 'egress-policy' ? { egressAcl: this.aclOf(ruleId) } : { ingressAcl: this.aclOf(ruleId) }),
    });
  }

  private update(): void {
    for (const session of this.fw.getSessionTable().view().all()) {
      const flow = this.flows.get(session.id);
      if (flow === undefined) continue;
      const octets = this.octets(session, flow);
      if (octets.forwardBytes + octets.reverseBytes === 0) continue;
      this.export(session, 'flow-update', NSEL_TEMPLATES.torn, { extendedEvent: 0, ...octets });
    }
  }

  private octets({ counters }: FirewallSession, flow: FollowedFlow): { readonly forwardBytes: number; readonly reverseBytes: number } {
    const delta = { forwardBytes: counters.bytesC2S - flow.forward, reverseBytes: counters.bytesS2C - flow.reverse };
    flow.forward = counters.bytesC2S;
    flow.reverse = counters.bytesS2C;
    return delta;
  }

  private export(session: FirewallSession, event: AsaFlowEvent, template: NselTemplate, more: Partial<NselRecord>): void {
    const { c2s, s2c } = session;
    const isIcmp = c2s.protocol === IP_PROTO_ICMP;
    const flow = { ingressInterface: session.ingressInterface, egressInterface: session.egressInterface, protocol: c2s.protocol, tos: 0, sourceIP: c2s.sourceIP, destIP: c2s.destIP, sourcePort: c2s.sourcePort, destPort: c2s.destPort };
    this.send(this.fw.flowExportsFor(flow, event), template, {
      ...EMPTY, connection: session.id, sourceAddress: c2s.sourceIP, destinationAddress: c2s.destIP, protocol: c2s.protocol,
      sourcePort: isIcmp ? 0 : c2s.sourcePort, destinationPort: isIcmp ? 0 : c2s.destPort, icmpType: isIcmp ? c2s.destPort & 0xff : 0,
      ingressInterface: this.indexOf(session.ingressInterface), egressInterface: this.indexOf(session.egressInterface),
      mappedSource: s2c.destIP, mappedDestination: s2c.sourceIP, mappedSourcePort: isIcmp ? 0 : s2c.destPort, mappedDestinationPort: isIcmp ? 0 : s2c.sourcePort,
      event: EVENT_CODES[event], eventTime: this.fw.getSystemClockMs(), creationTime: this.fw.getSystemClockMs() - (this.fw.now() - session.createdAt),
      ingressAcl: this.aclOf(session.policyId), username: session.user ?? '', ...more,
    });
  }

  private indexOf(port: string | undefined): number { return port === undefined ? 0 : this.fw.interfaceNames().indexOf(port) + 1; }

  private aclOf(ruleId: string | undefined): readonly number[] {
    const origin = ruleId === undefined ? undefined : this.fw.accessPolicy().compiler.origin(ruleId);
    if (origin === undefined) return NO_ACL;
    return [aclHash(origin.binding.acl), aclHash(`${origin.binding.acl} ${renderEntry(origin.entry)}`)].map(Number).concat(0);
  }

  private sendTemplates(collector: AsaFlowCollector): void {
    const now = this.fw.now();
    if (collector.templatesAtMs !== undefined && now - collector.templatesAtMs < this.templateMinutes * MINUTE_MS) return;
    const templates = Object.values(NSEL_TEMPLATES).map(templateDefinition);
    if (this.transmit(collector, { flowSetId: 0, templates }, templates.length)) collector.templatesAtMs = now;
  }

  private send(addresses: readonly string[], template: NselTemplate, record: NselRecord): void {
    for (const collector of this.collectors.filter(({ typed }) => addresses.includes(typed))) {
      this.sendTemplates(collector);
      this.transmit(collector, { flowSetId: template.id, encoded: encodeRecord(template, record) }, 1);
    }
  }

  private transmit(collector: AsaFlowCollector, flowSet: NetFlowV9Packet['flowSets'][number], count: number): boolean {
    const port = this.fw.portNamed(collector.nameif);
    const source = port === undefined ? undefined : this.fw.getInterfaceTable().get(port)?.ip;
    if (port === undefined || source === undefined) { collector.invalidInterface++; return false; }
    const address = this.fw.runningState().addressNamed(collector.typed);
    const destination = IPAddress.tryParse(address) ?? IPAddress.tryParse(this.fw.resolvedAddressOf(address) ?? '');
    const payload: NetFlowV9Packet = {
      type: 'netflow-v9', flowSets: [flowSet],
      header: { version: NETFLOW_V9_VERSION, count, sysUptimeMs: this.fw.now() - this.startedAtMs, unixSecs: Math.floor(this.fw.getSystemClockMs() / 1000), packetSequence: this.sequence, sourceId: 0 },
    };
    const sent = destination !== null && this.fw.sendUdpDatagram({
      destination, destinationPort: collector.port, sourcePort: FIRST_SOURCE_PORT + this.collectors.indexOf(collector), payload, payloadBytes: netflowV9Bytes(payload).length, source: new IPAddress(source),
    });
    if (!sent) { collector.unroutable++; return false; }
    this.sequence = (this.sequence + 1) >>> 0;
    collector.sent++;
    return true;
  }
}

const EMPTY: NselRecord = Object.freeze({
  connection: 0, sourceAddress: '0.0.0.0', destinationAddress: '0.0.0.0', protocol: 0, sourcePort: 0, destinationPort: 0, icmpType: 0, icmpCode: 0, ingressInterface: 0, egressInterface: 0,
  mappedSource: '0.0.0.0', mappedDestination: '0.0.0.0', mappedSourcePort: 0, mappedDestinationPort: 0, event: 0, extendedEvent: 0, eventTime: 0, creationTime: 0,
  forwardBytes: 0, reverseBytes: 0, ingressAcl: NO_ACL, egressAcl: NO_ACL, username: '',
});

function teardownCode({ tcpState, progress }: FirewallSession, reason: SessionCloseReason, inbound: boolean): number {
  if (reason === 'tcp-fin') return TCP_FINS;
  if (reason === 'timeout') return tcpState === undefined || tcpState === ESTABLISHED ? TIMED_OUT : HANDSHAKE.includes(tcpState) ? SYN_TIMEOUT : FIN_TIMEOUT;
  if (reason === 'tcp-rst' && progress.resetBy !== undefined) return (progress.resetBy === 'c2s') === inbound ? RESET_OUT : RESET_IN;
  return REMOVED;
}
