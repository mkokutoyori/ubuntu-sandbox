import type { ARPPacket, EthernetFrame, ICMPPacket, IPv4Packet, UDPPacket } from '@/network/core/types';
import { ETHERTYPE_ARP, ETHERTYPE_IPV4, IP_PROTO_ICMP, IP_PROTO_UDP, IPAddress, MACAddress, SubnetMask } from '@/network/core/types';
import type { DetachTap, FrameDirection, TappedFrame } from '@/network/hardware/PortTap';
import { isIkeDatagram, isIkeExchange, type IkeDatagram } from '@/network/ipsec/exchange/IkeExchange';
import { ikePayloadLength, isakmpPayloadTypes } from '@/network/ipsec/exchange/IkeWire';
import type { AsaFirewall } from '../AsaFirewall';
import type { AsaDebugSession } from './AsaDebugSession';
import { DECODE_LEVEL, DEFAULT_DEBUG_LEVEL, type AsaDebugTopic } from './AsaDebugTopics';

const ISAKMP_PAYLOAD_NAMES: Readonly<Record<number, string>> = {
  1: 'SA', 4: 'KE', 5: 'ID', 6: 'CERT', 8: 'HASH', 9: 'SIG', 10: 'NONCE', 11: 'NOTIFY', 12: 'DELETE', 13: 'VENDOR', 14: 'ATTR', 20: 'NAT-D',
};
const ECHOES: Readonly<Record<string, string>> = { 'echo-request': 'echo request', 'echo-reply': 'echo reply' };
const DEBUG_MESSAGE = '711001';
const UNKNOWN_HARDWARE = '0000.0000.0000';
const FRAME_TOPICS: readonly AsaDebugTopic[] = ['arp', 'crypto ikev1', 'icmp trace'];

const messageId = (id: number): string => (id >>> 0).toString(16);
const spi = (value: number): string => `0x${(value >>> 0).toString(16).padStart(8, '0')}`;
const ciscoMac = (mac: string): string => new MACAddress(mac).toCiscoString();

export class AsaDebugTracer {
  private readonly sessions = new Set<AsaDebugSession>();
  private readonly relayed = new Set<string>();
  private readonly quickModes = new Map<string, { readonly id: number; readonly initiated: boolean }>();
  private detach?: DetachTap;

  constructor(private readonly fw: AsaFirewall) {}

  watch(): void {
    const mine = (payload: { deviceId: string }): boolean => payload.deviceId === this.fw.id;
    const bus = this.fw.getBus();
    bus.subscribe('dhcp.relay.forwarded', ({ payload }) => { if (mine(payload)) this.relayedRequest(ciscoMac(payload.clientMac), payload.giaddr, payload.helpers); });
    bus.subscribe('dhcp.relay.reply-forwarded', ({ payload }) => { if (mine(payload)) this.relayedReply(ciscoMac(payload.clientMac), payload.messageType === 'DHCPACK'); });
    bus.subscribe('ipsec.ike.sa-installed', ({ payload }) => { if (mine(payload) && payload.version === 1) this.phaseOneCompleted(payload.peerIp); });
    bus.subscribe('ipsec.sa.installed', ({ payload }) => { if (mine(payload)) this.phaseTwoCompleted(payload.peerIp, payload.spiInbound, payload.spiOutbound); });
  }

  follow(session: AsaDebugSession): void {
    if (session.isIdle()) this.sessions.delete(session);
    else this.sessions.add(session);
    const reads = FRAME_TOPICS.some((topic) => this.isOn(topic));
    if (reads && this.detach === undefined) this.detach = this.fw.attachCapture((tapped) => { this.seen(tapped); });
    if (!reads) { this.detach?.(); this.detach = undefined; }
  }

  decapsulated(iface: string, packet: IPv4Packet): void { if (packet.protocol === IP_PROTO_ICMP) this.icmp(iface, 'in', packet); }

  private isOn(topic: AsaDebugTopic): boolean { return [...this.sessions].some((session) => session.levelOf(topic) > 0); }

  private say(topic: AsaDebugTopic, text: string, level = DEFAULT_DEBUG_LEVEL): void {
    const listening = [...this.sessions].filter((session) => session.levelOf(topic) >= level);
    if (listening.length === 0) return;
    if (this.fw.getLoggingConfig().settings.debugTrace) { this.fw.logNumbered(DEBUG_MESSAGE, text); return; }
    for (const session of listening) session.print(text);
  }

  private seen({ iface, direction, frame }: TappedFrame): void {
    const port = this.fw.logicalPortOf(iface, frame);
    if (frame.etherType === ETHERTYPE_ARP && direction === 'in') this.arp(port, frame, frame.payload as ARPPacket);
    if (frame.etherType !== ETHERTYPE_IPV4) return;
    const packet = frame.payload as IPv4Packet;
    if (packet.protocol === IP_PROTO_ICMP) this.icmp(port, direction, packet);
    if (packet.protocol === IP_PROTO_UDP) this.ike(direction, packet, (packet.payload as UDPPacket | undefined)?.payload);
  }

  private arp(port: string, frame: EthernetFrame, packet: ARPPacket): void {
    const nameif = this.fw.getZoneTable().zoneOf(port);
    if (nameif === undefined || packet?.type !== 'arp') return;
    const kind = packet.operation === 'reply' ? 'response' : 'request';
    this.say('arp', `arp-in: ${kind} at ${nameif} from ${packet.senderIP} ${packet.senderMAC.toCiscoString()} for ${packet.targetIP} ${kind === 'request' ? UNKNOWN_HARDWARE : packet.targetMAC.toCiscoString()} having smac ${frame.srcMAC.toCiscoString()} dmac ${frame.dstMAC.toCiscoString()}`);
    const connected = this.fw.getInterfaceTable().get(port);
    if (connected?.ip === undefined || connected.mask === undefined || packet.senderIP.isInSameSubnet(new IPAddress(connected.ip), new SubnetMask(connected.mask))) return;
    this.say('arp', `arp-in: Arp packet received from ${packet.senderIP} which is in different subnet than the connected interface ${connected.ip}/${connected.mask}`);
  }

  private icmp(port: string, direction: FrameDirection, packet: IPv4Packet): void {
    const message = packet.payload as ICMPPacket | undefined;
    const echo = ECHOES[message?.icmpType ?? ''];
    if (message === undefined || echo === undefined) return;
    const crosses = this.fw.crosses(port, direction, packet);
    if (direction === 'out' && crosses !== undefined) return;
    const way = crosses === undefined ? '' : `${crosses} `;
    this.say('icmp trace', `${way}ICMP ${echo} (len ${message.dataSize} id ${message.id} seq ${message.sequence}) ${packet.sourceIP} > ${packet.destinationIP}`);
  }

  private ike(direction: FrameDirection, packet: IPv4Packet, payload: unknown): void {
    if (!isIkeDatagram(payload) || payload.header?.version === 2) return;
    const peer = (direction === 'in' ? packet.sourceIP : packet.destinationIP).toString();
    this.quickMode(direction, peer, payload);
    const id = messageId(payload.header?.messageId ?? 0);
    const parts = isakmpPayloadTypes(payload).map((type) => `${ISAKMP_PAYLOAD_NAMES[type]} (${type})`);
    this.say('crypto ikev1', `[IKEv1]: IP = ${peer}, IKE_DECODE ${direction === 'in' ? 'RECEIVED' : 'SENDING'} Message (msgid=${id}) with payloads : ${['HDR', ...parts, 'NONE (0)'].join(' + ')} total length : ${ikePayloadLength(payload)}`);
  }

  private quickMode(direction: FrameDirection, peer: string, message: IkeDatagram): void {
    if (!isIkeExchange(message) || message.kind !== 'quick' || message.number !== 1) return;
    const initiated = direction === 'out';
    this.quickModes.set(peer, { id: message.header.messageId, initiated });
    this.say('crypto ikev1', initiated
      ? `[IKEv1 DECODE]: Group = ${peer}, IP = ${peer}, IKE Initiator starting QM: msg id = ${messageId(message.header.messageId)}`
      : `[IKEv1 DECODE]: IP = ${peer}, IKE Responder starting QM: msg id = ${messageId(message.header.messageId)}`, DECODE_LEVEL);
  }

  private phaseOneCompleted(peer: string): void {
    this.say('crypto ikev1', `[IKEv1]: Group = ${this.groupOf(peer)}, IP = ${peer}, PHASE 1 COMPLETED`);
    this.say('crypto ikev1', `[IKEv1]: IP = ${peer}, Keep-alive type for this connection: DPD`);
  }

  private phaseTwoCompleted(peer: string, inbound: number, outbound: number): void {
    const quick = this.quickModes.get(peer);
    const group = this.groupOf(peer);
    if (quick === undefined || group !== peer) return;
    this.say('crypto ikev1', `[IKEv1]: Group = ${group}, IP = ${peer}, Security negotiation complete for LAN-to-LAN Group (${group}) ${quick.initiated ? 'Initiator' : 'Responder'}, Inbound SPI = ${spi(inbound)}, Outbound SPI = ${spi(outbound)}`);
    this.say('crypto ikev1', `[IKEv1]: Group = ${group}, IP = ${peer}, PHASE 2 COMPLETED (msgid=${messageId(quick.id)})`);
  }

  private groupOf(peer: string): string { return this.fw.tunnelGroupOf(peer); }

  private relayedRequest(client: string, giaddr: string, servers: readonly string[]): void {
    this.say('dhcprelay event', `DHCPRA: relay binding ${this.relayed.has(client) ? 'found' : 'created'} for client ${client}.`);
    this.relayed.add(client);
    this.say('dhcprelay packet', `DHCPRA: setting giaddr to ${giaddr}.`);
    for (const server of servers) this.say('dhcprelay packet', `dhcpd_forward_request: request from ${client} forwarded to ${server}.`);
  }

  private relayedReply(client: string, acknowledged: boolean): void {
    this.say('dhcprelay event', `DHCPRA: relay binding found for client ${client}.`);
    if (acknowledged) {
      this.relayed.delete(client);
      this.say('dhcprelay event', `DHCPRA: exchange complete - relay binding deleted for client ${client}.`);
    }
    this.say('dhcprelay packet', `DHCPRA: forwarding reply to client ${client}.`);
  }
}
