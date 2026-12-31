import { TimeZone } from '@/network/core/time/TimeZone';
import { formatLocalTime } from '../../system/SystemInfo';
import { bootpPadding, bootpText, decodeBootpBytes } from './TcpdumpBootp';
import { ntpText } from './TcpdumpNtp';
import {
  icmpv6ParameterProblemPhrase, icmpv6TimeExceededPhrase,
  icmpv6UnreachablePhrase,
} from '@/network/core/IcmpPhrase';
import { decodeCapturedBytes, decodeEncapsulated, type CaptureFrame, type Fragment6Info } from './CaptureFrame';
import type { TcpdumpOptions } from './TcpdumpCli';
import { cdpText } from './TcpdumpCdp';
import { stpText } from './TcpdumpStp';
import { dtpText } from './TcpdumpDtp';
import { vtpText } from './TcpdumpVtp';
import { udldText } from './TcpdumpUdld';
import { vrrpText } from './TcpdumpVrrp';
import { igmpText } from './TcpdumpIgmp';
import { pimText } from './TcpdumpPim';
import { ipOptionsText, type IpOptionsText } from './TcpdumpIpOptions';
import { ieee8023, llcDescription, llcPrint, snapText, type LlcContext } from './TcpdumpLlc';
import { lldpText } from './TcpdumpLldp';
import { AUTO_RP_PORT } from '@/network/pim/autorp/AutoRpMessage';
import { autorpText } from './TcpdumpAutorp';
import { slowText } from './TcpdumpSlow';
import { mplsLabelsText, mplsPayloadSeparator, mplsPrint, type MplsPayloadPrinters } from './TcpdumpMpls';
import { ospfText } from './TcpdumpOspf';
import { ospf6Text } from './TcpdumpOspf6';
import { isoclnsText } from './TcpdumpIsis';
import { aarpText, atalkText, llapIfText, type AtalkContext } from './TcpdumpAtalk';
import { decnetText } from './TcpdumpDecnet';
import { signalLongjmp, truncationSignals } from './TcpdumpTruncated';
import { juniperIf, type JuniperContext } from './TcpdumpJuniper';
import { tcpdumpBuild } from './TcpdumpBuild';
import { SmbState, ipxNetbiosText, nbtTcpText, nbtUdp137Text, nbtUdp138Text, netbeuiText, smbTcpText } from './TcpdumpSmb';
import { pktapIfText, ppiIfText, type EncapLinkContext } from './TcpdumpEncapLinks';
import { PRINTED_LINK_TYPES } from './TcpdumpPrinterTable';
import { linkTypeName } from '@/network/capture/pcap/PcapFile';
import { chdlcLine, chdlcParse, chdlcPayloadFrame } from './TcpdumpChdlc';
import { arcnetIfText, arcnetLinuxHeaderBytes, arcnetLinuxIfText, fddiIfText, ipfcIfText, tokenIfText, type LinkLayerContext } from './TcpdumpLanLinks';
import { ieee80211AvsPrint, ieee80211Print, ieee80211RadioPrint, prismPrint } from './Tcpdump80211';
import { atmIfConsumedBytes, atmIfText, cipIfText, oamText, sunatmIfText, type AtmContext } from './TcpdumpAtm';
import { frIf, frIfText, mfrIf, mfrIfText, type FrContext } from './TcpdumpFr';
import { espText } from './TcpdumpEsp';
import { isAhcpPort, ahcpText } from './TcpdumpAhcp';
import { isGenevePort, geneveText } from './TcpdumpGeneve';
import { isKerberosPort, krbText } from './TcpdumpKrb';
import { isLispControlPort, lispText } from './TcpdumpLisp';
import { internetChecksum } from '@/network/layers/transport/L4Checksum';
import { PGM_PROTOCOL, pgmText, type PgmContext } from './TcpdumpPgm';
import { isPtpPort, ptpText } from './TcpdumpPtp';
import { isRipngPort, ripngText } from './TcpdumpRipng';
import { ETHERTYPE_NAMES } from './TcpdumpTokens';
import { aoeText } from './TcpdumpAoe';
import { calmFastText, geonetText } from './TcpdumpGeonet';
import { cfmText } from './TcpdumpCfm';
import { forcesText } from './TcpdumpForces';
import { RX_PORT_HIGH, RX_PORT_LOW, RxCache, rxText, type RxContext } from './TcpdumpRx';
import { eapolText } from './TcpdumpEap';
import { ipxText, type IpxContext } from './TcpdumpIpx';
import { openflowText } from './TcpdumpOpenflow';
import type { OfContext } from './TcpdumpOpenflow10';
import { macsecParse } from './TcpdumpMacsec';
import { respText } from './TcpdumpResp';
import { zmtp1Text } from './TcpdumpZmtp';
import { tipcText } from './TcpdumpTipc';
import { WB_PORT, wbText } from './TcpdumpWb';
import { isSomeipPort, someipText } from './TcpdumpSomeip';
import { loopbackText } from './TcpdumpLoopback';
import { msnlbText } from './TcpdumpMsnlb';
import { isL2tpPort, l2tpText } from './TcpdumpL2tp';
import { isoclnsOptionsOf, pppHdlcIf, pppIf, pppText, type PppContext } from './TcpdumpPpp';
import { pppoePrint, pppoeText } from './TcpdumpPppoe';
import { ip6ExtensionText, ip6FinalDestination, isIp6ExtensionHeader, ip6FragmentHeaderText, unsigned64Text } from './TcpdumpIp6Ext';
import { isHncpPort, hncpText } from './TcpdumpHncp';
import { DCCP_PROTOCOL, dccpPorts, dccpText } from './TcpdumpDccp';
import { AH_PROTOCOL, ahPrint } from './TcpdumpAh';
import { IPCOMP_PROTOCOL, ipcompText } from './TcpdumpIpcomp';
import { MOBILE_PROTOCOL, mobileText } from './TcpdumpMobile';
import { IGRP_PROTOCOL, igrpText } from './TcpdumpIgrp';
import { isOtvPort, otvText } from './TcpdumpOtv';
import { isVqpPort, vqpText } from './TcpdumpVqp';
import { IsakmpCookies, isIsakmpNattPort, isIsakmpPort, isakmpNattText, isakmpText, type IsakmpContext } from './TcpdumpIsakmp';
import { isSflowPort, sflowText } from './TcpdumpSflow';
import { nshText } from './TcpdumpNsh';
import { isOlsrPort, olsrText } from './TcpdumpOlsr';
import { isBabelPort, babelText } from './TcpdumpBabel';
import { isVxlanGpePort, isVxlanPort, vxlanGpeText, vxlanText } from './TcpdumpVxlan';
import { greText } from './TcpdumpGre';
import { cnfpText } from './TcpdumpCnfp';
import { icmpText } from './TcpdumpIcmp';
import { isLsppingPort, lsppingText } from './TcpdumpLspping';
import { BCM_LI_PORT, bcmLiText } from './TcpdumpBcmLi';
import { eigrpText } from './TcpdumpEigrp';
import { ripText } from './TcpdumpRip';
import { bfdText, isBfdPort } from './TcpdumpBfd';
import { dhcp6Text, isDhcp6Port } from './TcpdumpDhcp6';
import { isLdpPort, ldpText } from './TcpdumpLdp';
import { RADIUS_PORTS, radiusText } from './TcpdumpRadius';
import { isSnmpPort, snmpText } from './TcpdumpSnmp';
import { isSyslogPort, syslogText } from './TcpdumpSyslog';
import { isTftpPort, tftpText } from './TcpdumpTftp';
import { NfsXidMap, isNfsPort, nfsRpcReplyText, nfsTcpText, nfsUdpText, rpcDirection, type NfsContext } from './TcpdumpNfs';
import { sunrpcCallText } from './TcpdumpSunrpc';
import { RSVP_PROTOCOL, rsvpText } from './TcpdumpRsvp';
import { carpText } from './TcpdumpCarp';
import { EGP_PROTOCOL, egpText } from './TcpdumpEgp';
import { SCTP_PROTOCOL, sctpText } from './TcpdumpSctp';
import { m3uaText } from './TcpdumpM3ua';
import { LWRES_PORT, lwresText } from './TcpdumpLwres';
import { AODV_PORT, aodvText } from './TcpdumpAodv';
import { LMP_PORT, lmpText } from './TcpdumpLmp';
import { ZEPHYR_CLIENT_PORT, ZEPHYR_SERVER_PORT, zephyrText } from './TcpdumpZephyr';
import { hsrpText } from './TcpdumpHsrp';
import { asciiPrintLines, hexAndAsciiLines, hexPrintLines } from './TcpdumpHex';
import { icmp6Text } from './TcpdumpIcmp6';
import { domainText } from './TcpdumpDomain';
import { isTimedPort, timedText } from './TcpdumpTimed';
import { resetDataText, sipText, tcpApplicationText } from './TcpdumpTextProtocols';
import { tcpOptionsText, type RelativeSequenceBase, type TcpOptionsText } from './TcpdumpTcpOptions';
import { EcnCodepoint } from '@/network/core/IpHeaderFields';
import {
  ETHERTYPE_IPV6, IP_PROTO_ICMP, IP_PROTO_ICMPV6, IP_PROTO_IPV6_FRAGMENT, IP_PROTO_TCP, IP_PROTO_UDP,
} from '@/network/core/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { nflogRefusal } from './TcpdumpNflog';
import { isPrependedTag, switchTagLength, switchTagProtocol, switchTagText } from './TcpdumpDsa';
import { arpText } from './TcpdumpArp';
import { aristaHeader, aristaRefusal, aristaRemovedBytes } from './TcpdumpArista';
import { vsockLine } from './TcpdumpVsock';
import { usbLine } from './TcpdumpUsb';
import { bluetoothLine } from './TcpdumpBluetooth';
import { ieee802154Line } from './TcpdumpIeee802154';
import { ZEP_PORT, zepText } from './TcpdumpZep';
import { mpcpText } from './TcpdumpMpcp';
import { unsupportedLine } from './TcpdumpUnsupported';
import { rtcpText, rtpText, vatText } from './TcpdumpRtp';
import { LWAPP_CONTROL_PORT, LWAPP_DATA_PORT, lwappControlText, lwappDataText } from './TcpdumpLwapp';
import { realtekText } from './TcpdumpRealtek';
import { SlipHistory, SLIP_HEADER_BYTES, slipLinkText } from './TcpdumpSlip';
import { bsdLinkPrefix, bsdUnknownLine, isBsdLink, type BsdLinkType } from './TcpdumpBsdLink';
import { linkTypeDescriptionOf, linkTypeNumber } from '@/network/capture/pcap/PcapFile';

export interface AddressNames {
  host(ip: string): string;
  service(port: number, protocol: 'tcp' | 'udp'): string;
  ether(mac: string): string;
  protocol?(number: number): string | null;
  rpc?(number: number): string | null;
}

export interface CookedInterfaces {
  version: 1 | 2;
  index(iface: string): number;
  mac(iface: string): string | null;
}

export class TcpdumpRenderState {
  prev: CaptureFrame | null = null;
  first: CaptureFrame | null = null;
  count = 0;
  readonly slip = new SlipHistory();
  smb = new SmbState();
  zone: TimeZone = TimeZone.UTC;
  nestedLink: ((linkType: string, bytes: readonly number[], originalLength: number) => CaptureFrame | null) | null = null;

  constructor(
    readonly names: AddressNames | null = null,
    readonly cooked: CookedInterfaces | null = null,
    readonly bsd: BsdLinkType | null = null,
    readonly conversations: Map<string, { seq: number; ack: number }> = new Map(),
    readonly nfsXids: NfsXidMap = new NfsXidMap(),
    readonly isakmpCookies: IsakmpCookies = new IsakmpCookies(),
    readonly rxCache: RxCache = new RxCache(),
  ) {}

  nested(): TcpdumpRenderState {
    const state = new TcpdumpRenderState(this.names, null, null, this.conversations, this.nfsXids, this.isakmpCookies, this.rxCache);
    state.nestedLink = this.nestedLink;
    state.smb = this.smb;
    state.zone = this.zone;
    return state;
  }

  forLink(linkType: string): TcpdumpRenderState {
    const state = new TcpdumpRenderState(this.names, cookedInterfacesOf(linkType, []), isBsdLink(linkType) ? linkType : null, this.conversations, this.nfsXids, this.isakmpCookies, this.rxCache);
    state.nestedLink = this.nestedLink;
    state.smb = this.smb;
    state.zone = this.zone;
    return state;
  }

  localTime(format: string, epochMs: number): string {
    return formatLocalTime(format, epochMs, this.zone.name);
  }

  host(ip: string): string {
    return this.names?.host(ip) ?? ip;
  }

  port(port: number, protocol: 'tcp' | 'udp' | 'other'): string {
    if (protocol === 'other' || this.names === null) return String(port);
    return this.names.service(port, protocol);
  }

  ether(mac: string): string {
    return this.names?.ether(mac) ?? mac;
  }
}

function expandedAddress(address: string): string {
  if (!address.includes(':')) {
    return address.split('.').map((o) => Number(o).toString(16).padStart(2, '0')).join('');
  }
  const [head, tail = ''] = address.split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = tail === '' ? [] : tail.split(':');
  const zeros = Array(Math.max(0, 8 - headGroups.length - tailGroups.length)).fill('0');
  const groups = address.includes('::') ? [...headGroups, ...zeros, ...tailGroups] : headGroups;
  return groups.map((g) => g.padStart(4, '0')).join('');
}

interface RelativeSeqAck extends RelativeSequenceBase {
  seq: number;
  ack: number;
}

function relativeSeqAck(
  frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState,
): RelativeSeqAck {
  const seq = frame.tcpSeq ?? 0;
  const ack = frame.tcpAck ?? 0;
  if (opt.absoluteSeq || !frame.tcpFlags?.ack) return { seq, ack, reverse: false, sequence: 0, acknowledgement: 0 };
  const sport = frame.srcPort ?? 0;
  const dport = frame.dstPort ?? 0;
  const src = frame.srcIp ?? '';
  const dst = frame.dstIp ?? '';
  const rev = sport > dport
    || (sport === dport && expandedAddress(src) > expandedAddress(dst));
  const key = rev ? `${dst}|${src}|${dport}|${sport}` : `${src}|${dst}|${sport}|${dport}`;
  const entry = state.conversations.get(key);
  if (entry === undefined || frame.tcpFlags.syn) {
    const created = rev ? { ack: seq, seq: (ack - 1) >>> 0 } : { seq, ack: (ack - 1) >>> 0 };
    state.conversations.set(key, created);
    return { seq, ack, reverse: rev, sequence: created.seq, acknowledgement: created.ack };
  }
  return rev
    ? { seq: (seq - entry.ack) >>> 0, ack: (ack - entry.seq) >>> 0, reverse: rev, sequence: entry.seq, acknowledgement: entry.ack }
    : { seq: (seq - entry.seq) >>> 0, ack: (ack - entry.ack) >>> 0, reverse: rev, sequence: entry.seq, acknowledgement: entry.ack };
}

export function linkTypeDescription(linkType: string): string {
  const number = linkTypeNumber(linkType);
  return (number === null ? null : linkTypeDescriptionOf(number)) ?? linkType;
}

export function banner(opt: TcpdumpOptions): string[] {
  const listening = `listening on ${opt.iface}, link-type ${opt.linkType} (${linkTypeDescription(opt.linkType)}), snapshot length ${opt.snaplen} bytes`;
  if (opt.verbose === 0 && opt.writeFile === null) {
    return ['tcpdump: verbose output suppressed, use -v[v]... for full protocol decode', listening];
  }
  return [`tcpdump: ${listening}`];
}

function plural(n: number): string {
  return n === 1 ? '' : 's';
}

export function footer(captured: number, received: number): string[] {
  return [
    `${captured} packet${plural(captured)} captured`,
    `${received} packet${plural(received)} received by filter`,
    '0 packets dropped by kernel',
  ];
}

function microsOf(frame: Stamped): number {
  return frame.atMicros ?? frame.at.getTime() * 1000;
}

function fraction(frame: Stamped, nano: boolean): string {
  const us = frame.subsecondMicros !== undefined
    ? String(frame.subsecondMicros).padStart(6, '0')
    : String(microsOf(frame) % 1_000_000).padStart(6, '0');
  return nano ? `${us}${String(frame.atSubMicroNanos ?? 0).padStart(3, '0')}` : us;
}

function deltaNanos(frame: Stamped, reference: Stamped, nano: boolean): number {
  const micros = microsOf(frame) - microsOf(reference);
  return micros * 1000 + (nano ? (frame.atSubMicroNanos ?? 0) - (reference.atSubMicroNanos ?? 0) : 0);
}

function elapsed(signedNanos: number, nano: boolean): string {
  const delta = Math.abs(signedNanos);
  const whole = Math.floor(delta / 1_000_000_000);
  const remainder = delta % 1_000_000_000;
  const hh = String(Math.floor(whole / 3600) % 24).padStart(2, '0');
  const mm = String(Math.floor((whole % 3600) / 60)).padStart(2, '0');
  const ss = String(whole % 60).padStart(2, '0');
  const digits = nano ? String(remainder).padStart(9, '0') : String(Math.floor(remainder / 1000)).padStart(6, '0');
  return `${signedNanos < 0 ? '-' : ' '}${hh}:${mm}:${ss}.${digits} `;
}

function unconvertibleSeconds(frame: Stamped): boolean {
  return ((Math.floor(frame.at.getTime() / 1000) % 0x100000000) + 0x100000000) % 0x100000000 >= 0x80000000;
}

type Stamped = Pick<CaptureFrame, 'at' | 'atMicros' | 'subsecondMicros' | 'atSubMicroNanos'>;

function timestamp(frame: Stamped, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const nano = opt.nanoPrecision;
  const wallClock = opt.tsMode === 'epoch' || opt.tsMode === 'datetime' || opt.tsMode === 'time';
  if (wallClock && unconvertibleSeconds(frame)) return '[Error converting time] ';
  switch (opt.tsMode) {
    case 'none':
      return '';
    case 'epoch':
      return `${Math.floor(microsOf(frame) / 1_000_000)}.${fraction(frame, nano)} `;
    case 'delta': {
      const reference = state.prev ?? frame;
      return elapsed(deltaNanos(frame, reference, nano), nano);
    }
    case 'since-first': {
      const reference = state.first ?? frame;
      return elapsed(deltaNanos(frame, reference, nano), nano);
    }
    case 'datetime':
      return `${state.localTime('%Y-%m-%d %H:%M:%S', frame.at.getTime())}.${fraction(frame, nano)} `;
    default:
      return `${state.localTime('%H:%M:%S', frame.at.getTime())}.${fraction(frame, nano)} `;
  }
}

const ICMP6_PHRASE: Record<string, string> = {
  'echo-request': 'echo request',
  'echo-reply': 'echo reply',
  'destination-unreachable': 'destination unreachable',
  'packet-too-big': 'packet too big',
  'time-exceeded': 'time exceeded',
  'parameter-problem': 'parameter problem',
  'router-solicitation': 'router solicitation',
  'router-advertisement': 'router advertisement',
  'neighbor-solicitation': 'neighbor solicitation',
  'neighbor-advertisement': 'neighbor advertisement',
};

/**
 * L'ordre est celui de `tcp_flag_values` (`print-tcp.c:105`), parcouru
 * tel quel par `bittok2str_nosep` : FIN, SYN, RST, PSH, ACK, URG, ECE,
 * CWR. Il n'est pas devinable — l'ACK se note `.` et se place AVANT
 * l'URG, et le FIN passe avant le SYN, ce qu'un segment portant les deux
 * rend visible. Aucun bit reconnu donne `none`, la chaine de repli que
 * `bittok2str_nosep` recoit ligne 273.
 */
const TCPDUMP_FLAG_ORDER: ReadonlyArray<[keyof NonNullable<CaptureFrame['tcpFlags']>, string]> = [
  ['fin', 'F'], ['syn', 'S'], ['rst', 'R'], ['psh', 'P'],
  ['ack', '.'], ['urg', 'U'], ['ece', 'E'], ['cwr', 'W'],
];

export function tcpFlagToken(frame: CaptureFrame): string {
  const f = frame.tcpFlags;
  if (!f) return 'none';
  let s = '';
  for (const [name, letter] of TCPDUMP_FLAG_ORDER) if (f[name]) s += letter;
  return s === '' ? 'none' : s;
}

function endpoint(
  state: TcpdumpRenderState, ip: string | undefined, port: number | undefined, protocol: 'tcp' | 'udp' | 'other',
): string {
  if (ip === undefined) return '?';
  const host = state.host(ip);
  return port === undefined ? host : `${host}.${state.port(port, protocol)}`;
}

function transportOf(l4: string | undefined): 'tcp' | 'udp' | 'other' {
  return l4 === 'tcp' || l4 === 'udp' ? l4 : 'other';
}

function tcpChecksumToken(frame: CaptureFrame): string {
  if (frame.tcpChecksum === undefined || frame.tcpChecksumOk === undefined) return '';
  const hex = frame.tcpChecksum.toString(16).padStart(4, '0');
  if (frame.tcpChecksumOk) return `, cksum 0x${hex} (correct)`;
  const expected = (frame.tcpChecksumComputed ?? 0).toString(16).padStart(4, '0');
  return `, cksum 0x${hex} (incorrect -> 0x${expected})`;
}

function udpSumToken(frame: CaptureFrame, verbose: number): string {
  if (verbose === 0) return '';
  if (frame.l3 === 'ipv4' && (((frame.ipFlags ?? 0) & 1) !== 0 || (frame.ipFragmentOffset ?? 0) > 0)) return '';
  const hex = (n: number): string => `0x${n.toString(16).padStart(4, '0')}`;
  if (frame.udpChecksum === undefined) {
    const at = frame.rawLinkOffset + (frame.ipHeaderLen ?? 20) + 6;
    return frame.l3 === 'ipv4' && verbose >= 2 && frame.raw.length >= at + 2 && frame.raw[at] === 0 && frame.raw[at + 1] === 0 ? '[no cksum] ' : '';
  }
  if (frame.l3 === 'ipv4') {
    if (verbose < 2) return '';
    if (frame.udpChecksum === 0) return '[no cksum] ';
  }
  if (frame.udpChecksumOk) return '[udp sum ok] ';
  return `[bad udp cksum ${hex(frame.udpChecksum)} -> ${hex(frame.udpChecksumComputed ?? 0)}!] `;
}

function tcpOptionsToken(frame: CaptureFrame, relative: RelativeSequenceBase, name: (address: string) => string): TcpOptionsText {
  const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? 20);
  return tcpOptionsText(frame.raw.slice(start), relative, name);
}

const IPV6_FRAGMENT_HEADER_BYTES = 8;
const MPLS_LABEL_BYTES = 4;
const ETHERTYPE_FIELD_BYTES = 2;
const MAX_ETHERNET_LENGTH = 1500;
const ETHERTYPE_IPV4 = 0x0800;
const ICMP_PROTOCOL = 1;
const DNS_PORT = 53;
const RIP_PORT = 520;
const HSRP_PORT = 1985;
const MDNS_PORT = 5353;
const UDP_HEADER_BYTES = 8;

function forcedUdpText(type: string, payload: number[], length: number, opt: TcpdumpOptions, state: TcpdumpRenderState, frame: CaptureFrame): string {
  const name = (address: string): string => state.host(address);
  switch (type) {
    case 'vxlan': return vxlanText(payload, length, (inner, innerLength) => innerEthernetText(inner, innerLength, opt, state));
    case 'snmp': return snmpText(payload, length, opt.verbose, opt.numeric);
    case 'tftp': return tftpText(payload, length);
    case 'radius': return radiusText(payload, length, opt.verbose, name, (format, epochMs) => state.localTime(format, epochMs));
    case 'ptp': return ptpText(payload, length);
    case 'someip': return someipText(payload, length);
    case 'rpc': return `UDP, length ${length}`;
    case 'rtp': return rtpText(payload, datagramDataLength(frame), opt.verbose);
    case 'rtcp': return rtcpText(payload, opt.verbose);
    case 'vat': return vatText(payload, datagramDataLength(frame));
    case 'carp': return '';
    case 'aodv': return aodvText(payload, datagramDataLength(frame), frame.l3 === 'ipv6', name);
    case 'lmp': return lmpText(payload, datagramDataLength(frame), opt.verbose, name);
    case 'wb': return wbText(payload, datagramDataLength(frame), opt.verbose, name);
    case 'pgm':
    case 'pgm_zmtp1': return pgmText(payload, length, opt.verbose > 0, pgmContext(frame, false, state, opt));
    case 'cnfp': return cnfpText(payload, (protocol) => (opt.numeric ? null : state.names?.protocol?.(protocol) ?? null));
    case 'domain': return domainText(payload, length, { verbose: opt.verbose, overTcp: false, multicast: false });
    default: return '';
  }
}

function rxContext(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): RxContext {
  const word = (at: number): number => ((frame.raw[at] << 24) | (frame.raw[at + 1] << 16) | (frame.raw[at + 2] << 8) | frame.raw[at + 3]) >>> 0;
  return {
    verbose: opt.verbose, source: word(frame.rawLinkOffset + 12), destination: word(frame.rawLinkOffset + 16), cache: state.rxCache,
    localTime: (format, epochMs) => state.localTime(format, epochMs),
    intoa: (address) => `${address >>> 24}.${(address >>> 16) & 255}.${(address >>> 8) & 255}.${address & 255}`,
  };
}

function openflowContext(opt: TcpdumpOptions, state: TcpdumpRenderState): OfContext {
  return {
    verbose: opt.verbose, host: (address) => state.host(address), ether: (mac) => state.ether(mac),
    frame: (bytes, length, verbose) => innerEthernetText(bytes, length, { ...opt, verbose }, state),
  };
}

function forcedTcpText(type: string, payload: number[], length: number, opt: TcpdumpOptions): string {
  switch (type) {
    case 'zmtp1': return zmtp1Text(payload, length, opt.verbose);
    case 'resp': return respText(payload, length);
    case 'domain': return domainText(payload, length, { verbose: opt.verbose, overTcp: true, multicast: false });
    default: return '';
  }
}

function nfsContext(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): NfsContext {
  return {
    verbose: opt.verbose, quiet: opt.quiet, undecodedHandles: opt.undecodedNfs,
    ipVersion: frame.l3 === 'ipv6' ? 6 : 4, source: frame.srcIp ?? '', destination: frame.dstIp ?? '', xids: state.nfsXids,
  };
}

function sctpLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string | null {
  if (frame.ipProtocol !== SCTP_PROTOCOL || (frame.ipFragmentOffset ?? 0) !== 0 || frame.fragment6 !== undefined) return null;
  const headerLength = frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20);
  const start = frame.rawLinkOffset + headerLength;
  const length = (frame.ipTotalLength ?? 0) - headerLength;
  return sctpText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose, {
    source: frame.srcIp ?? '', destination: frame.dstIp ?? '', host: (address) => state.host(address),
    suppressDefaultPrint: opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii',
    m3ua: m3uaText, forces: (bytes, length) => forcesText(bytes, length, opt.verbose),
  });
}

function selfAddressedLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string | null {
  return sctpLine(frame, opt, state) ?? rpcForcedLine(frame, opt, state);
}

function rpcForcedLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string | null {
  if (opt.packetType !== 'rpc' || frame.l4 !== 'udp') return null;
  const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20)) + UDP_HEADER_BYTES;
  const length = frame.payloadLength ?? 0;
  const bytes = Array.from(frame.raw.slice(start, start + length));
  const direction = rpcDirection(bytes);
  if (direction === null) return ' [|udp]';
  const host = (address: string): string => state.host(address);
  if (direction === 0) {
    return sunrpcCallText(bytes, length, {
      numeric: opt.numeric, source: frame.srcIp ?? '', destination: frame.dstIp ?? '', host, program: (number) => state.names?.rpc?.(number) ?? null,
    });
  }
  return nfsRpcReplyText(bytes, length, nfsContext(frame, opt, state), opt.numeric, host);
}

function pgmContext(frame: CaptureFrame, native: boolean, state: TcpdumpRenderState, opt: TcpdumpOptions): PgmContext {
  return {
    native, zmtpVerbosity: opt.packetType === 'pgm_zmtp1' ? opt.verbose : undefined, sourceIp: frame.srcIp ?? '', destinationIp: frame.dstIp ?? '',
    host: (address) => state.host(address), port: (port) => state.port(port, 'tcp'),
  };
}

function pppContext(opt: TcpdumpOptions, state: TcpdumpRenderState): PppContext {
  return {
    verbose: opt.verbose, linkLevel: opt.linkLevel, numeric: opt.numeric,
    host: (address) => state.host(address), ether: (mac) => state.ether(mac),
    inner: (ethertype, bytes, length) => innerEncapsulatedText(ethertype, bytes, length, opt, state, ''),
  };
}

function writtenIpLength(frame: CaptureFrame): number {
  const at = frame.rawLinkOffset;
  const word = (offset: number): number => ((frame.raw[at + offset] ?? 0) << 8) | (frame.raw[at + offset + 1] ?? 0);
  if (frame.l3 === 'ipv6' && frame.raw.length >= at + 6) return word(4) + 40;
  if (frame.l3 === 'ipv4' && frame.raw.length >= at + 4) return word(2);
  return frame.ipTotalLength ?? 0;
}

function udpPayloadToIpEnd(frame: CaptureFrame): number[] {
  const headerLength = frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20);
  const start = frame.rawLinkOffset + headerLength + UDP_HEADER_BYTES;
  return Array.from(frame.raw.slice(start, frame.rawLinkOffset + writtenIpLength(frame)));
}

function datagramDataLength(frame: CaptureFrame): number {
  const headerLength = frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20);
  const available = writtenIpLength(frame) - headerLength - UDP_HEADER_BYTES;
  return Math.max(0, Math.min(frame.payloadLength ?? 0, available));
}

function isakmpContext(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): IsakmpContext {
  return {
    verbose: opt.verbose, numeric: opt.numeric, cookies: state.isakmpCookies, ipVersion: frame.l3 === 'ipv6' ? 6 : 4,
    source: frame.srcIp ?? '', destination: frame.dstIp ?? '',
    host: (address) => state.host(address), protocolName: (number) => state.names?.protocol?.(number) ?? null,
  };
}

function nextProtocolChecksum(frame: CaptureFrame, data: readonly number[], length: number, protocol: number, coverageLength: number): number {
  const base = frame.rawLinkOffset;
  const ipv6 = frame.l3 === 'ipv6';
  const sourceBytes = ipv6 ? frame.raw.slice(base + 8, base + 24) : frame.raw.slice(base + 12, base + 16);
  const destinationBytes = ipv6 ? frame.raw.slice(base + 24, base + 40) : frame.raw.slice(base + 16, base + 20);
  const tail = ipv6
    ? [(length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff, 0, 0, 0, protocol]
    : [0, protocol, (length >> 8) & 0xff, length & 0xff];
  return internetChecksum([...sourceBytes, ...destinationBytes, ...tail, ...data.slice(0, coverageLength)]);
}

function l4Detail(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState, fragmentedV6 = false): string {
  if (frame.ipProtocol === EGP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    return egpText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose, (address) => state.host(address));
  }
  if (frame.ipProtocol === MOBILE_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    return mobileText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose, (address) => state.host(address));
  }
  if (frame.ipProtocol === RSVP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    return rsvpText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose, (address) => state.host(address));
  }
  if (frame.ipProtocol === PGM_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    return pgmText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose > 0, pgmContext(frame, true, state, opt));
  }
  if ((frame.ipProtocol === 4 || frame.ipProtocol === 41 || (frame.ipProtocol === 143 && frame.l3 === 'ipv6')) && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const headerLength = frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20);
    const start = frame.rawLinkOffset + headerLength;
    const length = (frame.ipTotalLength ?? 0) - headerLength;
    const payload = Array.from(frame.raw.slice(start, start + length));
    if (frame.ipProtocol === 143) return innerEthernetText(payload, length, opt, state);
    return innerEncapsulatedText(frame.ipProtocol === 4 ? 0x0800 : 0x86dd, payload, length, opt, state, '');
  }
  if (frame.ipProtocol === DCCP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const headerLength = frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20);
    const start = frame.rawLinkOffset + headerLength;
    const length = (frame.ipTotalLength ?? 0) - headerLength;
    const data = Array.from(frame.raw.slice(start, start + length));
    return dccpText(data, length, { verbose: opt.verbose, quiet: opt.quiet, checksum: (coverageLength) => nextProtocolChecksum(frame, data, length, DCCP_PROTOCOL, coverageLength) });
  }
  if (frame.ipProtocol === AH_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const headerLength = frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20);
    const start = frame.rawLinkOffset + headerLength;
    const length = (frame.ipTotalLength ?? 0) - headerLength;
    const ah = ahPrint(Array.from(frame.raw.slice(start, start + length)), opt.verbose);
    if (ah.advance <= 0) return ah.text;
    return ah.text + ipUpperText(frame, opt, state, ah.next, start + ah.advance, length - ah.advance);
  }
  if (frame.ipProtocol === IPCOMP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const headerLength = frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20);
    const start = frame.rawLinkOffset + headerLength;
    return ipcompText(Array.from(frame.raw.slice(start, start + (frame.ipTotalLength ?? 0) - headerLength)));
  }
  if (frame.l3 === 'ipv4' && frame.ipProtocol === IGRP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? 20);
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? 20);
    return igrpText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose);
  }
  if (frame.l3 === 'ipv4' && frame.ipProtocol === OSPF_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? 20);
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? 20);
    return ospfText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose, (address) => state.host(address));
  }
  if ((frame.l3 === 'ipv4' || frame.l3 === 'ipv6') && frame.fragment6 === undefined && frame.ipProtocol === GRE_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    return greText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose, opt.linkLevel, (protocol, inner, innerLength) => innerGreText(protocol, inner, innerLength, opt, state), (inner, innerLength) => pppText(inner, innerLength, pppContext(opt, state)));
  }
  if ((frame.l3 === 'ipv4' || frame.l3 === 'ipv6') && frame.fragment6 === undefined && frame.ipProtocol === ESP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    return espText(Array.from(frame.raw.slice(start, start + length)), length);
  }
  if (frame.l3 === 'ipv6' && frame.ipProtocol === OSPF_PROTOCOL && !fragmentedV6 && frame.fragment6 === undefined) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? 40);
    const length = (frame.ipTotalLength ?? 40) - 40;
    return ospf6Text(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose, (address) => state.host(address));
  }
  if ((frame.l3 === 'ipv4' || frame.l3 === 'ipv6') && frame.fragment6 === undefined && frame.ipProtocol === EIGRP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    return eigrpText(Array.from(frame.raw.slice(start, start + length)), length, opt.verbose, (address) => state.host(address));
  }
  if ((frame.l3 === 'ipv4' || frame.l3 === 'ipv6') && frame.fragment6 === undefined && frame.ipProtocol === PIM_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    return pimText(Array.from(frame.raw.slice(start)), length, opt.verbose, (address) => state.host(address), (version, packet, packetLength) => innerEncapsulatedText(version === 4 ? ETHERTYPE_IPV4 : 0x86dd, packet, packetLength, opt, state, ''));
  }
  if (frame.l3 === 'ipv4' && frame.ipProtocol === IGMP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? 20);
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? 20);
    return igmpText(Array.from(frame.raw.slice(start)), length, opt.verbose, opt.quiet, (address) => state.host(address));
  }
  if (opt.packetType === 'carp' && frame.ipProtocol === VRRP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && frame.fragment6 === undefined && (frame.l3 === 'ipv4' || frame.l3 === 'ipv6')) {
    const headerLength = frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20);
    const length = (frame.ipTotalLength ?? 0) - headerLength;
    const start = frame.rawLinkOffset + headerLength;
    return carpText(Array.from(frame.raw.slice(start, start + length)), length, frame.ttl ?? 0, opt.verbose);
  }
  if ((frame.l3 === 'ipv4' || frame.l3 === 'ipv6') && frame.fragment6 === undefined && frame.ipProtocol === VRRP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20));
    const data = Array.from(frame.raw.slice(start, start + length));
    return vrrpText(Array.from(frame.raw.slice(start)), length, frame.ttl ?? 0, opt.verbose, (address) => state.host(address), {
      ipv6: frame.l3 === 'ipv6', checksum: (coverageLength) => nextProtocolChecksum(frame, data, length, VRRP_PROTOCOL, coverageLength),
    });
  }
  if (frame.l3 === 'ipv4' && frame.ipProtocol === ICMP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0) {
    const headerBytes = frame.ipHeaderLen ?? 20;
    const start = frame.rawLinkOffset + headerBytes;
    return icmpText(Array.from(frame.raw.slice(start)), (frame.ipTotalLength ?? 0) - headerBytes, ((frame.ipFlags ?? 0) & 0x1) !== 0, {
      verbose: opt.verbose, host: (address) => state.host(address), port: (port, transport) => state.port(port, transport),
      ip: (bytes, length) => innerEncapsulatedText(0x0800, bytes, length, opt, state, ''),
    });
  }
  if (frame.l4 === 'tcp') {
    const fragmentShift = fragmentedV6 ? IPV6_FRAGMENT_HEADER_BYTES : 0;
    const tcpStart = frame.rawLinkOffset + (frame.ipHeaderLen ?? 20) + fragmentShift;
    const segmentLength = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? 20) - fragmentShift;
    const tcpHeaderBytes = ((frame.raw[tcpStart + 12] ?? 0) >> 4) * 4;
    if (tcpHeaderBytes < 20) return ` tcp ${(segmentLength - tcpHeaderBytes) >>> 0} [bad hdr length ${tcpHeaderBytes} - too short, < 20]`;
    if (opt.quiet) return `tcp ${(segmentLength - tcpHeaderBytes) >>> 0}${tcpHeaderBytes > segmentLength ? ` [bad hdr length ${tcpHeaderBytes} - too long, > ${segmentLength}]` : ''}`;
    if (tcpHeaderBytes > segmentLength) return `Flags [${tcpFlagToken(frame)}] [bad hdr length ${tcpHeaderBytes} - too long, > ${segmentLength}]`;
    const tcpFragmented = fragmentedV6 || ((frame.ipFlags ?? 0) & 1) !== 0 || (frame.ipFragmentOffset ?? 0) > 0;
    const cksum = opt.verbose > 0 && !opt.skipChecksumCheck && !tcpFragmented ? tcpChecksumToken(frame) : '';
    const length = frame.payloadLength ?? 0;
    const flags = frame.tcpFlags;
    const relative = relativeSeqAck(frame, opt, state);
    const { seq, ack } = relative;
    let seqText = '';
    if (opt.verbose > 1 || length > 0 || flags?.syn || flags?.fin || flags?.rst) {
      seqText = `, seq ${seq}${length > 0 ? `:${(seq + length) >>> 0}` : ''}`;
    }
    const ackText = flags?.ack ? `, ack ${ack}` : '';
    const options = tcpOptionsToken(frame, relative, (address) => state.host(address));
    const urgent = flags?.urg ? `, urg ${frame.tcpUrgentPointer ?? 0}` : '';
    const head = `Flags [${tcpFlagToken(frame)}]${cksum}${seqText}${ackText}, win ${frame.tcpWindow ?? 0}${urgent}${options.text}`;
    if (options.bad) return head;
    const base = `${head}, length ${length}`;
    if (length === 0) return base;
    const headerBytes = (frame.raw[tcpStart + 12] >> 4) * 4;
    const capturedAfterHeader = Math.min(opt.snaplen - capturedLinkBytes(frame), frame.raw.length - frame.rawLinkOffset) - (tcpStart - frame.rawLinkOffset);
    if (capturedAfterHeader < headerBytes) {
      signalLongjmp();
      return `${base} [remaining caplen(${Math.max(0, capturedAfterHeader)}) < header length(${headerBytes})] [|tcp]`;
    }
    const start = tcpStart + headerBytes;
    const payload = frame.raw.slice(start, start + length);
    if (flags?.rst && opt.verbose > 0) return `${base}${resetDataText(payload, length)}`;
    if (opt.packetType !== null) return `${base}${forcedTcpText(opt.packetType, Array.from(payload), length, opt)}`;
    if (frame.srcPort === DNS_PORT || frame.dstPort === DNS_PORT) {
      return `${base}${domainText(payload, length, { verbose: opt.verbose, overTcp: true, multicast: false })}`;
    }
    if (isNfsPort(frame.srcPort ?? 0, frame.dstPort ?? 0)) {
      const nfs = nfsTcpText(frame.srcPort ?? 0, frame.dstPort ?? 0, payload, length, nfsContext(frame, opt, state));
      if (nfs !== null) return base + nfs;
    }
    return base + (tcpApplicationText(frame.srcPort ?? 0, frame.dstPort ?? 0, payload, length, opt.verbose, (address) => state.host(address), (packet, packetLength) => innerEncapsulatedText(0x0800, packet, packetLength, opt, state, ''), (packet, packetLength) => openflowText(packet, packetLength, openflowContext(opt, state)), (kind, packet, packetLength) => (kind === 'nbt' ? nbtTcpText : smbTcpText)(packet, packetLength, { verbose: opt.verbose, state: state.smb, zone: state.zone })) ?? '');
  }
  if (frame.l4 === 'udp' && opt.packetType !== null) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? 20) + UDP_HEADER_BYTES;
    const length = datagramDataLength(frame);
    return forcedUdpText(opt.packetType, Array.from(frame.raw.slice(start, start + length)), length, opt, state, frame);
  }
  if (frame.l4 === 'udp') {
    if ((frame.udpLengthField ?? 8) < UDP_HEADER_BYTES) return `truncated-udplength ${frame.udpLengthField}`;
    const eitherPort = (accepts: (port: number) => boolean): boolean => [frame.srcPort, frame.dstPort].some((port) => port !== undefined && accepts(port));
    const appPayload = udpPayloadToIpEnd(frame);
    if (!opt.quiet && isNfsPort(frame.srcPort ?? 0, frame.dstPort ?? 0)) {
      const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? 40 : 20)) + UDP_HEADER_BYTES;
      const length = datagramDataLength(frame);
      const nfs = nfsUdpText(frame.srcPort ?? 0, frame.dstPort ?? 0, udpPayloadToIpEnd(frame), length, nfsContext(frame, opt, state));
      if (nfs !== null) return nfs;
    }
    if (!opt.quiet && (frame.srcPort === DNS_PORT || frame.dstPort === DNS_PORT || frame.srcPort === MDNS_PORT || frame.dstPort === MDNS_PORT)) {
      const multicast = !(frame.srcPort === DNS_PORT || frame.dstPort === DNS_PORT);
      const length = datagramDataLength(frame);
      const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? 20) + UDP_HEADER_BYTES;
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${domainText(udpPayloadToIpEnd(frame), length, { verbose: opt.verbose, overTcp: false, multicast })}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port === AUTO_RP_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${autorpText(appPayload, datagramDataLength(frame), (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isTimedPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${timedText(appPayload)}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isTftpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${tftpText(appPayload, datagramDataLength(frame))}`;
    }
    const bootpPorts = eitherPort((port) => port === 67 || port === 68);
    const bootp = bootpPorts ? decodeBootpBytes(appPayload) ?? undefined : undefined;
    if (bootpPorts && bootp === undefined && !opt.quiet && appPayload.length === 0) {
      signalLongjmp();
      return `${opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose)} [|bootp]`;
    }
    if (bootp && !opt.quiet) return `${opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose)}${bootpText(bootp, opt.verbose, datagramDataLength(frame), opt.verbose >= 3 ? bootpPadding(Array.from(frame.raw.slice(frame.rawLinkOffset + (frame.ipHeaderLen ?? 20) + UDP_HEADER_BYTES, frame.rawLinkOffset + (frame.ipHeaderLen ?? 20) + UDP_HEADER_BYTES + datagramDataLength(frame)))) : null)}`;
    if (!opt.quiet && appPayload && (frame.srcPort === RIP_PORT || frame.dstPort === RIP_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${ripText(udpPayloadToIpEnd(frame), datagramDataLength(frame), opt.verbose)}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port === AODV_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${aodvText(appPayload, datagramDataLength(frame), frame.l3 === 'ipv6', (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isIsakmpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${isakmpText(appPayload, datagramDataLength(frame), isakmpContext(frame, opt, state))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isIsakmpNattPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${isakmpNattText(appPayload, datagramDataLength(frame), isakmpContext(frame, opt, state), (bytes, length) => espText(bytes, length))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isSnmpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${snmpText(appPayload, datagramDataLength(frame), opt.verbose, opt.numeric)}`;
    }
    if (!opt.quiet && appPayload && (frame.srcPort === 123 || frame.dstPort === 123)) {
      return ntpText(appPayload, datagramDataLength(frame), opt.verbose, opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose));
    }
    if (!opt.quiet && appPayload && eitherPort(isKerberosPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${krbText(appPayload)}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isL2tpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${l2tpText(appPayload, datagramDataLength(frame), pppContext(opt, state))}`;
    }
    if (tcpdumpBuild.smb && !opt.quiet && appPayload && eitherPort((port) => port === 137 || port === 138)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      const text = eitherPort((port) => port === 137) ? nbtUdp137Text : nbtUdp138Text;
      return `${cksum}${text(appPayload, datagramDataLength(frame), { verbose: opt.verbose, state: state.smb, zone: state.zone })}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port === ZEPHYR_SERVER_PORT || port === ZEPHYR_CLIENT_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${zephyrText(appPayload, datagramDataLength(frame))}`;
    }
    if (!opt.quiet && appPayload && (frame.dstPort === LWAPP_CONTROL_PORT || frame.srcPort === LWAPP_CONTROL_PORT || eitherPort((port) => port === LWAPP_DATA_PORT))) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      const bytes = Array.from(appPayload);
      const length = datagramDataLength(frame);
      if (frame.dstPort === LWAPP_CONTROL_PORT) return `${cksum}${lwappControlText(bytes, length, opt.verbose, true, (mac) => state.ether(mac))}`;
      if (frame.srcPort === LWAPP_CONTROL_PORT) return `${cksum}${lwappControlText(bytes, length, opt.verbose, false, (mac) => state.ether(mac))}`;
      return `${cksum}${lwappDataText(bytes, length, opt.verbose)}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port === ZEP_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${zepText(Array.from(appPayload), datagramDataLength(frame), opt)}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port >= RX_PORT_LOW && port <= RX_PORT_HIGH)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${rxText(appPayload, datagramDataLength(frame), frame.srcPort ?? 0, frame.dstPort ?? 0, rxContext(frame, opt, state))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isRipngPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${ripngText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isDhcp6Port)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${dhcp6Text(appPayload, datagramDataLength(frame), opt.verbose)}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isAhcpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${ahcpText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isBabelPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${babelText(appPayload, datagramDataLength(frame), opt.verbose > 0, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isHncpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${hncpText(appPayload, datagramDataLength(frame), opt.verbose, { host: (address) => state.host(address) })}`;
    }
    if (!opt.quiet && appPayload && frame.dstPort === WB_PORT) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${wbText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && [frame.srcPort, frame.dstPort].some((port) => port !== undefined && RADIUS_PORTS.includes(port))) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${radiusText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address), (format, epochMs) => state.localTime(format, epochMs))}`;
    }
    if (!opt.quiet && appPayload && (frame.srcPort === HSRP_PORT || frame.dstPort === HSRP_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${hsrpText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port === LWRES_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${lwresText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isLdpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${ldpText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isOlsrPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${olsrText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address), frame.l3 === 'ipv6')}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isLsppingPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${lsppingText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && frame.srcPort === BCM_LI_PORT) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${bcmLiText(appPayload, datagramDataLength(frame), opt.verbose, (kind, payload, length) => (kind === 'ethernet' ? innerEthernetText(payload, length, opt, state) : innerEncapsulatedText(kind === 'ipv4' ? 0x0800 : 0x86dd, payload, length, opt, state, '')))}`;
    }
    if (!opt.quiet && appPayload && frame.dstPort !== undefined && isBfdPort(frame.dstPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${bfdText(appPayload, datagramDataLength(frame), frame.dstPort, opt.verbose)}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port === LMP_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${lmpText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isVqpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${vqpText(appPayload, datagramDataLength(frame), opt.verbose, { host: (address) => state.host(address), ether: (mac) => state.ether(mac) })}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isSflowPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${sflowText(appPayload, datagramDataLength(frame), opt.verbose, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port === 5060)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${sipText(appPayload, datagramDataLength(frame), opt.verbose)}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isSyslogPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${syslogText(appPayload, datagramDataLength(frame), opt.verbose)}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isOtvPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${otvText(appPayload, datagramDataLength(frame), (inner, innerLength) => innerEthernetText(inner, innerLength, opt, state))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isVxlanPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${vxlanText(appPayload, datagramDataLength(frame), (inner, innerLength) => innerEthernetText(inner, innerLength, opt, state))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isGenevePort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${geneveText(appPayload, datagramDataLength(frame), opt.verbose, opt.linkLevel, (protocol, inner, innerLength) => innerEncapsulatedText(protocol, inner, innerLength, opt, state, `geneve-proto-0x${protocol.toString(16)}`))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isLispControlPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${lispText(appPayload, datagramDataLength(frame), opt.verbose > 0, (address) => state.host(address))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isVxlanGpePort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${vxlanGpeText(appPayload, datagramDataLength(frame), opt.verbose, (next, inner, innerLength) => (next === 4 ? innerNshText(inner, innerLength, opt, state) : innerEncapsulatedText(NSH_ENCAPSULATED_ETHERTYPES[next], inner, innerLength, opt, state, '')))}`;
    }
    if (!opt.quiet && appPayload && eitherPort((port) => port === MPLS_UDP_PORT)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${mplsPrint(Array.from(appPayload), datagramDataLength(frame), opt.verbose, mplsPayloadPrinters(opt, state))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isPtpPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${ptpText(appPayload, datagramDataLength(frame))}`;
    }
    if (!opt.quiet && appPayload && eitherPort(isSomeipPort)) {
      const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
      return `${cksum}${someipText(appPayload, datagramDataLength(frame))}`;
    }
    const cksum = opt.skipChecksumCheck ? '' : udpSumToken(frame, opt.verbose);
    const declared = frame.payloadLength ?? 0;
    const clipped = datagramDataLength(frame);
    const fragmented = fragmentedV6 || ((frame.ipFlags ?? 0) & 1) !== 0 || (frame.ipFragmentOffset ?? 0) > 0;
    return `${cksum}${declared > clipped && !fragmented ? `UDP, bad length ${declared} > ${clipped}` : `UDP, length ${declared}`}`;
  }
  if (frame.l3 === 'ipv6' && frame.ipProtocol === IP_PROTO_ICMPV6 && (frame.l4 === 'icmp6' || frame.fragment6 === undefined)) {
    const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? 40) + (fragmentedV6 ? IPV6_FRAGMENT_HEADER_BYTES : 0);
    const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? 40) - (fragmentedV6 ? IPV6_FRAGMENT_HEADER_BYTES : 0);
    return icmp6Text(frame.raw.slice(start), length, {
      verbose: opt.verbose, sourceIp: frame.srcIp ?? '', destinationIp: frame.dstIp ?? '', fragmented: fragmentedV6,
      host: (address) => state.host(address), port: (port, protocol) => state.port(port, protocol),
    });
  }
  // `print-ip.c:506` : « This isn't the first frag, so we're missing the
  // next level protocol header. print the ip addr and the protocol. »
  // Sous `-n`, le protocole se nomme par son numero.
  if ((frame.ipFragmentOffset ?? 0) > 0) {
    const named = opt.numeric ? null : state.names?.protocol?.(frame.ipProtocol ?? 0) ?? null;
    return named ?? `ip-proto-${frame.ipProtocol ?? 0}`;
  }
  return `length ${frame.payloadLength ?? frame.length}`;
}

function icmp6ErrorPhrase(frame: CaptureFrame, state: TcpdumpRenderState): string | null {
  const orig = frame.icmpOrig;
  const code = frame.icmpCode ?? 0;
  switch (frame.icmpType) {
    case 'destination-unreachable': {
      if (orig === undefined) return null;
      const transport = transportOf(orig.l4);
      return `destination unreachable, ${icmpv6UnreachablePhrase({
        code,
        quotedDestination: state.host(orig.dstIp),
        quotedSource: state.host(orig.srcIp),
        quotedProtocol: orig.protocol,
        quotedTransport: transport,
        quotedDestinationPort: orig.dstPort === undefined ? undefined : state.port(orig.dstPort, transport),
      })}`;
    }
    case 'packet-too-big':
      return `packet too big, mtu ${frame.icmpNextHopMtu ?? 0}`;
    case 'time-exceeded':
      return icmpv6TimeExceededPhrase(code, state.host(orig?.dstIp ?? frame.srcIp ?? ''));
    case 'parameter-problem':
      return icmpv6ParameterProblemPhrase(code, frame.icmpPointer ?? 0);
    default:
      return null;
  }
}

const L4_MIN_HEADER_BYTES: Partial<Record<CaptureFrame['l4'], number>> = { tcp: 20, udp: 8, icmp: 8 };

function capturedLinkBytes(frame: CaptureFrame): number {
  return frame.bsdFamily === undefined || frame.linkBytes === undefined ? frame.rawLinkOffset : frame.linkBytes.length;
}

function truncationMarker(frame: CaptureFrame, opt: TcpdumpOptions): string | null {
  const needed = L4_MIN_HEADER_BYTES[frame.l4];
  if (needed === undefined) return null;
  const l4Start = capturedLinkBytes(frame) + (frame.ipHeaderLen ?? 0);
  const captured = opt.snaplen - l4Start;
  return captured < needed ? `[|${frame.l4}]` : null;
}

/**
 * Le nom vient du NUMERO de protocole de l'en-tete IP (`ipproto_string`),
 * pas de ce que la capture a su decoder : un fragment non initial reste
 * `proto TCP (6)` bien que son en-tete de transport soit ailleurs.
 */
const OSPF_PROTOCOL = 89;
const ESP_PROTOCOL = 50;
const GRE_PROTOCOL = 47;
const EIGRP_PROTOCOL = 88;
const VRRP_PROTOCOL = 112;
const IGMP_PROTOCOL = 2;
const PIM_PROTOCOL = 103;
const TRUNCATION_MARKER = /\[\|(ospf2|ospf3|stp|vtp|udld|slow)\]|\[remaining caplen\(\d+\) < header length\(\d+\)\] \[\|ip\]/;

const IP_PROTO_NAMES: Readonly<Record<number, string>> = {
  0: 'Options', [IP_PROTO_ICMP]: 'ICMP', 2: 'IGMP', 4: 'IPIP', [IP_PROTO_TCP]: 'TCP', 8: 'EGP', 9: 'IGRP', [IP_PROTO_UDP]: 'UDP',
  33: 'DCCP', 41: 'IPv6', 43: 'Routing', [IP_PROTO_IPV6_FRAGMENT]: 'Fragment', 46: 'RSVP', 47: 'GRE', 50: 'ESP', 51: 'AH',
  55: 'Mobile IP', [IP_PROTO_ICMPV6]: 'ICMPv6', 62: 'Mobile IP (old)', 88: 'EIGRP', [OSPF_PROTOCOL]: 'OSPF', 103: 'PIM',
  108: 'Compressed IP', 112: 'VRRP', 113: 'PGM', 132: 'SCTP', 135: 'Mobility', 143: 'Ethernet',
};

function ipProtoName(frame: CaptureFrame): string {
  const byNumber = IP_PROTO_NAMES[frame.ipProtocol ?? -1];
  if (byNumber) return byNumber;
  if (frame.l4 === 'icmp') return 'ICMP';
  if (frame.l4 === 'tcp') return 'TCP';
  if (frame.l4 === 'udp') return 'UDP';
  return 'unknown';
}


function arpLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  return arpText(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, {
    linkLevel: opt.linkLevel, verbose: opt.verbose, host: (address) => state.host(address), ether: (mac) => state.ether(mac),
  });
}

function ipFlagsToken(frame: CaptureFrame): string {
  const flags = frame.ipFlags ?? 0;
  const names = [[0x1, '+'], [0x2, 'DF'], [0x4, 'rsvd']] as const;
  const set = names.filter(([bit]) => (flags & bit) !== 0).map(([, name]) => name);
  return set.length === 0 ? 'none' : set.join(', ');
}

function ipChecksumSuffix(frame: CaptureFrame, opt: TcpdumpOptions): string {
  if (opt.skipChecksumCheck || frame.ipChecksumOk === undefined) return '';
  if (frame.ipChecksumOk) return '';
  const header = frame.raw.slice(frame.rawLinkOffset, frame.rawLinkOffset + (frame.ipHeaderLen ?? 20));
  header[10] = 0;
  header[11] = 0;
  return `, bad cksum ${(frame.ipChecksum ?? 0).toString(16)} (->${internetChecksum(header).toString(16)})!`;
}

function tosToken(frame: CaptureFrame): string {
  const tos = frame.ipTos ?? 0;
  const ecn = EcnCodepoint.ofField(tos);
  return `tos 0x${tos.toString(16)}${ecn.capable ? `,${ecn}` : ''}`;
}

function ipOptionsOf(frame: CaptureFrame, state: TcpdumpRenderState): IpOptionsText | null {
  const headerBytes = frame.ipHeaderLen ?? 20;
  if (headerBytes <= 20) return null;
  const area = Array.from(frame.raw.slice(frame.rawLinkOffset + 20, frame.rawLinkOffset + headerBytes));
  return ipOptionsText(area, headerBytes - 20, (address) => state.host(address));
}

function ipHeaderCut(frame: CaptureFrame, options: IpOptionsText | null, verbose: number): string | null {
  const headerBytes = frame.ipHeaderLen ?? 20;
  const available = frame.raw.length - frame.rawLinkOffset;
  if (verbose > 0 && options?.truncated) return ' [|ip]';
  if (available >= headerBytes) return null;
  if ((frame.ipFragmentOffset ?? 0) > 0) return null;
  return ` [remaining caplen(${available}) < header length(${headerBytes})] [|ip]`;
}

const ETHERTYPE_ARP_VALUE = 0x0806;
const ETHERTYPE_RARP_VALUE = 0x8035;
const IPV4_HEADER_BYTES = 20;
const IPV6_HEADER_BYTES = 40;
const IP6_NO_NEXT_HEADER = 59;

function linkPayloadCut(frame: CaptureFrame, opt: TcpdumpOptions): string | null {
  if (frame.raw === undefined || frame.mplsStack !== undefined) return null;
  const available = frame.raw.length - frame.rawLinkOffset;
  if (frame.etherType === 0x0800 && available < IPV4_HEADER_BYTES && (available === 0 || frame.raw[frame.rawLinkOffset] >> 4 === 4)) {
    if (available === 0) signalLongjmp();
    return available > 0 && !opt.linkLevel ? 'IP  [|ip]' : ' [|ip]';
  }
  if (frame.etherType === 0x86dd && available < IPV6_HEADER_BYTES) return ' [|ip6]';
  return null;
}

interface TransportCut {
  readonly ports: readonly [number, number] | null;
  readonly protocol: 'tcp' | 'udp' | 'other';
  readonly text: string;
}


function transportCut(frame: CaptureFrame, opt: TcpdumpOptions, extraBytes = 0): TransportCut | null {
  if (frame.quotedUdpCut === true) return { ports: [frame.srcPort ?? 0, frame.dstPort ?? 0], protocol: 'udp', text: ' [|udp]' };
  if (frame.raw === undefined) return null;
  if ((frame.ipFragmentOffset ?? 0) > 0) return null;
  const start = frame.rawLinkOffset + (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? IPV6_HEADER_BYTES : IPV4_HEADER_BYTES)) + extraBytes;
  if (frame.l4 !== 'other' && frame.l4 !== 'none') return null;
  if (frame.l3 === 'ipv6' && frame.ipProtocol === IP_PROTO_IPV6_FRAGMENT && frame.fragment6 === undefined) {
    const available = Math.max(0, frame.raw.length - start);
    if (available < 4 || opt.verbose > 0) {
      signalLongjmp();
      return { ports: null, protocol: 'other', text: ' [|frag6]' };
    }
    const offset = ((frame.raw[start + 2] << 8) | frame.raw[start + 3]) & 0xfff8;
    return { ports: null, protocol: 'other', text: `frag (${offset}|${unsigned64Text((frame.ipTotalLength ?? IPV6_HEADER_BYTES) - IPV6_HEADER_BYTES - 8)})${offset === 0 ? ' ' : ''}` };
  }
  if (frame.fragment6 !== undefined) return null;
  const available = Math.max(0, frame.raw.length - start);
  const ports = available >= 4 ? ([(frame.raw[start] << 8) | frame.raw[start + 1], (frame.raw[start + 2] << 8) | frame.raw[start + 3]] as const) : null;
  const protocol = frame.ipProtocol;
  if (protocol === IP_PROTO_TCP && available < 20) return { ports, protocol: 'tcp', text: ports === null ? '[|tcp]' : ' [|tcp]' };
  if (protocol === IP_PROTO_UDP && available < 8) {
    const datagramLength = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? (frame.l3 === 'ipv6' ? IPV6_HEADER_BYTES : IPV4_HEADER_BYTES));
    return { ports, protocol: 'udp', text: ports !== null && datagramLength < 8 ? `truncated-udp ${datagramLength}` : ' [|udp]' };
  }
  return null;
}

function ipv4UpperDetail(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const text = l4Detail(frame, opt, state);
  if (text !== `length ${frame.payloadLength ?? frame.length}`) return text;
  const protocol = frame.ipProtocol ?? 0;
  const named = opt.numeric ? null : state.names?.protocol?.(protocol) ?? null;
  const length = (frame.ipTotalLength ?? 0) - (frame.ipHeaderLen ?? 20);
  return `${named === null ? ` ip-proto-${protocol}` : ` ${named}`} ${length}`;
}

function ipv6UpperDetail(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const text = l4Detail(frame, opt, state);
  if (text !== `length ${frame.payloadLength ?? frame.length}`) return text;
  const protocol = frame.ipProtocol ?? 0;
  if (protocol === IP6_NO_NEXT_HEADER) return 'no next header';
  const named = opt.numeric ? null : state.names?.protocol?.(protocol) ?? null;
  return `${named === null ? ` ip-proto-${protocol}` : ` ${named}`} ${(frame.ipTotalLength ?? IPV6_HEADER_BYTES) - IPV6_HEADER_BYTES}`;
}

function endpointPair(frame: CaptureFrame, src: string, dst: string, detail: string): string {
  return frame.ipProtocol === DCCP_PROTOCOL && !detail.startsWith('DCCP') ? detail : `${src} > ${dst}: ${detail}`;
}

function ipLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const ipPrefix = opt.linkLevel ? '' : 'IP ';
  if ((frame.ipHeaderLen ?? 20) < 20) return `${ipPrefix}bad-hlen ${frame.ipHeaderLen}`;
  const cutTransport = transportCut(frame, opt);
  const trunc = cutTransport?.text ?? truncationMarker(frame, opt);
  const withPort = !trunc && (frame.l4 === 'tcp' || frame.l4 === 'udp');
  const dccp = frame.ipProtocol === DCCP_PROTOCOL && (frame.ipFragmentOffset ?? 0) === 0 && !trunc ? dccpPorts(Array.from(frame.raw.slice(frame.rawLinkOffset + (frame.ipHeaderLen ?? 20), frame.rawLinkOffset + (frame.ipHeaderLen ?? 20) + 4))) : null;
  const src = endpoint(state, frame.srcIp, cutTransport?.ports?.[0] ?? dccp?.[0] ?? (withPort ? frame.srcPort : undefined), cutTransport?.protocol ?? transportOf(frame.l4));
  const dst = endpoint(state, frame.dstIp, cutTransport?.ports?.[1] ?? dccp?.[1] ?? (withPort ? frame.dstPort : undefined), cutTransport?.protocol ?? transportOf(frame.l4));
  const suppressed = opt.ultraQuiet && (frame.ipFragmentOffset ?? 0) > 0;
  const options = ipOptionsOf(frame, state);
  const cut = ipHeaderCut(frame, options, opt.verbose);
  const detail = suppressed ? '' : cut ?? trunc ?? ipv4UpperDetail(frame, opt, state);
  const rpc = suppressed || cut || trunc ? null : selfAddressedLine(frame, opt, state);
  const body = rpc ?? endpointPair(frame, src, dst, detail);
  const wireLength = frame.length - frame.rawLinkOffset;
  const missing = (frame.ipTotalLength ?? 0) - wireLength;
  const truncatedIp = missing > 0 ? `truncated-ip - ${missing} bytes missing! ` : '';
  if ((frame.ipTotalLength ?? 0) < (frame.ipHeaderLen ?? 20)) return `${ipPrefix}${truncatedIp}bad-len ${frame.ipTotalLength ?? 0}`;
  if (opt.verbose > 0) {
    const offset = (frame.ipFragmentOffset ?? 0) * 8;
    const upToLength = `${opt.linkLevel ? '' : 'IP '}${truncatedIp}(${tosToken(frame)}${(frame.ttl ?? 0) >= 1 ? `, ttl ${frame.ttl}` : ''}, id ${frame.ipId ?? 0}, offset ${offset}, flags [${ipFlagsToken(frame)}], `
      + `proto ${ipProtoName(frame)} (${frame.ipProtocol ?? 0}), length ${frame.ipTotalLength ?? frame.length}`;
    if (options?.cutAtRead === true) {
      signalLongjmp();
      return `${upToLength}, options (${options.text} [|ip]`;
    }
    const header = `${upToLength}${options === null ? '' : `, options (${options.text})`}${ipChecksumSuffix(frame, opt)})`;
    return suppressed ? `${header}\n    ` : `${header}\n    ${body}`;
  }
  return suppressed ? `${opt.linkLevel ? '' : 'IP '}` : `${opt.linkLevel ? '' : 'IP '}${truncatedIp}${body}`;
}

function ip6FragmentLine(
  frame: CaptureFrame, fragment: Fragment6Info, opt: TcpdumpOptions, state: TcpdumpRenderState,
): string {
  const header = opt.verbose > 0 ? `${ip6VerboseHeader(frame)} ` : '';
  const head = `${opt.linkLevel ? '' : 'IP6 '}${header}${endpoint(state, frame.srcIp, undefined, 'other')} > `
    + `${endpoint(state, frame.dstIp, undefined, 'other')}: `
    + ip6FragmentHeaderText(opt.verbose, fragment.identification, fragment.offsetBytes, fragment.length);
  if (frame.raw.length <= frame.rawLinkOffset + IPV6_HEADER_BYTES + IPV6_FRAGMENT_HEADER_BYTES || fragment.length <= 0) return fragment.offsetBytes === 0 ? `${head} ` : head;
  if (fragment.inner === undefined) return head;
  const inner: CaptureFrame = { ...fragment.inner, raw: frame.raw, rawLinkOffset: frame.rawLinkOffset };
  const cutInner = transportCut(inner, opt, IPV6_FRAGMENT_HEADER_BYTES);
  if (cutInner !== null) return `${head} ${cutInner.ports === null ? '' : `${state.port(cutInner.ports[0], cutInner.protocol)} > ${state.port(cutInner.ports[1], cutInner.protocol)}: `}${cutInner.text}`;
  const protocol = transportOf(inner.l4);
  const ports = inner.l4 === 'tcp' || inner.l4 === 'udp'
    ? `${state.port(inner.srcPort ?? 0, protocol)} > ${state.port(inner.dstPort ?? 0, protocol)}: `
    : '';
  return `${head} ${ports}${l4Detail(inner, { ...opt, skipChecksumCheck: true }, state, true)}`;
}

function ip6UpperText(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState, protocol: number, at: number, length: number): string {
  const available = Math.max(0, frame.raw.length - at);
  const cutProtocol = protocol === IP_PROTO_UDP && available < UDP_HEADER_BYTES ? 'udp' : protocol === IP_PROTO_TCP && available < 20 ? 'tcp' : null;
  if (cutProtocol !== null) {
    const transport = transportOf(cutProtocol);
    const ports = available >= 4
      ? `${state.port((frame.raw[at] << 8) | frame.raw[at + 1], transport)} > ${state.port((frame.raw[at + 2] << 8) | frame.raw[at + 3], transport)}: `
      : '';
    if (cutProtocol === 'udp' && available >= 4 && length < UDP_HEADER_BYTES) return `${ports}truncated-udp ${length}`;
    return `${ports}${ports === '' && cutProtocol === 'tcp' ? '' : ' '}[|${cutProtocol}]`;
  }
  const base = frame.rawLinkOffset;
  const header = Array.from(frame.raw.slice(base, base + 40));
  header[4] = (length >> 8) & 0xff;
  header[5] = length & 0xff;
  header[6] = protocol;
  header.splice(24, 16, ...ip6FinalDestination(Array.from(frame.raw.slice(base))));
  const bytes = Uint8Array.from([...frame.raw.slice(0, base), ...header, ...frame.raw.slice(at, at + length)]);
  const inner = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0));
  if (inner === null) return '';
  const transport = transportOf(inner.l4);
  const ports = inner.l4 === 'tcp' || inner.l4 === 'udp'
    ? `${state.port(inner.srcPort ?? 0, transport)} > ${state.port(inner.dstPort ?? 0, transport)}: `
    : '';
  const text = l4Detail(inner, opt, state);
  if (text !== `length ${inner.payloadLength ?? inner.length}`) return `${ports}${text}`;
  const named = opt.numeric ? null : state.names?.protocol?.(protocol) ?? null;
  return `${named === null ? ` ip-proto-${protocol}` : ` ${named}`} ${length}`;
}

function ipUpperText(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState, protocol: number, at: number, length: number): string {
  if (frame.l3 === 'ipv6') return ip6UpperText(frame, opt, state, protocol, at, length);
  const base = frame.rawLinkOffset;
  const headerLength = frame.ipHeaderLen ?? 20;
  const header = Array.from(frame.raw.slice(base, base + headerLength));
  const total = headerLength + length;
  header[2] = (total >> 8) & 0xff;
  header[3] = total & 0xff;
  header[9] = protocol;
  header[10] = 0;
  header[11] = 0;
  const checksum = internetChecksum(header);
  header[10] = (checksum >> 8) & 0xff;
  header[11] = checksum & 0xff;
  const bytes = Uint8Array.from([...frame.raw.slice(0, base), ...header, ...frame.raw.slice(at, at + length)]);
  const inner = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0));
  if (inner === null) return '';
  const transport = transportOf(inner.l4);
  const ports = inner.l4 === 'tcp' || inner.l4 === 'udp'
    ? `${state.port(inner.srcPort ?? 0, transport)} > ${state.port(inner.dstPort ?? 0, transport)}: `
    : '';
  return `${ports}${l4Detail(inner, opt, state)}`;
}

function ip6ExtensionLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const base = frame.rawLinkOffset;
  const header = opt.verbose > 0 ? `${ip6VerboseHeader(frame)} ` : '';
  const bytes = Array.from(frame.raw.slice(base));
  const body = ip6ExtensionText(bytes, frame.length - base, {
    verbose: opt.verbose, host: (address) => state.host(address),
    prefix: `${endpoint(state, frame.srcIp, undefined, 'other')} > ${endpoint(state, frame.dstIp, undefined, 'other')}: `,
    source: frame.srcIp ?? '', destination: frame.dstIp ?? '',
    printUpper: (protocol, at, length) => ip6UpperText(frame, opt, state, protocol, base + at, length),
  });
  const declared = (bytes[4] << 8) | bytes[5];
  const missing = declared === 0 ? 0 : declared + IPV6_HEADER_BYTES - (frame.length - base);
  return `${opt.linkLevel ? '' : 'IP6 '}${missing > 0 ? `truncated-ip6 - ${missing} bytes missing!` : ''}${header}${body}`;
}

function ip6Line(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  if (frame.fragment6 !== undefined) return ip6FragmentLine(frame, frame.fragment6, opt, state);
  if (isIp6ExtensionHeader(frame.ipProtocol ?? -1)) return ip6ExtensionLine(frame, opt, state);
  const cutTransport = transportCut(frame, opt);
  const trunc = cutTransport?.text ?? truncationMarker(frame, opt);
  const withPort = !trunc && (frame.l4 === 'tcp' || frame.l4 === 'udp');
  const dccp = frame.ipProtocol === DCCP_PROTOCOL && !trunc ? dccpPorts(Array.from(frame.raw.slice(frame.rawLinkOffset + 40, frame.rawLinkOffset + 44))) : null;
  const src = endpoint(state, frame.srcIp, cutTransport?.ports?.[0] ?? dccp?.[0] ?? (withPort ? frame.srcPort : undefined), cutTransport?.protocol ?? transportOf(frame.l4));
  const dst = endpoint(state, frame.dstIp, cutTransport?.ports?.[1] ?? dccp?.[1] ?? (withPort ? frame.dstPort : undefined), cutTransport?.protocol ?? transportOf(frame.l4));
  const header = opt.verbose > 0 ? `${ip6VerboseHeader(frame)} ` : '';
  const missing = (frame.ipTotalLength ?? 40) - (frame.length - frame.rawLinkOffset);
  const truncatedIp6 = missing > 0 ? `truncated-ip6 - ${missing} bytes missing!` : '';
  const rpc = trunc ? null : selfAddressedLine(frame, opt, state);
  return `${opt.linkLevel ? '' : 'IP6 '}${truncatedIp6}${header}${rpc ?? endpointPair(frame, src, dst, trunc ?? ipv6UpperDetail(frame, opt, state))}`;
}

function ip6VerboseHeader(frame: CaptureFrame): string {
  const trafficClass = frame.ipTrafficClass ?? 0;
  const flowLabel = frame.ipFlowLabel ?? 0;
  const fields = [
    ...(trafficClass === 0 ? [] : [`class 0x${trafficClass.toString(16).padStart(2, '0')}`]),
    ...(flowLabel === 0 ? [] : [`flowlabel 0x${flowLabel.toString(16).padStart(5, '0')}`]),
    `hlim ${frame.ttl ?? 0}`,
    `next-header ${ipProtoName(frame)} (${frame.ipProtocol ?? 0}) payload length: ${(frame.ipTotalLength ?? 40) - 40}`,
  ];
  return `(${fields.join(', ')})`;
}

function etherTypeOf(frame: CaptureFrame): { name: string; hex: string; value: number } {
  if (frame.l3 === 'arp' || frame.etherType === 0x0806) return { name: 'ARP', hex: '0x0806', value: 0x0806 };
  if (frame.l3 === 'ipv6' || frame.etherType === 0x86dd) return { name: 'IPv6', hex: '0x86dd', value: 0x86dd };
  if (frame.l3 === 'lldp') return { name: 'LLDP', hex: '0x88cc', value: 0x88cc };
  if (frame.mplsStack || frame.etherType === ETHERTYPE_MPLS_UNICAST) return { name: 'MPLS unicast', hex: '0x8847', value: ETHERTYPE_MPLS_UNICAST };
  if (frame.etherType === ETHERTYPE_MPLS_MULTICAST) return { name: 'MPLS multicast', hex: '0x8848', value: ETHERTYPE_MPLS_MULTICAST };
  if (frame.l3 === 'slow') return { name: 'Slow Protocols', hex: '0x8809', value: 0x8809 };
  if (frame.l3 === 'nsh') return { name: 'NSH', hex: '0x894f', value: 0x894f };
  if (frame.l3 === 'ptp') return { name: 'PTP', hex: '0x88f7', value: 0x88f7 };
  if (frame.l3 === 'ppp' || frame.l3 === 'pppoe' || frame.l3 === 'msnlb' || frame.l3 === 'loopback' || frame.l3 === 'aoe' || frame.l3 === 'geonet' || frame.l3 === 'calmfast' || frame.l3 === 'tipc' || frame.l3 === 'cfm' || frame.l3 === 'macsec' || frame.l3 === 'mpcp' || frame.l3 === 'realtek' || frame.l3 === 'atalk' || frame.l3 === 'aarp' || frame.l3 === 'decnet' || frame.l3 === 'eapol' || ((frame.l3 === 'ipx' || frame.l3 === 'isoclns') && frame.etherType >= 0x600)) {
    return { name: ETHERTYPE_NAMES[frame.etherType] ?? 'Unknown', hex: `0x${frame.etherType.toString(16).padStart(4, '0')}`, value: frame.etherType };
  }
  return { name: 'IPv4', hex: '0x0800', value: 0x0800 };
}

function etherTypeText(name: string, hex: string, quiet: boolean): string {
  return quiet ? name : `ethertype ${name} (${hex})`;
}

const VLAN_TPID_NAMES: Readonly<Record<number, string>> = { 0x8100: '802.1Q', 0x9100: '802.1Q-9100', 0x88a8: '802.1Q-QinQ', 0x9200: '802.1Q-9200' };

function vlanEtherTypeText(frame: CaptureFrame, quiet: boolean): string {
  const tpid = frame.vlanTpid ?? 0x8100;
  return etherTypeText(VLAN_TPID_NAMES[tpid] ?? '802.1Q', `0x${tpid.toString(16).padStart(4, '0')}`, quiet);
}

function ieee8023Head(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState, lengthField: number): string {
  const head = linkHead(frame, opt, state);
  if (frame.vlanId === undefined) return `${head}802.3, length ${lengthField}: `;
  return `${head}${vlanEtherTypeText(frame, opt.quiet)}, length ${frame.length}: vlan ${frame.vlanId}, p ${frame.vlanPriority ?? 0}, 802.3`;
}

function ieee8023Prefix(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState, lengthField: number, payloadLength: number): string {
  return `${ieee8023Head(frame, opt, state, lengthField)}${llcDescription(frame, payloadLength)}`;
}

function cdpLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const { lengthField, declaredBytes, payload } = ieee8023(frame);
  const text = cdpText(payload, Math.min(declaredBytes, frame.length - frame.rawLinkOffset), opt.verbose, (address) => state.host(address));
  return opt.linkLevel ? `${ieee8023Prefix(frame, opt, state, lengthField, Math.min(declaredBytes, frame.length - frame.rawLinkOffset))}${text}` : text;
}

function dtpLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const { lengthField, declaredBytes, payload } = ieee8023(frame);
  const text = dtpText(payload, Math.min(declaredBytes, frame.length - frame.rawLinkOffset), opt.verbose, (mac) => state.ether(mac));
  return opt.linkLevel ? `${ieee8023Prefix(frame, opt, state, lengthField, declaredBytes)}${text}` : text;
}

function vtpLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const { lengthField, declaredBytes } = ieee8023(frame);
  const text = vtpText(Array.from(frame.raw.slice(frame.rawLinkOffset)), declaredBytes, opt.verbose, (address) => state.host(address));
  return opt.linkLevel ? `${ieee8023Prefix(frame, opt, state, lengthField, declaredBytes)}${text}` : text;
}

function udldLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const { lengthField, declaredBytes } = ieee8023(frame);
  const text = udldText(Array.from(frame.raw.slice(frame.rawLinkOffset)), declaredBytes, opt.verbose);
  return opt.linkLevel ? `${ieee8023Prefix(frame, opt, state, lengthField, declaredBytes)}${text}` : text;
}

function stpLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const { lengthField, declaredBytes, payload } = ieee8023(frame);
  const text = stpText(payload, declaredBytes, opt.verbose);
  return opt.linkLevel ? `${ieee8023Prefix(frame, opt, state, lengthField, declaredBytes)}${text}` : text;
}

function wireLengthWithTag(frame: CaptureFrame): number {
  return frame.length + (frame.switchTag === undefined || isPrependedTag(frame.switchTag) ? 0 : switchTagLength(frame.switchTag.kind)) + (frame.arista === undefined || frame.arista.status !== 'ok' ? 0 : aristaRemovedBytes(frame.arista));
}

function linkHead(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const addresses = `${state.ether(frame.srcMac)} > ${state.ether(frame.dstMac)}, `;
  const tag = frame.switchTag === undefined ? '' : switchTagText(frame.switchTag, true);
  const arista = frame.arista === undefined ? '' : aristaHeader(frame.arista, opt.quiet);
  if (frame.switchTag !== undefined && isPrependedTag(frame.switchTag)) return `${tag}${addresses}`;
  return `${addresses}${tag}${arista}`;
}

function ethPrefix(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const type = etherTypeOf(frame);
  const head = linkHead(frame, opt, state);
  if (frame.vlanId !== undefined) {
    return `${head}${vlanEtherTypeText(frame, opt.quiet)}, length ${wireLengthWithTag(frame)}: `
      + `vlan ${frame.vlanId}, p ${frame.vlanPriority ?? 0}, ${etherTypeText(type.name, type.hex, opt.quiet)}, `;
  }
  return `${head}${etherTypeText(type.name, type.hex, opt.quiet)}, length ${wireLengthWithTag(frame)}: `;
}

export const SLL_HEADER_LENGTH = 16;
export const SLL2_HEADER_LENGTH = 20;
const SLL_PACKET_TYPE = { host: 0, broadcast: 1, multicast: 2, otherHost: 3, outgoing: 4 } as const;
const SLL_PACKET_TYPE_TEXT = ['In', 'B', 'M', 'P', 'Out'];

function cookedPacketType(frame: CaptureFrame, cooked: CookedInterfaces): number {
  if (frame.direction === 'out') return SLL_PACKET_TYPE.outgoing;
  const dst = frame.dstMac.toLowerCase();
  if (dst === 'ff:ff:ff:ff:ff:ff') return SLL_PACKET_TYPE.broadcast;
  if ((parseInt(dst.slice(0, 2), 16) & 0x01) === 1) return SLL_PACKET_TYPE.multicast;
  const own = cooked.mac(frame.iface)?.toLowerCase();
  return own !== undefined && own !== dst ? SLL_PACKET_TYPE.otherHost : SLL_PACKET_TYPE.host;
}

function cookedPrefix(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState, cooked: CookedInterfaces): string {
  const packetType = SLL_PACKET_TYPE_TEXT[cookedPacketType(frame, cooked)];
  const type = etherTypeOf(frame);
  const inner = `ethertype ${type.name} (${type.hex}), `;
  const detail = opt.quiet ? '' : frame.vlanId !== undefined
    ? `${vlanEtherTypeText(frame, false)}, length ${cookedLength(frame, cooked)}: vlan ${frame.vlanId}, p ${frame.vlanPriority ?? 0}, ${inner}`
    : `${inner.slice(0, -2)}, length ${cookedLength(frame, cooked)}: `;
  const address = frame.cookedAddressLength === undefined || frame.cookedAddressLength === 6 ? `${state.ether(frame.srcMac)} ` : '';
  if (cooked.version === 1) {
    return opt.linkLevel ? `${padToWidth(packetType, 3, 'right')} ${address}${detail}` : '';
  }
  const head = `${padToWidth(frame.iface, 5)} ${padToWidth(packetType, 3)} `;
  if (!opt.linkLevel) return head;
  return `${head}ifindex ${frame.ifindex ?? cooked.index(frame.iface)} ${address}${detail}`;
}

export function cookedInterfacesOf(
  linkType: string, interfaces: ReadonlyArray<{ name: string; index: number; mac: string | null }>,
): CookedInterfaces | null {
  if (linkType !== 'LINUX_SLL' && linkType !== 'LINUX_SLL2') return null;
  const byName = new Map(interfaces.map((i) => [i.name, i]));
  return {
    version: linkType === 'LINUX_SLL' ? 1 : 2,
    index: (name) => byName.get(name)?.index ?? 0,
    mac: (name) => byName.get(name)?.mac ?? null,
  };
}

export function cookedRecordBytes(frame: CaptureFrame, cooked: CookedInterfaces): number[] {
  return [
    ...cookedHeader(frame, cooked),
    ...frame.raw.slice(frame.rawLinkOffset - vlanTagLength(frame), frame.rawLinkOffset),
    ...frame.raw.slice(frame.rawLinkOffset),
  ];
}

export function cookedLength(frame: CaptureFrame, cooked: CookedInterfaces): number {
  const header = cooked.version === 1 ? SLL_HEADER_LENGTH : SLL2_HEADER_LENGTH;
  return frame.length - frame.rawLinkOffset + header + vlanTagLength(frame);
}

function vlanTagLength(frame: CaptureFrame): number {
  return frame.vlanId !== undefined ? 4 : 0;
}

function cookedHeader(frame: CaptureFrame, cooked: CookedInterfaces): number[] {
  const type = frame.vlanId !== undefined ? 0x8100 : etherTypeOf(frame).value;
  const mac = frame.srcMac.split(':').map((b) => parseInt(b, 16));
  const packetType = cookedPacketType(frame, cooked);
  if (cooked.version === 1) {
    return [0, packetType, 0, 1, 0, 6, ...mac, 0, 0, type >> 8, type & 0xff];
  }
  const index = frame.ifindex ?? cooked.index(frame.iface);
  return [
    type >> 8, type & 0xff, 0, 0,
    (index >>> 24) & 0xff, (index >>> 16) & 0xff, (index >>> 8) & 0xff, index & 0xff,
    0, 1, packetType, 6,
    ...mac, 0, 0,
  ];
}

export function hexDump(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState, truncated = false): string[] {
  const withLink = opt.hexLink || truncated;
  const pppoeConsumed = frame.pppoeLink === true && !withLink && frame.raw.length > frame.rawLinkOffset
    ? pppoePrint(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, pppContext(opt, state)).headerLength : 0;
  const linkHoldsLabels = frame.pppoeLink !== true && state.bsd === null && state.cooked === null;
  const labelBytes = frame.mplsStack === undefined || (withLink && linkHoldsLabels) ? 0 : frame.mplsStack.length * MPLS_LABEL_BYTES;
  const network = Array.from(frame.consumedLinkBytes !== undefined && !withLink ? frame.raw.slice(frame.consumedLinkBytes) : frame.raw.slice(frame.rawLinkOffset + pppoeConsumed - labelBytes));
  const link = frame.pppoeLink === true ? [] : state.bsd !== null ? [...(frame.linkBytes ?? [])]
    : state.cooked !== null
      ? [...cookedHeader(frame, state.cooked), ...frame.raw.slice(frame.rawLinkOffset - vlanTagLength(frame), frame.rawLinkOffset)]
      : Array.from(frame.raw.slice(0, frame.rawLinkOffset));
  const bytes = (withLink ? frame.aristaRecord ?? [...link, ...network] : network).slice(0, opt.snaplen);
  if (opt.hex === 'ascii') return bytes.length === 0 || (!withLink && network.length === 0) ? [] : asciiPrintLines(bytes).slice(1).split('\n');
  const text = opt.hex === 'hexascii' ? hexAndAsciiLines(bytes, '\n\t') : hexPrintLines(bytes, '\n\t');
  return text === '' ? [] : text.slice(1).split('\n');
}

const ETHERTYPE_MPLS_UNICAST = 0x8847;
const ETHERTYPE_MPLS_MULTICAST = 0x8848;
const MPLS_UDP_PORT = 6635;

function mplsPayloadPrinters(opt: TcpdumpOptions, state: TcpdumpRenderState): MplsPayloadPrinters {
  const iso = isoclnsOptionsOf(pppContext(opt, state), opt.quiet);
  const suppressed = opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii';
  return {
    ip: (bytes, length) => innerEncapsulatedText(ETHERTYPE_IPV4, bytes, length, opt, state, ''),
    ip6: (bytes, length) => innerEncapsulatedText(ETHERTYPE_IPV6, bytes, length, opt, state, ''),
    isoclns: (bytes, length) => isoclnsText(bytes, length, iso),
    unknown: (bytes) => (suppressed || bytes.length === 0 ? '' : hexAndAsciiLines(bytes, '\n\t')),
  };
}

const VLAN_TAG_ETHERTYPES: ReadonlySet<number> = new Set([0x8100, 0x88a8, 0x9100, 0x9200]);
const VLAN_TAG_BYTES = 4;

function unknownEthertypeLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  if (VLAN_TAG_ETHERTYPES.has(frame.etherType) && frame.raw.length - frame.rawLinkOffset < VLAN_TAG_BYTES) {
    frame.consumedLinkBytes = frame.raw.length;
    return `${opt.linkLevel && frame.noLinkSource !== true ? `${state.ether(frame.srcMac)} > ${state.ether(frame.dstMac)}, ` : ''} [|vlan]`;
  }
  if (frame.etherType === ETHERTYPE_IPV4 && frame.raw.length > frame.rawLinkOffset && frame.raw[frame.rawLinkOffset] >> 4 !== 4) {
    const version = frame.raw[frame.rawLinkOffset] >> 4;
    return `${opt.linkLevel && frame.noLinkSource !== true ? ethPrefix(frame, opt, state) : ''}${version === 6 ? 'IP6, wrong link-layer encapsulation' : `IP${version}`} (invalid)`;
  }
  if (frame.etherType === ETHERTYPE_IPV6 && frame.raw.length - frame.rawLinkOffset >= IPV6_HEADER_BYTES && frame.raw[frame.rawLinkOffset] >> 4 !== 6) {
    return `${opt.linkLevel && frame.noLinkSource !== true ? ethPrefix(frame, opt, state) : ''}${opt.linkLevel ? '' : 'IP6 '}version error: ${frame.raw[frame.rawLinkOffset] >> 4} != 6`;
  }
  if (frame.etherType <= MAX_ETHERNET_LENGTH) {
    const declared = Math.min(frame.etherType, frame.length - frame.rawLinkOffset);
    const bytes = Array.from(frame.raw.slice(frame.rawLinkOffset, frame.rawLinkOffset + declared));
    const head = opt.linkLevel ? ieee8023Head(frame, opt, state, declared) : '';
    const printed = llcPrint(bytes, declared, llcContext(opt, state, state.ether(frame.srcMac), state.ether(frame.dstMac)));
    frame.consumedLinkBytes = frame.rawLinkOffset + Math.abs(printed.headerLength);
    const dump = printed.headerLength < 0 && !(opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii') && bytes.length > 0 ? hexAndAsciiLines(bytes, '\n\t') : '';
    return `${head}${printed.text}${dump}`;
  }
  if (frame.etherType === ETHERTYPE_MPLS_UNICAST || frame.etherType === ETHERTYPE_MPLS_MULTICAST) {
    const bytes = Array.from(frame.raw.slice(frame.rawLinkOffset));
    return `${opt.linkLevel && frame.noLinkSource !== true ? ethPrefix(frame, opt, state) : ''}${mplsPrint(bytes, frame.length - frame.rawLinkOffset, opt.verbose, mplsPayloadPrinters(opt, state))}`;
  }
  const hex = frame.etherType.toString(16).padStart(4, '0');
  const type = opt.quiet ? `Unknown Ethertype (0x${hex})` : `ethertype Unknown (0x${hex})`;
  const header = `${state.ether(frame.srcMac)} > ${state.ether(frame.dstMac)}, ${type}, length ${frame.length}: `;
  const suppressed = opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii';
  if (suppressed) return header;
  const payload = Array.from(frame.raw.slice(frame.rawLinkOffset));
  const dump = hexAndAsciiLines(payload, '\n\t');
  return `${header}${dump}`;
}

function ipxLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const context = ipxContextOf(opt, state);
  const available = frame.raw.slice(frame.rawLinkOffset);
  if (frame.etherType >= 0x600) return `${opt.linkLevel && frame.noLinkSource !== true ? ethPrefix(frame, opt, state) : ''}${ipxText(Array.from(available), context)}`;
  const llc = frame.raw[frame.rawLinkOffset - 3] === 0xe0 && frame.raw[frame.rawLinkOffset - 2] === 0xe0 && frame.raw[frame.rawLinkOffset - 1] === 0x03;
  const llcBytes = llc ? 3 : 0;
  const lengthField = (frame.raw[frame.rawLinkOffset - llcBytes - 2] << 8) | frame.raw[frame.rawLinkOffset - llcBytes - 1];
  const payload = Array.from(available.slice(0, Math.max(0, lengthField - llcBytes)));
  const wireLength = Math.min(lengthField, frame.length - (frame.rawLinkOffset - llcBytes));
  const head = `${state.ether(frame.srcMac)} > ${state.ether(frame.dstMac)}, 802.3, length ${wireLength}: `;
  const description = llc ? 'LLC, dsap IPX (0xe0) Individual, ssap IPX (0xe0) Command, ctrl 0x03: IPX 802.2: ' : 'IPX 802.3: ';
  return `${opt.linkLevel ? head + description : ''}${ipxText(payload, context)}`;
}

function atalkContext(opt: TcpdumpOptions, state: TcpdumpRenderState): AtalkContext {
  return {
    linkLevel: opt.linkLevel, numeric: opt.numeric, verbose: opt.verbose, ether: (mac) => state.ether(mac),
    eigrp: (bytes, length) => eigrpText(bytes, length, opt.verbose, (address) => state.host(address)),
  };
}

function atalkLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const link = opt.linkLevel && frame.noLinkSource !== true ? ethPrefix(frame, opt, state) : '';
  const bytes = Array.from(frame.raw.slice(frame.rawLinkOffset));
  const length = frame.length - frame.rawLinkOffset;
  const context = atalkContext(opt, state);
  if (frame.l3 === 'aarp') return `${link}${aarpText(bytes, length, context)}`;
  return `${link}${opt.verbose > 0 ? 'et1 ' : ''}${atalkText(bytes, length, context)}`;
}

function isoclnsLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const options = isoclnsOptionsOf(pppContext(opt, state), opt.quiet);
  if (frame.etherType >= 0x600) {
    const available = Array.from(frame.raw.slice(frame.rawLinkOffset));
    const declared = frame.length - frame.rawLinkOffset;
    const link = opt.linkLevel && frame.noLinkSource !== true ? ethPrefix(frame, opt, state) : '';
    if (available.length === 0) signalLongjmp();
    if (declared === 0 || available.length === 0) return `${link} [|isoclns]`;
    return `${link}${isoclnsText(available.slice(1), declared - 1, options)}`;
  }
  const { lengthField, declaredBytes, payload } = ieee8023(frame);
  const head = opt.linkLevel ? `${ieee8023Prefix(frame, opt, state, lengthField, declaredBytes)}` : '';
  return `${head}${isoclnsText(payload, declaredBytes, options)}`;
}

function macsecLine(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const payload = Array.from(frame.raw.slice(frame.rawLinkOffset));
  const link = opt.linkLevel && frame.noLinkSource !== true ? ethPrefix(frame, opt, state) : '';
  const parsed = macsecParse(payload, frame.length - frame.rawLinkOffset, {
    linkLevel: opt.linkLevel, source: state.ether(frame.srcMac), destination: state.ether(frame.dstMac),
    dumpSuppressed: opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii',
  });
  if (parsed.consumesCapture === true) frame.consumedLinkBytes = frame.raw.length;
  if (parsed.headerBytes !== undefined) frame.consumedLinkBytes = frame.rawLinkOffset + parsed.headerBytes;
  if (parsed.inner === undefined) return `${link}${parsed.text}`;
  frame.consumedLinkBytes = frame.rawLinkOffset + parsed.inner.headerBytes + ETHERTYPE_FIELD_BYTES;
  const bytes = Uint8Array.from([...frame.raw.slice(0, 12), ...parsed.inner.bytes]);
  const inner = decodeCapturedBytes(bytes, 12 + parsed.inner.length, frame.iface, frame.direction, new Date(0));
  if (inner === null) return `${link}${parsed.text} [|ether]`;
  const type = etherTypeOf(inner);
  const innerLink = opt.linkLevel ? `${etherTypeText(type.name, type.hex, opt.quiet)}, ` : '';
  return `${link}${parsed.text}${innerLink}${frameBody(inner, opt, state.nested(), false)}`;
}

function innerEthernetText(bytes: readonly number[], length: number, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  if (length < bytes.length) return `[length ${length} < caplen ${bytes.length}] (invalid)`;
  const inner = decodeCapturedBytes(Uint8Array.from(bytes), length, 'eth0', 'in', new Date(0));
  if (inner === null) return ' [|ether]';
  return frameBody(inner, opt, state.nested());
}

function innerEncapsulatedText(protocol: number, bytes: readonly number[], length: number, opt: TcpdumpOptions, state: TcpdumpRenderState, unknown: string): string {
  if (protocol === ETHERTYPE_IPV4 && bytes.length > 0 && bytes[0] >> 4 !== 4) {
    const version = bytes[0] >> 4;
    return `${version === 6 ? 'IP6, wrong link-layer encapsulation' : `IP${version}`} (invalid)`;
  }
  if (protocol === 0x6558 && length < bytes.length) return `[length ${length} < caplen ${bytes.length}] (invalid)`;
  if (protocol === ETHERTYPE_IPV4 && bytes.length >= 20 && length < 20) return `${opt.linkLevel ? '' : 'IP '}truncated-ip ${length}`;
  const decoded = decodeEncapsulated(protocol, bytes, length);
  if (decoded === null) return unknown;
  if (decoded.frame === null) {
    if (!decoded.withLink && bytes.length === 0) signalLongjmp();
    return decoded.withLink ? ' [|ether]' : ' [|ip]';
  }
  return frameBody(decoded.frame, opt, state.nested(), decoded.withLink);
}

function ethertypePrinter(opt: TcpdumpOptions, state: TcpdumpRenderState): (type: number, bytes: readonly number[], length: number) => string | null {
  const iso = isoclnsOptionsOf(pppContext(opt, state), opt.quiet);
  return (type, bytes, length) => {
    if (type === 0xfefe) {
      if (bytes.length === 0) signalLongjmp();
      return bytes.length === 0 || length === 0 ? ' [|isoclns]' : isoclnsText(bytes.slice(1), length - 1, iso);
    }
    if (decodeEncapsulated(type, bytes, length) !== null) return innerEncapsulatedText(type, bytes, length, opt, state, '');
    const framed = decodeCapturedBytes(Uint8Array.from([...new Array<number>(12).fill(0), type >> 8, type & 0xff, ...bytes]), 14 + length, 'eth0', 'in', new Date(0));
    if (framed === null || (framed.l3 === 'other' && type !== ETHERTYPE_ARP_VALUE && type !== ETHERTYPE_RARP_VALUE)) return null;
    framed.noLinkSource = true;
    return frameBody(framed, opt, state.nested(), false);
  };
}

function ipxContextOf(opt: TcpdumpOptions, state: TcpdumpRenderState): IpxContext {
  return {
    linkLevel: opt.linkLevel, verbose: opt.verbose, numeric: opt.numeric, host: (address: string) => state.host(address),
    netbios: tcpdumpBuild.smb ? (bytes, length) => ipxNetbiosText(bytes, length, { verbose: opt.verbose, state: state.smb, zone: state.zone }) : undefined,
  };
}

function llcContext(opt: TcpdumpOptions, state: TcpdumpRenderState, source: string | null, destination: string | null): LlcContext {
  const ipxContext = ipxContextOf(opt, state);
  const iso = isoclnsOptionsOf(pppContext(opt, state), opt.quiet);
  const ethertype = ethertypePrinter(opt, state);
  return {
    linkLevel: opt.linkLevel, hexSuppressed: opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii', source, destination,
    ethertype,
    ip: (bytes, length) => innerEncapsulatedText(0x0800, bytes, length, opt, state, ''),
    stp: (bytes, length) => stpText(bytes, length, opt.verbose),
    ipx: (bytes) => ipxText(bytes, ipxContext),
    iso: (bytes, length) => isoclnsText(bytes, length, iso),
    netbeui: (control, bytes, length) => netbeuiText(control, bytes, length, { verbose: opt.verbose, state: state.smb, zone: state.zone }),
    cisco: (pid, bytes, length) => {
      if (pid === 0x2000) return cdpText(bytes, length, opt.verbose, (address) => state.host(address));
      if (pid === 0x2004) return dtpText(bytes, length, opt.verbose, (mac) => state.ether(mac));
      if (pid === 0x0111) return udldText(bytes, length, opt.verbose);
      if (pid === 0x2003) return vtpText(bytes, length, opt.verbose, (address) => state.host(address));
      if (pid === 0x010b || pid === 0x010c) return stpText(bytes, length, opt.verbose);
      return null;
    },
    bridgedEthernet: (bytes, length) => innerEthernetText(bytes, length, opt, state),
  };
}

function frameRelayContext(opt: TcpdumpOptions, state: TcpdumpRenderState): FrContext {
  const iso = isoclnsOptionsOf(pppContext(opt, state), opt.quiet);
  const ethertype = ethertypePrinter(opt, state);
  const llc = llcContext(opt, state, null, null);
  return {
    verbose: opt.verbose, linkLevel: opt.linkLevel, quiet: opt.quiet, hexSuppressed: opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii', xflag: opt.hex === 'hex',
    ethertype,
    nlpid: (nlpid, bytes, length) => {
      if (nlpid === 0xcc) return innerEncapsulatedText(0x0800, bytes, length, opt, state, '');
      if (nlpid === 0x8e) return innerEncapsulatedText(0x86dd, bytes, length, opt, state, '');
      if (nlpid === 0xcf) return pppText(bytes, length, pppContext(opt, state));
      return isoclnsText(bytes, length, iso);
    },
    snap: (bytes, length) => snapText(bytes, length, llc),
    defaultPrint: (bytes) => hexAndAsciiLines(bytes, '\n\t'),
    timestamp: (seconds, microseconds) => timestamp({ at: new Date(seconds * 1000), atMicros: seconds * 1_000_000 + microseconds }, opt, state),
  };
}

function atmContext(opt: TcpdumpOptions, state: TcpdumpRenderState): AtmContext {
  const llc = llcContext(opt, state, null, null);
  const iso = isoclnsOptionsOf(pppContext(opt, state), opt.quiet);
  return {
    linkLevel: opt.linkLevel, verbose: opt.verbose,
    llc: (bytes, length) => {
      const printed = llcPrint(bytes, length, llc);
      const dump = printed.headerLength < 0 && !llc.hexSuppressed && bytes.length > 0 ? hexAndAsciiLines(bytes, '\n\t') : '';
      return `${printed.text}${dump}`;
    },
    iso: (bytes, length) => isoclnsText(bytes, length, iso),
    ip: (bytes, length) => innerEncapsulatedText(0x0800, bytes, length, opt, state, ''),
    snmp: (bytes, length) => snmpText(bytes, length, opt.verbose, opt.numeric),
    laneEthernet: (bytes, length) => innerEthernetText(bytes, length, opt, state),
  };
}

function lanLine(frame: CaptureFrame, meta: NonNullable<CaptureFrame['lan']>, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const llc = (bytes: readonly number[], length: number, source: string, destination: string): string => {
    const context = llcContext(opt, state, source, destination);
    const printed = llcPrint(bytes, length, context);
    const dump = printed.headerLength < 0 && !context.hexSuppressed && bytes.length > 0 ? hexAndAsciiLines(bytes, '\n\t') : '';
    return `${printed.text}${dump}`;
  };
  const context: LinkLayerContext = {
    linkLevel: opt.linkLevel, quiet: opt.quiet, verbose: opt.verbose, hexSuppressed: opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii',
    ether: (mac) => state.ether(mac), llc, encapsulated: ethertypePrinter(opt, state), defaultPrint: (bytes) => hexAndAsciiLines(bytes, '\n\t'),
  };
  if (meta.kind === 'ltalk') return llapIfText(meta.bytes, meta.originalLength, atalkContext(opt, state));
  if (meta.kind === 'ipfc') return ipfcIfText(meta.bytes, meta.originalLength, context);
  if (meta.kind === 'fddi') return fddiIfText(meta.bytes, meta.originalLength, context);
  if (meta.kind === 'token') return tokenIfText(meta.bytes, meta.originalLength, context);
  if (meta.kind === 'arcnet-linux') frame.consumedLinkBytes = arcnetLinuxHeaderBytes(meta.bytes);
  return meta.kind === 'arcnet' ? arcnetIfText(meta.bytes, meta.originalLength, context) : arcnetLinuxIfText(meta.bytes, meta.originalLength, context);
}

function chdlcNestedText(bytes: readonly number[], length: number, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const meta = chdlcParse(Uint8Array.from(bytes), length);
  if (meta.cut) return chdlcLine(meta, opt, []);
  const inner = chdlcPayloadFrame(Uint8Array.from(bytes), meta, new Date(0), 0);
  return inner === null ? '' : frameBody(inner, opt, state.nested());
}

function juniperContext(opt: TcpdumpOptions, state: TcpdumpRenderState): JuniperContext {
  const llc = llcContext(opt, state, null, null);
  const iso = isoclnsOptionsOf(pppContext(opt, state), opt.quiet);
  const frame = frameRelayContext(opt, state);
  return {
    verbose: opt.verbose, linkLevel: opt.linkLevel, host: (address) => state.host(address),
    ether: (bytes, length) => innerEthernetText(bytes, length, opt, state),
    chdlc: (bytes, length) => chdlcNestedText(bytes, length, opt, state),
    ppp: (bytes, length) => pppText(bytes, length, pppContext(opt, state)),
    fr: (bytes, length) => frIfText(bytes, length, frame),
    mfr: (bytes, length) => mfrIfText(bytes, length, frame),
    ip: (bytes, length) => innerEncapsulatedText(0x0800, bytes, length, opt, state, ''),
    ip6: (bytes, length) => innerEncapsulatedText(0x86dd, bytes, length, opt, state, ''),
    mpls: (bytes, length) => innerEncapsulatedText(0x8847, bytes, length, opt, state, ''),
    isoclns: (bytes, length) => isoclnsText(bytes, length, iso),
    llc: (bytes, length) => {
      const printed = llcPrint(bytes, length, llc);
      const dump = printed.headerLength < 0 && !llc.hexSuppressed && bytes.length > 0 ? hexAndAsciiLines(bytes, '\n\t') : '';
      return { text: `${printed.text}${dump}`, handled: printed.headerLength > 0 };
    },
    oam: (bytes, length) => oamText(bytes, length, 0, opt.verbose),
    ethertype: ethertypePrinter(opt, state),
  };
}

function encapContext(opt: TcpdumpOptions, state: TcpdumpRenderState): EncapLinkContext {
  return {
    linkLevel: opt.linkLevel, quiet: opt.quiet, hexSuppressed: opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii',
    linkName: (linkType) => linkTypeName(linkType),
    inner: (linkType, bytes, length) => {
      const name = linkTypeName(linkType);
      if (name === null || !PRINTED_LINK_TYPES.has(name) || state.nestedLink === null) return null;
      const frame = state.nestedLink(name, bytes, length);
      return frame === null ? null : frameBody(frame, opt, state.forLink(name));
    },
    defaultPrint: (bytes) => hexAndAsciiLines(bytes, '\n\t'),
  };
}

function encapLine(meta: NonNullable<CaptureFrame['encap']>, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const context = encapContext(opt, state);
  return meta.kind === 'ppi' ? ppiIfText(meta.bytes, meta.originalLength, context) : pktapIfText(meta.bytes, meta.originalLength, context);
}

function atmLine(frame: CaptureFrame, meta: NonNullable<CaptureFrame['atm']>, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const context = atmContext(opt, state);
  if (meta.kind === 'sun') return sunatmIfText(meta.bytes, meta.originalLength, context);
  if (meta.kind === 'clip') return cipIfText(meta.bytes, meta.originalLength, context);
  const llc = llcContext(opt, state, null, null);
  frame.consumedLinkBytes = atmIfConsumedBytes(meta.bytes, meta.originalLength, (bytes, length) => Math.abs(llcPrint(bytes, length, llc).headerLength));
  return atmIfText(meta.bytes, meta.originalLength, context);
}

function wlanLine(frame: CaptureFrame, meta: NonNullable<CaptureFrame['wlan']>, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const context = {
    linkLevel: opt.linkLevel, verbose: opt.verbose, meshHeader: opt.meshHeader, ether: (mac: string) => state.ether(mac),
    llc: (bytes: readonly number[], length: number, source: string, destination: string) => {
      const llc = llcContext(opt, state, source, destination);
      const printed = llcPrint(bytes, length, llc);
      const dump = printed.headerLength < 0 && !llc.hexSuppressed && bytes.length > 0 ? hexAndAsciiLines(bytes, '\n\t') : '';
      return { text: `${printed.text}${dump}`, consumed: Math.abs(printed.headerLength) };
    },
  };
  const printer = { plain: ieee80211Print, radiotap: ieee80211RadioPrint, avs: ieee80211AvsPrint, prism: prismPrint }[meta.kind];
  const printed = printer(meta.bytes, meta.originalLength, context);
  frame.consumedLinkBytes = printed.consumed;
  return printed.text;
}

function frameRelayLine(frame: CaptureFrame, meta: NonNullable<CaptureFrame['fr']>, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  const context = frameRelayContext(opt, state);
  const printed = meta.mfr ? mfrIf(meta.bytes, meta.originalLength, context) : frIf(meta.bytes, meta.originalLength, context);
  frame.consumedLinkBytes = printed.consumed;
  return printed.text;
}

const GRE_ISO_PROTOCOL = 0x00fe;

function innerGreText(protocol: number, bytes: readonly number[], length: number, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  if (protocol === GRE_ISO_PROTOCOL) return isoclnsText(bytes, length, isoclnsOptionsOf(pppContext(opt, state), opt.quiet));
  return innerEncapsulatedText(protocol, bytes, length, opt, state, `gre-proto-0x${protocol.toString(16)}`);
}

const NSH_ENCAPSULATED_ETHERTYPES: Readonly<Record<number, number>> = { 1: 0x0800, 2: 0x86dd, 3: 0x6558 };

function innerNshText(bytes: readonly number[], length: number, opt: TcpdumpOptions, state: TcpdumpRenderState): string {
  return nshText(bytes, length, opt.verbose, (next, inner, innerLength) => innerEncapsulatedText(NSH_ENCAPSULATED_ETHERTYPES[next], inner, innerLength, opt, state, ''));
}

function hasWrappedLink(frame: CaptureFrame): boolean {
  return frame.chdlc !== undefined || frame.ipoib !== undefined || frame.symantec !== undefined || frame.ipnet !== undefined || frame.enc !== undefined || frame.pflog !== undefined || frame.ap1394 !== undefined;
}

function wrongIpVersion(frame: CaptureFrame): number | null {
  const carriesIp = hasWrappedLink(frame) || frame.nflog !== undefined || frame.slip?.bsdos === true;
  if (!carriesIp || frame.etherType !== ETHERTYPE_IPV4 || frame.raw.length <= frame.rawLinkOffset) return null;
  const version = frame.raw[frame.rawLinkOffset] >> 4;
  return version === 4 ? null : version;
}

function slipHead(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState): { text: string; done: boolean } {
  const meta = frame.slip;
  if (meta === undefined || meta.cut) return { text: ' [|slip]', done: true };
  let prefix = '';
  if (opt.linkLevel && !meta.bsdos) {
    const line = slipLinkText(frame.linkBytes ?? [], frame.raw.slice(frame.rawLinkOffset), meta.originalLength - SLIP_HEADER_BYTES, state.slip);
    if (line.truncated) return { text: `${line.text} [|slip]`, done: true };
    prefix = line.text;
  }
  if (!meta.bsdos && meta.payloadCut) {
    signalLongjmp();
    return { text: `${prefix} [|slip]`, done: true };
  }
  if (!meta.bsdos && meta.ipVersion !== 4 && meta.ipVersion !== 6) return { text: `${prefix}ip v${meta.ipVersion}`, done: true };
  return { text: prefix, done: false };
}

function frameBody(frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState, linked = true): string {
  const withLink = linked && frame.pppoeLink !== true;
  if (frame.linkBodyText !== undefined) return frame.linkBodyText;
  if (frame.vsock !== undefined) return vsockLine(frame.vsock, opt);
  if (frame.usb !== undefined) return usbLine(frame.usb, opt);
  if (frame.bluetooth !== undefined) return bluetoothLine(frame.bluetooth, opt);
  if (frame.ieee802154 !== undefined) return ieee802154Line(frame.ieee802154, opt);
  if (frame.unsupported !== undefined) return unsupportedLine(frame.unsupported.bytes);
  if (frame.fr !== undefined) return frameRelayLine(frame, frame.fr, opt, state);
  if (frame.wlan !== undefined) return wlanLine(frame, frame.wlan, opt, state);
  if (frame.atm !== undefined) return atmLine(frame, frame.atm, opt, state);
  if (frame.encap !== undefined) return encapLine(frame.encap, opt, state);
  if (frame.juniper !== undefined) {
    const printed = juniperIf(frame.juniper.pictype, frame.juniper.bytes, frame.juniper.originalLength, juniperContext(opt, state));
    frame.consumedLinkBytes = printed.consumed;
    return printed.text;
  }
  if (frame.lan !== undefined) return lanLine(frame, frame.lan, opt, state);
  if (frame.ppp !== undefined) {
    const printed = frame.ppp.hdlc ? pppHdlcIf(frame.ppp.bytes, frame.ppp.originalLength, pppContext(opt, state)) : pppIf(frame.ppp.bytes, frame.ppp.originalLength, pppContext(opt, state));
    frame.consumedLinkBytes = printed.consumed;
    return printed.text ?? '';
  }
  if (frame.switchTag?.cut === true) return ` [|${switchTagProtocol(frame.switchTag.kind)}]`;
  const aristaRefused = frame.arista === undefined ? null : aristaRefusal(frame.arista, opt.quiet, opt.linkLevel, `${state.ether(frame.srcMac)} > ${state.ether(frame.dstMac)}, `, opt.hex === 'hex' || opt.hex === 'hexascii');
  if (aristaRefused !== null) {
    if (frame.arista?.status === 'cut') signalLongjmp();
    else if (frame.arista?.status === 'short') frame.consumedLinkBytes = frame.raw.length;
    return aristaRefused;
  }
  const slipped = frame.slip === undefined ? null : slipHead(frame, opt, state);
  if (slipped?.done === true) return slipped.text;
  const cooked = state.cooked;
  const link = !withLink ? '' : slipped !== null ? slipped.text : state.bsd !== null ? bsdLinkPrefix(frame, opt)
    : cooked !== null
      ? cookedPrefix(frame, opt, state, cooked)
      : opt.linkLevel ? ethPrefix(frame, opt, state) : frame.switchTag !== undefined ? (isPrependedTag(frame.switchTag) ? '' : switchTagText(frame.switchTag, false)) : frame.arista !== undefined ? aristaHeader(frame.arista, opt.quiet) : '';
  let body: string;
  const nflogRefused = frame.nflog === undefined ? null : nflogRefusal(frame.nflog, opt);
  if (nflogRefused !== null) {
    body = nflogRefused;
  } else if (state.bsd !== null && frame.truncatedLink === true && !hasWrappedLink(frame)) {
    body = ' [|null]';
  } else if (state.bsd === null && state.cooked === null && frame.truncatedLink === true && frame.linkType === 'EN10MB' && frame.consumedLinkBytes === frame.raw.length) {
    body = ' [|ether]';
  } else if (state.bsd !== null && wrongIpVersion(frame) !== null) {
    body = `${link}${wrongIpVersion(frame) === 6 ? 'IP6, wrong link-layer encapsulation' : `IP${wrongIpVersion(frame)}`} (invalid)`;
  } else if (state.bsd !== null && frame.l3 !== 'ipv4' && frame.l3 !== 'ipv6' && !((frame.ipoib !== undefined || frame.symantec !== undefined || frame.ap1394 !== undefined) && frame.etherType === ETHERTYPE_ARP_VALUE)) {
    body = bsdUnknownLine(frame, opt, isoclnsOptionsOf(pppContext(opt, state), opt.quiet), (family, bytes, length) => {
      if (family === 16) return atalkText(bytes, length, atalkContext(opt, state));
      if (family === 23) return ipxText(bytes, ipxContextOf(opt, state));
      return null;
    });
  } else if (linkPayloadCut(frame, opt) !== null) {
    body = `${link}${linkPayloadCut(frame, opt)}`;
  } else if (frame.l3 === 'arp' || (frame.l3 === 'other' && (frame.etherType === ETHERTYPE_ARP_VALUE || frame.etherType === ETHERTYPE_RARP_VALUE))) {
    body = `${link}${arpLine(frame, opt, state)}`;
  } else if (frame.l3 === 'ipv4' && frame.mplsStack) {
    body = `${link}${mplsLabelsText(frame.mplsStack, opt.verbose)}${mplsPayloadSeparator(opt.verbose)}${ipLine(frame, opt, state)}`;
  } else if (frame.l3 === 'ipv4') {
    body = `${link}${ipLine(frame, opt, state)}`;
  } else if (frame.l3 === 'ipv6') {
    body = `${link}${ip6Line(frame, opt, state)}`;
  } else if (frame.l3 === 'cdp') {
    body = cdpLine(frame, opt, state);
  } else if (frame.l3 === 'stp') {
    body = stpLine(frame, opt, state);
  } else if (frame.l3 === 'dtp') {
    body = dtpLine(frame, opt, state);
  } else if (frame.l3 === 'vtp') {
    body = vtpLine(frame, opt, state);
  } else if (frame.l3 === 'udld') {
    body = udldLine(frame, opt, state);
  } else if (frame.l3 === 'lldp') {
    body = `${link}${lldpText(Array.from(frame.raw.slice(frame.rawLinkOffset)), opt.verbose, (address) => state.host(address), (mac) => state.ether(mac), frame.length - frame.rawLinkOffset)}`;
  } else if (frame.l3 === 'ppp') {
    const payload = Array.from(frame.raw.slice(frame.rawLinkOffset));
    body = payload.length === 0 ? link : `${link}: ${pppText(payload, frame.length - frame.rawLinkOffset, pppContext(opt, state))}`;
  } else if (frame.l3 === 'msnlb') {
    body = `${link}${msnlbText(Array.from(frame.raw.slice(frame.rawLinkOffset)), (address) => state.host(address))}`;
  } else if (frame.l3 === 'aoe') {
    body = `${link}${aoeText(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, opt.verbose, (mac) => state.ether(mac))}`;
  } else if (frame.l3 === 'geonet') {
    body = `${link}${geonetText(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, opt.verbose, state.ether(frame.srcMac))}`;
  } else if (frame.l3 === 'macsec') {
    body = macsecLine(frame, opt, state);
  } else if (frame.l3 === 'eapol') {
    body = `${link}${eapolText(Array.from(frame.raw.slice(frame.rawLinkOffset)), opt.verbose)}`;
  } else if (frame.l3 === 'mpcp') {
    body = `${link}${mpcpText(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, opt.verbose)}`;
  } else if (frame.l3 === 'realtek') {
    body = `${link}${realtekText(Array.from(frame.raw.slice(frame.rawLinkOffset)), state.ether(frame.srcMac), state.ether(frame.dstMac), (mac) => state.ether(mac))}`;
  } else if (frame.l3 === 'ipx') {
    body = ipxLine(frame, opt, state);
  } else if (frame.l3 === 'isoclns') {
    body = isoclnsLine(frame, opt, state);
  } else if (frame.l3 === 'atalk' || frame.l3 === 'aarp') {
    body = atalkLine(frame, opt, state);
  } else if (frame.l3 === 'decnet') {
    body = `${link}${decnetText(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, { verbose: opt.verbose })}`;
  } else if (frame.l3 === 'cfm') {
    body = `${link}${cfmText(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, opt.verbose, (mac) => state.ether(mac), (address) => state.host(address))}`;
  } else if (frame.l3 === 'tipc') {
    body = `${link}${tipcText(Array.from(frame.raw.slice(frame.rawLinkOffset)), opt.verbose)}`;
  } else if (frame.l3 === 'calmfast') {
    body = `${link}${calmFastText(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, opt.verbose, frame.noLinkSource === true ? null : state.ether(frame.srcMac))}`;
  } else if (frame.l3 === 'loopback') {
    body = `${link}${loopbackText(Array.from(frame.raw.slice(frame.rawLinkOffset)), frame.length - frame.rawLinkOffset, (mac) => state.ether(mac))}`;
  } else if (frame.l3 === 'pppoe') {
    const payload = Array.from(frame.raw.slice(frame.rawLinkOffset));
    body = `${link}${pppoeText(payload, frame.length - frame.rawLinkOffset, pppContext(opt, state))}`;
  } else if (frame.l3 === 'ptp') {
    const payload = Array.from(frame.raw.slice(frame.rawLinkOffset));
    body = `${link}${ptpText(payload, frame.length - frame.rawLinkOffset)}`;
  } else if (frame.l3 === 'nsh') {
    const payload = Array.from(frame.raw.slice(frame.rawLinkOffset));
    body = `${link}${innerNshText(payload, frame.length - frame.rawLinkOffset, opt, state)}`;
  } else if (frame.l3 === 'slow') {
    const payload = Array.from(frame.raw.slice(frame.rawLinkOffset));
    body = `${link}${slowText(payload, frame.length - frame.rawLinkOffset, opt.verbose, (mac) => state.ether(mac))}`;
  } else {
    body = unknownEthertypeLine(frame, opt, state);
  }
  return body;
}

export function formatFrame(
  frame: CaptureFrame, opt: TcpdumpOptions, state: TcpdumpRenderState,
): string {
  if (frame.invalidHeader !== undefined) {
    state.count++;
    return frame.invalidHeader;
  }
  const ts = timestamp(frame, opt, state);
  state.prev = frame;
  state.first ??= frame;
  state.count++;
  const number = opt.packetNumbers ? `${padToWidth(String(state.count), 5, 'right')}  ` : '';
  const signals = truncationSignals();
  const linkState = frame.chdlc !== undefined && state.bsd === null ? state.forLink('C_HDLC') : state;
  const body = frameBody(frame, opt, linkState);
  const lines = [`${number}${ts}${body}`];
  if (opt.hex !== 'none') lines.push(...hexDump(frame, opt, linkState, truncationSignals() !== signals || TRUNCATION_MARKER.test(body)));
  return lines.join('\n');
}
