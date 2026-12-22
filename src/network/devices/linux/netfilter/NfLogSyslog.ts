import {
  encodeIPv4Options, icmpTypeNumber, icmpv6TypeNumber, type ICMPPacket, type ICMPv6Packet, type IPv4Packet, type IPv6Address, type IPv6Packet, type UDPPacket,
} from '@/network/core/types';
import { encodeTcpOptions } from '@/network/tcp/TcpOptionsCodec';
import type { TcpSegment } from '@/network/tcp/types';
import { IPT_LOG_IPOPT, IPT_LOG_MACDECODE, IPT_LOG_TCPOPT, IPT_LOG_TCPSEQ, IPT_LOG_UID, type XtLogInfo } from './XtLog';

export interface NfLogHook {
  readonly inIface?: string;
  readonly outIface?: string;
  readonly sourceMac?: string;
  readonly destinationMac?: string;
  readonly etherType?: number;
  readonly socketOwner?: { readonly uid: number; readonly gid: number };
  readonly mark?: number;
}

const IP_PROTO_ICMP = 1;
const IP_PROTO_TCP = 6;
const IP_PROTO_UDP = 17;
const IP_PROTO_ESP = 50;
const IP_PROTO_AH = 51;
const IP_PROTO_UDPLITE = 136;
const IP_PROTO_ICMPV6 = 58;
const IPV6_HEADER_BYTES = 40;
const IP_FLAG_CE = 0b100;
const IP_FLAG_DF = 0b010;
const IP_FLAG_MF = 0b001;
const IPTOS_TOS_MASK = 0x1e;
const IPTOS_PREC_MASK = 0xe0;
const ETH_P_IP = 0x0800;
const ETH_P_IPV6 = 0x86dd;
const ICMPV6_ECHO = [128, 129];
const ICMPV6_ERRORS = [1, 2, 3, 4];
const ICMPV6_PKT_TOOBIG = 2;
const ICMPV6_PARAMPROB = 4;

const ICMP_ECHOREPLY = 0;
const ICMP_DEST_UNREACH = 3;
const ICMP_SOURCE_QUENCH = 4;
const ICMP_REDIRECT = 5;
const ICMP_ECHO = 8;
const ICMP_TIME_EXCEEDED = 11;
const ICMP_PARAMETERPROB = 12;
const ICMP_FRAG_NEEDED = 4;

const hex2 = (value: number): string => value.toString(16).padStart(2, '0');
const HEX2 = (value: number): string => value.toString(16).toUpperCase().padStart(2, '0');

function macBytes(mac: string): number[] {
  return mac.split(/[:-]/).map((part) => parseInt(part, 16));
}

function macHeader(info: XtLogInfo, hook: NfLogHook): string {
  const etherType = hook.etherType ?? ETH_P_IP;
  if (info.flags & IPT_LOG_MACDECODE && hook.sourceMac !== undefined && hook.destinationMac !== undefined) {
    return `MACSRC=${hook.sourceMac.toLowerCase()} MACDST=${hook.destinationMac.toLowerCase()} MACPROTO=${etherType.toString(16).padStart(4, '0')} `;
  }
  if (hook.sourceMac === undefined || hook.destinationMac === undefined) return 'MAC= ';
  const bytes = [...macBytes(hook.destinationMac), ...macBytes(hook.sourceMac), etherType >> 8, etherType & 0xff];
  return `MAC=${bytes.map(hex2).join(':')} `;
}

function tcpHeader(segment: TcpSegment, flags: number): string {
  let text = `SPT=${segment.sourcePort} DPT=${segment.destinationPort} `;
  if (flags & IPT_LOG_TCPSEQ) text += `SEQ=${segment.sequence >>> 0} ACK=${segment.acknowledgement >>> 0} `;
  text += `WINDOW=${segment.window} RES=0x00 `;
  const f = segment.flags;
  for (const [set, word] of [[f.cwr, 'CWR'], [f.ece, 'ECE'], [f.urg, 'URG'], [f.ack, 'ACK'], [f.psh, 'PSH'], [f.rst, 'RST'], [f.syn, 'SYN'], [f.fin, 'FIN']] as const) {
    if (set) text += `${word} `;
  }
  text += `URGP=${segment.urgentPointer} `;
  const options = encodeTcpOptions(segment.options);
  if (flags & IPT_LOG_TCPOPT && options.length > 0) text += `OPT (${options.map(HEX2).join('')}) `;
  return text;
}

function icmpBody(message: ICMPPacket, info: XtLogInfo, nested: boolean): string {
  const type = icmpTypeNumber(message.icmpType);
  let text = `TYPE=${type} CODE=${message.code} `;
  switch (type) {
    case ICMP_ECHOREPLY:
    case ICMP_ECHO:
      text += `ID=${message.id} SEQ=${message.sequence} `;
      break;
    case ICMP_PARAMETERPROB:
      text += `PARAMETER=${message.pointer ?? 0} `;
      break;
    case ICMP_REDIRECT:
    case ICMP_DEST_UNREACH:
    case ICMP_SOURCE_QUENCH:
    case ICMP_TIME_EXCEEDED:
      if (type === ICMP_REDIRECT) text += `GATEWAY=${message.gateway?.toString() ?? '0.0.0.0'} `;
      if (!nested && message.originalPacket !== undefined) text += `[${ipv4Body(message.originalPacket, info, {}, true)}] `;
      if (type === ICMP_DEST_UNREACH && message.code === ICMP_FRAG_NEEDED) text += `MTU=${message.mtu ?? 0} `;
      break;
  }
  return text;
}

function ipv4Body(datagram: IPv4Packet, info: XtLogInfo, hook: NfLogHook, nested: boolean): string {
  let text = `SRC=${datagram.sourceIP.toString()} DST=${datagram.destinationIP.toString()} `;
  text += `LEN=${datagram.totalLength} TOS=0x${HEX2(datagram.tos & IPTOS_TOS_MASK)} PREC=0x${HEX2(datagram.tos & IPTOS_PREC_MASK)} TTL=${datagram.ttl} ID=${datagram.identification} `;
  if (datagram.flags & IP_FLAG_CE) text += 'CE ';
  if (datagram.flags & IP_FLAG_DF) text += 'DF ';
  if (datagram.flags & IP_FLAG_MF) text += 'MF ';
  if (datagram.fragmentOffset !== 0) text += `FRAG:${datagram.fragmentOffset} `;
  const options = encodeIPv4Options(datagram.options);
  if (info.flags & IPT_LOG_IPOPT && options.length > 0) text += `OPT (${options.map(HEX2).join('')}) `;
  const fragment = datagram.fragmentOffset !== 0;
  const payload = datagram.payload as { type?: string } | undefined;
  switch (datagram.protocol) {
    case IP_PROTO_TCP:
      text += 'PROTO=TCP ';
      if (!fragment && payload?.type === 'tcp') text += tcpHeader(payload as TcpSegment, info.flags);
      break;
    case IP_PROTO_UDP:
    case IP_PROTO_UDPLITE: {
      text += datagram.protocol === IP_PROTO_UDP ? 'PROTO=UDP ' : 'PROTO=UDPLITE ';
      const udp = payload as UDPPacket | undefined;
      if (!fragment && udp !== undefined && 'sourcePort' in udp) text += `SPT=${udp.sourcePort} DPT=${udp.destinationPort} LEN=${udp.length} `;
      break;
    }
    case IP_PROTO_ICMP:
      text += 'PROTO=ICMP ';
      if (!fragment && payload?.type === 'icmp') text += icmpBody(payload as ICMPPacket, info, nested);
      break;
    case IP_PROTO_AH:
    case IP_PROTO_ESP: {
      const name = datagram.protocol === IP_PROTO_AH ? 'AH' : 'ESP';
      if (fragment && name === 'AH') break;
      text += `PROTO=${name} `;
      const spi = (payload as { spi?: number } | undefined)?.spi;
      if (!fragment && spi !== undefined) text += `SPI=0x${(spi >>> 0).toString(16)} `;
      break;
    }
    default:
      text += `PROTO=${datagram.protocol} `;
  }
  return nested ? text : text + ownerAndMark(info, hook);
}

function ownerAndMark(info: XtLogInfo, hook: NfLogHook): string {
  const owner = info.flags & IPT_LOG_UID && hook.socketOwner !== undefined ? `UID=${hook.socketOwner.uid} GID=${hook.socketOwner.gid} ` : '';
  return hook.mark === undefined || hook.mark === 0 ? owner : `${owner}MARK=0x${(hook.mark >>> 0).toString(16)} `;
}

function icmpv6Body(message: ICMPv6Packet, info: XtLogInfo, nested: boolean): string {
  const type = icmpv6TypeNumber(message.icmpType);
  let text = `TYPE=${type} CODE=${message.code} `;
  if (ICMPV6_ECHO.includes(type)) text += `ID=${message.id ?? 0} SEQ=${message.sequence ?? 0} `;
  if (type === ICMPV6_PARAMPROB) text += `POINTER=${(message.pointer ?? 0).toString(16).padStart(8, '0')} `;
  if (ICMPV6_ERRORS.includes(type)) {
    if (!nested && message.invokingPacket !== undefined) text += `[${ipv6Body(message.invokingPacket, info, {}, true)}] `;
    if (type === ICMPV6_PKT_TOOBIG) text += `MTU=${message.mtu ?? 0} `;
  }
  return text;
}

function withoutZone(address: IPv6Address): string {
  return address.toFullString().split('%', 1)[0];
}

function ipv6Body(datagram: IPv6Packet, info: XtLogInfo, hook: NfLogHook, nested: boolean): string {
  let text = `SRC=${withoutZone(datagram.sourceIP)} DST=${withoutZone(datagram.destinationIP)} `;
  text += `LEN=${datagram.payloadLength + IPV6_HEADER_BYTES} TC=${datagram.trafficClass} HOPLIMIT=${datagram.hopLimit} FLOWLBL=${datagram.flowLabel} `;
  const payload = datagram.payload as { type?: string } | undefined;
  if (datagram.nextHeader === IP_PROTO_TCP) {
    text += 'PROTO=TCP ';
    if (payload?.type === 'tcp') text += tcpHeader(payload as TcpSegment, info.flags);
  } else if (datagram.nextHeader === IP_PROTO_UDP || datagram.nextHeader === IP_PROTO_UDPLITE) {
    text += datagram.nextHeader === IP_PROTO_UDP ? 'PROTO=UDP ' : 'PROTO=UDPLITE ';
    const udp = payload as UDPPacket | undefined;
    if (udp !== undefined && 'sourcePort' in udp) text += `SPT=${udp.sourcePort} DPT=${udp.destinationPort} LEN=${udp.length} `;
  } else if (datagram.nextHeader === IP_PROTO_ICMPV6) {
    text += 'PROTO=ICMPv6 ';
    if (payload?.type === 'icmpv6') text += icmpv6Body(payload as ICMPv6Packet, info, nested);
  } else {
    text += `PROTO=${datagram.nextHeader} `;
  }
  return nested ? text : text + ownerAndMark(info, hook);
}

export function nfLogIpv6Line(info: XtLogInfo, hook: NfLogHook, datagram: IPv6Packet): string {
  const interfaces = `${info.prefix}IN=${hook.inIface ?? ''} OUT=${hook.outIface ?? ''} `;
  const link = hook.inIface === undefined ? '' : macHeader(info, { etherType: ETH_P_IPV6, ...hook });
  return interfaces + link + ipv6Body(datagram, info, hook, false);
}

export function nfLogIpv4Line(info: XtLogInfo, hook: NfLogHook, datagram: IPv4Packet): string {
  let text = `${info.prefix}IN=${hook.inIface ?? ''} OUT=${hook.outIface ?? ''} `;
  if (hook.inIface !== undefined) text += macHeader(info, hook);
  return text + ipv4Body(datagram, info, hook, false);
}
