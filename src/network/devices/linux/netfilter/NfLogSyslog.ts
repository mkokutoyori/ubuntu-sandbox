import { encodeIPv4Options, icmpTypeNumber, type ICMPPacket, type IPv4Packet, type UDPPacket } from '@/network/core/types';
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
const IP_FLAG_CE = 0b100;
const IP_FLAG_DF = 0b010;
const IP_FLAG_MF = 0b001;
const IPTOS_TOS_MASK = 0x1e;
const IPTOS_PREC_MASK = 0xe0;
const ETH_P_IP = 0x0800;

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
  if (!nested && info.flags & IPT_LOG_UID && hook.socketOwner !== undefined) {
    text += `UID=${hook.socketOwner.uid} GID=${hook.socketOwner.gid} `;
  }
  if (!nested && hook.mark !== undefined && hook.mark !== 0) text += `MARK=0x${(hook.mark >>> 0).toString(16)} `;
  return text;
}

export function nfLogIpv4Line(info: XtLogInfo, hook: NfLogHook, datagram: IPv4Packet): string {
  let text = `${info.prefix}IN=${hook.inIface ?? ''} OUT=${hook.outIface ?? ''} `;
  if (hook.inIface !== undefined) text += macHeader(info, hook);
  return text + ipv4Body(datagram, info, hook, false);
}
