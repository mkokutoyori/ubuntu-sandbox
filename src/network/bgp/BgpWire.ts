import { uint32ToIp } from '@/network/core/ip';
import { ipv6TextOfBytes, ipv6TextToBytes } from '@/network/core/Ipv6Arithmetic';
import { ipv4ToBytes, u16, u24, u32 } from '@/network/core/WireBytes';
import { BGP_ORIGINS, type BgpOrigin } from './attributes';
import {
  AFI_IPV4, AFI_IPV6, AFI_L2VPN, SAFI_UNICAST, SAFI_MPLS_VPN, SAFI_VPLS, SAFI_EVPN, BGP_ERROR, BGP_HEADER_ERROR, BGP_UPDATE_ERROR,
  type BgpAddressFamily, type BgpAggregator, type BgpLayer2Info, type BgpMessage, type BgpNlri, type BgpOpenMessage, type BgpPathAttributes, BgpReflectionTrace,
  type BgpEvpnRoute, type BgpUpdateMessage, type BgpVpnv4Nlri, type BgpVpnv4Withdrawal, type BgpVplsNlri,
} from './messages';

const MARKER_BYTES = 16;
const HEADER_BYTES = 19;
const MAX_MESSAGE_BYTES = 4096;
const TYPE_OPEN = 1;
const TYPE_UPDATE = 2;
const TYPE_NOTIFICATION = 3;
const TYPE_KEEPALIVE = 4;
const TYPE_ROUTE_REFRESH = 5;
const AS_TRANS = 23456;
const PARAMETER_CAPABILITIES = 2;
const CAPABILITY_MULTIPROTOCOL = 1;
const CAPABILITY_ROUTE_REFRESH = 2;
const CAPABILITY_GRACEFUL_RESTART = 64;
const CAPABILITY_FOUR_OCTET_AS = 65;
const RESTART_TIME_MASK = 0x0fff;
const GRACEFUL_RESTART_FORWARDING_PRESERVED = 0x80;
const MAX_TWO_OCTET_AS = 65535;

const ATTR_ORIGIN = 1;
const ATTR_AS_PATH = 2;
const ATTR_NEXT_HOP = 3;
const ATTR_MED = 4;
const ATTR_LOCAL_PREF = 5;
const ATTR_ORIGINATOR_ID = 9;
const ATTR_CLUSTER_LIST = 10;
const CLUSTER_ID_BYTES = 4;
const ATTR_ATOMIC_AGGREGATE = 6;
const ATTR_AGGREGATOR = 7;
const ATTR_COMMUNITIES = 8;
const ATTR_MP_REACH = 14;
const ATTR_MP_UNREACH = 15;
const ATTR_EXTENDED_COMMUNITIES = 16;
const FLAG_OPTIONAL = 0x80;
const FLAG_TRANSITIVE = 0x40;
const FLAG_EXTENDED_LENGTH = 0x10;
const FLAGS_WELL_KNOWN = FLAG_TRANSITIVE;
const FLAGS_OPTIONAL_NON_TRANSITIVE = FLAG_OPTIONAL;
const FLAGS_OPTIONAL_TRANSITIVE = FLAG_OPTIONAL | FLAG_TRANSITIVE;
const AS_SET = 1;
const AS_SEQUENCE = 2;
const AS_CONFED_SEQUENCE = 3;
const AS_CONFED_SET = 4;
const MAX_SEGMENT_ASNS = 255;
const LABEL_SHIFT = 4;
const LABEL_BOTTOM_OF_STACK = 1;
const LABEL_WITHDRAWN = 0x800000;
const VPLS_NLRI_BYTES = 17;
const RD_BYTES = 8;
const EXTENDED_SUBTYPE_ROUTE_TARGET = 0x02;
const EXTENDED_SUBTYPE_ROUTE_ORIGIN = 0x03;
const EXTENDED_LAYER2_INFO = 0x800a;
const EXTENDED_ENCAPSULATION = 0x030c;
const EXTENDED_ROUTER_MAC = 0x0603;
const EXTENDED_MAC_MOBILITY = 0x0600;
const ENCAPSULATION_VXLAN = 8;
const EVPN_MAC_ADVERTISEMENT = 2;
const EVPN_INCLUSIVE_MULTICAST = 3;
const EVPN_IP_PREFIX = 5;
const ESI_BYTES = 10;
const MAC_BYTES = 6;
const IPV6_BYTES = 16;
const IPV6_BITS = 128;
const LAYER2_CONTROL_WORD = 0x02;
const LAYER2_SEQUENCED = 0x01;

const WELL_KNOWN_COMMUNITIES: Readonly<Record<string, number>> = {
  internet: 0x00000000, 'no-export': 0xffffff01, 'no-advertise': 0xffffff02, 'local-as': 0xffffff03,
};
const WELL_KNOWN_BY_VALUE: ReadonlyMap<number, string> = new Map(Object.entries(WELL_KNOWN_COMMUNITIES).map(([name, value]) => [value, name]));

export class BgpWireError extends Error {
  constructor(readonly code: number, readonly subcode: number, message: string) {
    super(message);
  }
}

function bytesOfText(text: string): number[] {
  return Array.from(text, (char) => char.charCodeAt(0) & 0xff);
}

function textOfBytes(bytes: readonly number[]): string {
  return String.fromCharCode(...bytes);
}

function prefixBytes(network: string, prefixLength: number): number[] {
  return [prefixLength, ...ipv4ToBytes(network).slice(0, Math.ceil(prefixLength / 8))];
}

function routeDistinguisher(text: string): number[] {
  const [left, right] = text.split(':');
  const number = parseInt(right, 10);
  if (left.includes('.')) return [0, 1, ...ipv4ToBytes(left), ...u16(number)];
  const asn = parseInt(left, 10);
  return asn > MAX_TWO_OCTET_AS ? [0, 2, ...u32(asn), ...u16(number)] : [0, 0, ...u16(asn), ...u32(number)];
}

function routeDistinguisherText(bytes: readonly number[], at: number): string {
  const type = bytes[at + 1];
  if (type === 0) return `${read16(bytes, at + 2)}:${read32(bytes, at + 4)}`;
  if (type === 1) return `${uint32ToIp(read32(bytes, at + 2))}:${read16(bytes, at + 6)}`;
  return `${read32(bytes, at + 2)}:${read16(bytes, at + 6)}`;
}

function communityValue(text: string): number | null {
  const known = WELL_KNOWN_COMMUNITIES[text.toLowerCase()];
  if (known !== undefined) return known;
  const match = /^(\d+):(\d+)$/.exec(text);
  return match === null ? null : (((parseInt(match[1], 10) & 0xffff) << 16) | (parseInt(match[2], 10) & 0xffff)) >>> 0;
}

function communityText(value: number): string {
  return WELL_KNOWN_BY_VALUE.get(value) ?? `${value >>> 16}:${value & 0xffff}`;
}

function extendedCommunity(kind: string, value: string): number[] {
  const subtype = kind === 'SoO' ? EXTENDED_SUBTYPE_ROUTE_ORIGIN : EXTENDED_SUBTYPE_ROUTE_TARGET;
  const [left, right] = value.split(':');
  const number = parseInt(right, 10);
  if (left.includes('.')) return [0x01, subtype, ...ipv4ToBytes(left), ...u16(number)];
  const asn = parseInt(left, 10);
  return asn > MAX_TWO_OCTET_AS ? [0x02, subtype, ...u32(asn), ...u16(number)] : [0x00, subtype, ...u16(asn), ...u32(number)];
}

function extendedCommunityOf(text: string): number[] {
  const separator = text.indexOf(':');
  const kind = text.slice(0, separator);
  if (kind !== 'RT' && kind !== 'SoO') throw new BgpWireError(BGP_ERROR.UPDATE_MESSAGE, BGP_UPDATE_ERROR.OPTIONAL_ATTRIBUTE_ERROR, `no wire form for the extended community ${text}`);
  return extendedCommunity(kind, text.slice(separator + 1));
}

function extendedCommunityText(bytes: readonly number[], at: number): string | null {
  const type = bytes[at];
  const subtype = bytes[at + 1];
  const kind = subtype === EXTENDED_SUBTYPE_ROUTE_TARGET ? 'RT' : subtype === EXTENDED_SUBTYPE_ROUTE_ORIGIN ? 'SoO' : null;
  if (kind === null) return null;
  if (type === 0x00) return `${kind}:${read16(bytes, at + 2)}:${read32(bytes, at + 4)}`;
  if (type === 0x01) return `${kind}:${uint32ToIp(read32(bytes, at + 2))}:${read16(bytes, at + 6)}`;
  if (type === 0x02) return `${kind}:${read32(bytes, at + 2)}:${read16(bytes, at + 6)}`;
  return null;
}

function read16(bytes: readonly number[], at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

function read24(bytes: readonly number[], at: number): number {
  return (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
}

function read32(bytes: readonly number[], at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

function attribute(flags: number, type: number, value: readonly number[]): [number, number[]] {
  const long = value.length > 255;
  return [type, [long ? flags | FLAG_EXTENDED_LENGTH : flags, type, ...(long ? u16(value.length) : [value.length]), ...value]];
}

function asPathBytes(asPath: readonly number[], asSet: readonly number[] = [], confederationPath: readonly number[] = []): number[] {
  const segments: number[] = [];
  for (const [type, asns] of [[AS_CONFED_SEQUENCE, confederationPath], [AS_SEQUENCE, asPath]] as const) {
    for (let at = 0; at < asns.length; at += MAX_SEGMENT_ASNS) {
      const chunk = asns.slice(at, at + MAX_SEGMENT_ASNS);
      segments.push(type, chunk.length, ...chunk.flatMap(u32));
    }
  }
  if (asSet.length > 0) segments.push(AS_SET, asSet.length, ...asSet.flatMap(u32));
  return segments;
}

function commonAttributes(origin: BgpOrigin, asPath: readonly number[], med: number | undefined, localPref: number | undefined, asSet?: readonly number[], confederationPath?: readonly number[]): Array<[number, number[]]> {
  return [
    attribute(FLAGS_WELL_KNOWN, ATTR_ORIGIN, [BGP_ORIGINS.indexOf(origin)]),
    attribute(FLAGS_WELL_KNOWN, ATTR_AS_PATH, asPathBytes(asPath, asSet, confederationPath)),
    ...(med === undefined ? [] : [attribute(FLAGS_OPTIONAL_NON_TRANSITIVE, ATTR_MED, u32(med))]),
    ...(localPref === undefined ? [] : [attribute(FLAGS_WELL_KNOWN, ATTR_LOCAL_PREF, u32(localPref))]),
  ];
}

function nlriBytes(nlri: readonly BgpNlri[]): number[] {
  return nlri.flatMap((entry) => prefixBytes(entry.network, entry.prefixLength));
}

function vpnv4Nlri(entry: BgpVpnv4Nlri): number[] {
  const prefix = ipv4ToBytes(entry.network).slice(0, Math.ceil(entry.prefixLength / 8));
  return [24 + 8 * 8 + entry.prefixLength, ...u24((entry.label << LABEL_SHIFT) | LABEL_BOTTOM_OF_STACK), ...routeDistinguisher(entry.rd), ...prefix];
}

function vpnv4Withdrawal(entry: BgpVpnv4Withdrawal): number[] {
  const prefix = ipv4ToBytes(entry.network).slice(0, Math.ceil(entry.prefixLength / 8));
  return [24 + 8 * 8 + entry.prefixLength, ...u24(LABEL_WITHDRAWN), ...routeDistinguisher(entry.rd), ...prefix];
}

function vplsNlri(entry: BgpVplsNlri): number[] {
  return [...u16(VPLS_NLRI_BYTES), ...routeDistinguisher(entry.rd), ...u16(entry.veId), ...u16(entry.veBlockOffset), ...u16(entry.veBlockSize), ...u24((entry.labelBase << LABEL_SHIFT) | LABEL_BOTTOM_OF_STACK)];
}

function hexBytes(text: string): number[] {
  return text.split(':').map((part) => parseInt(part, 16));
}

function hexText(bytes: readonly number[], at: number, count: number): string {
  return bytes.slice(at, at + count).map((value) => value.toString(16).padStart(2, '0')).join(':');
}

function evpnLabel(vni: number): number[] {
  return u24(vni);
}

function evpnRoute(route: BgpEvpnRoute): number[] {
  if (route.routeType === EVPN_MAC_ADVERTISEMENT) {
    const ip = route.ip === undefined ? [0] : [32, ...ipv4ToBytes(route.ip)];
    const body = [
      ...routeDistinguisher(route.rd), ...hexBytes(route.esi), ...u32(route.ethernetTag),
      48, ...hexBytes(route.mac), ...ip, ...route.labels.flatMap(evpnLabel),
    ];
    return [EVPN_MAC_ADVERTISEMENT, body.length, ...body];
  }
  if (route.routeType === EVPN_INCLUSIVE_MULTICAST) {
    const body = [...routeDistinguisher(route.rd), ...u32(route.ethernetTag), 32, ...ipv4ToBytes(route.originatorIp)];
    return [EVPN_INCLUSIVE_MULTICAST, body.length, ...body];
  }
  const body = [
    ...routeDistinguisher(route.rd), ...hexBytes(route.esi), ...u32(route.ethernetTag),
    route.prefixLength, ...ipv4ToBytes(route.network), ...ipv4ToBytes(route.gatewayIp), ...evpnLabel(route.label),
  ];
  return [EVPN_IP_PREFIX, body.length, ...body];
}

function evpnExtendedCommunities(routeTargets: readonly string[], routerMac: string | undefined, macMobilitySequence: number | undefined): number[] {
  return [
    ...routeTargets.flatMap((target) => extendedCommunity('RT', target)),
    ...u16(EXTENDED_ENCAPSULATION), 0, 0, 0, 0, 0, ENCAPSULATION_VXLAN,
    ...(routerMac === undefined ? [] : [...u16(EXTENDED_ROUTER_MAC), ...hexBytes(routerMac)]),
    ...(macMobilitySequence === undefined ? [] : [...u16(EXTENDED_MAC_MOBILITY), 0, 0, ...u32(macMobilitySequence)]),
  ];
}

function layer2Info(info: BgpLayer2Info): number[] {
  const flags = (info.controlWord ? LAYER2_CONTROL_WORD : 0) | (info.sequenced ? LAYER2_SEQUENCED : 0);
  return [...u16(EXTENDED_LAYER2_INFO), info.encapsulationType, flags, ...u16(info.mtu), 0, 0];
}

function mpReach(afi: number, safi: number, nextHop: readonly number[], nlri: readonly number[]): [number, number[]] {
  return attribute(FLAGS_OPTIONAL_NON_TRANSITIVE, ATTR_MP_REACH, [...u16(afi), safi, nextHop.length, ...nextHop, 0, ...nlri]);
}

function mpUnreach(afi: number, safi: number, nlri: readonly number[]): [number, number[]] {
  return attribute(FLAGS_OPTIONAL_NON_TRANSITIVE, ATTR_MP_UNREACH, [...u16(afi), safi, ...nlri]);
}

function reflectionAttributes({ originatorId, clusterList }: BgpReflectionTrace): Array<[number, number[]]> {
  return [
    ...(originatorId === undefined ? [] : [attribute(FLAGS_OPTIONAL_NON_TRANSITIVE, ATTR_ORIGINATOR_ID, ipv4ToBytes(originatorId))]),
    ...(clusterList === undefined || clusterList.length === 0 ? [] : [attribute(FLAGS_OPTIONAL_NON_TRANSITIVE, ATTR_CLUSTER_LIST, clusterList.flatMap(ipv4ToBytes))]),
  ];
}

function pathAttributes(attrs: BgpPathAttributes): Array<[number, number[]]> {
  const entries: Array<[number, number[]]> = [...commonAttributes(attrs.origin, attrs.asPath, attrs.med, attrs.localPref, attrs.asSet, attrs.confederationPath)];
    if (attrs.atomicAggregate === true) entries.push(attribute(FLAGS_WELL_KNOWN, ATTR_ATOMIC_AGGREGATE, []));
    if (attrs.aggregator !== undefined) entries.push(attribute(FLAGS_OPTIONAL_TRANSITIVE, ATTR_AGGREGATOR, [...u32(attrs.aggregator.asn), ...ipv4ToBytes(attrs.aggregator.routerId)]));
    const communities = (attrs.communities ?? []).map(communityValue).filter((value): value is number => value !== null);
    if (communities.length > 0) entries.push(attribute(FLAGS_OPTIONAL_TRANSITIVE, ATTR_COMMUNITIES, communities.flatMap(u32)));
  entries.push(...reflectionAttributes(attrs));
  return entries;
}

const ipv6Nlri = ({ network, prefixLength }: BgpNlri): number[] => [prefixLength, ...ipv6TextToBytes(network).slice(0, Math.ceil(prefixLength / 8))];

function updateAttributes(update: BgpUpdateMessage): Array<[number, number[]]> {
  const entries: Array<[number, number[]]> = [];
  if (update.attributes !== undefined) entries.push(...pathAttributes(update.attributes), attribute(FLAGS_WELL_KNOWN, ATTR_NEXT_HOP, ipv4ToBytes(update.attributes.nextHop)));
  if (update.ipv6Reach !== undefined) {
    const { attributes, linkLocalNextHop, nlri } = update.ipv6Reach;
    entries.push(...pathAttributes(attributes), mpReach(AFI_IPV6, SAFI_UNICAST, [attributes.nextHop, ...(linkLocalNextHop === undefined ? [] : [linkLocalNextHop])].flatMap(ipv6TextToBytes), nlri.flatMap(ipv6Nlri)));
  }
  if (update.ipv6Unreach !== undefined) entries.push(mpUnreach(AFI_IPV6, SAFI_UNICAST, update.ipv6Unreach.nlri.flatMap(ipv6Nlri)));
  const reach = update.mpReach;
  if (reach !== undefined) {
    entries.push(...commonAttributes(reach.attributes.origin, reach.attributes.asPath, reach.attributes.med, reach.attributes.localPref, undefined, reach.attributes.confederationPath), ...reflectionAttributes(reach.attributes));
    if (reach.attributes.extendedCommunities.length > 0) entries.push(attribute(FLAGS_OPTIONAL_TRANSITIVE, ATTR_EXTENDED_COMMUNITIES, reach.attributes.extendedCommunities.flatMap(extendedCommunityOf)));
    entries.push(mpReach(reach.afi, reach.safi, [...new Array<number>(RD_BYTES).fill(0), ...ipv4ToBytes(reach.nextHop)], reach.nlri.flatMap(vpnv4Nlri)));
  }
  if (update.mpUnreach !== undefined) entries.push(mpUnreach(update.mpUnreach.afi, update.mpUnreach.safi, update.mpUnreach.nlri.flatMap(vpnv4Withdrawal)));
  const vpls = update.vplsReach;
  if (vpls !== undefined) {
    entries.push(...commonAttributes(vpls.attributes.origin, vpls.attributes.asPath, undefined, vpls.attributes.localPref));
    entries.push(attribute(FLAGS_OPTIONAL_TRANSITIVE, ATTR_EXTENDED_COMMUNITIES, [...vpls.attributes.routeTargets.flatMap((target) => extendedCommunity('RT', target)), ...layer2Info(vpls.attributes.layer2Info)]));
    entries.push(mpReach(AFI_L2VPN, SAFI_VPLS, ipv4ToBytes(vpls.nextHop), vpls.nlri.flatMap(vplsNlri)));
  }
  if (update.vplsUnreach !== undefined) entries.push(mpUnreach(AFI_L2VPN, SAFI_VPLS, update.vplsUnreach.nlri.flatMap(vplsNlri)));
  const evpn = update.evpnReach;
  if (evpn !== undefined) {
    entries.push(...commonAttributes(evpn.attributes.origin, evpn.attributes.asPath, undefined, evpn.attributes.localPref, undefined, evpn.attributes.confederationPath), ...reflectionAttributes(evpn.attributes));
    entries.push(attribute(FLAGS_OPTIONAL_TRANSITIVE, ATTR_EXTENDED_COMMUNITIES, evpnExtendedCommunities(evpn.attributes.routeTargets, evpn.attributes.routerMac, evpn.attributes.macMobilitySequence)));
    entries.push(mpReach(AFI_L2VPN, SAFI_EVPN, ipv4ToBytes(evpn.nextHop), evpn.routes.flatMap(evpnRoute)));
  }
  if (update.evpnUnreach !== undefined) entries.push(mpUnreach(AFI_L2VPN, SAFI_EVPN, update.evpnUnreach.routes.flatMap(evpnRoute)));
  return entries.sort((left, right) => left[0] - right[0]);
}

function gracefulRestartCapability(restartTimeSec: number): number[] {
  const value = [...u16(restartTimeSec & RESTART_TIME_MASK), ...u16(AFI_IPV4), 1, GRACEFUL_RESTART_FORWARDING_PRESERVED];
  return [CAPABILITY_GRACEFUL_RESTART, value.length, ...value];
}

function openBody(open: BgpOpenMessage): number[] {
  const capabilities = [
    ...(open.capabilities?.multiprotocol ?? []).map((family) => [CAPABILITY_MULTIPROTOCOL, 4, ...u16(family.afi), 0, family.safi]),
    ...(open.capabilities?.routeRefresh === true ? [[CAPABILITY_ROUTE_REFRESH, 0]] : []),
    ...(open.capabilities?.gracefulRestartSec === undefined ? [] : [gracefulRestartCapability(open.capabilities.gracefulRestartSec)]),
    [CAPABILITY_FOUR_OCTET_AS, 4, ...u32(open.asn)],
  ];
  const parameters = capabilities.flatMap((capability) => [PARAMETER_CAPABILITIES, capability.length, ...capability]);
  return [open.version, ...u16(open.asn > MAX_TWO_OCTET_AS ? AS_TRANS : open.asn), ...u16(open.holdTimeSec), ...ipv4ToBytes(open.bgpIdentifier), parameters.length, ...parameters];
}

function updateBody(update: BgpUpdateMessage): number[] {
  const withdrawn = nlriBytes(update.withdrawn);
  const attributes = updateAttributes(update).flatMap(([, bytes]) => bytes);
  return [...u16(withdrawn.length), ...withdrawn, ...u16(attributes.length), ...attributes, ...nlriBytes(update.announced)];
}

export function encodeBgpMessage(message: BgpMessage): Uint8Array {
  let type = TYPE_KEEPALIVE;
  let body: number[] = [];
  if (message.message === 'open') {
    type = TYPE_OPEN;
    body = openBody(message);
  } else if (message.message === 'update') {
    type = TYPE_UPDATE;
    body = updateBody(message);
  } else if (message.message === 'route-refresh') {
    type = TYPE_ROUTE_REFRESH;
    body = [...u16(message.afi), 0, message.safi];
  } else if (message.message === 'notification') {
    type = TYPE_NOTIFICATION;
    body = [message.errorCode, message.errorSubcode, ...bytesOfText(message.data ?? '')];
  }
  return Uint8Array.from([...new Array<number>(MARKER_BYTES).fill(0xff), ...u16(HEADER_BYTES + body.length), type, ...body]);
}

function malformed(subcode: number, text: string): BgpWireError {
  return new BgpWireError(BGP_ERROR.UPDATE_MESSAGE, subcode, text);
}

function decodeOpen(body: readonly number[]): BgpOpenMessage {
  if (body.length < 10) throw new BgpWireError(BGP_ERROR.OPEN_MESSAGE, 0, 'OPEN shorter than its fixed part');
  let asn = read16(body, 1);
  const multiprotocol: BgpAddressFamily[] = [];
  let gracefulRestartSec: number | undefined;
  let routeRefresh = false;
  const parametersEnd = 10 + body[9];
  let at = 10;
  while (at + 2 <= parametersEnd) {
    const type = body[at];
    const length = body[at + 1];
    if (type === PARAMETER_CAPABILITIES) {
      let cursor = at + 2;
      while (cursor + 2 <= at + 2 + length) {
        const code = body[cursor];
        const size = body[cursor + 1];
        if (code === CAPABILITY_MULTIPROTOCOL && size === 4) multiprotocol.push({ afi: read16(body, cursor + 2), safi: body[cursor + 5] });
        if (code === CAPABILITY_GRACEFUL_RESTART && size >= 2) gracefulRestartSec = read16(body, cursor + 2) & RESTART_TIME_MASK;
        if (code === CAPABILITY_ROUTE_REFRESH) routeRefresh = true;
        if (code === CAPABILITY_FOUR_OCTET_AS && size === 4) asn = read32(body, cursor + 2);
        cursor += 2 + size;
      }
    }
    at += 2 + length;
  }
  return {
    type: 'bgp', message: 'open', version: body[0], asn, holdTimeSec: read16(body, 3), bgpIdentifier: uint32ToIp(read32(body, 5)),
    ...(multiprotocol.length > 0 || gracefulRestartSec !== undefined || routeRefresh
      ? { capabilities: { multiprotocol, ...(gracefulRestartSec === undefined ? {} : { gracefulRestartSec }), ...(routeRefresh ? { routeRefresh } : {}) } } : {}),
  };
}

function decodePrefixes(bytes: readonly number[], start: number, end: number): BgpNlri[] {
  const entries: BgpNlri[] = [];
  let at = start;
  while (at < end) {
    const prefixLength = bytes[at];
    const size = Math.ceil(prefixLength / 8);
    if (prefixLength > 32 || at + 1 + size > end) throw malformed(BGP_UPDATE_ERROR.INVALID_NETWORK_FIELD, 'prefix past the end of the NLRI');
    const octets = [0, 0, 0, 0];
    for (let index = 0; index < size; index++) octets[index] = bytes[at + 1 + index];
    entries.push({ network: octets.join('.'), prefixLength });
    at += 1 + size;
  }
  return entries;
}

function decodeAsPath(value: readonly number[]): { readonly asPath: number[]; readonly asSet: number[]; readonly confederationPath: number[] } {
  const asPath: number[] = [];
  const confederationPath: number[] = [];
  const asSet: number[] = [];
  let at = 0;
  while (at < value.length) {
    const count = value[at + 1];
    if (at + 2 + count * 4 > value.length) throw malformed(BGP_UPDATE_ERROR.MALFORMED_AS_PATH, 'AS_PATH segment past the end of the attribute');
    const segment = value[at] === AS_SET ? asSet : value[at] === AS_CONFED_SEQUENCE || value[at] === AS_CONFED_SET ? confederationPath : asPath;
    for (let index = 0; index < count; index++) segment.push(read32(value, at + 2 + index * 4));
    at += 2 + count * 4;
  }
  return { asPath, asSet, confederationPath };
}

interface DecodedAttributes {
  origin?: BgpOrigin;
  asPath: number[];
  asSet: number[];
  confederationPath: number[];
  atomicAggregate?: true;
  aggregator?: BgpAggregator;
  nextHop?: string;
  med?: number;
  localPref?: number;
  originatorId?: string;
  clusterList?: string[];
  communities: string[];
  extended: number[][];
  layer2?: BgpLayer2Info;
  reach?: { afi: number; safi: number; nextHop: number[]; nlri: number[] };
  unreach?: { afi: number; safi: number; nlri: number[] };
}

function decodeAttributes(bytes: readonly number[], start: number, end: number): DecodedAttributes {
  const decoded: DecodedAttributes = { asPath: [], asSet: [], confederationPath: [], communities: [], extended: [] };
  let at = start;
  while (at < end) {
    if (at + 3 > end) throw malformed(BGP_UPDATE_ERROR.MALFORMED_ATTRIBUTE_LIST, 'attribute header past the end of the list');
    const flags = bytes[at];
    const type = bytes[at + 1];
    const long = (flags & FLAG_EXTENDED_LENGTH) !== 0;
    const length = long ? read16(bytes, at + 2) : bytes[at + 2];
    const valueAt = at + (long ? 4 : 3);
    if (valueAt + length > end) throw malformed(BGP_UPDATE_ERROR.ATTRIBUTE_LENGTH_ERROR, 'attribute value past the end of the list');
    const value = bytes.slice(valueAt, valueAt + length);
    if (type === ATTR_ORIGIN) decoded.origin = BGP_ORIGINS[value[0]];
    else if (type === ATTR_AS_PATH) Object.assign(decoded, decodeAsPath(value));
    else if (type === ATTR_ATOMIC_AGGREGATE) decoded.atomicAggregate = true;
    else if (type === ATTR_AGGREGATOR) decoded.aggregator = { asn: read32(value, 0), routerId: uint32ToIp(read32(value, 4)) };
    else if (type === ATTR_NEXT_HOP) decoded.nextHop = uint32ToIp(read32(value, 0));
    else if (type === ATTR_MED) decoded.med = read32(value, 0);
    else if (type === ATTR_LOCAL_PREF) decoded.localPref = read32(value, 0);
    else if (type === ATTR_ORIGINATOR_ID) decoded.originatorId = uint32ToIp(read32(value, 0));
    else if (type === ATTR_CLUSTER_LIST) decoded.clusterList = Array.from({ length: Math.floor(value.length / CLUSTER_ID_BYTES) }, (_, index) => uint32ToIp(read32(value, index * CLUSTER_ID_BYTES)));
    else if (type === ATTR_COMMUNITIES) for (let index = 0; index + 4 <= value.length; index += 4) decoded.communities.push(communityText(read32(value, index)));
    else if (type === ATTR_EXTENDED_COMMUNITIES) for (let index = 0; index + 8 <= value.length; index += 8) decoded.extended.push(value.slice(index, index + 8));
    else if (type === ATTR_MP_REACH) decoded.reach = { afi: read16(value, 0), safi: value[2], nextHop: value.slice(4, 4 + value[3]), nlri: value.slice(5 + value[3]) };
    else if (type === ATTR_MP_UNREACH) decoded.unreach = { afi: read16(value, 0), safi: value[2], nlri: value.slice(3) };
    at = valueAt + length;
  }
  return decoded;
}

function decodeVpnv4(nlri: readonly number[]): Array<BgpVpnv4Nlri | BgpVpnv4Withdrawal> {
  const entries: Array<BgpVpnv4Nlri | BgpVpnv4Withdrawal> = [];
  let at = 0;
  while (at < nlri.length) {
    const bits = nlri[at];
    const prefixLength = bits - 24 - 64;
    const size = Math.ceil(prefixLength / 8);
    if (prefixLength < 0 || prefixLength > 32 || at + 1 + 11 + size > nlri.length) throw malformed(BGP_UPDATE_ERROR.OPTIONAL_ATTRIBUTE_ERROR, 'VPNv4 NLRI past the end of the attribute');
    const label = read24(nlri, at + 1);
    const octets = [0, 0, 0, 0];
    for (let index = 0; index < size; index++) octets[index] = nlri[at + 12 + index];
    const base = { rd: routeDistinguisherText(nlri, at + 4), network: octets.join('.'), prefixLength };
    entries.push(label === LABEL_WITHDRAWN ? base : { ...base, label: label >> LABEL_SHIFT });
    at += 1 + 11 + size;
  }
  return entries;
}

function decodeVpls(nlri: readonly number[]): BgpVplsNlri[] {
  const entries: BgpVplsNlri[] = [];
  for (let at = 0; at + 2 + VPLS_NLRI_BYTES <= nlri.length; at += 2 + VPLS_NLRI_BYTES) {
    entries.push({
      rd: routeDistinguisherText(nlri, at + 2), veId: read16(nlri, at + 10), veBlockOffset: read16(nlri, at + 12),
      veBlockSize: read16(nlri, at + 14), labelBase: read24(nlri, at + 16) >> LABEL_SHIFT,
    });
  }
  return entries;
}

function decodeEvpn(nlri: readonly number[]): BgpEvpnRoute[] {
  const routes: BgpEvpnRoute[] = [];
  let at = 0;
  while (at + 2 <= nlri.length) {
    const type = nlri[at];
    const length = nlri[at + 1];
    const start = at + 2;
    if (start + length > nlri.length) throw malformed(BGP_UPDATE_ERROR.OPTIONAL_ATTRIBUTE_ERROR, 'EVPN NLRI past the end of the attribute');
    const rd = routeDistinguisherText(nlri, start);
    if (type === EVPN_MAC_ADVERTISEMENT) {
      const ethernetTag = read32(nlri, start + 8 + ESI_BYTES);
      const macAt = start + 8 + ESI_BYTES + 4 + 1;
      const ipBits = nlri[macAt + MAC_BYTES];
      const ipAt = macAt + MAC_BYTES + 1;
      const ipBytes = ipBits / 8;
      const labelsAt = ipAt + ipBytes;
      const labels: number[] = [];
      for (let index = labelsAt; index + 3 <= start + length; index += 3) labels.push(read24(nlri, index));
      routes.push({
        routeType: 2, rd, esi: hexText(nlri, start + 8, ESI_BYTES), ethernetTag, mac: hexText(nlri, macAt, MAC_BYTES),
        ...(ipBytes === 4 ? { ip: uint32ToIp(read32(nlri, ipAt)) } : {}), labels,
      });
    } else if (type === EVPN_INCLUSIVE_MULTICAST) {
      routes.push({ routeType: 3, rd, ethernetTag: read32(nlri, start + 8), originatorIp: uint32ToIp(read32(nlri, start + 13)) });
    } else if (type === EVPN_IP_PREFIX) {
      const base = start + 8 + ESI_BYTES + 4;
      routes.push({
        routeType: 5, rd, esi: hexText(nlri, start + 8, ESI_BYTES), ethernetTag: read32(nlri, start + 8 + ESI_BYTES),
        prefixLength: nlri[base], network: uint32ToIp(read32(nlri, base + 1)), gatewayIp: uint32ToIp(read32(nlri, base + 5)),
        label: read24(nlri, base + 9),
      });
    }
    at = start + length;
  }
  return routes;
}

function decodeIpv6Nlri(nlri: readonly number[]): BgpNlri[] {
  const entries: BgpNlri[] = [];
  for (let at = 0; at < nlri.length;) {
    const prefixLength = nlri[at];
    const size = Math.ceil(prefixLength / 8);
    if (prefixLength > IPV6_BITS || at + 1 + size > nlri.length) throw malformed(BGP_UPDATE_ERROR.OPTIONAL_ATTRIBUTE_ERROR, 'IPv6 NLRI past the end of the attribute');
    entries.push({ network: ipv6TextOfBytes(nlri.slice(at + 1, at + 1 + size)), prefixLength });
    at += 1 + size;
  }
  return entries;
}

function decodeUpdate(body: readonly number[]): BgpUpdateMessage {
  const withdrawnLength = read16(body, 0);
  if (2 + withdrawnLength + 2 > body.length) throw malformed(BGP_UPDATE_ERROR.MALFORMED_ATTRIBUTE_LIST, 'withdrawn routes past the end of the UPDATE');
  const withdrawn = decodePrefixes(body, 2, 2 + withdrawnLength);
  const attributesAt = 4 + withdrawnLength;
  const attributesEnd = attributesAt + read16(body, 2 + withdrawnLength);
  if (attributesEnd > body.length) throw malformed(BGP_UPDATE_ERROR.MALFORMED_ATTRIBUTE_LIST, 'path attributes past the end of the UPDATE');
  const attrs = decodeAttributes(body, attributesAt, attributesEnd);
  const announced = decodePrefixes(body, attributesEnd, body.length);
  const origin = attrs.origin ?? 'incomplete';
  const common = { origin, asPath: attrs.asPath, ...(attrs.localPref === undefined ? {} : { localPref: attrs.localPref }) };
  const update: { -readonly [K in keyof BgpUpdateMessage]: BgpUpdateMessage[K] } = { type: 'bgp', message: 'update', withdrawn, announced };
  const trace = { ...(attrs.confederationPath.length === 0 ? {} : { confederationPath: attrs.confederationPath }), ...(attrs.originatorId === undefined ? {} : { originatorId: attrs.originatorId }), ...(attrs.clusterList === undefined ? {} : { clusterList: attrs.clusterList }) };
  const pathTowards = (nextHop: string): BgpPathAttributes => ({
      origin, asPath: attrs.asPath, nextHop,
      ...(attrs.med === undefined ? {} : { med: attrs.med }), ...(attrs.localPref === undefined ? {} : { localPref: attrs.localPref }),
      ...(attrs.communities.length > 0 ? { communities: attrs.communities } : {}),
      ...(attrs.asSet.length > 0 ? { asSet: attrs.asSet } : {}),
      ...(attrs.atomicAggregate === undefined ? {} : { atomicAggregate: attrs.atomicAggregate }), ...(attrs.aggregator === undefined ? {} : { aggregator: attrs.aggregator }),
      ...trace,
  });
  if (attrs.nextHop !== undefined) update.attributes = pathTowards(attrs.nextHop);
  const reach = attrs.reach;
  if (reach !== undefined && reach.afi === AFI_IPV6 && reach.safi === SAFI_UNICAST) {
    if (reach.nextHop.length !== IPV6_BYTES && reach.nextHop.length !== IPV6_BYTES * 2) throw malformed(BGP_UPDATE_ERROR.OPTIONAL_ATTRIBUTE_ERROR, 'IPv6 next hop of a wrong length');
    update.ipv6Reach = {
      attributes: pathTowards(ipv6TextOfBytes(reach.nextHop.slice(0, IPV6_BYTES))), nlri: decodeIpv6Nlri(reach.nlri),
      ...(reach.nextHop.length > IPV6_BYTES ? { linkLocalNextHop: ipv6TextOfBytes(reach.nextHop.slice(IPV6_BYTES)) } : {}),
    };
  }
  if (reach !== undefined && reach.afi === AFI_IPV4 && reach.safi === SAFI_MPLS_VPN) {
    update.mpReach = {
      afi: reach.afi, safi: reach.safi, nextHop: uint32ToIp(read32(reach.nextHop, reach.nextHop.length - 4)),
      nlri: decodeVpnv4(reach.nlri) as BgpVpnv4Nlri[],
      attributes: { ...common, ...trace, ...(attrs.med === undefined ? {} : { med: attrs.med }), extendedCommunities: attrs.extended.map((entry) => extendedCommunityText(entry, 0)).filter((text): text is string => text !== null) },
    };
  }
  if (reach !== undefined && reach.afi === AFI_L2VPN && reach.safi === SAFI_VPLS) {
    const info = attrs.extended.find((entry) => read16(entry, 0) === EXTENDED_LAYER2_INFO);
    update.vplsReach = {
      nextHop: uint32ToIp(read32(reach.nextHop, 0)), nlri: decodeVpls(reach.nlri),
      attributes: {
        ...common,
        routeTargets: attrs.extended.map((entry) => extendedCommunityText(entry, 0)).filter((text): text is string => text !== null).map((text) => text.slice(3)),
        layer2Info: info === undefined
          ? { encapsulationType: 0, controlWord: false, sequenced: false, mtu: 0 }
          : { encapsulationType: info[2], controlWord: (info[3] & LAYER2_CONTROL_WORD) !== 0, sequenced: (info[3] & LAYER2_SEQUENCED) !== 0, mtu: read16(info, 4) },
      },
    };
  }
  if (reach !== undefined && reach.afi === AFI_L2VPN && reach.safi === SAFI_EVPN) {
    const routerMac = attrs.extended.find((entry) => read16(entry, 0) === EXTENDED_ROUTER_MAC);
    const mobility = attrs.extended.find((entry) => read16(entry, 0) === EXTENDED_MAC_MOBILITY);
    update.evpnReach = {
      nextHop: uint32ToIp(read32(reach.nextHop, 0)), routes: decodeEvpn(reach.nlri),
      attributes: {
        ...common, ...trace,
        routeTargets: attrs.extended.map((entry) => extendedCommunityText(entry, 0)).filter((text): text is string => text !== null).map((text) => text.slice(3)),
        ...(routerMac === undefined ? {} : { routerMac: hexText(routerMac, 2, MAC_BYTES) }),
        ...(mobility === undefined ? {} : { macMobilitySequence: read32(mobility, 4) }),
      },
    };
  }
  const unreach = attrs.unreach;
  if (unreach !== undefined && unreach.afi === AFI_IPV6 && unreach.safi === SAFI_UNICAST) update.ipv6Unreach = { nlri: decodeIpv6Nlri(unreach.nlri) };
  if (unreach !== undefined && unreach.afi === AFI_L2VPN && unreach.safi === SAFI_EVPN) update.evpnUnreach = { routes: decodeEvpn(unreach.nlri) };
  if (unreach !== undefined && unreach.afi === AFI_IPV4 && unreach.safi === SAFI_MPLS_VPN) {
    update.mpUnreach = { afi: unreach.afi, safi: unreach.safi, nlri: decodeVpnv4(unreach.nlri) as BgpVpnv4Withdrawal[] };
  }
  if (unreach !== undefined && unreach.afi === AFI_L2VPN && unreach.safi === SAFI_VPLS) update.vplsUnreach = { nlri: decodeVpls(unreach.nlri) };
  return update;
}

function decodeBody(type: number, body: readonly number[]): BgpMessage {
  if (type === TYPE_OPEN) return decodeOpen(body);
  if (type === TYPE_UPDATE) return decodeUpdate(body);
  if (type === TYPE_NOTIFICATION) {
    return { type: 'bgp', message: 'notification', errorCode: body[0] ?? 0, errorSubcode: body[1] ?? 0, ...(body.length > 2 ? { data: textOfBytes(body.slice(2)) } : {}) };
  }
  if (type === TYPE_ROUTE_REFRESH) return { type: 'bgp', message: 'route-refresh', afi: read16(body, 0), safi: body[3] };
  return { type: 'bgp', message: 'keepalive' };
}

export class BgpStreamDecoder {
  private pending: number[] = [];

  push(chunk: string | Uint8Array): BgpMessage[] {
    this.pending.push(...(typeof chunk === 'string' ? bytesOfText(chunk) : chunk));
    const messages: BgpMessage[] = [];
    while (this.pending.length >= HEADER_BYTES) {
      if (this.pending.slice(0, MARKER_BYTES).some((byte) => byte !== 0xff)) {
        throw new BgpWireError(BGP_ERROR.MESSAGE_HEADER, BGP_HEADER_ERROR.CONNECTION_NOT_SYNCHRONIZED, 'the marker is not all ones');
      }
      const length = read16(this.pending, MARKER_BYTES);
      const type = this.pending[MARKER_BYTES + 2];
      if (length < HEADER_BYTES || length > MAX_MESSAGE_BYTES) {
        throw new BgpWireError(BGP_ERROR.MESSAGE_HEADER, BGP_HEADER_ERROR.BAD_MESSAGE_LENGTH, `message length ${length}`);
      }
      if (type < TYPE_OPEN || type > TYPE_ROUTE_REFRESH) throw new BgpWireError(BGP_ERROR.MESSAGE_HEADER, BGP_HEADER_ERROR.BAD_MESSAGE_TYPE, `message type ${type}`);
      if (this.pending.length < length) break;
      const body = this.pending.slice(HEADER_BYTES, length);
      this.pending = this.pending.slice(length);
      messages.push(decodeBody(type, body));
    }
    return messages;
  }
}
