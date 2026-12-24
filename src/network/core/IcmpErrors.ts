/**
 * Shared ICMP error-message generation (RFC 792, RFC 1122 §3.2.2, RFC 1812 §4.3.2).
 *
 * Both routers and end hosts must emit Time Exceeded / Destination Unreachable
 * messages under the same rules, so the construction logic and the "may we
 * even send an error?" guards live here instead of being re-implemented per
 * device class.
 */

import {
  ICMPPacket,
  ICMPv6Packet,
  ICMPv6Type,
  IPv4Packet,
  IPv6Packet,
  IPAddress,
  createIPv4Packet,
  IP_PROTO_ICMP,
  IP_PROTO_ICMPV6,
  type ICMPType,
} from './types';
import type { Errno } from './Errno';
import { IPV6_HEADER_BYTES } from '@/network/layers/internet/Ipv6Ingress';
import { ICMP_EXTENDED_ORIGINAL_BYTES, icmpExtensionLength, type IcmpExtensionObject } from '@/network/icmp/IcmpExtensions';

// ─── ICMP codes (RFC 792 / RFC 1812) ─────────────────────────────────

/** Destination Unreachable (Type 3) codes */
export const ICMP_UNREACH_NET = 0;
export const ICMP_UNREACH_HOST = 1;
export const ICMP_UNREACH_PROTO = 2;
export const ICMP_UNREACH_PORT = 3;
export const ICMP_UNREACH_FRAG_NEEDED = 4;
export const ICMP_UNREACH_NET_PROHIBITED = 9;
export const ICMP_UNREACH_HOST_PROHIBITED = 10;
export const ICMP_UNREACH_ADMIN_PROHIBITED = 13;

export const ICMP_REDIRECT_HOST = 1;
export const ICMP_REDIRECT_CODES: ReadonlySet<number> = new Set([0, 1, 2, 3]);

export type UnreachableCodeName =
  | 'net-unreachable' | 'host-unreachable' | 'protocol-unreachable'
  | 'port-unreachable' | 'frag-needed' | 'admin-prohibited' | 'other';

const UNREACHABLE_CODE_NAMES: Readonly<Record<number, UnreachableCodeName>> = {
  [ICMP_UNREACH_NET]: 'net-unreachable',
  [ICMP_UNREACH_HOST]: 'host-unreachable',
  [ICMP_UNREACH_PROTO]: 'protocol-unreachable',
  [ICMP_UNREACH_PORT]: 'port-unreachable',
  [ICMP_UNREACH_FRAG_NEEDED]: 'frag-needed',
  [ICMP_UNREACH_NET_PROHIBITED]: 'admin-prohibited',
  [ICMP_UNREACH_HOST_PROHIBITED]: 'admin-prohibited',
  [ICMP_UNREACH_ADMIN_PROHIBITED]: 'admin-prohibited',
};

export function unreachableCodeName(code: number | undefined): UnreachableCodeName {
  return (code === undefined ? undefined : UNREACHABLE_CODE_NAMES[code]) ?? 'other';
}

export const ICMPV6_UNREACH_NO_ROUTE = 0;
export const ICMPV6_UNREACH_ADMIN_PROHIBITED = 1;
export const ICMPV6_UNREACH_NOT_NEIGHBOUR = 2;
export const ICMPV6_UNREACH_ADDRESS = 3;
export const ICMPV6_UNREACH_PORT = 4;
export const ICMPV6_UNREACH_POLICY_FAILED = 5;
export const ICMPV6_UNREACH_REJECT_ROUTE = 6;

export interface RejectType {
  readonly name: string;
  readonly alias: string;
  readonly code: number | null;
}

export const IPTABLES_REJECT_TYPES: readonly RejectType[] = [
  { name: 'icmp-net-unreachable', alias: 'net-unreach', code: ICMP_UNREACH_NET },
  { name: 'icmp-host-unreachable', alias: 'host-unreach', code: ICMP_UNREACH_HOST },
  { name: 'icmp-proto-unreachable', alias: 'proto-unreach', code: ICMP_UNREACH_PROTO },
  { name: 'icmp-port-unreachable', alias: 'port-unreach', code: ICMP_UNREACH_PORT },
  { name: 'icmp-net-prohibited', alias: 'net-prohib', code: ICMP_UNREACH_NET_PROHIBITED },
  { name: 'icmp-host-prohibited', alias: 'host-prohib', code: ICMP_UNREACH_HOST_PROHIBITED },
  { name: 'tcp-reset', alias: 'tcp-rst', code: null },
  { name: 'icmp-admin-prohibited', alias: 'admin-prohib', code: ICMP_UNREACH_ADMIN_PROHIBITED },
];

export const IP6TABLES_REJECT_TYPES: readonly RejectType[] = [
  { name: 'icmp6-no-route', alias: 'no-route', code: ICMPV6_UNREACH_NO_ROUTE },
  { name: 'icmp6-adm-prohibited', alias: 'adm-prohibited', code: ICMPV6_UNREACH_ADMIN_PROHIBITED },
  { name: 'icmp6-addr-unreachable', alias: 'addr-unreach', code: ICMPV6_UNREACH_ADDRESS },
  { name: 'icmp6-port-unreachable', alias: 'port-unreach', code: ICMPV6_UNREACH_PORT },
  { name: 'tcp-reset', alias: 'tcp-reset', code: null },
  { name: 'icmp6-policy-fail', alias: 'policy-fail', code: ICMPV6_UNREACH_POLICY_FAILED },
  { name: 'icmp6-reject-route', alias: 'reject-route', code: ICMPV6_UNREACH_REJECT_ROUTE },
];

export function rejectTypeOf(family: 4 | 6, argument: string): RejectType | null {
  const lowered = argument.toLowerCase();
  const table = family === 6 ? IP6TABLES_REJECT_TYPES : IPTABLES_REJECT_TYPES;
  return table.find((type) => type.name.startsWith(lowered) || type.alias.startsWith(lowered)) ?? null;
}

export function answersWithTcpReset(family: 4 | 6, argument: string): boolean {
  return rejectTypeOf(family, argument)?.code === null;
}

export const ICMPV6_EXCEEDED_HOP_LIMIT = 0;
export const ICMPV6_EXCEEDED_REASSEMBLY = 1;

export const ICMPV6_PARAMPROB_HEADER_FIELD = 0;
export const ICMPV6_PARAMPROB_UNKNOWN_NEXT_HEADER = 1;
export const ICMPV6_PARAMPROB_UNKNOWN_OPTION = 2;
export const ICMPV6_PARAMPROB_INCOMPLETE_HEADER_CHAIN = 3;

const ICMPV6_UNREACHABLE_CODE_NAMES: Readonly<Record<number, UnreachableCodeName>> = {
  [ICMPV6_UNREACH_NO_ROUTE]: 'net-unreachable',
  [ICMPV6_UNREACH_ADMIN_PROHIBITED]: 'admin-prohibited',
  [ICMPV6_UNREACH_ADDRESS]: 'host-unreachable',
  [ICMPV6_UNREACH_PORT]: 'port-unreachable',
  [ICMPV6_UNREACH_POLICY_FAILED]: 'admin-prohibited',
  [ICMPV6_UNREACH_REJECT_ROUTE]: 'admin-prohibited',
};

export function icmpv6UnreachableCodeName(code: number | undefined): UnreachableCodeName {
  return (code === undefined ? undefined : ICMPV6_UNREACHABLE_CODE_NAMES[code]) ?? 'other';
}

export const PROHIBITED_UNREACH_CODES: ReadonlySet<number> = new Set([
  ICMP_UNREACH_NET_PROHIBITED,
  ICMP_UNREACH_HOST_PROHIBITED,
  ICMP_UNREACH_ADMIN_PROHIBITED,
]);

export function isHardTcpUnreachCode(code: number | undefined): boolean {
  if (code === undefined) return false;
  return code === ICMP_UNREACH_PROTO || code === ICMP_UNREACH_PORT || PROHIBITED_UNREACH_CODES.has(code);
}

const PROHIBITED_UNREACH_CODES_V6: ReadonlySet<number> = new Set([
  ICMPV6_UNREACH_ADMIN_PROHIBITED, ICMPV6_UNREACH_POLICY_FAILED, ICMPV6_UNREACH_REJECT_ROUTE,
]);

const HARD_TCP_UNREACH_CODES_V6: ReadonlySet<number> = new Set([
  ...PROHIBITED_UNREACH_CODES_V6, ICMPV6_UNREACH_PORT,
]);

export function isProhibitedUnreachCode(family: 'ipv4' | 'ipv6', code: number | undefined): boolean {
  if (code === undefined) return false;
  return (family === 'ipv6' ? PROHIBITED_UNREACH_CODES_V6 : PROHIBITED_UNREACH_CODES).has(code);
}

export type TcpIcmpErrorKind = 'destination-unreachable' | 'time-exceeded' | 'packet-too-big';
export type TcpIcmpErrorClass = 'hard' | 'soft' | 'path-mtu';

export function tcpIcmpErrorClass(
  family: 'ipv4' | 'ipv6', kind: TcpIcmpErrorKind, code: number,
): TcpIcmpErrorClass {
  if (kind === 'packet-too-big') return 'path-mtu';
  if (kind === 'time-exceeded') return 'soft';
  if (family === 'ipv6') return HARD_TCP_UNREACH_CODES_V6.has(code) ? 'hard' : 'soft';
  if (code === ICMP_UNREACH_FRAG_NEEDED) return 'path-mtu';
  return isHardTcpUnreachCode(code) ? 'hard' : 'soft';
}

export interface SocketError {
  readonly errno: Errno;
  readonly fatal: boolean;
}

const UNREACH_SOCKET_ERRORS: readonly SocketError[] = [
  { errno: 'ENETUNREACH', fatal: false },
  { errno: 'EHOSTUNREACH', fatal: false },
  { errno: 'ENOPROTOOPT', fatal: true },
  { errno: 'ECONNREFUSED', fatal: true },
  { errno: 'EMSGSIZE', fatal: true },
  { errno: 'EOPNOTSUPP', fatal: false },
  { errno: 'ENETUNREACH', fatal: true },
  { errno: 'EHOSTDOWN', fatal: true },
  { errno: 'ENONET', fatal: true },
  { errno: 'ENETUNREACH', fatal: true },
  { errno: 'EHOSTUNREACH', fatal: true },
  { errno: 'ENETUNREACH', fatal: false },
  { errno: 'EHOSTUNREACH', fatal: false },
  { errno: 'EHOSTUNREACH', fatal: true },
  { errno: 'EHOSTUNREACH', fatal: true },
  { errno: 'EHOSTUNREACH', fatal: true },
];

export function udpSocketErrorFor(icmpType: ICMPType, code: number): SocketError | null {
  if (icmpType === 'time-exceeded') return { errno: 'EHOSTUNREACH', fatal: false };
  if (icmpType !== 'destination-unreachable') return null;
  return UNREACH_SOCKET_ERRORS[code] ?? { errno: 'EHOSTUNREACH', fatal: false };
}

const UNREACH_SOCKET_ERRORS_V6: readonly SocketError[] = [
  { errno: 'ENETUNREACH', fatal: false },
  { errno: 'EACCES', fatal: true },
  { errno: 'EHOSTUNREACH', fatal: false },
  { errno: 'EHOSTUNREACH', fatal: false },
  { errno: 'ECONNREFUSED', fatal: true },
  { errno: 'EACCES', fatal: true },
  { errno: 'EACCES', fatal: true },
];

export function udpSocketErrorForV6(icmpType: ICMPv6Type, code: number): SocketError | null {
  switch (icmpType) {
    case 'destination-unreachable': return UNREACH_SOCKET_ERRORS_V6[code] ?? { errno: 'EPROTO', fatal: true };
    case 'packet-too-big': return { errno: 'EMSGSIZE', fatal: true };
    case 'time-exceeded': return { errno: 'EHOSTUNREACH', fatal: false };
    default: return null;
  }
}

/** Time Exceeded (Type 11) codes */
export const ICMP_TTL_EXPIRED_IN_TRANSIT = 0;
export const ICMP_FRAG_REASSEMBLY_TIME_EXCEEDED = 1;

/**
 * On-wire payload of an ICMP error: 8-byte ICMP header + original IP header
 * (20 bytes) + first 8 bytes of the original datagram (RFC 792).
 * With the 20-byte outer IPv4 header this yields the 56-byte total a real
 * `traceroute` reports for TIME_EXCEEDED probes.
 */
export const ICMP_ERROR_PAYLOAD_SIZE = 8 + 20 + 8;

export type ICMPErrorType = 'time-exceeded' | 'destination-unreachable' | 'redirect';

// ─── RFC 1122 §3.2.2 generation guards ──────────────────────────────

const ICMP_ERROR_TYPES: ReadonlySet<string> = new Set([
  'time-exceeded',
  'destination-unreachable',
  'redirect',
]);

/** True if the packet itself carries an ICMP error message. */
export function isICMPErrorMessage(pkt: IPv4Packet): boolean {
  if (pkt.protocol !== IP_PROTO_ICMP) return false;
  const icmp = pkt.payload as ICMPPacket;
  return !!icmp && icmp.type === 'icmp' && ICMP_ERROR_TYPES.has(icmp.icmpType);
}

function isUnicastSource(ip: IPAddress): boolean {
  const octets = ip.getOctets();
  if (octets[0] === 0) return false;    // 0.0.0.0/8 — unspecified ("this network")
  if (octets[0] >= 224) return false;   // 224/4 multicast, 240/4 reserved, 255.255.255.255
  return true;
}

function isMulticastOrLimitedBroadcast(ip: IPAddress): boolean {
  return ip.getOctets()[0] >= 224;
}

/**
 * RFC 1122 §3.2.2: an ICMP error message MUST NOT be sent in response to
 *  - another ICMP error message (prevents error storms),
 *  - a non-initial fragment,
 *  - a packet destined to an IP multicast/broadcast address,
 *  - a packet whose source address is not a valid unicast address.
 *
 * Subnet-directed broadcast cannot be detected here without the destination
 * subnet mask; callers that know the mask must check `isBroadcastFor()`
 * themselves before invoking the error path.
 */
export function mayGenerateICMPError(offendingPkt: IPv4Packet): boolean {
  if (isICMPErrorMessage(offendingPkt)) return false;
  if (offendingPkt.fragmentOffset !== 0) return false;
  if (isMulticastOrLimitedBroadcast(offendingPkt.destinationIP)) return false;
  if (!isUnicastSource(offendingPkt.sourceIP)) return false;
  return true;
}

const ICMPV6_ERROR_TYPES: ReadonlySet<ICMPv6Type> = new Set<ICMPv6Type>([
  'destination-unreachable', 'packet-too-big', 'time-exceeded', 'parameter-problem',
]);

const ICMPV6_ERROR_HEADER_BYTES = 8;
export const IPV6_MINIMUM_MTU = 1280;

export function icmpv6ErrorLength(invoking: IPv6Packet): number {
  return Math.min(ICMPV6_ERROR_HEADER_BYTES + IPV6_HEADER_BYTES + invoking.payloadLength, IPV6_MINIMUM_MTU - IPV6_HEADER_BYTES);
}

export type Icmp6ErrorKind = 'destination-unreachable' | 'packet-too-big' | 'time-exceeded' | 'parameter-problem';

export interface Icmp6ErrorReport {
  readonly from: string;
  readonly type: Icmp6ErrorKind;
  readonly code: number;
  readonly mtu?: number;
  readonly pointer?: number;
}

export function icmp6ReportOf(icmpv6: ICMPv6Packet, from: string): Icmp6ErrorReport | null {
  if (!ICMPV6_ERROR_TYPES.has(icmpv6.icmpType)) return null;
  return {
    from,
    type: icmpv6.icmpType as Icmp6ErrorKind,
    code: icmpv6.code,
    ...(icmpv6.mtu === undefined ? {} : { mtu: icmpv6.mtu }),
    ...(icmpv6.pointer === undefined ? {} : { pointer: icmpv6.pointer }),
  };
}

export function isICMPv6ErrorMessage(pkt: IPv6Packet): boolean {
  if (pkt.nextHeader !== IP_PROTO_ICMPV6) return false;
  const icmp = pkt.payload as ICMPv6Packet | undefined;
  return !!icmp && icmp.type === 'icmpv6' && ICMPV6_ERROR_TYPES.has(icmp.icmpType);
}

/**
 * RFC 4443 §2.4 (e) — the IPv6 twin of {@link mayGenerateICMPError}. An
 * error is never a reply to another error, never answers a packet sent
 * to a group, and never goes to a source that does not name one node.
 * Packet Too Big is the exception the RFC carves out of the group rule,
 * because Path MTU Discovery would otherwise be impossible on a
 * multicast path.
 */
export function mayGenerateICMPv6Error(
  offendingPkt: IPv6Packet, errorType: ICMPv6Type,
): boolean {
  if (isICMPv6ErrorMessage(offendingPkt)) return false;
  if (offendingPkt.destinationIP.isMulticast() && errorType !== 'packet-too-big') return false;
  const source = offendingPkt.sourceIP;
  if (source.isUnspecified() || source.isMulticast()) return false;
  return true;
}

// ─── Error packet construction ───────────────────────────────────────

export interface ICMPErrorOptions {
  /** RFC 1191 §4: Next-Hop MTU for Fragmentation Needed (Type 3, Code 4). */
  nextHopMTU?: number;
  gateway?: IPAddress;
  quote?: IcmpErrorQuote;
  extensions?: readonly IcmpExtensionObject[];
}

export interface IcmpErrorQuote {
  maxOriginalBytes: number | null;
  tosFor(offendingPkt: IPv4Packet): number;
  dontFragment: boolean;
}

export const RFC792_ICMP_ERROR_QUOTE: IcmpErrorQuote = {
  maxOriginalBytes: null, tosFor: () => 0, dontFragment: true,
};

const LINUX_ICMP_ROOM = 576 - 20 - 8;
const IPTOS_PREC_INTERNETCONTROL = 0xc0;
const RT_TOS_MASK = 0x1e;

export const LINUX_ICMP_ERROR_QUOTE: IcmpErrorQuote = {
  maxOriginalBytes: LINUX_ICMP_ROOM,
  tosFor: (offendingPkt) => (offendingPkt.tos & RT_TOS_MASK) | IPTOS_PREC_INTERNETCONTROL,
  dontFragment: false,
};

function quotedPayloadSize(offendingPkt: IPv4Packet, quote: IcmpErrorQuote): number {
  if (quote.maxOriginalBytes === null) return ICMP_ERROR_PAYLOAD_SIZE;
  return 8 + Math.min(offendingPkt.totalLength, quote.maxOriginalBytes);
}

/**
 * Build an ICMP error datagram addressed to the source of the offending
 * packet. Callers are responsible for checking `mayGenerateICMPError()`
 * first and for routing/transmitting the result.
 */
export function buildICMPError(
  sourceIP: IPAddress,
  offendingPkt: IPv4Packet,
  icmpType: ICMPErrorType,
  code: number,
  ttl: number,
  options: ICMPErrorOptions = {},
): IPv4Packet {
  const icmpError: ICMPPacket = {
    type: 'icmp',
    icmpType,
    code,
    id: 0,
    sequence: 0,
    dataSize: 0,
    mtu: (icmpType === 'destination-unreachable' && code === ICMP_UNREACH_FRAG_NEEDED)
      ? options.nextHopMTU
      : undefined,
    gateway: icmpType === 'redirect' ? options.gateway : undefined,
    // Simulator-level reference to the offending packet: receivers correlate
    // echo failures (ping/traceroute) and IPsec PMTU discovery through it.
    originalPacket: offendingPkt,
    ...(options.extensions ? { extensions: options.extensions } : {}),
  };

  const quote = options.quote ?? RFC792_ICMP_ERROR_QUOTE;
  return createIPv4Packet(
    sourceIP,
    offendingPkt.sourceIP,
    IP_PROTO_ICMP,
    ttl,
    icmpError,
    options.extensions ? 8 + ICMP_EXTENDED_ORIGINAL_BYTES + icmpExtensionLength(options.extensions) : quotedPayloadSize(offendingPkt, quote),
    { tos: quote.tosFor(offendingPkt), flags: quote.dontFragment ? 0b010 : 0 },
  );
}
